import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { handleApiError } from '@/lib/api-helpers';
import { reviewSpoofAlert } from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';

const spoofReviewSchema = z.object({
  recordId: z.number().int().positive(),
  decision: z.enum(['CONFIRMED_VALID', 'CONFIRMED_SPOOF']),
  markAsAlpha: z.boolean().optional(),
  reviewNote: z.string().max(500).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = spoofReviewSchema.parse(body);

    const record = await reviewSpoofAlert(db, {
      recordId: parsed.recordId,
      reviewerId: auth.user.id,
      reviewerName: auth.user.name,
      reviewerRole: auth.user.role,
      decision: parsed.decision,
      markAsAlpha: parsed.markAsAlpha,
      reviewNote: parsed.reviewNote,
    });

    return NextResponse.json({ ok: true, record });
  } catch (err) {
    return handleApiError(err);
  }
}
