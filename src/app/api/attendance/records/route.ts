import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import {
  attendanceRecords,
  classes,
  users,
  type AttendanceStatus,
} from '@/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { getSchoolDateTime } from '@/lib/attendance-rules';
import {
  getAttendanceRecapPage,
  getOrCreateSchoolSettings,
} from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';

async function getTeacherClassIds(teacherId: number): Promise<number[]> {
  const rows = await db
    .select({ id: classes.id })
    .from(classes)
    .where(eq(classes.homeroomTeacherId, teacherId));
  return rows.map((r) => r.id);
}

export async function GET(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const settings = await getOrCreateSchoolSettings(db);
    const todayKey = getSchoolDateTime(new Date(), settings.timezone).dateKey;

    const startDate = searchParams.get('startDate') || todayKey;
    const endDate = searchParams.get('endDate') || todayKey;
    const classIdParam = searchParams.get('classId');
    const classId = classIdParam ? Number(classIdParam) : undefined;
    const statusParam = searchParams.get('status') as AttendanceStatus | null;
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
      classId,
      allowedClassIds,
      statusFilter: statusParam || undefined,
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
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['HADIR', 'TERLAMBAT', 'SAKIT', 'IZIN', 'ALPHA']),
  notes: z.string().max(500).optional(),
  lateMinutes: z.number().int().min(0).max(600).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = manualSchema.parse(body);

    const target = await db
      .select()
      .from(users)
      .where(and(eq(users.id, parsed.userId), eq(users.role, 'SISWA')))
      .get();

    if (!target) {
      return NextResponse.json(
        { error: 'Siswa tidak ditemukan.' },
        { status: 404 },
      );
    }

    if (auth.user.role === 'GURU') {
      const allowedIds = await getTeacherClassIds(auth.user.id);
      if (!target.classId || !allowedIds.includes(target.classId)) {
        return NextResponse.json(
          { error: 'Anda hanya dapat mencatat absensi siswa di kelas binaan Anda.' },
          { status: 403 },
        );
      }
    }

    const nowIso = new Date().toISOString();
    const [saved] = await db
      .insert(attendanceRecords)
      .values({
        userId: parsed.userId,
        date: parsed.date,
        status: parsed.status,
        lateMinutes: parsed.status === 'TERLAMBAT' ? (parsed.lateMinutes ?? 0) : 0,
        notes: parsed.notes?.trim() || `Dicatat manual oleh ${auth.user.name}`,
        recordedBy: 'MANUAL',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .onConflictDoUpdate({
        target: [attendanceRecords.userId, attendanceRecords.date],
        set: {
          status: parsed.status,
          lateMinutes: parsed.status === 'TERLAMBAT' ? (parsed.lateMinutes ?? 0) : 0,
          notes: parsed.notes?.trim() || `Dikoreksi manual oleh ${auth.user.name}`,
          recordedBy: 'MANUAL',
          updatedAt: nowIso,
        },
      })
      .returning();

    return NextResponse.json({ ok: true, record: saved });
  } catch (err) {
    return handleApiError(err);
  }
}
