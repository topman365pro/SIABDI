import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { schoolCalendarEvents as events } from '@siabdi/db/schema';
import { requireAuth } from '@/lib/auth';
import { handleApiError } from '@/lib/api-helpers';
import { invalidateCalendarCache } from '@siabdi/db/calendar';
import { getHolidayPreset } from '@siabdi/core/id-holidays-presets';

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const { year } = z.object({ year: z.union([z.literal(2025), z.literal(2026), z.literal(2027)]) }).parse(await request.json());
    const preset = getHolidayPreset(year);
    const added = db.transaction((tx) => {
      let count = 0;
      for (const event of preset) {
        const existing = tx.select({ id: events.id }).from(events).where(and(
          eq(events.category, event.category), eq(events.startDate, event.startDate),
          eq(events.endDate, event.endDate), eq(events.isAttendanceClosed, true),
        )).get();
        if (!existing) count += tx.insert(events).values(event).onConflictDoNothing().run().changes;
      }
      return count;
    }, { behavior: 'immediate' });
    invalidateCalendarCache();
    return NextResponse.json({ added, skipped: preset.length - added });
  } catch (error) {
    return handleApiError(error);
  }
}
