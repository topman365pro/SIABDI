import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { classes, users } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { requireAuth } from '@/lib/auth';
import { getActiveAcademicYear, syncStudentEnrollment } from '@siabdi/db/calendar';

const updateClassSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  gradeLevel: z.string().trim().min(1).max(20).optional(),
  academicYear: z.string().trim().min(4).max(20).optional(),
  homeroomTeacherId: z.number().int().positive().nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ error: 'ID kelas tidak valid.' }, { status: 400 });
    }

    const body = await request.json();
    const parsed = updateClassSchema.parse(body);

    const updated = db.transaction((tx) => {
      const saved = tx.update(classes).set(parsed).where(eq(classes.id, id)).returning().get();
      if (saved && (parsed.name || parsed.gradeLevel)) {
        const yearId = getActiveAcademicYear(tx)?.id;
        for (const student of tx.select({ id: users.id }).from(users).where(eq(users.classId, id)).all()) {
          syncStudentEnrollment(tx, student.id, yearId);
        }
      }
      return saved;
    }, { behavior: 'immediate' });

    if (!updated) {
      return NextResponse.json({ error: 'Kelas tidak ditemukan.' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, class: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: 'ID kelas tidak valid.' }, { status: 400 });
  }

  db.transaction((tx) => {
    const affectedStudents = tx.select({ id: users.id }).from(users).where(eq(users.classId, id)).all();
    tx.delete(classes).where(eq(classes.id, id)).run();
    const yearId = getActiveAcademicYear(tx)?.id;
    for (const student of affectedStudents) syncStudentEnrollment(tx, student.id, yearId);
  }, { behavior: 'immediate' });
  return NextResponse.json({ ok: true });
}
