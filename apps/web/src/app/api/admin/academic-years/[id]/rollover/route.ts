import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { requireAuth } from '@/lib/auth';
import { handleApiError } from '@/lib/api-helpers';
import { rolloverAcademicYear, rolloverSchema } from '@/lib/academic-service';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const id = Number((await params).id);
    return NextResponse.json(rolloverAcademicYear(db, id, rolloverSchema.parse(await request.json())));
  } catch (error) {
    return handleApiError(error);
  }
}
