import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { faceProfiles } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import {
  enrollStudentFace,
  getOrCreateSchoolSettings,
} from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';
import { saveBase64Jpeg } from '@/lib/uploads';

const enrollSchema = z.object({
  descriptors: z.array(z.array(z.number().finite()).length(128)).min(3).max(5),
  thumbnailDataUrl: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireAuth(['SISWA']);
  if (auth.errorResponse) return auth.errorResponse;

  const profile = await db
    .select({
      id: faceProfiles.id,
      sampleCount: faceProfiles.sampleCount,
      thumbnailPath: faceProfiles.thumbnailPath,
      enrolledAt: faceProfiles.enrolledAt,
      updatedAt: faceProfiles.updatedAt,
    })
    .from(faceProfiles)
    .where(eq(faceProfiles.userId, auth.user.id))
    .get();

  const settings = await getOrCreateSchoolSettings(db);

  return NextResponse.json({
    enrolled: Boolean(profile),
    profile: profile ?? null,
    allowSelfReEnroll: settings.allowSelfReEnroll,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuth(['SISWA']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = enrollSchema.parse(body);

    const thumbnailDataUrl = parsed.thumbnailDataUrl;
    const saved = await enrollStudentFace(db, {
      userId: auth.user.id,
      descriptors: parsed.descriptors,
      persistThumbnail: thumbnailDataUrl
        ? () => saveBase64Jpeg(thumbnailDataUrl, 'faces')
        : undefined,
    });

    return NextResponse.json({
      ok: true,
      enrolled: true,
      sampleCount: saved.sampleCount,
      thumbnailPath: saved.thumbnailPath,
      enrolledAt: saved.enrolledAt,
      updatedAt: saved.updatedAt,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
