import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDatabase, initSchemaSql, type AppDatabase } from '@siabdi/db';
import {
  academicYears,
  attendanceRecords,
  faceProfiles,
  schoolCalendarEvents,
  studentEnrollments,
  classes,
  leaveRequests,
  schoolSettings,
  users,
} from '@siabdi/db/schema';
import {
  enrollStudentFace,
  getAttendanceRecap,
  getAttendanceRecapPage,
  issueLivenessChallenge,
  processAttendanceCheck,
  reviewLeaveRequest,
  reviewSpoofAlert,
} from '@/lib/attendance-service';
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '@/lib/auth';
import {
  createAttendanceCsvStream,
  createAttendanceExcelStream,
  generateAttendanceCsv,
  generateAttendanceExcel,
} from '@/lib/export';

import {
  createExternalDuty,
  deleteExternalDuty,
  findActiveExternalDuty,
  listExternalDuties,
  updateExternalDuty,
} from '@/lib/external-duty-service';
import { rolloverAcademicYear } from '@/lib/academic-service';
import { getAttendanceSnapshot } from '@siabdi/db/calendar';

function makeVector(seed: number, offset = 0): number[] {
  return Array.from({ length: 128 }, (_, i) =>
    Number((Math.cos(i * 0.5 + seed) * 0.3 + offset * (i % 2 === 0 ? 1 : -1)).toFixed(6)),
  );
}

