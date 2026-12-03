import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { academicYears, schoolCalendarEvents } from '@siabdi/db/schema';
import { requireAuth } from '@/lib/auth';
import { handleApiError } from '@/lib/api-helpers';
import { ServiceError } from '@/lib/attendance-service';
import { invalidateCalendarCache, readSchoolCalendar } from '@siabdi/db/calendar';
import { calendarEventSchema } from '@siabdi/core/calendar-validation';

export async function GET() {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  const { events, years } = readSchoolCalendar();
  return NextResponse.json({ events: events.filter((event) => !/^daily:(open-hours|lock-hours):/.test(event.sourceKey ?? '')), academicYears: years });
}

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await request.json();
    const fields = calendarEventSchema.parse(body);
    const dailyAction = body.dailyAction;
    const event = db.transaction((tx) => {
      if (fields.academicYearId && !tx.select().from(academicYears).where(eq(academicYears.id, fields.academicYearId)).get()) {
        throw new ServiceError('Tahun ajaran tidak ditemukan.', 400);
      }
      if (dailyAction === 'close' || dailyAction === 'open-hours' || dailyAction === 'lock-hours') {
        if (fields.startDate !== fields.endDate) throw new ServiceError('Aksi harian berlaku untuk satu tanggal.', 400);
        if (dailyAction !== 'close') {
          const other = dailyAction === 'open-hours' ? 'lock-hours' : 'open-hours';
          tx.delete(schoolCalendarEvents).where(eq(schoolCalendarEvents.sourceKey, `daily:${other}:${fields.startDate}`)).run();
          fields.isAttendanceClosed = false;
          fields.bypassTimeWindow = dailyAction === 'open-hours';
        } else {
          fields.isAttendanceClosed = true;
        }
        const sourceKey = `daily:${dailyAction}:${fields.startDate}`;
        return tx.insert(schoolCalendarEvents).values({ ...fields, sourceKey }).onConflictDoUpdate({
          target: schoolCalendarEvents.sourceKey, set: fields,
        }).returning().get();
      }
      return tx.insert(schoolCalendarEvents).values(fields).returning().get();
    }, { behavior: 'immediate' });
    invalidateCalendarCache();
    return NextResponse.json({ event }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
