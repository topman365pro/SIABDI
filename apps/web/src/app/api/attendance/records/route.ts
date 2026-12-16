import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import {
  attendanceRecords,
  classes,
  users,
  type AttendanceStatus,
} from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { getSchoolDateTime, isDateKey } from '@siabdi/core/attendance-rules';
import {
  getAttendanceRecapPage,
  getOrCreateSchoolSettings,
  ServiceError,
} from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';

async function getTeacherClassIds(teacherId: number): Promise<number[]> {
  const rows = await db
    .select({ id: classes.id })
    .from(classes)
    .where(eq(classes.homeroomTeacherId, teacherId));
  return rows.map((r) => r.id);
}

import { getAttendanceSnapshot, readSchoolCalendar } from '@siabdi/db/calendar';

export async function GET(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const settings = await getOrCreateSchoolSettings(db);
    const todayKey = getSchoolDateTime(new Date(), settings.timezone).dateKey;

    const yearParam = searchParams.get('academicYearId');
    const academicYearId = yearParam ? Number(yearParam) : undefined;
    const semester = Number(searchParams.get('semester')) || undefined;
    const year = readSchoolCalendar().years.find((item) => item.id === academicYearId);
    if (yearParam && !year) return NextResponse.json({ error: 'Tahun ajaran tidak ditemukan.' }, { status: 404 });
    const semesterStart = semester === 1 ? year?.semester1Start : semester === 2 ? year?.semester2Start : year?.startDate;
    const semesterEnd = semester === 1 ? year?.semester1End : semester === 2 ? year?.semester2End : year?.endDate;
    const startDate = searchParams.get('startDate') || semesterStart || todayKey;
    const endDate = searchParams.get('endDate') || semesterEnd || todayKey;
    const classIdParam = searchParams.get('classId');
    const classId = classIdParam ? Number(classIdParam) : undefined;
    const statusParam = searchParams.get('status') as AttendanceStatus | null;
    const onlySpoofFlagged = searchParams.get('spoofOnly') === 'true';
    const search = searchParams.get('search') || undefined;
    const tabParam = searchParams.get('tab');
    const tab =
      tabParam === 'classes'
        ? 'classes'
        : tabParam === 'daily'
          ? 'daily'
          : 'recap';
    const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);
    const limit = Math.min(
      200,
      Math.max(10, Number(searchParams.get('limit') || 50) || 50),
    );

    let allowedClassIds: number[] | undefined;
    if (auth.user.role === 'GURU') {
      allowedClassIds = await getTeacherClassIds(auth.user.id);
      if (allowedClassIds.length === 0) {
        return NextResponse.json({
          tab,
          classSummaries: [],
          recapRows: [],
          dailyRecords: [],
          totalClasses: 0,
          totalRecap: 0,
          totalDaily: 0,
          total: 0,
          page: 1,
          limit,
          totalPages: 1,
          schoolDatesCount: 0,
        });
      }
      if (classId && !allowedClassIds.includes(classId)) {
        return NextResponse.json(
          { error: 'Anda tidak memiliki akses ke kelas ini.' },
          { status: 403 },
        );
      }
    }

    const result = await getAttendanceRecapPage(db, {
      startDate,
      endDate,
      academicYearId,
      semester,
      classId,
      allowedClassIds,
      statusFilter: statusParam || undefined,
      onlySpoofFlagged,
      search,
      tab,
      page,
      limit,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

const manualSchema = z.object({
  userId: z.number().int().positive(),
  date: z.string().refine(isDateKey, 'Tanggal tidak valid.'),
  status: z.enum(['HADIR', 'TERLAMBAT', 'TUGAS_LUAR', 'SAKIT', 'IZIN', 'ALPHA']),
  notes: z.string().max(500).optional(),
  lateMinutes: z.number().int().min(0).max(600).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const batch = typeof body === 'object' && body !== null && 'records' in body;
    const payload = batch ? z.object({ records: z.array(manualSchema).min(1).max(250), onlyIfUnmarked: z.boolean().optional() }).parse(body)
      : { records: [manualSchema.parse(body)], onlyIfUnmarked: false };
    const keys = new Set(payload.records.map((record) => `${record.userId}:${record.date}`));
    if (keys.size !== payload.records.length) throw new ServiceError('Data siswa dan tanggal duplikat.', 400);
    const allowedIds = auth.user.role === 'GURU' ? await getTeacherClassIds(auth.user.id) : null;
    const nowIso = new Date().toISOString();
    const saved = db.transaction((tx) => payload.records.map((row) => {
      const target = tx.select({ id: users.id }).from(users)
        .where(and(eq(users.id, row.userId), eq(users.role, 'SISWA'))).get();
      if (!target) throw new ServiceError('Siswa tidak ditemukan.', 404);
      const snapshot = getAttendanceSnapshot(tx, row.userId, row.date);
      const original = tx.select().from(attendanceRecords).where(and(
        eq(attendanceRecords.userId, row.userId), eq(attendanceRecords.date, row.date),
      )).get();
      if (payload.onlyIfUnmarked && original) throw new ServiceError('Salah satu siswa sudah tercatat. Muat ulang daftar.', 409);
      const classId = original?.classId ?? snapshot.classId;
      if (allowedIds && (classId === null || !allowedIds.includes(classId))) {
        throw new ServiceError('Anda hanya dapat mencatat absensi siswa di kelas binaan Anda.', 403);
      }
      const changes = {
        status: row.status,
        lateMinutes: row.status === 'TERLAMBAT' ? row.lateMinutes ?? 0 : 0,
        notes: row.notes?.trim() || `Dikoreksi manual oleh ${auth.user.name}`,
        recordedBy: 'MANUAL' as const,
        updatedAt: nowIso,
      };
      return tx.insert(attendanceRecords).values({
        ...changes, ...snapshot, userId: row.userId, date: row.date, createdAt: nowIso,
      }).onConflictDoUpdate({
        target: [attendanceRecords.userId, attendanceRecords.date], set: changes,
      }).returning().get();
    }), { behavior: 'immediate' });
    return NextResponse.json(batch ? { ok: true, records: saved } : { ok: true, record: saved[0] });
  } catch (err) {
    return handleApiError(err);
  }
}
