import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { handleApiError } from '@/lib/api-helpers';
import { issueLivenessChallenge } from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';

export async function POST() {
  const auth = await requireAuth(['SISWA']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const result = await issueLivenessChallenge(db, auth.user.id);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
