import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { academicYears, schoolCalendarEvents } from '@siabdi/db/schema';
import { requireAuth } from '@/lib/auth';
import { handleApiError } from '@/lib/api-helpers';
import { academicYearFields, academicYearHasHistory, activateAcademicYear, validateAcademicYear } from '@/lib/academic-service';
import { ServiceError } from '@/lib/attendance-service';
import { invalidateCalendarCache } from '@siabdi/db/calendar';

const patch = academicYearFields.partial().extend({ activate: z.boolean().optional() });
type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const id = Number((await context.params).id);
    const { activate, ...fields } = patch.parse(await request.json());
    const year = db.transaction((tx) => {
      const current = tx.select().from(academicYears).where(eq(academicYears.id, id)).get();
      if (!current) throw new ServiceError('Tahun ajaran tidak ditemukan.', 404);
      validateAcademicYear(tx, { ...current, ...fields }, id);
      if (fields.name && current.name !== fields.name && academicYearHasHistory(tx, [id])) {
        throw new ServiceError('Nama tahun ajaran dengan histori tidak dapat diubah.', 409);
      }
      if (Object.keys(fields).length) tx.update(academicYears).set(fields).where(eq(academicYears.id, id)).run();
      if (activate && current.status === 'ARCHIVED') throw new ServiceError('Tahun ajaran arsip tidak dapat diaktifkan kembali.', 409);
      if (activate) activateAcademicYear(tx, { ...current, ...fields });
      return tx.select().from(academicYears).where(eq(academicYears.id, id)).get();
    }, { behavior: 'immediate' });
    invalidateCalendarCache();
    return NextResponse.json({ year });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const id = Number((await context.params).id);
    db.transaction((tx) => {
      const year = tx.select().from(academicYears).where(eq(academicYears.id, id)).get();
      if (!year) throw new ServiceError('Tahun ajaran tidak ditemukan.', 404);
      if (year.status === 'ACTIVE' || academicYearHasHistory(tx, [id])
        || tx.select({ id: schoolCalendarEvents.id }).from(schoolCalendarEvents).where(eq(schoolCalendarEvents.academicYearId, id)).get()) {
        throw new ServiceError('Tahun ajaran aktif atau memiliki histori atau agenda.', 409);
      }
      tx.delete(academicYears).where(eq(academicYears.id, id)).run();
    }, { behavior: 'immediate' });
    invalidateCalendarCache();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
