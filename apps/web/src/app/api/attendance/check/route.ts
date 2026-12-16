import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { handleApiError } from '@/lib/api-helpers';
import { processAttendanceCheck } from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';
import { saveBase64Jpeg } from '@/lib/uploads';

const gpsSampleSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().nonnegative().nullable().optional(),
  altitude: z.number().finite().nullable().optional(),
  altitudeAccuracy: z.number().finite().nonnegative().nullable().optional(),
  speed: z.number().finite().nullable().optional(),
  heading: z.number().finite().nullable().optional(),
  timestamp: z.number().finite().positive(),
});

const gpsTelemetrySchema = z.object({
  samples: z.array(gpsSampleSchema).max(15),
  apiTampered: z.boolean(),
});

const checkSchema = z.object({
  userId: z.number().int().positive().optional(),
  capturedAt: z.string().datetime().optional(),
  type: z.enum(['IN', 'OUT']),
  challengeId: z.string().uuid('Token verifikasi tidak valid'),
  descriptor: z.array(z.number().finite()).length(128),
  latitude: z.number().finite().min(-90).max(90).nullable().optional(),
  longitude: z.number().finite().min(-180).max(180).nullable().optional(),
  accuracy: z.number().finite().nonnegative().nullable().optional(),
  livenessPassed: z.boolean(),
  snapshotDataUrl: z.string().nullable().optional(),
  gpsTelemetry: gpsTelemetrySchema.optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth(['SISWA']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = checkSchema.parse(body);

    if (parsed.userId !== undefined && parsed.userId !== auth.user.id) {
      return NextResponse.json({ error: 'Sesi siswa berubah. Silakan verifikasi wajah kembali.' }, { status: 403 });
    }

    const snapshotDataUrl = parsed.snapshotDataUrl;
    const gpsTelemetry = parsed.gpsTelemetry
      ? {
          apiTampered: parsed.gpsTelemetry.apiTampered,
          samples: parsed.gpsTelemetry.samples.map((s) => ({
            latitude: s.latitude,
            longitude: s.longitude,
            accuracy: s.accuracy ?? null,
            altitude: s.altitude ?? null,
            altitudeAccuracy: s.altitudeAccuracy ?? null,
            speed: s.speed ?? null,
            heading: s.heading ?? null,
            timestamp: s.timestamp,
          })),
        }
      : undefined;
    const result = await processAttendanceCheck(db, {
      userId: auth.user.id,
      type: parsed.type,
      challengeId: parsed.challengeId,
      capturedAt: parsed.capturedAt,
      descriptor: parsed.descriptor,
      latitude: parsed.latitude ?? null,
      longitude: parsed.longitude ?? null,
      accuracy: parsed.accuracy ?? null,
      livenessPassed: parsed.livenessPassed,
      gpsTelemetry,
      persistPhoto: snapshotDataUrl
        ? (dateKey) =>
            saveBase64Jpeg(snapshotDataUrl, 'attendance', { dateKey })
        : undefined,
    });

    const { record, faceDistance, ...summary } = result;
    return NextResponse.json({
      ok: true,
      ...summary,
      ...(parsed.capturedAt ? {} : { record, faceDistance }),
      status: record.status,
      lateMinutes: record.lateMinutes,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
