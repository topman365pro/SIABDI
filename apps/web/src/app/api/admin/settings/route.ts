import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { schoolSettings } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import {
  getOrCreateSchoolSettings,
  invalidateSchoolSettingsCache,
} from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';

import { clockPattern, isDateKey, parseWeeklySchedules } from '@siabdi/core/attendance-rules';

const clock = z.string().regex(clockPattern);
const weekly = z.record(z.string().regex(/^[0-6]$/), z.object({
  checkInStart: clock.optional(),
  lateThreshold: clock.optional(),
  checkOutStart: clock.optional(),
}));

const settingsSchema = z.object({
  schoolName: z.string().trim().min(2).max(120),
  schoolAddress: z.string().trim().min(2).max(250),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  radiusMeters: z.number().int().min(20).max(5000),
  maxGpsAccuracyMeters: z.number().int().min(20).max(5000),
  timezone: z.enum(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']),
  checkInStart: clock,
  lateThreshold: clock,
  checkOutStart: clock,
  enforceTimeWindow: z.boolean(),
  activeDays: z.array(z.number().int().min(0).max(6)).min(1),
  faceMatchThreshold: z.number().min(0.3).max(0.75),
  allowSelfReEnroll: z.boolean(),
  weeklySchedules: weekly.optional(),
  trackingStartDate: z.string().refine(isDateKey, 'Tanggal tidak valid.').nullable().optional(),
}).superRefine((settings, ctx) => {
  const schedules = [settings, ...Object.values(settings.weeklySchedules ?? {}).map((entry) => ({ ...settings, ...entry }))];
  if (schedules.some((entry) => entry.checkInStart > entry.lateThreshold || entry.lateThreshold > entry.checkOutStart)) {
    ctx.addIssue({ code: 'custom', message: 'Urutan jam masuk, batas terlambat, dan pulang tidak valid.' });
  }
});

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const settings = await getOrCreateSchoolSettings(db);
  return NextResponse.json({
    settings: {
      ...settings,
      activeDaysList: JSON.parse(settings.activeDays) as number[],
      weeklySchedules: parseWeeklySchedules(settings.weeklySchedulesJson),
    },
  });
}

export async function PUT(request: Request) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = settingsSchema.parse(body);
    await getOrCreateSchoolSettings(db);

    const [updated] = await db
      .update(schoolSettings)
      .set({
        schoolName: parsed.schoolName,
        schoolAddress: parsed.schoolAddress,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        radiusMeters: parsed.radiusMeters,
        maxGpsAccuracyMeters: parsed.maxGpsAccuracyMeters,
        timezone: parsed.timezone,
        checkInStart: parsed.checkInStart,
        lateThreshold: parsed.lateThreshold,
        checkOutStart: parsed.checkOutStart,
        enforceTimeWindow: parsed.enforceTimeWindow,
        activeDays: JSON.stringify([...new Set(parsed.activeDays)].sort()),
        faceMatchThreshold: parsed.faceMatchThreshold,
        allowSelfReEnroll: parsed.allowSelfReEnroll,
        weeklySchedulesJson: parsed.weeklySchedules && JSON.stringify(parsed.weeklySchedules),
        trackingStartDate: parsed.trackingStartDate,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(schoolSettings.id, 1))
      .returning();

    invalidateSchoolSettingsCache();

    return NextResponse.json({
      ok: true,
      settings: {
        ...updated,
        activeDaysList: JSON.parse(updated.activeDays) as number[],
        weeklySchedules: parseWeeklySchedules(updated.weeklySchedulesJson),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
