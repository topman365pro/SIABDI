import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@/db';
import { classes } from '@/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { getSchoolDateTime } from '@/lib/attendance-rules';
import {
  getAttendanceRecap,
  getOrCreateSchoolSettings,
} from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';
import {
  createAttendanceCsvStream,
  createAttendanceExcelStream,
} from '@/lib/export';

export async function GET(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const settings = await getOrCreateSchoolSettings(db);
    const todayKey = getSchoolDateTime(new Date(), settings.timezone).dateKey;

    const format = (searchParams.get('format') || 'csv').toLowerCase();
    const startDate = searchParams.get('startDate') || `${todayKey.slice(0, 7)}-01`;
    const endDate = searchParams.get('endDate') || todayKey;
    const classIdParam = searchParams.get('classId');
    const classId = classIdParam ? Number(classIdParam) : undefined;
    const search = searchParams.get('search') || undefined;

    let allowedClassIds: number[] | undefined;
    if (auth.user.role === 'GURU') {
      const teacherClasses = await db
        .select()
        .from(classes)
        .where(eq(classes.homeroomTeacherId, auth.user.id));
      allowedClassIds = teacherClasses.map((c) => c.id);
      if (classId && !allowedClassIds.includes(classId)) {
        return NextResponse.json(
          { error: 'Anda tidak memiliki akses ke kelas ini.' },
          { status: 403 },
        );
      }
    }

    const recap = await getAttendanceRecap(db, {
      startDate,
      endDate,
      classId,
      allowedClassIds,
      search,
    });

    const selectedClass = classId
      ? await db.select().from(classes).where(eq(classes.id, classId)).get()
      : null;
    const classLabel = selectedClass
      ? `Kelas ${selectedClass.name}`
      : auth.user.role === 'GURU'
        ? 'Kelas Binaan'
        : 'Semua Kelas';
    const fileScopeSlug = selectedClass
      ? `kelas-${selectedClass.name.replace(/[^A-Za-z0-9._-]+/g, '-')}`
      : 'per-kelas';

    if (format === 'xlsx') {
      const stream = createAttendanceExcelStream(
        recap.recapRows,
        recap.dailyExportRows,
        {
          schoolName: settings.schoolName,
          startDate,
          endDate,
          classLabel,
        },
      );
      return new NextResponse(stream, {
        status: 200,
        headers: {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="rekap-absensi-${fileScopeSlug}-${startDate}-${endDate}.xlsx"`,
        },
      });
    }

    const csvStream = createAttendanceCsvStream(
      recap.recapRows,
      recap.dailyExportRows,
    );
    return new NextResponse(csvStream, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="rekap-absensi-${fileScopeSlug}-${startDate}-${endDate}.csv"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
