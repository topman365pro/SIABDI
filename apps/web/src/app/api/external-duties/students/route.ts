import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { handleApiError } from '@/lib/api-helpers';
import { requireAuth } from '@/lib/auth';
import { listScopedStudentsForDuty } from '@/lib/external-duty-service';

export async function GET() {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const result = listScopedStudentsForDuty(db, {
      actorId: auth.user.id,
      actorRole: auth.user.role,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
