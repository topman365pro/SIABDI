import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { academicYears, schoolCalendarEvents } from '@siabdi/db/schema';
import { requireAuth } from '@/lib/auth';
import { handleApiError } from '@/lib/api-helpers';
import { ServiceError } from '@/lib/attendance-service';
import { invalidateCalendarCache } from '@siabdi/db/calendar';
import { calendarFields, calendarEventSchema } from '@siabdi/core/calendar-validation';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const id = Number((await context.params).id);
    const fields = calendarFields.partial().parse(await request.json());
    const event = db.transaction((tx) => {
      const current = tx.select().from(schoolCalendarEvents).where(eq(schoolCalendarEvents.id, id)).get();
      if (!current) throw new ServiceError('Agenda tidak ditemukan.', 404);
      const values = calendarEventSchema.parse({ ...current, ...fields });
      if (values.academicYearId && !tx.select().from(academicYears).where(eq(academicYears.id, values.academicYearId)).get()) {
        throw new ServiceError('Tahun ajaran tidak ditemukan.', 400);
      }
      return tx.update(schoolCalendarEvents).set(values).where(eq(schoolCalendarEvents.id, id)).returning().get();
    }, { behavior: 'immediate' });
    invalidateCalendarCache();
    return NextResponse.json({ event });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const id = Number((await context.params).id);
    const result = db.delete(schoolCalendarEvents).where(eq(schoolCalendarEvents.id, id)).run();
    if (!result.changes) throw new ServiceError('Agenda tidak ditemukan.', 404);
    invalidateCalendarCache();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