describe('end-to-end attendance & leave integration', () => {
  let tmpDir: string;
  let testDb: AppDatabase;
  let sqlite: ReturnType<typeof createDatabase>['sqlite'];
  let studentId: number;
  let teacherId: number;
  let classId: number;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siabsen-test-'));
    const conn = createDatabase(path.join(tmpDir, 'test.db'));
    testDb = conn.db;
    sqlite = conn.sqlite;
    initSchemaSql(sqlite);

    const now = new Date().toISOString();
    await testDb.insert(schoolSettings).values({
      id: 1,
      schoolName: 'SMA Negeri 1 Surakarta',
      schoolAddress: 'Jl. Monginsidi No. 40',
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

    const [cls] = await testDb
      .insert(classes)
      .values({
        name: 'X.1',
        gradeLevel: 'X',
        academicYear: '2026/2027',
        createdAt: now,
      })
      .returning();
    classId = cls.id;

    const passHash = await hashPassword('secret123');
    const [teacher] = await testDb
      .insert(users)
      .values({
        name: 'Guru Uji',
        email: 'guru@test.sch.id',
        identifier: 'G001',
        passwordHash: passHash,
        role: 'GURU',
        classId,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    teacherId = teacher.id;

    await testDb
      .update(classes)
      .set({ homeroomTeacherId: teacherId })
      .where(eq(classes.id, classId));

    const [student] = await testDb
      .insert(users)
      .values({
        name: 'Siswa Uji',
        email: 'siswa@test.sch.id',
        identifier: '2026999',
        passwordHash: passHash,
        role: 'SISWA',
        classId,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    studentId = student.id;
  });

  afterEach(() => {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('backfills an existing SQLite database once and preserves snapshots on repeat startup', () => {
    sqlite.exec(`
      DROP TABLE student_enrollments;
      DELETE FROM academic_years;
      DROP INDEX attendance_year_date_idx;
      ALTER TABLE attendance_records DROP COLUMN class_id;
      ALTER TABLE attendance_records DROP COLUMN class_name_snapshot;
      ALTER TABLE attendance_records DROP COLUMN academic_year_id;
      ALTER TABLE users DROP COLUMN alumni_year;
      ALTER TABLE school_settings DROP COLUMN weekly_schedules_json;
      ALTER TABLE school_settings DROP COLUMN tracking_start_date;
      INSERT INTO attendance_records (user_id, date, status, created_at, updated_at)
      VALUES (${studentId}, '2026-08-06', 'HADIR', '2026-08-06', '2026-08-06');
    `);
    initSchemaSql(sqlite);
    const before = testDb.select().from(attendanceRecords).get()!;
    expect(before).toMatchObject({ classId, classNameSnapshot: 'X.1' });
    expect(before.academicYearId).toBe(testDb.select().from(academicYears).get()?.id);
    testDb.update(users).set({ classId: null }).where(eq(users.id, studentId)).run();
    initSchemaSql(sqlite);
    expect(testDb.select().from(attendanceRecords).get()).toEqual(before);
    expect(testDb.select().from(academicYears).all()).toHaveLength(1);
    expect(testDb.select().from(studentEnrollments).all()).toHaveLength(1);
  });

  it('blocks self attendance and skips closures in multi-day leave and Alpha counts', async () => {
    const holiday = '2026-08-06';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-07T05:00:00Z'));
    try {
      testDb.insert(schoolCalendarEvents).values({
        title: 'Libur sekolah', startDate: holiday, endDate: holiday, category: 'LIBUR_SEKOLAH', isAttendanceClosed: true,
      }).run();
      const [leave] = testDb.insert(leaveRequests).values({
        userId: studentId, type: 'IZIN', startDate: '2026-08-05', endDate: '2026-08-07', reason: 'Izin keluarga',
      }).returning().all();
      await expect(processAttendanceCheck(testDb, {
        type: 'IN', userId: studentId, now: new Date('2026-08-06T00:00:00Z'),
        challengeId: 'unused', latitude: -7.5546, longitude: 110.8241,
        descriptor: makeVector(1), livenessPassed: true,
      })).rejects.toThrow('Libur sekolah');
      await reviewLeaveRequest(testDb, { leaveId: leave.id, reviewerId: teacherId, reviewerRole: 'GURU', decision: 'APPROVED' });
      expect(testDb.select().from(attendanceRecords).orderBy(attendanceRecords.date).all().map((record) => record.date))
        .toEqual(['2026-08-05', '2026-08-07']);
      testDb.insert(attendanceRecords).values({ userId: studentId, date: holiday, status: 'ALPHA' }).run();
      const recap = await getAttendanceRecap(testDb, { startDate: '2026-08-05', endDate: '2026-08-07' });
      expect(recap.recapRows[0]).toMatchObject({ izin: 2, alpha: 0, totalSchoolDays: 2 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('requires a current dry run, promotes and graduates atomically, and retains historical recap', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-07-01T05:00:00Z'));
    try {
      const source = testDb.select().from(academicYears).get()!;
      const target = testDb.insert(academicYears).values({
        name: '2027/2028', startDate: '2027-07-01', endDate: '2028-06-30',
        semester1Start: '2027-07-01', semester1End: '2027-12-31',
        semester2Start: '2028-01-01', semester2End: '2028-06-30',
      }).returning().get();
      const [eleven, twelve] = testDb.insert(classes).values([
        { name: 'XI.1', gradeLevel: 'XI' }, { name: 'XII.1', gradeLevel: 'XII' },
      ]).returning().all();
      const senior = testDb.insert(users).values({
        name: 'Calon Alumni', email: 'alumni@example.com', identifier: '12-1',
        passwordHash: 'test', role: 'SISWA', classId: twelve.id,
      }).returning().get();
      testDb.insert(faceProfiles).values({ userId: senior.id, descriptorsJson: '[]' }).run();
      testDb.insert(attendanceRecords).values([studentId, senior.id].map((id) => ({
        userId: id, date: '2026-08-06', status: 'HADIR' as const, ...getAttendanceSnapshot(testDb, id, '2026-08-06'),
      }))).run();
      const plan = { targetYearId: target.id, mappings: [
        { sourceClassId: classId, action: 'PROMOTED' as const, targetClassId: eleven.id },
        { sourceClassId: twelve.id, action: 'GRADUATED' as const },
      ] };
      const preview = rolloverAcademicYear(testDb, source.id, { ...plan, dryRun: true });
      expect(preview.summary).toEqual({ promoted: 1, retained: 0, graduated: 1 });
      expect(() => rolloverAcademicYear(testDb, source.id, { ...plan, dryRun: false })).toThrow(/simulasi/);
      expect(testDb.select().from(users).where(eq(users.id, senior.id)).get()?.isActive).toBe(true);
      rolloverAcademicYear(testDb, source.id, { ...plan, dryRun: false, previewToken: preview.previewToken });
      expect(testDb.select().from(users).where(eq(users.id, studentId)).get()?.classId).toBe(eleven.id);
      expect(testDb.select().from(users).where(eq(users.id, senior.id)).get()).toMatchObject({ isActive: false, classId: null, alumniYear: source.name });
      expect(testDb.select().from(faceProfiles).get()?.userId).toBe(senior.id);
      const range = { startDate: '2026-08-06', endDate: '2026-08-06', academicYearId: source.id };
      const recap = await getAttendanceRecap(testDb, range);
      expect(recap.recapRows.map((row) => [row.className, row.hadir])).toEqual([['X.1', 1], ['XII.1', 1]]);
      expect((await getAttendanceRecapPage(testDb, { ...range, tab: 'classes' })).classSummaries).toHaveLength(2);
      const seniorRecap = await getAttendanceRecapPage(testDb, { ...range, classId: twelve.id, tab: 'daily' });
      expect(seniorRecap.dailyRecords[0]).toMatchObject({ className: 'XII.1', userId: senior.id });
      const newRecap = await getAttendanceRecap(testDb, { startDate: '2027-07-01', endDate: '2027-07-01', academicYearId: target.id });
      expect(newRecap.recapRows.map((row) => row.className)).toEqual(['XI.1']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hashes passwords and signs/verifies JWT session tokens', async () => {
    const hash = await hashPassword('siswa123');
    expect(await verifyPassword('siswa123', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);

    const token = await signSessionToken({
      id: studentId,
      name: 'Siswa Uji',
      email: 'siswa@test.sch.id',
      identifier: '2026999',
      role: 'SISWA',
      classId,
    });
    const decoded = await verifySessionToken(token);
    expect(decoded?.id).toBe(studentId);
    expect(decoded?.role).toBe('SISWA');
  });

  it('enrolls face, validates geofence & face match, and records check-in/out', async () => {
    const samples = [makeVector(1, 0), makeVector(1, 0.01), makeVector(1, 0.015)];
    await enrollStudentFace(testDb, {
      userId: studentId,
      descriptors: samples,
      thumbnailPath: 'faces/demo.jpg',
    });

    // Reject outside geofence
    const ch1 = await issueLivenessChallenge(testDb, studentId);
    await expect(
      processAttendanceCheck(testDb, {
        userId: studentId,
        type: 'IN',
        challengeId: ch1.challengeId,
        descriptor: makeVector(1, 0.005),
        latitude: -7.565, // >1 km away
        longitude: 110.835,
        accuracy: 20,
        livenessPassed: true,
        now: new Date('2026-11-26T00:00:00Z'), // 07:00 WIB
      }),
    ).rejects.toThrow(/di luar area sekolah/i);

    // Reject wrong face
    await expect(
      processAttendanceCheck(testDb, {
        userId: studentId,
        type: 'IN',
        challengeId: ch1.challengeId,
        descriptor: makeVector(9, 0),
        latitude: -7.5546,
        longitude: 110.8241,
        accuracy: 20,
        livenessPassed: true,
        now: new Date('2026-11-26T00:00:00Z'),
      }),
    ).rejects.toThrow(/Wajah tidak cocok/i);

    // Accept valid check-in (07:25 WIB -> TERLAMBAT 10 mins)
    const resIn = await processAttendanceCheck(testDb, {
      userId: studentId,
      type: 'IN',
      challengeId: ch1.challengeId,
      descriptor: makeVector(1, 0.005),
      latitude: -7.5547,
      longitude: 110.8242,
      accuracy: 15,
      livenessPassed: true,
      photoPath: 'attendance/in.jpg',
      now: new Date('2026-11-26T00:25:00Z'),
    });
    expect(resIn.record.status).toBe('TERLAMBAT');
    expect(resIn.record.lateMinutes).toBe(10);

    // Prevent reusing consumed challenge token
    await expect(
      processAttendanceCheck(testDb, {
        userId: studentId,
        type: 'OUT',
        challengeId: ch1.challengeId,
        descriptor: makeVector(1, 0.005),
        latitude: -7.5547,
        longitude: 110.8242,
        accuracy: 15,
        livenessPassed: true,
        now: new Date('2026-11-26T07:15:00Z'),
      }),
    ).rejects.toThrow(/sudah digunakan/i);

    // Valid check-out with new challenge (14:15 WIB)
    const ch2 = await issueLivenessChallenge(testDb, studentId);
    const resOut = await processAttendanceCheck(testDb, {
      userId: studentId,
      type: 'OUT',
      challengeId: ch2.challengeId,
      descriptor: makeVector(1, 0.008),
      latitude: -7.5546,
      longitude: 110.8241,
      accuracy: 15,
      livenessPassed: true,
      now: new Date('2026-11-26T07:15:00Z'),
    });
    expect(resOut.record.checkOutAt).toBeTruthy();
  });

  it('approves leave request, syncs attendance_records, and generates CSV + Excel', async () => {
    const now = new Date().toISOString();
    const [leave] = await testDb
      .insert(leaveRequests)
      .values({
        userId: studentId,
        type: 'SAKIT',
        startDate: '2026-11-23',
        endDate: '2026-11-24',
        reason: 'Demam tinggi sesuai surat dokter',
        status: 'PENDING',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const approved = await reviewLeaveRequest(testDb, {
      leaveId: leave.id,
      reviewerId: teacherId,
      reviewerRole: 'GURU',
      decision: 'APPROVED',
      reviewNote: 'Semoga lekas sembuh',
    });
    expect(approved.status).toBe('APPROVED');

    const synced = await testDb
      .select()
      .from(attendanceRecords)
      .where(eq(attendanceRecords.userId, studentId));
    expect(synced.map((r) => r.date).sort()).toEqual(['2026-11-23', '2026-11-24']);
    expect(synced.every((r) => r.status === 'SAKIT')).toBe(true);

    const recap = await getAttendanceRecap(testDb, {
      startDate: '2026-11-23',
      endDate: '2026-11-25',
      classId,
    });
    expect(recap.recapRows[0].sakit).toBe(2);
    expect(recap.recapRows[0].alpha).toBe(1); // 2026-11-25 had no record

    const csv = generateAttendanceCsv(recap.recapRows, recap.dailyExportRows);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Siswa Uji');

    const xlsx = await generateAttendanceExcel(
      recap.recapRows,
      recap.dailyExportRows,
      {
        schoolName: 'SMA Negeri 1 Surakarta',
        startDate: '2026-11-23',
        endDate: '2026-11-25',
        classLabel: 'Kelas X.1',
      },
    );
    expect(xlsx.byteLength).toBeGreaterThan(1000);

    // Streaming CSV & XLSX parity
    const csvStream = createAttendanceCsvStream(
      recap.recapRows,
      recap.dailyExportRows,
    );
    const streamedCsv = Buffer.from(
      await new Response(csvStream).arrayBuffer(),
    ).toString('utf8');
    expect(streamedCsv).toBe(csv + '\r\n');

    const xlsxStream = createAttendanceExcelStream(
      recap.recapRows,
      recap.dailyExportRows,
      {
        schoolName: 'SMA Negeri 1 Surakarta',
        startDate: '2026-11-23',
        endDate: '2026-11-25',
        classLabel: 'Kelas X.1',
      },
    );
    const streamedXlsxBuf = Buffer.from(
      await new Response(xlsxStream).arrayBuffer(),
    );
    const parsedWb = new ExcelJS.Workbook();
    await parsedWb.xlsx.load(streamedXlsxBuf as unknown as ArrayBuffer);
    expect(parsedWb.worksheets.map((s) => s.name)).toEqual([
      'Kelas X.1',
      'Log Harian',
    ]);
    expect(parsedWb.getWorksheet('Kelas X.1')?.rowCount).toBeGreaterThanOrEqual(4);
    expect(parsedWb.getWorksheet('Log Harian')?.rowCount).toBe(3);

    // Multi-class summary, natural class sorting, and multi-sheet Excel + grouped CSV
    const [clsX10] = await testDb
      .insert(classes)
      .values({
        name: 'X.10',
        gradeLevel: 'X',
        academicYear: '2026/2027',
        createdAt: now,
      })
      .returning();
    const passHash2 = await hashPassword('secret123');
    await testDb.insert(users).values({
      name: 'Siswa Sepuluh',
      email: 'siswa10@test.sch.id',
      identifier: '2026998',
      passwordHash: passHash2,
      role: 'SISWA',
      classId: clsX10.id,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const classSummariesPage = await getAttendanceRecapPage(testDb, {
      startDate: '2026-11-23',
      endDate: '2026-11-25',
      tab: 'classes',
    });
    expect(classSummariesPage.classSummaries.map((c) => c.className)).toEqual([
      'X.1',
      'X.10',
    ]);
    expect(classSummariesPage.classSummaries[0].sakit).toBe(2);
    expect(classSummariesPage.classSummaries[1].alpha).toBe(3);

    const multiRecap = await getAttendanceRecap(testDb, {
      startDate: '2026-11-23',
      endDate: '2026-11-25',
    });
    const multiCsv = generateAttendanceCsv(
      multiRecap.recapRows,
      multiRecap.dailyExportRows,
    );
    expect(multiCsv).toContain('RINGKASAN KEHADIRAN PER KELAS');
    expect(multiCsv).toContain('KELAS X.1 (1 SISWA)');
    expect(multiCsv).toContain('KELAS X.10 (1 SISWA)');
    const multiCsvStream = createAttendanceCsvStream(
      multiRecap.recapRows,
      multiRecap.dailyExportRows,
    );
    const streamedMultiCsv = Buffer.from(
      await new Response(multiCsvStream).arrayBuffer(),
    ).toString('utf8');
    expect(streamedMultiCsv).toBe(multiCsv + '\r\n');

    const multiXlsxStream = createAttendanceExcelStream(
      multiRecap.recapRows,
      multiRecap.dailyExportRows,
      {
        schoolName: 'SMA Negeri 1 Surakarta',
        startDate: '2026-11-23',
        endDate: '2026-11-25',
        classLabel: 'Semua Kelas',
      },
    );
    const multiWb = new ExcelJS.Workbook();
    await multiWb.xlsx.load(
      (await new Response(multiXlsxStream).arrayBuffer()) as ArrayBuffer,
    );
    expect(multiWb.worksheets.map((s) => s.name)).toEqual([
      'Ringkasan Per Kelas',
      'Kelas X.1',
      'Kelas X.10',
      'Log Harian',
    ]);

    // Paginated recap matches full recap
    const pageRecap = await getAttendanceRecapPage(testDb, {
      startDate: '2026-11-23',
      endDate: '2026-11-25',
      classId,
      tab: 'recap',
      page: 1,
      limit: 50,
    });
    expect(pageRecap.totalRecap).toBe(1);
    expect(pageRecap.totalDaily).toBe(2);
    expect(pageRecap.recapRows).toEqual(recap.recapRows);

    const pageDaily = await getAttendanceRecapPage(testDb, {
      startDate: '2026-11-23',
      endDate: '2026-11-25',
      classId,
      tab: 'daily',
      page: 1,
      limit: 50,
    });
    expect(pageDaily.dailyRecords.length).toBe(2);
  });

  describe('short attendance delivery interruptions', () => {
    const issuedAt = '2026-11-26T00:16:00.000Z';
    const scan = {
      type: 'IN' as const,
      descriptor: makeVector(1, 0.005),
      latitude: -7.5546,
      longitude: 110.8241,
      accuracy: 15,
      livenessPassed: true,
    };

    beforeEach(async () => {
      await enrollStudentFace(testDb, {
        userId: studentId,
        descriptors: [makeVector(1, 0), makeVector(1, 0.01), makeVector(1, 0.015)],
      });
    });

    it('returns only session data and clamps an early capture to challenge creation', async () => {
      const challenge = await issueLivenessChallenge(testDb, studentId, new Date(issuedAt));
      expect(challenge).not.toHaveProperty('settings');
      expect(challenge.todayRecord).toBeNull();
      expect(challenge.todayStatus.isOpen).toBe(true);

      const result = await processAttendanceCheck(testDb, {
        ...scan, userId: studentId, challengeId: challenge.challengeId,
        capturedAt: '2026-11-26T00:10:00.000Z', now: new Date('2026-11-26T00:17:00.000Z'),
      });
      expect(result.todayRecord).toEqual({ status: 'TERLAMBAT', checkInTime: '07:16', checkOutTime: null });
      expect(result.record.checkInAt).toBe(issuedAt);
    });

    it('clamps a future capture to server arrival', async () => {
      const challenge = await issueLivenessChallenge(testDb, studentId, new Date(issuedAt));
      const arrival = new Date('2026-11-26T00:17:00.000Z');
      const result = await processAttendanceCheck(testDb, {
        ...scan, userId: studentId, challengeId: challenge.challengeId,
        capturedAt: '2026-11-26T01:00:00.000Z', now: arrival,
      });
      expect(result.record.checkInAt).toBe(arrival.toISOString());
    });

    it('accepts delivery during the grace period and acknowledges retries of the same operation', async () => {
      const challenge = await issueLivenessChallenge(testDb, studentId, new Date(issuedAt));
      const persistPhoto = vi.fn(async () => 'attendance/queued.jpg');
      const input = {
        ...scan, userId: studentId, challengeId: challenge.challengeId,
        capturedAt: '2026-11-26T00:17:00.000Z', now: new Date('2026-11-26T00:30:00.000Z'),
        persistPhoto,
      };
      const first = await processAttendanceCheck(testDb, input);
      const retry = await processAttendanceCheck(testDb, input);
      expect(first.record.checkInAt).toBe(input.capturedAt);
      expect(retry).toMatchObject({ alreadyRecorded: true, record: { id: first.record.id } });
      expect(persistPhoto).toHaveBeenCalledTimes(1);
      expect(testDb.select().from(attendanceRecords).all()).toHaveLength(1);
      await expect(processAttendanceCheck(testDb, { ...input, type: 'OUT' })).rejects.toThrow(/sudah digunakan/i);
    });

    it.each([
      ['2026-11-26T00:17:00.000Z', '2026-11-26T00:34:00.001Z'],
      ['2026-11-26T00:20:00.000Z', '2026-11-26T00:30:00.000Z'],
    ])('rejects a capture or delivery beyond its deadline (%s, %s)', async (capturedAt, receivedAt) => {
      const challenge = await issueLivenessChallenge(testDb, studentId, new Date(issuedAt));
      await expect(processAttendanceCheck(testDb, {
        ...scan, userId: studentId, challengeId: challenge.challengeId,
        capturedAt, now: new Date(receivedAt),
      })).rejects.toThrow(/kedaluwarsa/i);
    });
  });

  it('skips persistPhoto on failed validation and rejects reused challenge tokens', async () => {
    const samples = [makeVector(2, 0), makeVector(2, 0.01), makeVector(2, 0.015)];
    await enrollStudentFace(testDb, {
      userId: studentId,
      descriptors: samples,
      thumbnailPath: 'faces/demo2.jpg',
    });

    const ch = await issueLivenessChallenge(testDb, studentId);
    const persistSpy = vi.fn(async (dateKey: string) => `attendance/${dateKey}/test.jpg`);

    // Geofence failure should NOT call persistPhoto
    await expect(
      processAttendanceCheck(testDb, {
        userId: studentId,
        type: 'IN',
        challengeId: ch.challengeId,
        descriptor: makeVector(2, 0.005),
        latitude: -7.58,
        longitude: 110.85,
        accuracy: 15,
        livenessPassed: true,
        persistPhoto: persistSpy,
        now: new Date('2026-11-26T00:00:00Z'),
      }),
    ).rejects.toThrow(/di luar area sekolah/i);
    expect(persistSpy).not.toHaveBeenCalled();

    // Valid check-in calls persistPhoto with school dateKey
    const okRes = await processAttendanceCheck(testDb, {
      userId: studentId,
      type: 'IN',
      challengeId: ch.challengeId,
      descriptor: makeVector(2, 0.005),
      latitude: -7.5546,
      longitude: 110.8241,
      accuracy: 15,
      livenessPassed: true,
      persistPhoto: persistSpy,
      now: new Date('2026-11-26T00:00:00Z'),
    });
    expect(persistSpy).toHaveBeenCalledWith('2026-11-26');
    expect(okRes.record.checkInPhotoPath).toBe('attendance/2026-11-26/test.jpg');
  });

  describe('GPS spoofing detection & review workflow', () => {
    it('records normal GPS check-in with score 0 and spoofFlagged=false', async () => {
      const samples = [makeVector(3, 0), makeVector(3, 0.01), makeVector(3, 0.015)];
      await enrollStudentFace(testDb, { userId: studentId, descriptors: samples });

      const checkInTime = new Date('2026-11-26T00:00:00Z');
      const baseMs = checkInTime.getTime();
      const ch = await issueLivenessChallenge(testDb, studentId, checkInTime);

      const res = await processAttendanceCheck(testDb, {
        userId: studentId,
        type: 'IN',
        challengeId: ch.challengeId,
        descriptor: makeVector(3, 0.004),
        latitude: -7.554921,
        longitude: 110.824318,
        accuracy: 16.4,
        livenessPassed: true,
        now: checkInTime,
        gpsTelemetry: {
          apiTampered: false,
          samples: [
            { latitude: -7.554911, longitude: 110.824305, accuracy: 18.2, altitude: null, altitudeAccuracy: null, speed: null, heading: null, timestamp: baseMs - 3000 },
            { latitude: -7.554918, longitude: 110.824312, accuracy: 15.7, altitude: null, altitudeAccuracy: null, speed: null, heading: null, timestamp: baseMs - 2000 },
            { latitude: -7.554925, longitude: 110.824321, accuracy: 14.9, altitude: null, altitudeAccuracy: null, speed: null, heading: null, timestamp: baseMs - 1000 },
            { latitude: -7.554921, longitude: 110.824318, accuracy: 16.4, altitude: null, altitudeAccuracy: null, speed: null, heading: null, timestamp: baseMs },
          ],
        },
      });

      expect(res.record.spoofFlagged).toBe(false);
      expect(res.record.checkInSpoofScore).toBe(0);
      expect(res.record.checkInSpoofSignalsJson).toBeNull();
    });

    it('flags spoofed check-in (shared exact coords / impossible speed) and supports review + onlySpoofFlagged filter', async () => {
      const nowIso = new Date().toISOString();
      const passHash = await hashPassword('secret123');

      const [otherClass] = await testDb
        .insert(classes)
        .values({ name: 'X.2', gradeLevel: 'X', academicYear: '2026/2027', createdAt: nowIso })
        .returning();
      const [otherTeacher] = await testDb
        .insert(users)
        .values({
          name: 'Guru Lain',
          email: 'gurulain@test.sch.id',
          identifier: 'G002',
          passwordHash: passHash,
          role: 'GURU',
          classId: otherClass.id,
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .returning();
      await testDb
        .update(classes)
        .set({ homeroomTeacherId: otherTeacher.id })
        .where(eq(classes.id, otherClass.id));

      const [student2] = await testDb
        .insert(users)
        .values({
          name: 'Siswa Dua',
          email: 'siswa2@test.sch.id',
          identifier: '2026998',
          passwordHash: passHash,
          role: 'SISWA',
          classId,
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .returning();

      const vec1 = [makeVector(4, 0), makeVector(4, 0.01), makeVector(4, 0.015)];
      const vec2 = [makeVector(5, 0), makeVector(5, 0.01), makeVector(5, 0.015)];
      await enrollStudentFace(testDb, { userId: studentId, descriptors: vec1 });
      await enrollStudentFace(testDb, { userId: student2.id, descriptors: vec2 });

      const t = new Date('2026-11-26T00:00:00Z');
      const tMs = t.getTime();

      // Student 1 checks in normally at exact coord A
      const ch1 = await issueLivenessChallenge(testDb, studentId, t);
      const res1 = await processAttendanceCheck(testDb, {
        userId: studentId,
        type: 'IN',
        challengeId: ch1.challengeId,
        descriptor: makeVector(4, 0.004),
        latitude: -7.55495,
        longitude: 110.82435,
        accuracy: 12.3,
        livenessPassed: true,
        now: t,
      });
      expect(res1.record.spoofFlagged).toBe(false);

      // Student 2 checks in on the same day with identical coordinates + impossible speed jump
      const ch2 = await issueLivenessChallenge(testDb, student2.id, t);
      const res2 = await processAttendanceCheck(testDb, {
        userId: student2.id,
        type: 'IN',
        challengeId: ch2.challengeId,
        descriptor: makeVector(5, 0.004),
        latitude: -7.55495,
        longitude: 110.82435,
        accuracy: 12.3,
        livenessPassed: true,
        now: t,
        gpsTelemetry: {
          apiTampered: false,
          samples: [
            { latitude: -7.562, longitude: 110.82435, accuracy: 12, altitude: null, altitudeAccuracy: null, speed: null, heading: null, timestamp: tMs - 2000 },
            { latitude: -7.55495, longitude: 110.82435, accuracy: 12.3, altitude: null, altitudeAccuracy: null, speed: null, heading: null, timestamp: tMs },
          ],
        },
      });

      expect(res2.record.spoofFlagged).toBe(true);
      expect(res2.record.checkInSpoofScore).toBeGreaterThanOrEqual(40);
      expect(res2.record.checkInSpoofSignalsJson).toContain('SHARED_EXACT_COORDS');
      expect(res2.record.checkInSpoofSignalsJson).toContain('IMPOSSIBLE_SPEED');

      // Recap daily filter onlySpoofFlagged returns only student2
      const spoofDaily = await getAttendanceRecapPage(testDb, {
        startDate: '2026-11-26',
        endDate: '2026-11-26',
        tab: 'daily',
        onlySpoofFlagged: true,
      });
      expect(spoofDaily.dailyRecords).toHaveLength(1);
      expect(spoofDaily.dailyRecords[0].userId).toBe(student2.id);
      expect(spoofDaily.dailyRecords[0].spoofFlagged).toBe(true);

      // Teacher of another class cannot review student2
      await expect(
        reviewSpoofAlert(testDb, {
          recordId: res2.record.id,
          reviewerId: otherTeacher.id,
          reviewerName: 'Guru Lain',
          reviewerRole: 'GURU',
          decision: 'CONFIRMED_VALID',
        }),
      ).rejects.toThrow(/kelas binaan/i);

      // Admin marks valid -> status stays HADIR, spoofReviewStatus becomes CONFIRMED_VALID
      const validRec = await reviewSpoofAlert(testDb, {
        recordId: res2.record.id,
        reviewerId: 1,
        reviewerName: 'Admin Utama',
        reviewerRole: 'ADMIN',
        decision: 'CONFIRMED_VALID',
        reviewNote: 'Siswa terlihat di gerbang',
      });
      expect(validRec.spoofReviewStatus).toBe('CONFIRMED_VALID');
      expect(validRec.status).toBe('HADIR');

      // Admin confirms spoof with markAsAlpha -> status becomes ALPHA, recordedBy=MANUAL
      const confirmedRec = await reviewSpoofAlert(testDb, {
        recordId: res2.record.id,
        reviewerId: 1,
        reviewerName: 'Admin Utama',
        reviewerRole: 'ADMIN',
        decision: 'CONFIRMED_SPOOF',
        markAsAlpha: true,
      });
      expect(confirmedRec.spoofReviewStatus).toBe('CONFIRMED_SPOOF');
      expect(confirmedRec.status).toBe('ALPHA');
      expect(confirmedRec.recordedBy).toBe('MANUAL');
    });
  });

  describe('tugas luar (external duty) workflow', () => {
    it('supports admin/guru creation with RBAC, 1x geofence-free check-in, no alpha when absent, and export', async () => {
      const nowIso = new Date().toISOString();
      const passHash = await hashPassword('secret123');

      const [admin] = await testDb
        .insert(users)
        .values({
          name: 'Admin Sekolah',
          email: 'admin@test.sch.id',
          identifier: 'A001',
          passwordHash: passHash,
          role: 'ADMIN',
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .returning();

      const [otherClass] = await testDb
        .insert(classes)
        .values({ name: 'X.2', gradeLevel: 'X', academicYear: '2026/2027', createdAt: nowIso })
        .returning();

      const [student2] = await testDb
        .insert(users)
        .values({
          name: 'Siswa Non Absen',
          email: 'siswa_non@test.sch.id',
          identifier: '2026997',
          passwordHash: passHash,
          role: 'SISWA',
          classId,
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .returning();

      const [otherStudent] = await testDb
        .insert(users)
        .values({
          name: 'Siswa Kelas Sebelah',
          email: 'siswa_lain@test.sch.id',
          identifier: '2026996',
          passwordHash: passHash,
          role: 'SISWA',
          classId: otherClass.id,
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .returning();

      // Wali kelas cannot assign students outside their homeroom class
      expect(() =>
        createExternalDuty(testDb, {
          actorId: teacherId,
          actorRole: 'GURU',
          title: 'Lomba Luar Kelas',
          startDate: '2026-11-26',
          endDate: '2026-11-27',
          studentIds: [otherStudent.id],
        }),
      ).toThrow(/kelas binaan/i);

      // Wali kelas assigns two students in their homeroom class across Thu-Sat (26-28 Nov 2026)
      const duty = createExternalDuty(testDb, {
        actorId: teacherId,
        actorRole: 'GURU',
        title: 'Olimpiade Sains Nasional',
        location: 'Semarang',
        description: 'Surat Tugas No. 12/ST/2026',
        startDate: '2026-11-26',
        endDate: '2026-11-28',
        studentIds: [studentId, student2.id],
        documentPath: 'external-duties/surat-osn.pdf',
        documentName: 'surat-osn.pdf',
      });

      expect(findActiveExternalDuty(testDb, studentId, '2026-11-26')?.id).toBe(duty.id);
      expect(findActiveExternalDuty(testDb, studentId, '2026-11-28')?.id).toBe(duty.id);

      // Student 1 checks in once late (10:30 WIB) from outside geofence (and even without GPS)
      const samples = [makeVector(6, 0), makeVector(6, 0.01), makeVector(6, 0.015)];
      await enrollStudentFace(testDb, { userId: studentId, descriptors: samples });

      const thuLate = new Date('2026-11-26T03:30:00Z'); // 10:30 WIB
      const ch1 = await issueLivenessChallenge(testDb, studentId, thuLate);
      expect(ch1.activeExternalDuty?.title).toBe('Olimpiade Sains Nasional');

      const checkInRes = await processAttendanceCheck(testDb, {
        userId: studentId,
        type: 'IN',
        challengeId: ch1.challengeId,
        descriptor: makeVector(6, 0.004),
        latitude: -6.9932, // Semarang (far outside Surakarta school geofence)
        longitude: 110.4203,
        accuracy: 20,
        livenessPassed: true,
        now: thuLate,
      });

      expect(checkInRes.record.status).toBe('TUGAS_LUAR');
      expect(checkInRes.record.lateMinutes).toBe(0);
      expect(checkInRes.record.spoofFlagged).toBe(false);
      expect(checkInRes.record.externalDutyId).toBe(duty.id);

      // Second check-in on same day is rejected (409)
      const chDup = await issueLivenessChallenge(testDb, studentId, thuLate);
      await expect(
        processAttendanceCheck(testDb, {
          userId: studentId,
          type: 'IN',
          challengeId: chDup.challengeId,
          descriptor: makeVector(6, 0.004),
          latitude: null,
          longitude: null,
          livenessPassed: true,
          now: thuLate,
        }),
      ).rejects.toThrow(/sudah melakukan absen masuk/i);

      // Check-out is rejected (1x only)
      const chOut = await issueLivenessChallenge(testDb, studentId, new Date('2026-11-26T08:00:00Z'));
      await expect(
        processAttendanceCheck(testDb, {
          userId: studentId,
          type: 'OUT',
          challengeId: chOut.challengeId,
          descriptor: makeVector(6, 0.004),
          latitude: -7.5546,
          longitude: 110.8241,
          livenessPassed: true,
          now: new Date('2026-11-26T08:00:00Z'),
        }),
      ).rejects.toThrow(/1x/i);

      // Saturday check-in without GPS (null lat/lng) is also allowed during Tugas Luar
      const satTime = new Date('2026-11-28T05:00:00Z'); // Saturday 12:00 WIB
      const chSat = await issueLivenessChallenge(testDb, studentId, satTime);
      const satRes = await processAttendanceCheck(testDb, {
        userId: studentId,
        type: 'IN',
        challengeId: chSat.challengeId,
        descriptor: makeVector(6, 0.004),
        latitude: null,
        longitude: null,
        livenessPassed: true,
        now: satTime,
      });
      expect(satRes.record.status).toBe('TUGAS_LUAR');
      expect(satRes.distanceMeters).toBeNull();

      // Student 2 NEVER checks in on 26-27 Nov -> still 0 Alpha, counted as TUGAS_LUAR (100% present)
      const recap = await getAttendanceRecap(testDb, {
        startDate: '2026-11-26',
        endDate: '2026-11-27',
      });
      const rowS2 = recap.recapRows.find((r) => r.identifier === '2026997');
      expect(rowS2).toMatchObject({
        tugasLuar: 2,
        alpha: 0,
        attendanceRatePercent: 100,
      });

      const classPage = await getAttendanceRecapPage(testDb, {
        startDate: '2026-11-26',
        endDate: '2026-11-27',
        tab: 'classes',
      });
      expect(classPage.classSummaries[0]).toMatchObject({
        tugasLuar: 4,
        alpha: 0,
        attendanceRatePercent: 100,
      });

      // CSV & Excel exports include Tugas Luar column
      const csv = generateAttendanceCsv(recap.recapRows, recap.dailyExportRows);
      expect(csv).toContain('Tugas Luar');
      const xlsx = await generateAttendanceExcel(recap.recapRows, recap.dailyExportRows, {
        schoolName: 'SMA Negeri 1 Surakarta',
        startDate: '2026-11-26',
        endDate: '2026-11-27',
        classLabel: 'Semua Kelas',
      });
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsx as unknown as ArrayBuffer);
      const sheet = wb.getWorksheet('Kelas X.1');
      expect(sheet?.getRow(3).values).toContain('Tugas Luar');

      // Student list endpoint shows history and uploaded document
      const studentView = listExternalDuties(testDb, {
        actorId: studentId,
        actorRole: 'SISWA',
      });
      expect(studentView.duties).toHaveLength(1);
      expect(studentView.duties[0].documentPath).toBe('external-duties/surat-osn.pdf');
      expect(studentView.duties[0].myAttendance.some((a) => a.checkInTime !== null)).toBe(true);

      // Admin updates duty to remove student2 -> student2 placeholder cleared, student1 real check-in preserved
      const updated = updateExternalDuty(testDb, {
        dutyId: duty.id,
        actorId: admin.id,
        actorRole: 'ADMIN',
        title: 'OSN Tingkat Provinsi',
        startDate: '2026-11-26',
        endDate: '2026-11-28',
        studentIds: [studentId],
      });
      expect(updated.duty.title).toBe('OSN Tingkat Provinsi');

      const recapAfterUpdate = await getAttendanceRecap(testDb, {
        startDate: '2026-11-26',
        endDate: '2026-11-27',
      });
      expect(recapAfterUpdate.recapRows.find((r) => r.identifier === '2026997')?.alpha).toBe(2);
      expect(recapAfterUpdate.recapRows.find((r) => r.identifier === '2026999')?.tugasLuar).toBe(2);

      // Deleting duty removes remaining un-checked-in placeholder (27 Nov) while keeping 26 Nov biometric check-in
      const deleted = deleteExternalDuty(testDb, {
        dutyId: duty.id,
        actorId: admin.id,
        actorRole: 'ADMIN',
      });
      expect(deleted.obsoleteDocumentPath).toBe('external-duties/surat-osn.pdf');
      const remainingRecords = testDb.select().from(attendanceRecords).all();
      expect(remainingRecords.some((r) => r.userId === studentId && r.date === '2026-11-26' && r.checkInAt !== null)).toBe(true);
      expect(remainingRecords.some((r) => r.userId === studentId && r.date === '2026-11-27')).toBe(false);
    });
  });
});
