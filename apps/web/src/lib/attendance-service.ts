import crypto from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db as defaultDb, type AppDatabase } from '@siabdi/db';
import {
  attendanceRecords,
  classes,
  faceProfiles,
  leaveRequests,
  livenessChallenges,
  schoolSettings,
  schoolCalendarEvents,
  studentEnrollments,
  users,
  type AttendanceStatus,
  type SchoolSettings,
  type SpoofReviewStatus,
  type TurnDirection,
  type UserRole,
} from '@siabdi/db/schema';
import {
  enumerateActiveSchoolDates,
  enumerateAttendanceReportingDates,
  evaluateCheckIn,
  evaluateCheckOut,
  getSchoolDateTime,
  parseActiveDays,
  resolveDaySchedule,
  isDateKey,
} from '@siabdi/core/attendance-rules';
import {
  validateDescriptor,
  validateEnrollmentConsistency,
  verifyFaceMatch,
} from '@siabdi/core/face-math';
import { calculateDistanceMeters, validateGeofence } from '@siabdi/core/geo';
import {
  evaluateGpsSpoof,
  getSpoofRiskLevel,
  parseSpoofSignals,
  type GpsClientTelemetry,
  type SpoofRiskLevel,
  type SpoofSignal,
} from '@siabdi/core/gps-spoof';
import { naturalSortClassNames } from '@siabdi/db/student-sync';
import type { LeaveReviewDecision } from '@siabdi/core/types';
import { ATTENDANCE_RETRY_MS, type AttendanceSessionInfo } from '@siabdi/core/attendance-session';
import { getAttendanceSnapshot, getEnrollmentRoster, readSchoolCalendar } from '@siabdi/db/calendar';
import { findActiveExternalDuty } from '@/lib/external-duty-service';
import { ServiceError } from '@/lib/service-error';
import { deleteUploadFile } from '@/lib/uploads';
import type {
  ClassSummaryExportRow,
  DailyExportRow,
  RecapExportRow,
} from '@/lib/export';

export { ServiceError };

const SETTINGS_CACHE_TTL_MS = 30_000;
const settingsCache = globalThis as typeof globalThis & {
  siabdiSettings?: { value: SchoolSettings; expiresAt: number };
};

const CHALLENGE_PRUNE_INTERVAL_MS = 5 * 60 * 1000;
let lastChallengePruneAt = 0;

export function invalidateSchoolSettingsCache(): void {
  settingsCache.siabdiSettings = undefined;
}

export async function getOrCreateSchoolSettings(
  database: AppDatabase = defaultDb,
): Promise<SchoolSettings> {
  const isDefault = database === defaultDb;
  const nowMs = Date.now();
  const cachedDefaultSettings = settingsCache.siabdiSettings;
  if (isDefault && cachedDefaultSettings && cachedDefaultSettings.expiresAt > nowMs) {
    return cachedDefaultSettings.value;
  }

  const existing = await database
    .select()
    .from(schoolSettings)
    .where(eq(schoolSettings.id, 1))
    .get();
  if (existing) {
    if (isDefault) {
      settingsCache.siabdiSettings = {
        value: existing,
        expiresAt: nowMs + SETTINGS_CACHE_TTL_MS,
      };
    }
    return existing;
  }

  const created = database
    .insert(schoolSettings)
    .values({
      id: 1,
      schoolName: 'SMA Negeri 1 Surakarta',
      schoolAddress: 'Jl. Monginsidi No. 40, Gilingan, Banjarsari, Surakarta',
      latitude: -7.5546,
      longitude: 110.8241,
      radiusMeters: 150,
      maxGpsAccuracyMeters: 250,
      timezone: 'Asia/Jakarta',
      checkInStart: '06:00',
      lateThreshold: '07:15',
      checkOutStart: '14:00',
      enforceTimeWindow: true,
      activeDays: '[1,2,3,4,5]',
      trackingStartDate: isDateKey(process.env.ATTENDANCE_TRACKING_START_DATE?.trim() ?? '')
        ? process.env.ATTENDANCE_TRACKING_START_DATE!.trim() : null,
      faceMatchThreshold: 0.5,
      allowSelfReEnroll: true,
      updatedAt: new Date().toISOString(),
    })
    .onConflictDoNothing()
    .returning().get() ?? database.select().from(schoolSettings).where(eq(schoolSettings.id, 1)).get()!;

  if (isDefault) {
    settingsCache.siabdiSettings = {
      value: created,
      expiresAt: nowMs + SETTINGS_CACHE_TTL_MS,
    };
  }
  return created;
}

export async function enrollStudentFace(
  database: AppDatabase,
  input: {
    userId: number;
    descriptors: number[][];
    thumbnailPath?: string | null;
    persistThumbnail?: () => Promise<string | null>;
  },
) {
  const settings = await getOrCreateSchoolSettings(database);
  const existing = await database
    .select()
    .from(faceProfiles)
    .where(eq(faceProfiles.userId, input.userId))
    .get();

  if (existing && !settings.allowSelfReEnroll) {
    throw new ServiceError(
      'Pendaftaran ulang wajah mandiri sedang dikunci. Hubungi Admin atau Wali Kelas untuk reset wajah.',
      403,
    );
  }

  const consistency = validateEnrollmentConsistency(input.descriptors);
  if (!consistency.valid) {
    throw new ServiceError(
      consistency.reason || 'Sampel wajah tidak konsisten.',
      400,
    );
  }

  let persistedThumbnailPath: string | null = null;
  let finalThumbnailPath = input.thumbnailPath ?? null;
  if (input.persistThumbnail) {
    persistedThumbnailPath = await input.persistThumbnail();
    finalThumbnailPath = persistedThumbnailPath;
  }

  const now = new Date().toISOString();
  const payload = JSON.stringify(input.descriptors);

  try {
    if (existing) {
      const [updated] = await database
        .update(faceProfiles)
        .set({
          descriptorsJson: payload,
          sampleCount: input.descriptors.length,
          thumbnailPath: finalThumbnailPath ?? existing.thumbnailPath,
          updatedAt: now,
        })
        .where(eq(faceProfiles.userId, input.userId))
        .returning();
      return updated;
    }

    const [inserted] = await database
      .insert(faceProfiles)
      .values({
        userId: input.userId,
        descriptorsJson: payload,
        sampleCount: input.descriptors.length,
        thumbnailPath: finalThumbnailPath,
        enrolledAt: now,
        updatedAt: now,
      })
      .returning();
    return inserted;
  } catch (err) {
    if (persistedThumbnailPath) {
      await deleteUploadFile(persistedThumbnailPath);
    }
    throw err;
  }
}

function readAttendanceRecord(database: AppDatabase, userId: number, dateKey: string) {
  return database.select().from(attendanceRecords)
    .where(and(eq(attendanceRecords.userId, userId), eq(attendanceRecords.date, dateKey)))
    .get();
}

function attendanceSession(
  database: AppDatabase,
  settings: SchoolSettings,
  userId: number,
  dateKey: string,
  record: ReturnType<typeof readAttendanceRecord>,
): AttendanceSessionInfo {
  const formatTime = (iso: string | null) =>
    iso ? getSchoolDateTime(new Date(iso), settings.timezone).timeHHMM : null;

  return {
    todayStatus: resolveDaySchedule(dateKey, settings, readSchoolCalendar(database).events),
    activeExternalDuty: findActiveExternalDuty(database, userId, dateKey),
    todayRecord: record ? {
      status: record.status,
      checkInTime: formatTime(record.checkInAt),
      checkOutTime: formatTime(record.checkOutAt),
    } : null,
  };
}

