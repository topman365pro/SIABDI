import { z } from 'zod';
import { CALENDAR_CATEGORIES } from './types';
import { clockPattern, isDateKey } from './attendance-rules';

const date = z.string().refine(isDateKey, 'Tanggal tidak valid.');
const time = z.string().regex(clockPattern).nullable().optional();

export const calendarFields = z.object({
  title: z.string().trim().min(1).max(160),
  startDate: date,
  endDate: date,
  category: z.enum(CALENDAR_CATEGORIES),
  isAttendanceClosed: z.boolean(),
  customCheckInStart: time,
  customLateThreshold: time,
  customCheckOutStart: time,
  academicYearId: z.number().int().positive().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  bypassTimeWindow: z.boolean().optional(),
});

export const calendarEventSchema = calendarFields.superRefine((event, ctx) => {
  if (event.startDate > event.endDate) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Tanggal akhir mendahului tanggal mulai.' });
  }
  const times = [event.customCheckInStart, event.customLateThreshold, event.customCheckOutStart].filter((time): time is string => Boolean(time));
  if (times.some((time, i) => i > 0 && time < times[i - 1])) {
    ctx.addIssue({ code: 'custom', message: 'Urutan jam masuk, batas terlambat, dan pulang tidak valid.' });
  }
});
