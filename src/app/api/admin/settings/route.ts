import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import { schoolSettings } from '@/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import {
  getOrCreateSchoolSettings,
  invalidateSchoolSettingsCache,
} from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';

const settingsSchema = z.object({
  schoolName: z.string().trim().min(2).max(120),
  schoolAddress: z.string().trim().min(2).max(250),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  radiusMeters: z.number().int().min(20).max(5000),
  maxGpsAccuracyMeters: z.number().int().min(20).max(5000),
  timezone: z.enum(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']),
  checkInStart: z.string().regex(/^\d{2}:\d{2}$/),
  lateThreshold: z.string().regex(/^\d{2}:\d{2}$/),
  checkOutStart: z.string().regex(/^\d{2}:\d{2}$/),
  enforceTimeWindow: z.boolean(),
  activeDays: z.array(z.number().int().min(0).max(6)).min(1),
  faceMatchThreshold: z.number().min(0.3).max(0.75),
  allowSelfReEnroll: z.boolean(),
});

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const settings = await getOrCreateSchoolSettings(db);
  return NextResponse.json({
    settings: {
      ...settings,
      activeDaysList: JSON.parse(settings.activeDays) as number[],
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
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