export async function issueLivenessChallenge(
  database: AppDatabase,
  userId: number,
  now = new Date(),
) {
  const faceProfile = await database
    .select({ id: faceProfiles.id })
    .from(faceProfiles)
    .where(eq(faceProfiles.userId, userId))
    .get();

  if (!faceProfile) {
    throw new ServiceError(
      'Profil wajah Anda belum terdaftar. Silakan daftarkan wajah terlebih dahulu.',
      400,
    );
  }

  const nowMs = now.getTime();
  if (
    database === defaultDb &&
    nowMs - lastChallengePruneAt >= CHALLENGE_PRUNE_INTERVAL_MS
  ) {
    lastChallengePruneAt = nowMs;
    const cutoffIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
    try {
      database
        .delete(livenessChallenges)
        .where(lt(livenessChallenges.expiresAt, cutoffIso))
        .run();
    } catch {
      // Non-critical background cleanup
    }
  }

  const requiredTurn: TurnDirection = Math.random() < 0.5 ? 'LEFT' : 'RIGHT';
  const id = crypto.randomUUID();
  const expiresAt = new Date(nowMs + 3 * 60 * 1000).toISOString();

  const [challenge] = await database
    .insert(livenessChallenges)
    .values({
      id,
      userId,
      requiredTurn,
      requiredBlinks: 0,
      expiresAt,
      createdAt: now.toISOString(),
    })
    .returning();

  const settings = await getOrCreateSchoolSettings(database);
  const { dateKey } = getSchoolDateTime(now, settings.timezone);
  const record = readAttendanceRecord(database, userId, dateKey);
  return {
    challengeId: challenge.id,
    requiredTurn: challenge.requiredTurn,
    requiredBlinks: challenge.requiredBlinks,
    expiresAt: challenge.expiresAt,
    ...attendanceSession(database, settings, userId, dateKey, record),
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: string }).code;
  return (
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    err.message.includes('UNIQUE constraint failed')
  );
}

function requireActiveAttendanceStudent(database: AppDatabase, userId: number) {
  const active = database.select({ id: users.id }).from(users)
    .where(and(eq(users.id, userId), eq(users.role, 'SISWA'), eq(users.isActive, true))).get();
  if (!active) throw new ServiceError('Akun siswa sudah tidak aktif.', 403);
}

export function combineRecordSpoofInfo(record: {
  checkInSpoofScore?: number | null;
  checkInSpoofSignalsJson?: string | null;
  checkOutSpoofScore?: number | null;
  checkOutSpoofSignalsJson?: string | null;
}): {
  spoofScore: number;
  spoofRiskLevel: SpoofRiskLevel;
  spoofSignals: SpoofSignal[];
} {
  const merged = new Map<string, SpoofSignal>();
  for (const sig of [
    ...parseSpoofSignals(record.checkInSpoofSignalsJson),
    ...parseSpoofSignals(record.checkOutSpoofSignalsJson),
  ]) {
    const existing = merged.get(sig.code);
    if (!existing || sig.points > existing.points) {
      merged.set(sig.code, sig);
    }
  }
  const spoofScore = Math.max(
    record.checkInSpoofScore ?? 0,
    record.checkOutSpoofScore ?? 0,
  );
  return {
    spoofScore,
    spoofRiskLevel: getSpoofRiskLevel(spoofScore),
    spoofSignals: Array.from(merged.values()),
  };
}

