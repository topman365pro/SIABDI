import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { handleApiError } from '@/lib/api-helpers';
import { requireAuth } from '@/lib/auth';
import { syncStudentsFromIntakeDb } from '@siabdi/db/student-sync';

export async function POST() {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const summary = await syncStudentsFromIntakeDb(db, {
      removeDummyStudents: true,
    });
    return NextResponse.json({
      ok: true,
      ...summary,
      message: `Sinkronisasi selesai: ${summary.created} siswa baru, ${summary.updated} diperbarui (${summary.classesSynced} kelas).`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
