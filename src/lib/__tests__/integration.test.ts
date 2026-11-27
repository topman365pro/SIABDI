import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDatabase, initSchemaSql, type AppDatabase } from '@/db';
import {
  attendanceRecords,
  classes,
  leaveRequests,
  schoolSettings,
  users,
} from '@/db/schema';
import {
  enrollStudentFace,
  getAttendanceRecap,
  getAttendanceRecapPage,
  issueLivenessChallenge,
  processAttendanceCheck,
  reviewLeaveRequest,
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
});
