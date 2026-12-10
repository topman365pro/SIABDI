import { NextResponse } from 'next/server';
import { z } from 'zod';
import { LEAVE_REVIEW_DECISIONS } from '@siabdi/core/types';
import { db } from '@siabdi/db';
import { handleApiError } from '@/lib/api-helpers';
import { reviewLeaveRequest } from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';

const reviewSchema = z.object({
  decision: z.enum(LEAVE_REVIEW_DECISIONS),
  reviewNote: z.string().max(400).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id: rawId } = await context.params;
    const leaveId = Number(rawId);
    if (!Number.isFinite(leaveId) || leaveId <= 0) {
      return NextResponse.json(
        { error: 'ID pengajuan tidak valid.' },
        { status: 400 },
      );
    }

    const body = await request.json();
    const parsed = reviewSchema.parse(body);

    const updated = await reviewLeaveRequest(db, {
      leaveId,
      reviewerId: auth.user.id,
      reviewerRole: auth.user.role,
      decision: parsed.decision,
      reviewNote: parsed.reviewNote,
    });

    return NextResponse.json({ ok: true, leave: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