function subtractDaysFromDateKey(dateKey: string, days: number): string {
  const dt = new Date(`${dateKey}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - days);
  return dt.toISOString().slice(0, 10);
}

export async function processAttendanceCheck(
  database: AppDatabase,
  input: {
    userId: number;
    type: 'IN' | 'OUT';
    challengeId: string;
    descriptor: unknown;
    latitude: number | null;
    longitude: number | null;
    accuracy?: number | null;
    livenessPassed: boolean;
    gpsTelemetry?: GpsClientTelemetry | null;
    photoPath?: string | null;
    persistPhoto?: (dateKey: string) => Promise<string | null>;
    now?: Date;
    capturedAt?: string;
  },
) {
  const arrival = input.now ?? new Date();

  if (!validateDescriptor(input.descriptor)) {
    throw new ServiceError('Data descriptor wajah tidak valid.', 400);
  }
  if (!input.livenessPassed) {
    throw new ServiceError(
      'Verifikasi keaslian wajah (toleh kepala) belum selesai.',
      400,
    );
  }

  const settings = await getOrCreateSchoolSettings(database);
  const loadChallenge = () => database.select().from(livenessChallenges).where(
    and(eq(livenessChallenges.id, input.challengeId), eq(livenessChallenges.userId, input.userId)),
  ).get();

  const challenge = loadChallenge();
  const expires = challenge ? Date.parse(challenge.expiresAt) : NaN;
  const captured = input.capturedAt ? Date.parse(input.capturedAt) : NaN;
  const hasCaptureTime = Number.isFinite(captured);
  const arrivalMs = arrival.getTime();
  const effectiveMs = challenge && hasCaptureTime
    ? Math.min(Math.max(captured, Date.parse(challenge.createdAt)), arrivalMs)
    : arrivalMs;
  const now = new Date(effectiveMs);
  const nowIso = now.toISOString();
  const dt = getSchoolDateTime(now, settings.timezone);
  const expired = effectiveMs > expires || arrivalMs > expires + ATTENDANCE_RETRY_MS;

  function submissionResult(
    record: NonNullable<ReturnType<typeof readAttendanceRecord>>,
    distanceMeters: number | null,
    faceDistance: number,
    confidencePercent: number,
    alreadyRecorded = false,
  ) {
    return {
      type: input.type,
      record,
      distanceMeters,
      confidencePercent,
      faceDistance,
      alreadyRecorded,
      ...attendanceSession(database, settings, input.userId, record.date, record),
    };
  }

  function recordedRetry(used: typeof challenge | undefined) {
    if (!hasCaptureTime || expired || !used?.usedAt || used.usedType !== input.type) return;
    const { dateKey } = getSchoolDateTime(new Date(used.usedAt), settings.timezone);
    const record = readAttendanceRecord(database, input.userId, dateKey);
    if (!record) return;
    const isCheckIn = input.type === 'IN';
    const recordedAt = isCheckIn ? record.checkInAt : record.checkOutAt;
    if (recordedAt !== used.usedAt) return;
    const distance = isCheckIn ? record.checkInDistanceM : record.checkOutDistanceM;
    const faceDistance = isCheckIn ? record.checkInFaceDistance : record.checkOutFaceDistance;
    if ((distance === null && record.status !== 'TUGAS_LUAR') || faceDistance === null) return;
    requireActiveAttendanceStudent(database, input.userId);
    const confidence = Math.round(Math.max(0, Math.min(100, (1 - faceDistance / 1.1) * 100)));
    return submissionResult(record, distance, faceDistance, confidence, true);
  }

  if (challenge?.usedAt) {
    const retry = recordedRetry(challenge);
    if (retry) return retry;
    throw new ServiceError(
      'Token verifikasi sudah digunakan. Silakan muat ulang sesi verifikasi.',
      409,
    );
  }

  const activeDuty = findActiveExternalDuty(database, input.userId, dt.dateKey);
  const calendarEvents = readSchoolCalendar(database).events;
  if (!activeDuty) {
    const schedule = resolveDaySchedule(dt.dateKey, settings, calendarEvents);
    if (schedule.isManuallyLocked) throw new ServiceError('Absensi sedang dikunci oleh administrator.', 400);
    if (!schedule.isOpen) throw new ServiceError(`Absensi ditutup · ${schedule.title}`, 400);
  }

  if (!challenge) {
    throw new ServiceError('Token verifikasi liveness tidak ditemukan.', 400);
  }
  if (expired) {
    throw new ServiceError(
      'Token verifikasi kedaluwarsa. Silakan mulai ulang verifikasi wajah.',
      400,
    );
  }

  if (activeDuty && input.type === 'OUT') {
    throw new ServiceError(
      'Siswa dengan status Tugas Luar cukup absen masuk 1x tanpa absen pulang.',
      400,
    );
  }

  // 2. Validate GPS geofence server-side (bypassed when student is on Tugas Luar)
  let distanceMeters: number | null = null;
  if (activeDuty) {
    if (input.latitude !== null && input.longitude !== null) {
      distanceMeters = Math.round(
        calculateDistanceMeters(
          input.latitude,
          input.longitude,
          settings.latitude,
          settings.longitude,
        ),
      );
    }
  } else {
    if (input.latitude === null || input.longitude === null) {
      throw new ServiceError('Koordinat lokasi GPS tidak tersedia.', 400);
    }
    const geoResult = validateGeofence({
      latitude: input.latitude,
      longitude: input.longitude,
      accuracy: input.accuracy,
      schoolLat: settings.latitude,
      schoolLng: settings.longitude,
      radiusMeters: settings.radiusMeters,
      maxGpsAccuracyMeters: settings.maxGpsAccuracyMeters,
    });

    if (!geoResult.allowed) {
      throw new ServiceError(
        geoResult.reason || 'Lokasi berada di luar radius sekolah.',
        400,
        { distanceMeters: geoResult.distanceMeters },
      );
    }
    distanceMeters = geoResult.distanceMeters;
  }

  // 3. Validate face match server-side
  const profile = await database
    .select()
    .from(faceProfiles)
    .where(eq(faceProfiles.userId, input.userId))
    .get();

  if (!profile) {
    throw new ServiceError(
      'Profil wajah belum terdaftar. Daftarkan wajah terlebih dahulu.',
      400,
    );
  }

  const storedDescriptors = JSON.parse(profile.descriptorsJson) as number[][];
  const faceResult = verifyFaceMatch(
    input.descriptor,
    storedDescriptors,
    settings.faceMatchThreshold,
  );

  if (!faceResult.matched) {
    throw new ServiceError(
      `Wajah tidak cocok dengan profil terdaftar (kemiripan ${faceResult.confidencePercent}%, jarak ${faceResult.minDistance}). Pastikan pencahayaan cukup.`,
      400,
      {
        confidencePercent: faceResult.confidencePercent,
        faceDistance: faceResult.minDistance,
      },
    );
  }

  // 4. Pre-validate attendance state & time window BEFORE writing photo to disk
  const preExistingRecord = readAttendanceRecord(database, input.userId, dt.dateKey);

  let evalIn: ReturnType<typeof evaluateCheckIn> | null = null;
  if (input.type === 'IN') {
    if (preExistingRecord) {
      if (
        preExistingRecord.status === 'SAKIT' ||
        preExistingRecord.status === 'IZIN'
      ) {
        throw new ServiceError(
          `Hari ini Anda tercatat ${preExistingRecord.status}. Tidak perlu absen masuk.`,
          409,
        );
      }
      if (preExistingRecord.checkInAt) {
        throw new ServiceError(
          activeDuty
            ? 'Anda sudah melakukan absen masuk Tugas Luar hari ini.'
            : 'Anda sudah melakukan absen masuk hari ini.',
          409,
        );
      }
    }

    evalIn = evaluateCheckIn(now, settings, calendarEvents, {
      isExternalDuty: Boolean(activeDuty),
    });
    if (!evalIn.allowed) {
      throw new ServiceError(evalIn.reason || 'Absen masuk belum dibuka.', 400);
    }
  } else {
    const evalOut = evaluateCheckOut(now, settings, preExistingRecord, calendarEvents, {
      isExternalDuty: Boolean(activeDuty),
    });
    if (!evalOut.allowed || !preExistingRecord) {
      throw new ServiceError(
        evalOut.reason || 'Absen pulang tidak dapat diproses.',
        400,
      );
    }
  }

  let persistedPhotoPath: string | null = null;
  let finalPhotoPath = input.photoPath ?? null;
  if (input.persistPhoto) {
    persistedPhotoPath = await input.persistPhoto(dt.dateKey);
    finalPhotoPath = persistedPhotoPath;
  }

  // 5. Evaluate GPS spoofing heuristics (skipped when on Tugas Luar)
  let spoofEval: { score: number; flagged: boolean; signals: SpoofSignal[] } = {
    score: 0,
    flagged: false,
    signals: [],
  };
  if (!activeDuty && input.latitude !== null && input.longitude !== null) {
    const cutoffDateKey = subtractDaysFromDateKey(dt.dateKey, 14);
    const [priorUserRows, otherUsersTodayRows] = await Promise.all([
      database
        .select({
          date: attendanceRecords.date,
          checkInLat: attendanceRecords.checkInLat,
          checkInLng: attendanceRecords.checkInLng,
          checkOutLat: attendanceRecords.checkOutLat,
          checkOutLng: attendanceRecords.checkOutLng,
        })
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.userId, input.userId),
            eq(attendanceRecords.recordedBy, 'SELF'),
            gte(attendanceRecords.date, cutoffDateKey),
            ne(attendanceRecords.date, dt.dateKey),
          ),
        ),
      database
        .select({
          userId: attendanceRecords.userId,
          checkInLat: attendanceRecords.checkInLat,
          checkInLng: attendanceRecords.checkInLng,
          checkOutLat: attendanceRecords.checkOutLat,
          checkOutLng: attendanceRecords.checkOutLng,
        })
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.date, dt.dateKey),
            ne(attendanceRecords.userId, input.userId),
            eq(attendanceRecords.recordedBy, 'SELF'),
          ),
        ),
    ]);

    const priorUserPoints: Array<{ date: string; latitude: number; longitude: number }> = [];
    for (const row of priorUserRows) {
      if (row.checkInLat !== null && row.checkInLng !== null) {
        priorUserPoints.push({ date: row.date, latitude: row.checkInLat, longitude: row.checkInLng });
      }
      if (row.checkOutLat !== null && row.checkOutLng !== null) {
        priorUserPoints.push({ date: row.date, latitude: row.checkOutLat, longitude: row.checkOutLng });
      }
    }

    const otherUsersTodayPoints: Array<{ userId: number; latitude: number; longitude: number }> = [];
    for (const row of otherUsersTodayRows) {
      if (row.checkInLat !== null && row.checkInLng !== null) {
        otherUsersTodayPoints.push({ userId: row.userId, latitude: row.checkInLat, longitude: row.checkInLng });
      }
      if (row.checkOutLat !== null && row.checkOutLng !== null) {
        otherUsersTodayPoints.push({ userId: row.userId, latitude: row.checkOutLat, longitude: row.checkOutLng });
      }
    }

    const previousSameDayPoint =
      input.type === 'OUT' &&
      preExistingRecord?.checkInLat !== null &&
      preExistingRecord?.checkInLat !== undefined &&
      preExistingRecord?.checkInLng !== null &&
      preExistingRecord?.checkInLng !== undefined &&
      preExistingRecord?.checkInAt
        ? {
            latitude: preExistingRecord.checkInLat,
            longitude: preExistingRecord.checkInLng,
            accuracy: preExistingRecord.checkInAccuracyM,
            timestampMs: Date.parse(preExistingRecord.checkInAt),
          }
        : null;

    spoofEval = evaluateGpsSpoof({
      latitude: input.latitude,
      longitude: input.longitude,
      accuracy: input.accuracy,
      schoolLat: settings.latitude,
      schoolLng: settings.longitude,
      capturedAtMs: effectiveMs,
      telemetry: input.gpsTelemetry,
      previousSameDayPoint,
      priorUserPoints,
      otherUsersTodayPoints,
    });
  }
  const spoofSignalsJson =
    spoofEval.signals.length > 0 ? JSON.stringify(spoofEval.signals) : null;

  try {
    if (input.type === 'IN' && evalIn) {
      const record = database.transaction((tx) => {
        requireActiveAttendanceStudent(tx, input.userId);
        const latestSettings = tx.select().from(schoolSettings).where(eq(schoolSettings.id, 1)).get() ?? settings;
        const txActiveDuty = findActiveExternalDuty(tx, input.userId, dt.dateKey);
        const checkInEval = evaluateCheckIn(now, latestSettings, readSchoolCalendar(tx).events, {
          isExternalDuty: Boolean(txActiveDuty),
        });
        if (!checkInEval.allowed) throw new ServiceError(checkInEval.reason ?? 'Absensi ditutup.', 400);
        const updatedChallenge = tx
          .update(livenessChallenges)
          .set({ usedAt: nowIso, usedType: input.type })
          .where(
            and(
              eq(livenessChallenges.id, challenge.id),
              eq(livenessChallenges.userId, input.userId),
              isNull(livenessChallenges.usedAt),
            ),
          )
          .run();
        if (updatedChallenge.changes === 0) {
          throw new ServiceError(
            'Token verifikasi sudah digunakan. Silakan muat ulang sesi verifikasi.',
            409,
          );
        }

        const existingRecord = tx
          .select()
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.userId, input.userId),
              eq(attendanceRecords.date, dt.dateKey),
            ),
          )
          .get();

        if (existingRecord) {
          if (
            existingRecord.status === 'SAKIT' ||
            existingRecord.status === 'IZIN'
          ) {
            throw new ServiceError(
              `Hari ini Anda tercatat ${existingRecord.status}. Tidak perlu absen masuk.`,
              409,
            );
          }
          if (existingRecord.checkInAt) {
            throw new ServiceError(
              txActiveDuty
                ? 'Anda sudah melakukan absen masuk Tugas Luar hari ini.'
                : 'Anda sudah melakukan absen masuk hari ini.',
              409,
            );
          }

          return tx
            .update(attendanceRecords)
            .set({
              status: checkInEval.status,
              checkInAt: nowIso,
              checkInLat: input.latitude,
              checkInLng: input.longitude,
              checkInDistanceM: distanceMeters,
              checkInAccuracyM: input.accuracy ?? null,
              checkInFaceDistance: faceResult.minDistance,
              checkInPhotoPath: finalPhotoPath,
              checkInLivenessPassed: true,
              lateMinutes: checkInEval.lateMinutes,
              externalDutyId: txActiveDuty?.id ?? existingRecord.externalDutyId ?? null,
              notes: existingRecord.notes ?? txActiveDuty?.title ?? null,
              recordedBy: 'SELF',
              checkInSpoofScore: spoofEval.score,
              checkInSpoofSignalsJson: spoofSignalsJson,
              spoofFlagged: spoofEval.flagged,
              spoofReviewStatus: 'UNREVIEWED',
              spoofReviewedById: null,
              spoofReviewedAt: null,
              spoofReviewNote: null,
              updatedAt: nowIso,
            })
            .where(eq(attendanceRecords.id, existingRecord.id))
            .returning()
            .get();
        }

        return tx
          .insert(attendanceRecords)
          .values({
            userId: input.userId,
            ...getAttendanceSnapshot(tx, input.userId, dt.dateKey),
            date: checkInEval.dateKey,
            status: checkInEval.status,
            checkInAt: nowIso,
            checkInLat: input.latitude,
            checkInLng: input.longitude,
            checkInDistanceM: distanceMeters,
            checkInAccuracyM: input.accuracy ?? null,
            checkInFaceDistance: faceResult.minDistance,
            checkInPhotoPath: finalPhotoPath,
            checkInLivenessPassed: true,
            lateMinutes: checkInEval.lateMinutes,
            externalDutyId: txActiveDuty?.id ?? null,
            notes: txActiveDuty?.title ?? null,
            recordedBy: 'SELF',
            checkInSpoofScore: spoofEval.score,
            checkInSpoofSignalsJson: spoofSignalsJson,
            spoofFlagged: spoofEval.flagged,
            spoofReviewStatus: 'UNREVIEWED',
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .returning()
          .get();
      });

      return submissionResult(record, distanceMeters, faceResult.minDistance, faceResult.confidencePercent);
    }

    // Check-Out
    const record = database.transaction((tx) => {
      requireActiveAttendanceStudent(tx, input.userId);
      const latestSettings = tx.select().from(schoolSettings).where(eq(schoolSettings.id, 1)).get() ?? settings;
      const updatedChallenge = tx
        .update(livenessChallenges)
        .set({ usedAt: nowIso, usedType: input.type })
        .where(
          and(
            eq(livenessChallenges.id, challenge.id),
            eq(livenessChallenges.userId, input.userId),
            isNull(livenessChallenges.usedAt),
          ),
        )
        .run();
      if (updatedChallenge.changes === 0) {
        throw new ServiceError(
          'Token verifikasi sudah digunakan. Silakan muat ulang sesi verifikasi.',
          409,
        );
      }

      const existingRecord = tx
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.userId, input.userId),
            eq(attendanceRecords.date, dt.dateKey),
          ),
        )
        .get();

      const txActiveDuty = findActiveExternalDuty(tx, input.userId, dt.dateKey);
      const evalOut = evaluateCheckOut(now, latestSettings, existingRecord, readSchoolCalendar(tx).events, {
        isExternalDuty: Boolean(txActiveDuty),
      });
      if (!evalOut.allowed || !existingRecord) {
        throw new ServiceError(
          evalOut.reason || 'Absen pulang tidak dapat diproses.',
          existingRecord?.checkOutAt ? 409 : 400,
        );
      }

      const combinedFlagged = Boolean(existingRecord.spoofFlagged || spoofEval.flagged);
      return tx
        .update(attendanceRecords)
        .set({
          checkOutAt: nowIso,
          checkOutLat: input.latitude,
          checkOutLng: input.longitude,
          checkOutDistanceM: distanceMeters,
          checkOutAccuracyM: input.accuracy ?? null,
          checkOutFaceDistance: faceResult.minDistance,
          checkOutPhotoPath: finalPhotoPath,
          checkOutLivenessPassed: true,
          checkOutSpoofScore: spoofEval.score,
          checkOutSpoofSignalsJson: spoofSignalsJson,
          spoofFlagged: combinedFlagged,
          ...(spoofEval.flagged
            ? {
                spoofReviewStatus: 'UNREVIEWED' as SpoofReviewStatus,
                spoofReviewedById: null,
                spoofReviewedAt: null,
                spoofReviewNote: null,
              }
            : {}),
          updatedAt: nowIso,
        })
        .where(eq(attendanceRecords.id, existingRecord.id))
        .returning()
        .get();
    });

    return submissionResult(record, distanceMeters, faceResult.minDistance, faceResult.confidencePercent);
  } catch (err) {
    if (persistedPhotoPath) {
      await deleteUploadFile(persistedPhotoPath);
    }
    const retry = recordedRetry(loadChallenge());
    if (retry) return retry;
    if (isUniqueConstraintError(err)) {
      throw new ServiceError('Anda sudah melakukan absen masuk hari ini.', 409);
    }
    throw err;
  }
}

export async function reviewLeaveRequest(
  database: AppDatabase,
  input: {
    leaveId: number;
    reviewerId: number;
    reviewerRole: UserRole;
    decision: LeaveReviewDecision;
    reviewNote?: string;
  },
) {
  const leave = await database
    .select()
    .from(leaveRequests)
    .where(eq(leaveRequests.id, input.leaveId))
    .get();

  if (!leave) {
    throw new ServiceError('Pengajuan izin tidak ditemukan.', 404);
  }
  if (leave.status !== 'PENDING') {
    throw new ServiceError('Pengajuan ini sudah ditinjau sebelumnya.', 409);
  }

  if (input.reviewerRole === 'GURU') {
    const student = await database
      .select()
      .from(users)
      .where(eq(users.id, leave.userId))
      .get();
    if (!student?.classId) {
      throw new ServiceError('Siswa tidak memiliki kelas terdaftar.', 403);
    }
    const cls = await database
      .select()
      .from(classes)
      .where(eq(classes.id, student.classId))
      .get();
    if (!cls || cls.homeroomTeacherId !== input.reviewerId) {
      throw new ServiceError(
        'Anda hanya dapat meninjau pengajuan izin siswa di kelas binaan Anda.',
        403,
      );
    }
  }

  const settings = await getOrCreateSchoolSettings(database);
  const activeDays = parseActiveDays(settings.activeDays);
  const nowIso = new Date().toISOString();

  const updated = database.transaction((tx) => {
    const reviewed = tx
      .update(leaveRequests)
      .set({
        status: input.decision,
        reviewedById: input.reviewerId,
        reviewedAt: nowIso,
        reviewNote: input.reviewNote?.trim() || null,
        updatedAt: nowIso,
      })
      .where(and(eq(leaveRequests.id, leave.id), eq(leaveRequests.status, 'PENDING')))
      .returning()
      .get();

    if (!reviewed) throw new ServiceError('Pengajuan sudah ditinjau.', 409);

    if (input.decision !== 'REJECTED') {
      const markedPresent = input.decision === 'MARKED_PRESENT';
      const attendance = {
        status: markedPresent ? ('HADIR' as const) : leave.type,
        leaveRequestId: leave.id,
        notes: markedPresent ? reviewed.reviewNote : leave.reason,
        recordedBy: 'LEAVE_APPROVAL' as const,
        updatedAt: nowIso,
      };
      const targetDates = enumerateActiveSchoolDates(
        leave.startDate,
        leave.endDate,
        activeDays,
        readSchoolCalendar(tx).events,
      );

      for (const dateKey of targetDates) {
        tx.insert(attendanceRecords)
          .values({
            userId: leave.userId,
            ...getAttendanceSnapshot(tx, leave.userId, dateKey),
            date: dateKey,
            ...attendance,
            createdAt: nowIso,
          })
          .onConflictDoUpdate({
            target: [attendanceRecords.userId, attendanceRecords.date],
            set: {
              ...attendance,
              ...(markedPresent ? { lateMinutes: 0 } : {}),
            },
            setWhere: markedPresent
              ? and(ne(attendanceRecords.status, 'HADIR'), ne(attendanceRecords.status, 'TERLAMBAT'))
              : undefined,
          })
          .run();
      }
    }

    return reviewed;
  }, { behavior: 'immediate' });

  return updated;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function buildRecapStudentWhere(input: {
  academicYearId?: number;
  classId?: number;
  allowedClassIds?: number[];
  search?: string;
}) {
  const { classId: rosterClassId, where } = getEnrollmentRoster(input.academicYearId);
  const conds = [where];

  if (input.classId) {
    conds.push(eq(rosterClassId, input.classId));
  }
  if (input.allowedClassIds) {
    if (input.allowedClassIds.length === 0) {
      return { where: undefined, empty: true, rosterClassId };
    }
    conds.push(inArray(rosterClassId, input.allowedClassIds));
  }
  const q = input.search?.trim().toLowerCase();
  if (q) {
    const pattern = `%${escapeLikePattern(q)}%`;
    conds.push(
      sql`(lower(${users.name}) LIKE ${pattern} ESCAPE '\\' OR lower(${users.identifier}) LIKE ${pattern} ESCAPE '\\')`,
    );
  }

  return { where: and(...conds), empty: false, rosterClassId };
}

function computeRecapRowForStudent(
  student: { identifier: string; name: string; classId: number | null },
  userRecs: Array<{ date: string; status: AttendanceStatus }>,
  schoolDates: string[],
  classNameById: Map<number, string>,
): RecapExportRow {
  const byDate = new Map(userRecs.map((r) => [r.date, r]));

  let hadir = 0;
  let terlambat = 0;
  let tugasLuar = 0;
  let sakit = 0;
  let izin = 0;
  let alpha = 0;

  for (const r of userRecs) {
    if (r.status === 'HADIR') hadir += 1;
    else if (r.status === 'TERLAMBAT') terlambat += 1;
    else if (r.status === 'TUGAS_LUAR') tugasLuar += 1;
    else if (r.status === 'SAKIT') sakit += 1;
    else if (r.status === 'IZIN') izin += 1;
    else if (r.status === 'ALPHA') alpha += 1;
  }

  for (const d of schoolDates) {
    if (!byDate.has(d)) {
      alpha += 1;
    }
  }

  const totalSchoolDays = Math.max(
    schoolDates.length,
    hadir + terlambat + tugasLuar + sakit + izin + alpha,
  );
  const presentCount = hadir + terlambat + tugasLuar;
  const attendanceRatePercent =
    totalSchoolDays > 0
      ? Math.round((presentCount / totalSchoolDays) * 100)
      : 0;

  return {
    identifier: student.identifier,
    name: student.name,
    className: student.classId
      ? classNameById.get(student.classId) || '-'
      : '-',
    hadir,
    terlambat,
    tugasLuar,
    sakit,
    izin,
    alpha,
    totalSchoolDays,
    attendanceRatePercent,
  };
}

function buildClassOrderSql(sortedClasses: Array<{ id: number }>, rosterClassId: ReturnType<typeof buildRecapStudentWhere>['rosterClassId']): SQL {
  if (sortedClasses.length === 0) return sql`0`;
  const parts = sortedClasses.map(
    (c, idx) => sql`WHEN ${rosterClassId} = ${c.id} THEN ${idx}`,
  );
  return sql`CASE ${sql.join(parts, sql` `)} ELSE 9999 END`;
}

function getRecapClassMetadata(database: AppDatabase, yearId?: number) {
  if (!yearId) return database.select().from(classes).all();
  return database.selectDistinct({
    id: studentEnrollments.classId,
    name: studentEnrollments.classNameSnapshot,
    gradeLevel: studentEnrollments.gradeLevelSnapshot,
  }).from(studentEnrollments).where(eq(studentEnrollments.academicYearId, yearId)).all()
    .flatMap((row) => row.id === null ? [] : [{ id: row.id, name: row.name ?? '-', gradeLevel: row.gradeLevel ?? '-' }]);
}

function prepareRecapRange(
  database: AppDatabase,
  input: { startDate: string; endDate: string; academicYearId?: number; semester?: number },
  settings: SchoolSettings,
) {
  const { years, events } = readSchoolCalendar(database);
  const year = input.academicYearId ? years.find(({ id }) => id === input.academicYearId) : null;
  if (input.academicYearId && !year) throw new ServiceError('Tahun ajaran tidak ditemukan.', 404);
  const start = year && (input.semester === 1 ? year.semester1Start : input.semester === 2 ? year.semester2Start : year.startDate);
  const end = year && (input.semester === 1 ? year.semester1End : input.semester === 2 ? year.semester2End : year.endDate);
  const range = {
    ...input,
    startDate: start && start > input.startDate ? start : input.startDate,
    endDate: end && end < input.endDate ? end : input.endDate,
  };
  if (!isDateKey(input.startDate) || !isDateKey(input.endDate) || input.startDate > input.endDate) throw new ServiceError('Tanggal rekap tidak valid.', 400);
  const today = getSchoolDateTime(new Date(), settings.timezone).dateKey;
  const effectiveEnd = range.endDate < today ? range.endDate : today;
  const schoolDates = enumerateAttendanceReportingDates(range.startDate, effectiveEnd,
    parseActiveDays(settings.activeDays), events, settings.trackingStartDate);
  return { range, schoolDates };
}

function recapRecordRange(input: { startDate: string; endDate: string; academicYearId?: number }) {
  return and(
    gte(attendanceRecords.date, input.startDate),
    lte(attendanceRecords.date, input.endDate),
    input.academicYearId ? sql`(${attendanceRecords.academicYearId} = ${input.academicYearId} OR ${attendanceRecords.academicYearId} IS NULL)` : undefined,
    sql`(${attendanceRecords.status} <> 'ALPHA' OR NOT EXISTS (
      SELECT 1 FROM ${schoolCalendarEvents}
      WHERE ${schoolCalendarEvents.isAttendanceClosed} = 1
        AND ${schoolCalendarEvents.startDate} <= ${attendanceRecords.date}
        AND ${schoolCalendarEvents.endDate} >= ${attendanceRecords.date}
    ))`,
  )!;
}

export async function getAttendanceRecapPage(
  database: AppDatabase,
  input: {
    academicYearId?: number;
    semester?: number;
    startDate: string;
    endDate: string;
    classId?: number;
    allowedClassIds?: number[];
    statusFilter?: AttendanceStatus;
    onlySpoofFlagged?: boolean;
    search?: string;
    tab?: 'classes' | 'recap' | 'daily';
    page?: number;
    limit?: number;
  },
) {
  const tab =
    input.tab === 'classes'
      ? 'classes'
      : input.tab === 'daily'
        ? 'daily'
        : 'recap';
  const page = Math.max(1, Number(input.page || 1) || 1);
  const limit = Math.min(200, Math.max(10, Number(input.limit || 50) || 50));

  const settings = await getOrCreateSchoolSettings(database);
  const { range, schoolDates } = prepareRecapRange(database, input, settings);

  const studentScope = buildRecapStudentWhere(input);
  const { rosterClassId } = studentScope;
  const recordRange = recapRecordRange(range);
  if (studentScope.empty || !studentScope.where) {
    return {
      tab,
      classSummaries: [] as ClassSummaryExportRow[],
      recapRows: [] as RecapExportRow[],
      dailyRecords: [],
      totalClasses: 0,
      totalRecap: 0,
      totalDaily: 0,
      total: 0,
      page: 1,
      limit,
      totalPages: 1,
      schoolDatesCount: schoolDates.length,
    };
  }

  const dailyConds: SQL[] = [
    studentScope.where,
    recordRange,
  ];
  if (input.statusFilter) {
    dailyConds.push(eq(attendanceRecords.status, input.statusFilter));
  }
  if (input.onlySpoofFlagged) {
    dailyConds.push(eq(attendanceRecords.spoofFlagged, true));
  }
  const dailyWhere = and(...dailyConds);

  const [rawClasses, classStudentRows, dailyCountRow] = await Promise.all([
    getRecapClassMetadata(database, input.academicYearId),
    database
      .select({
        classId: rosterClassId,
        count: sql<number>`count(*)`,
      })
      .from(users)
      .where(studentScope.where)
      .groupBy(rosterClassId),
    database
      .select({ count: sql<number>`count(*)` })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(dailyWhere)
      .get(),
  ]);

  const sortedClasses = [...rawClasses].sort((a, b) =>
    naturalSortClassNames(a.name, b.name),
  );
  const classById = new Map(sortedClasses.map((c) => [c.id, c]));
  const classNameById = new Map(sortedClasses.map((c) => [c.id, c.name]));
  const classOrderSql = buildClassOrderSql(sortedClasses, rosterClassId);

  const totalClasses = classStudentRows.filter(
    (r) => Number(r.count ?? 0) > 0,
  ).length;
  const totalRecap = classStudentRows.reduce(
    (acc, r) => acc + Number(r.count ?? 0),
    0,
  );
  const totalDaily = Number(dailyCountRow?.count ?? 0);

  if (tab === 'classes') {
    const [statusRows, activeDateRows] = await Promise.all([
      database
        .select({
          classId: rosterClassId,
          status: attendanceRecords.status,
          count: sql<number>`count(*)`,
        })
        .from(attendanceRecords)
        .innerJoin(users, eq(attendanceRecords.userId, users.id))
        .where(
          and(
            studentScope.where,
            recordRange,
          ),
        )
        .groupBy(rosterClassId, attendanceRecords.status),
      schoolDates.length > 0
        ? database
            .select({
              classId: rosterClassId,
              count: sql<number>`count(*)`,
            })
            .from(attendanceRecords)
            .innerJoin(users, eq(attendanceRecords.userId, users.id))
            .where(
              and(
                studentScope.where,
                inArray(attendanceRecords.date, schoolDates),
                recordRange,
              ),
            )
            .groupBy(rosterClassId)
        : Promise.resolve([]),
    ]);

    const countsByClassKey = new Map<
      string,
      {
        classId: number | null;
        studentCount: number;
        hadir: number;
        terlambat: number;
        tugasLuar: number;
        sakit: number;
        izin: number;
        explicitAlpha: number;
        recordedSchoolDates: number;
      }
    >();

    const keyFor = (cid: number | null) => (cid === null ? 'NONE' : String(cid));
    for (const row of classStudentRows) {
      const cnt = Number(row.count ?? 0);
      if (cnt <= 0) continue;
      countsByClassKey.set(keyFor(row.classId), {
        classId: row.classId,
        studentCount: cnt,
        hadir: 0,
        terlambat: 0,
        tugasLuar: 0,
        sakit: 0,
        izin: 0,
        explicitAlpha: 0,
        recordedSchoolDates: 0,
      });
    }

    for (const row of statusRows) {
      const bucket = countsByClassKey.get(keyFor(row.classId));
      if (!bucket) continue;
      const cnt = Number(row.count ?? 0);
      if (row.status === 'HADIR') bucket.hadir += cnt;
      else if (row.status === 'TERLAMBAT') bucket.terlambat += cnt;
      else if (row.status === 'TUGAS_LUAR') bucket.tugasLuar += cnt;
      else if (row.status === 'SAKIT') bucket.sakit += cnt;
      else if (row.status === 'IZIN') bucket.izin += cnt;
      else if (row.status === 'ALPHA') bucket.explicitAlpha += cnt;
    }

    for (const row of activeDateRows) {
      const bucket = countsByClassKey.get(keyFor(row.classId));
      if (bucket) {
        bucket.recordedSchoolDates = Number(row.count ?? 0);
      }
    }

    const classSummaries: ClassSummaryExportRow[] = [];
    const buildSummaryRow = (
      bucket: NonNullable<ReturnType<typeof countsByClassKey.get>>,
      className: string,
      gradeLevel: string,
    ): ClassSummaryExportRow => {
      const expectedSlots = bucket.studentCount * schoolDates.length;
      const missingActiveDays = Math.max(
        0,
        expectedSlots - bucket.recordedSchoolDates,
      );
      const alpha = bucket.explicitAlpha + missingActiveDays;
      const totalStudentDays = Math.max(
        expectedSlots,
        bucket.hadir +
          bucket.terlambat +
          bucket.tugasLuar +
          bucket.sakit +
          bucket.izin +
          alpha,
      );
      const presentCount = bucket.hadir + bucket.terlambat + bucket.tugasLuar;
      const attendanceRatePercent =
        totalStudentDays > 0
          ? Math.round((presentCount / totalStudentDays) * 100)
          : 0;

      return {
        classId: bucket.classId,
        className,
        gradeLevel,
        studentCount: bucket.studentCount,
        hadir: bucket.hadir,
        terlambat: bucket.terlambat,
        tugasLuar: bucket.tugasLuar,
        sakit: bucket.sakit,
        izin: bucket.izin,
        alpha,
        totalStudentDays,
        attendanceRatePercent,
      };
    };

    for (const cls of sortedClasses) {
      const bucket = countsByClassKey.get(String(cls.id));
      if (!bucket) continue;
      classSummaries.push(buildSummaryRow(bucket, cls.name, cls.gradeLevel));
    }

    const unassigned = countsByClassKey.get('NONE');
    if (unassigned) {
      classSummaries.push(buildSummaryRow(unassigned, '-', '-'));
    }

    return {
      tab: 'classes' as const,
      classSummaries,
      recapRows: [] as RecapExportRow[],
      dailyRecords: [],
      totalClasses: classSummaries.length,
      totalRecap,
      totalDaily,
      total: classSummaries.length,
      page: 1,
      limit: classSummaries.length || limit,
      totalPages: 1,
      schoolDatesCount: schoolDates.length,
    };
  }

  if (tab === 'recap') {
    const totalPages = Math.max(1, Math.ceil(totalRecap / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    const pagedStudents = await database
      .select({
        id: users.id,
        identifier: users.identifier,
        name: users.name,
        classId: rosterClassId,
      })
      .from(users)
      .where(studentScope.where)
      .orderBy(classOrderSql, asc(users.name))
      .limit(limit)
      .offset(offset);

    const pagedIds = pagedStudents.map((s) => s.id);
    const records =
      pagedIds.length > 0
        ? await database
            .select({
              userId: attendanceRecords.userId,
              date: attendanceRecords.date,
              status: attendanceRecords.status,
            })
            .from(attendanceRecords)
            .where(
              and(
                inArray(attendanceRecords.userId, pagedIds),
                recordRange,
              ),
            )
        : [];

    const recordsByUser = new Map<
      number,
      Array<{ date: string; status: AttendanceStatus }>
    >();
    for (const rec of records) {
      const arr = recordsByUser.get(rec.userId) ?? [];
      arr.push(rec);
      recordsByUser.set(rec.userId, arr);
    }

    const recapRows = pagedStudents.map((student) =>
      computeRecapRowForStudent(
        student,
        recordsByUser.get(student.id) ?? [],
        schoolDates,
        classNameById,
      ),
    );

    return {
      tab: 'recap' as const,
      classSummaries: [] as ClassSummaryExportRow[],
      recapRows,
      dailyRecords: [],
      totalClasses,
      totalRecap,
      totalDaily,
      total: totalRecap,
      page: safePage,
      limit,
      totalPages,
      schoolDatesCount: schoolDates.length,
    };
  }

  const totalPages = Math.max(1, Math.ceil(totalDaily / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;

  const pagedDailyRows = await database
    .select({
      record: attendanceRecords,
      studentIdentifier: users.identifier,
      studentName: users.name,
      studentClassId: rosterClassId,
    })
    .from(attendanceRecords)
    .innerJoin(users, eq(attendanceRecords.userId, users.id))
    .where(dailyWhere)
    .orderBy(desc(attendanceRecords.date), desc(attendanceRecords.id))
    .limit(limit)
    .offset(offset);

  const formatClock = (iso: string | null) => {
    if (!iso) return '-';
    return getSchoolDateTime(new Date(iso), settings.timezone).timeHHMM;
  };

  const dailyRecords = pagedDailyRows.map(
    ({ record: r, studentIdentifier, studentName, studentClassId }) => {
      const confidence =
        r.checkInFaceDistance !== null && r.checkInFaceDistance !== undefined
          ? Math.round(
              Math.max(
                0,
                Math.min(100, (1 - r.checkInFaceDistance / 1.1) * 100),
              ),
            )
          : null;

      return {
        id: r.id,
        userId: r.userId,
        date: r.date,
        identifier: studentIdentifier || '-',
        name: studentName || '-',
        classId: r.classId ?? studentClassId ?? null,
        className: r.classNameSnapshot ?? (studentClassId ? classById.get(studentClassId)?.name || '-' : '-'),
        status: r.status,
        checkInAt: r.checkInAt,
        checkOutAt: r.checkOutAt,
        checkInTime: formatClock(r.checkInAt),
        checkOutTime: formatClock(r.checkOutAt),
        lateMinutes: r.lateMinutes,
        distanceMeters:
          r.checkInDistanceM !== null && r.checkInDistanceM !== undefined
            ? Math.round(r.checkInDistanceM)
            : null,
        faceConfidencePercent: confidence,
        checkInPhotoPath: r.checkInPhotoPath,
        checkOutPhotoPath: r.checkOutPhotoPath,
        checkInLat: r.checkInLat,
        checkInLng: r.checkInLng,
        checkOutLat: r.checkOutLat,
        checkOutLng: r.checkOutLng,
        checkOutDistanceM: r.checkOutDistanceM,
        checkInAccuracyM:
          r.checkInAccuracyM !== null && r.checkInAccuracyM !== undefined
            ? Math.round(r.checkInAccuracyM)
            : null,
        checkOutAccuracyM:
          r.checkOutAccuracyM !== null && r.checkOutAccuracyM !== undefined
            ? Math.round(r.checkOutAccuracyM)
            : null,
        spoofFlagged: r.spoofFlagged,
        ...combineRecordSpoofInfo(r),
        spoofReviewStatus: r.spoofReviewStatus,
        spoofReviewNote: r.spoofReviewNote,
        recordedBy: r.recordedBy,
        notes: r.notes || '',
      };
    },
  );

  return {
    tab: 'daily' as const,
    classSummaries: [] as ClassSummaryExportRow[],
    recapRows: [] as RecapExportRow[],
    dailyRecords,
    totalClasses,
    totalRecap,
    totalDaily,
    total: totalDaily,
    page: safePage,
    limit,
    totalPages,
    schoolDatesCount: schoolDates.length,
  };
}

export async function getAttendanceRecap(
  database: AppDatabase,
  input: {
    academicYearId?: number;
    semester?: number;
    startDate: string;
    endDate: string;
    classId?: number;
    allowedClassIds?: number[];
    statusFilter?: AttendanceStatus;
    search?: string;
  },
) {
  const settings = await getOrCreateSchoolSettings(database);
  const { range, schoolDates } = prepareRecapRange(database, input, settings);

  const studentScope = buildRecapStudentWhere(input);
  const { rosterClassId } = studentScope;
  const recordRange = recapRecordRange(range);
  if (studentScope.empty || !studentScope.where) {
    return {
      recapRows: [],
      dailyRecords: [],
      dailyExportRows: [],
      schoolDatesCount: schoolDates.length,
    };
  }

  const rawClasses = await getRecapClassMetadata(database, input.academicYearId);
  const sortedClasses = [...rawClasses].sort((a, b) =>
    naturalSortClassNames(a.name, b.name),
  );
  const classNameById = new Map(sortedClasses.map((c) => [c.id, c.name]));
  const classOrderSql = buildClassOrderSql(sortedClasses, rosterClassId);

  const [filteredStudents, joinedRecords] = await Promise.all([
    database
      .select({
        id: users.id,
        identifier: users.identifier,
        name: users.name,
        classId: rosterClassId,
      })
      .from(users)
      .where(studentScope.where)
      .orderBy(classOrderSql, asc(users.name)),
    database
      .select({ record: attendanceRecords })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(
        and(
          studentScope.where,
          recordRange,
        ),
      )
      .orderBy(desc(attendanceRecords.date), desc(attendanceRecords.id)),
  ]);
  const studentMap = new Map(filteredStudents.map((s) => [s.id, s]));
  const records = joinedRecords.map((row) => row.record);

  const recordsByUser = new Map<number, typeof records>();
  for (const rec of records) {
    const arr = recordsByUser.get(rec.userId) ?? [];
    arr.push(rec);
    recordsByUser.set(rec.userId, arr);
  }

  const recapRows: RecapExportRow[] = filteredStudents.map((student) =>
    computeRecapRowForStudent(
      student,
      recordsByUser.get(student.id) ?? [],
      schoolDates,
      classNameById,
    ),
  );

  const formatClock = (iso: string | null) => {
    if (!iso) return '-';
    return getSchoolDateTime(new Date(iso), settings.timezone).timeHHMM;
  };

  const dailyRecords = records
    .filter((r) => !input.statusFilter || r.status === input.statusFilter)
    .map((r) => {
      const student = studentMap.get(r.userId);
      const confidence =
        r.checkInFaceDistance !== null && r.checkInFaceDistance !== undefined
          ? Math.round(
              Math.max(0, Math.min(100, (1 - r.checkInFaceDistance / 1.1) * 100)),
            )
          : null;

      return {
        id: r.id,
        userId: r.userId,
        date: r.date,
        identifier: student?.identifier || '-',
        name: student?.name || '-',
        classId: r.classId ?? student?.classId ?? null,
        className: r.classNameSnapshot ?? (student?.classId ? classNameById.get(student.classId) || '-' : '-'),
        status: r.status,
        checkInAt: r.checkInAt,
        checkOutAt: r.checkOutAt,
        checkInTime: formatClock(r.checkInAt),
        checkOutTime: formatClock(r.checkOutAt),
        lateMinutes: r.lateMinutes,
        distanceMeters:
          r.checkInDistanceM !== null && r.checkInDistanceM !== undefined
            ? Math.round(r.checkInDistanceM)
            : null,
        faceConfidencePercent: confidence,
        checkInPhotoPath: r.checkInPhotoPath,
        checkOutPhotoPath: r.checkOutPhotoPath,
        checkInLat: r.checkInLat,
        checkInLng: r.checkInLng,
        checkOutLat: r.checkOutLat,
        checkOutLng: r.checkOutLng,
        checkOutDistanceM: r.checkOutDistanceM,
        checkInAccuracyM:
          r.checkInAccuracyM !== null && r.checkInAccuracyM !== undefined
            ? Math.round(r.checkInAccuracyM)
            : null,
        checkOutAccuracyM:
          r.checkOutAccuracyM !== null && r.checkOutAccuracyM !== undefined
            ? Math.round(r.checkOutAccuracyM)
            : null,
        spoofFlagged: r.spoofFlagged,
        ...combineRecordSpoofInfo(r),
        spoofReviewStatus: r.spoofReviewStatus,
        spoofReviewNote: r.spoofReviewNote,
        recordedBy: r.recordedBy,
        notes: r.notes || '',
      };
    });

  const dailyExportRows: DailyExportRow[] = dailyRecords.map((d) => ({
    date: d.date,
    identifier: d.identifier,
    name: d.name,
    className: d.className,
    status: d.status,
    checkInTime: d.checkInTime,
    checkOutTime: d.checkOutTime,
    lateMinutes: d.lateMinutes,
    distanceMeters: d.distanceMeters,
    faceConfidencePercent: d.faceConfidencePercent,
    recordedBy: d.recordedBy,
    notes: d.notes,
  }));

  return {
    recapRows,
    dailyRecords,
    dailyExportRows,
    schoolDatesCount: schoolDates.length,
  };
}

export async function reviewSpoofAlert(
  database: AppDatabase,
  input: {
    recordId: number;
    reviewerId: number;
    reviewerName: string;
    reviewerRole: UserRole;
    decision: 'CONFIRMED_VALID' | 'CONFIRMED_SPOOF';
    markAsAlpha?: boolean;
    reviewNote?: string;
  },
) {
  const existing = await database
    .select()
    .from(attendanceRecords)
    .where(eq(attendanceRecords.id, input.recordId))
    .get();

  if (!existing) {
    throw new ServiceError('Catatan absensi tidak ditemukan.', 404);
  }

  if (input.reviewerRole === 'GURU') {
    const student = await database
      .select({ classId: users.classId })
      .from(users)
      .where(eq(users.id, existing.userId))
      .get();
    const targetClassId = existing.classId ?? student?.classId ?? null;
    if (!targetClassId) {
      throw new ServiceError('Siswa tidak memiliki kelas terdaftar.', 403);
    }
    const cls = await database
      .select({ homeroomTeacherId: classes.homeroomTeacherId })
      .from(classes)
      .where(eq(classes.id, targetClassId))
      .get();
    if (!cls || cls.homeroomTeacherId !== input.reviewerId) {
      throw new ServiceError(
        'Anda hanya dapat meninjau indikasi spoofing siswa di kelas binaan Anda.',
        403,
      );
    }
  }

  const nowIso = new Date().toISOString();
  const trimmedNote = input.reviewNote?.trim() || null;

  return database.transaction(
    (tx) => {
      const updated = tx
        .update(attendanceRecords)
        .set({
          spoofReviewStatus: input.decision,
          spoofReviewedById: input.reviewerId,
          spoofReviewedAt: nowIso,
          spoofReviewNote: trimmedNote,
          ...(input.decision === 'CONFIRMED_SPOOF' && input.markAsAlpha
            ? {
                status: 'ALPHA' as AttendanceStatus,
                lateMinutes: 0,
                recordedBy: 'MANUAL' as const,
                notes:
                  trimmedNote ||
                  `Terindikasi GPS spoofing — dikonfirmasi oleh ${input.reviewerName}`,
              }
            : {}),
          updatedAt: nowIso,
        })
        .where(eq(attendanceRecords.id, input.recordId))
        .returning()
        .get();

      if (!updated) {
        throw new ServiceError('Catatan absensi tidak ditemukan.', 404);
      }
      return updated;
    },
    { behavior: 'immediate' },
  );
}
