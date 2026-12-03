import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { academicYears, classes, studentEnrollments } from '@siabdi/db/schema';
import { requireAuth } from '@/lib/auth';
import { handleApiError } from '@/lib/api-helpers';
import { academicYearFields, validateAcademicYear } from '@/lib/academic-service';
import { invalidateCalendarCache, readSchoolCalendar } from '@siabdi/db/calendar';

export async function GET() {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;
  const allowed = auth.user.role === 'GURU'
    ? new Set(db.select({ id: classes.id }).from(classes).where(eq(classes.homeroomTeacherId, auth.user.id)).all().map(({ id }) => id))
    : null;
  const historicalClasses: Record<number, { id: number; name: string }[]> = {};
  const rows = db.selectDistinct({
    yearId: studentEnrollments.academicYearId, id: studentEnrollments.classId,
    name: studentEnrollments.classNameSnapshot,
  }).from(studentEnrollments).orderBy(studentEnrollments.classNameSnapshot).all();
  for (const { yearId, id, name } of rows) {
    if (id === null || name === null || (allowed && !allowed.has(id))) continue;
    const entries = historicalClasses[yearId] ??= [];
    if (!entries.some((entry) => entry.id === id)) entries.push({ id, name });
  }
  return NextResponse.json({ academicYears: readSchoolCalendar().years, historicalClasses });
}

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const fields = academicYearFields.parse(await request.json());
    const year = db.transaction((tx) => {
      validateAcademicYear(tx, fields);
      return tx.insert(academicYears).values(fields).returning().get();
    }, { behavior: 'immediate' });
    invalidateCalendarCache();
    return NextResponse.json({ year }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
