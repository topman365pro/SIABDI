import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import { handleApiError } from '@/lib/api-helpers';
import { processAttendanceCheck } from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';
import { saveBase64Jpeg } from '@/lib/uploads';

const checkSchema = z.object({
  type: z.enum(['IN', 'OUT']),
  challengeId: z.string().uuid('Token verifikasi tidak valid'),
  descriptor: z.array(z.number().finite()).length(128),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().nonnegative().nullable().optional(),
  livenessPassed: z.boolean(),
  snapshotDataUrl: z.string().nullable().optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth(['SISWA']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = checkSchema.parse(body);

    const snapshotDataUrl = parsed.snapshotDataUrl;
    const result = await processAttendanceCheck(db, {
      userId: auth.user.id,
      type: parsed.type,
      challengeId: parsed.challengeId,
      descriptor: parsed.descriptor,
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      accuracy: parsed.accuracy ?? null,
      livenessPassed: parsed.livenessPassed,
      persistPhoto: snapshotDataUrl
        ? (dateKey) =>
            saveBase64Jpeg(snapshotDataUrl, 'attendance', { dateKey })
        : undefined,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
