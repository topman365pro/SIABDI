import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { ServiceError } from '@/lib/attendance-service';

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ServiceError) {
    return NextResponse.json(
      { error: err.message, ...(err.details ?? {}) },
      { status: err.status },
    );
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return NextResponse.json(
      {
        error: first
          ? `${first.path.join('.') || 'Input'}: ${first.message}`
          : 'Data masukan tidak valid.',
      },
      { status: 400 },
    );
  }
  console.error('[API Error]', err);
  return NextResponse.json(
    { error: 'Terjadi kesalahan pada server.' },
    { status: 500 },
  );
}
