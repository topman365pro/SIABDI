import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import { classes } from '@/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { requireAuth } from '@/lib/auth';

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

    const [updated] = await db
      .update(classes)
      .set(parsed)
      .where(eq(classes.id, id))
      .returning();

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

  await db.delete(classes).where(eq(classes.id, id));
  return NextResponse.json({ ok: true });
}
