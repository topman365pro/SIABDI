import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';
import { getSchoolDateTime } from '@siabdi/core';
import { hashPassword } from '@siabdi/core/password';
import { db, getSqlite, initSchemaSql } from '../src/index';
import { getActiveAcademicYear, getAttendanceSnapshot, syncStudentEnrollment } from '../src/calendar-service';
import {
  attendanceRecords,
  classes,
  leaveRequests,
  schoolSettings,
  users,
} from '../src/schema';

function getRecentActiveDates(count: number, timezone: string): string[] {
  const dates: string[] = [];
  const cursor = new Date();
  // Start from yesterday so today remains clean for live demo testing
  cursor.setDate(cursor.getDate() - 1);

  while (dates.length < count) {
    const info = getSchoolDateTime(cursor, timezone);
    if ([1, 2, 3, 4, 5].includes(info.dayOfWeek)) {
      dates.push(info.dateKey);
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return dates.reverse();
}

export async function runSeed() {
  initSchemaSql(getSqlite());
  const now = new Date().toISOString();

  // 1. Default school settings (SMA Negeri 1 Surakarta)
  const existingSettings = await db
    .select()
    .from(schoolSettings)
    .where(eq(schoolSettings.id, 1))
    .get();

  if (!existingSettings) {
    await db.insert(schoolSettings).values({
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
      faceMatchThreshold: 0.5,
      allowSelfReEnroll: true,
      updatedAt: now,
    });
  }

  // 2. Classes
  const academicYear = getActiveAcademicYear()?.name ?? '2026/2027';
  const classSpecs = [
    { name: 'X.1', gradeLevel: 'X', academicYear },
    { name: 'XI.1', gradeLevel: 'XI', academicYear },
    { name: 'XII.1', gradeLevel: 'XII', academicYear },
  ];

  const classMap = new Map<string, number>();
  for (const spec of classSpecs) {
    let row = await db
      .select()
      .from(classes)
      .where(eq(classes.name, spec.name))
      .get();
    if (!row) {
      const [inserted] = await db
        .insert(classes)
        .values({ ...spec, createdAt: now })
        .returning();
      row = inserted;
    }
    classMap.set(spec.name, row.id);
  }

  // 3. Users (Admin, Guru, Siswa)
  const adminHash = await hashPassword('admin123');
  const guruHash = await hashPassword('guru123');
  const siswaHash = await hashPassword('siswa123');

  async function ensureUser(input: {
    name: string;
    email: string;
    identifier: string;
    passwordHash: string;
    role: 'ADMIN' | 'GURU' | 'SISWA';
    classId: number | null;
  }) {
    const existing = await db
      .select()
      .from(users)
      .where(eq(users.email, input.email))
      .get();
    if (existing) return existing;
    const [created] = await db
      .insert(users)
      .values({
        ...input,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    syncStudentEnrollment(db, created.id);
    return created;
  }

  await ensureUser({
    name: 'Administrator SMANSA',
    email: 'admin@smansaska.sch.id',
    identifier: 'ADM001',
    passwordHash: adminHash,
    role: 'ADMIN',
    classId: null,
  });

  const guruBudi = await ensureUser({
    name: 'Budi Santoso, S.Pd.',
    email: 'budi.guru@smansaska.sch.id',
    identifier: '19840512001',
    passwordHash: guruHash,
    role: 'GURU',
    classId: classMap.get('X.1') ?? null,
  });

  const guruSiti = await ensureUser({
    name: 'Siti Rahayu, M.Pd.',
    email: 'siti.guru@smansaska.sch.id',
    identifier: '19870920002',
    passwordHash: guruHash,
    role: 'GURU',
    classId: classMap.get('XI.1') ?? null,
  });

  // Assign homeroom teachers if unset
  await db
    .update(classes)
    .set({ homeroomTeacherId: guruBudi.id })
    .where(eq(classes.name, 'X.1'));
  await db
    .update(classes)
    .set({ homeroomTeacherId: guruSiti.id })
    .where(eq(classes.name, 'XI.1'));

  const studentSpecs = [
    {
      name: 'Alya Putri Pratama',
      email: 'siswa1@smansaska.sch.id',
      identifier: '2026001',
      className: 'X.1',
    },
    {
      name: 'Bagas Aditya Nugroho',
      email: 'siswa2@smansaska.sch.id',
      identifier: '2026002',
      className: 'X.1',
    },
    {
      name: 'Citra Dewi Kusuma',
      email: 'siswa3@smansaska.sch.id',
      identifier: '2026003',
      className: 'X.1',
    },
    {
      name: 'Dimas Prakoso',
      email: 'siswa4@smansaska.sch.id',
      identifier: '2026004',
      className: 'XI.1',
    },
    {
      name: 'Eka Fitriani',
      email: 'siswa5@smansaska.sch.id',
      identifier: '2026005',
      className: 'XI.1',
    },
    {
      name: 'Fajar Ramadhan',
      email: 'siswa6@smansaska.sch.id',
      identifier: '2026006',
      className: 'XII.1',
    },
  ];

  const students = [];
  for (const s of studentSpecs) {
    const user = await ensureUser({
      name: s.name,
      email: s.email,
      identifier: s.identifier,
      passwordHash: siswaHash,
      role: 'SISWA',
      classId: classMap.get(s.className) ?? null,
    });
    students.push(user);
  }

  // 4. Seed historical attendance records only if none exist yet
  const existingAttendance = await db.select().from(attendanceRecords).limit(1);
  if (existingAttendance.length === 0) {
    const dates = getRecentActiveDates(7, 'Asia/Jakarta');

    for (let dIdx = 0; dIdx < dates.length; dIdx++) {
      const dateStr = dates[dIdx];
      for (let sIdx = 0; sIdx < students.length; sIdx++) {
        const student = students[sIdx];
        const selector = (dIdx + sIdx) % 9;

        if (selector === 7) {
          // Leave / Sakit sample
          await db.insert(attendanceRecords).values({
            userId: student.id,
            ...getAttendanceSnapshot(db, student.id, dateStr),
            date: dateStr,
            status: 'SAKIT',
            notes: 'Demam ringan, istirahat di rumah',
            recordedBy: 'LEAVE_APPROVAL',
            createdAt: now,
            updatedAt: now,
          });
        } else if (selector === 4 || selector === 8) {
          // Late sample
          const lateMins = 8 + ((sIdx * 5 + dIdx * 3) % 18);
          const checkInMinute = 15 + lateMins;
          const hh = String(7 + Math.floor(checkInMinute / 60)).padStart(2, '0');
          const mm = String(checkInMinute % 60).padStart(2, '0');
          await db.insert(attendanceRecords).values({
            userId: student.id,
            ...getAttendanceSnapshot(db, student.id, dateStr),
            date: dateStr,
            status: 'TERLAMBAT',
            checkInAt: `${dateStr}T${hh}:${mm}:00+07:00`,
            checkInLat: -7.5547,
            checkInLng: 110.8242,
            checkInDistanceM: 22 + sIdx * 7,
            checkInAccuracyM: 18,
            checkInFaceDistance: 0.31 + sIdx * 0.015,
            checkInLivenessPassed: true,
            lateMinutes: lateMins,
            checkOutAt: `${dateStr}T14:10:00+07:00`,
            checkOutLat: -7.5545,
            checkOutLng: 110.824,
            checkOutDistanceM: 19 + sIdx * 5,
            checkOutAccuracyM: 16,
            checkOutFaceDistance: 0.33,
            checkOutLivenessPassed: true,
            recordedBy: 'SELF',
            createdAt: now,
            updatedAt: now,
          });
        } else if (selector !== 6) {
          // On time sample
          const minOffset = (sIdx * 6 + dIdx * 4) % 35;
          const mm = String(35 + (minOffset % 25)).padStart(2, '0');
          await db.insert(attendanceRecords).values({
            userId: student.id,
            ...getAttendanceSnapshot(db, student.id, dateStr),
            date: dateStr,
            status: 'HADIR',
            checkInAt: `${dateStr}T06:${mm}:12+07:00`,
            checkInLat: -7.5546,
            checkInLng: 110.8241,
            checkInDistanceM: 14 + sIdx * 6,
            checkInAccuracyM: 15,
            checkInFaceDistance: 0.27 + sIdx * 0.015,
            checkInLivenessPassed: true,
            lateMinutes: 0,
            checkOutAt: `${dateStr}T14:08:00+07:00`,
            checkOutLat: -7.5546,
            checkOutLng: 110.8242,
            checkOutDistanceM: 18 + sIdx * 4,
            checkOutAccuracyM: 15,
            checkOutFaceDistance: 0.29,
            checkOutLivenessPassed: true,
            recordedBy: 'SELF',
            createdAt: now,
            updatedAt: now,
          });
        }
      }
    }

    // 5. Leave request samples (1 APPROVED, 1 PENDING)
    const todayInfo = getSchoolDateTime(new Date(), 'Asia/Jakarta');
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowInfo = getSchoolDateTime(tomorrow, 'Asia/Jakarta');

    const [approvedLeave] = await db
      .insert(leaveRequests)
      .values({
        userId: students[2].id, // Citra (X.1)
        type: 'IZIN',
        startDate: dates[dates.length - 1],
        endDate: dates[dates.length - 1],
        reason: 'Mengikuti lomba olimpiade sains tingkat kota',
        status: 'APPROVED',
        reviewedById: guruBudi.id,
        reviewedAt: now,
        reviewNote: 'Disetujui, selamat bertanding!',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await db
      .insert(attendanceRecords)
      .values({
        userId: students[2].id,
        date: dates[dates.length - 1],
        status: 'IZIN',
        leaveRequestId: approvedLeave.id,
        notes: 'Mengikuti lomba olimpiade sains tingkat kota',
        recordedBy: 'LEAVE_APPROVAL',
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [attendanceRecords.userId, attendanceRecords.date],
        set: {
          status: 'IZIN',
          leaveRequestId: approvedLeave.id,
          notes: 'Mengikuti lomba olimpiade sains tingkat kota',
          recordedBy: 'LEAVE_APPROVAL',
          updatedAt: now,
        },
      });

    await db.insert(leaveRequests).values({
      userId: students[1].id, // Bagas (X.1)
      type: 'SAKIT',
      startDate: todayInfo.dateKey,
      endDate: tomorrowInfo.dateKey,
      reason: 'Batuk dan demam sejak semalam, perlu istirahat',
      status: 'PENDING',
      createdAt: now,
      updatedAt: now,
    });
  }

  console.log('[seed] Seed data SMA Negeri 1 Surakarta siap digunakan.');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  runSeed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[seed] Gagal menjalankan seed:', err);
      process.exit(1);
    });
}
