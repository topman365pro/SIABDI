import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { users } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { hashPassword, requireAuth } from '@/lib/auth';

import { getActiveAcademicYear, resolveTodaySchoolStatus, syncStudentEnrollment } from '@siabdi/db/calendar';
import { getOrCreateSchoolSettings, ServiceError } from '@/lib/attendance-service';

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().optional(),
  identifier: z.string().trim().min(2).max(40).optional(),
  password: z.string().min(6).max(100).optional(),
  role: z.enum(['ADMIN', 'GURU', 'SISWA']).optional(),
  classId: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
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
      return NextResponse.json({ error: 'ID pengguna tidak valid.' }, { status: 400 });
    }

    const existing = await db.select().from(users).where(eq(users.id, id)).get();
    if (!existing) {
      return NextResponse.json(
        { error: 'Pengguna tidak ditemukan.' },
        { status: 404 },
      );
    }

    const body = await request.json();
    const parsed = updateUserSchema.parse(body);

    const updateData: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };
    if (parsed.name !== undefined) updateData.name = parsed.name;
    if (parsed.email !== undefined) updateData.email = parsed.email.toLowerCase();
    if (parsed.identifier !== undefined) updateData.identifier = parsed.identifier;
    if (parsed.role !== undefined) updateData.role = parsed.role;
    if (parsed.classId !== undefined) updateData.classId = parsed.classId;
    if (parsed.isActive !== undefined) updateData.isActive = parsed.isActive;
    if (parsed.password) {
      updateData.passwordHash = await hashPassword(parsed.password);
    }

    const updated = db.transaction((tx) => {
      const account = tx.select().from(users).where(eq(users.id, id)).get();
      if (!account) throw new ServiceError('Pengguna tidak ditemukan.', 404);
      if (account.alumniYear && (parsed.isActive || parsed.classId || (parsed.role && parsed.role !== 'SISWA'))) {
        throw new ServiceError('Akun alumni hanya dapat diperbarui tanpa mengubah status kelulusan.', 409);
      }
      const user = tx
      .update(users)
      .set(updateData)
      .where(eq(users.id, id))
      .returning().get();
      syncStudentEnrollment(tx, user.id);
      return user;
    }, { behavior: 'immediate' });

    return NextResponse.json({
      ok: true,
      activeAcademicYear: getActiveAcademicYear(),
      todayStatus: resolveTodaySchoolStatus(await getOrCreateSchoolSettings()),
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        identifier: updated.identifier,
        role: updated.role,
        classId: updated.classId,
        isActive: updated.isActive,
        alumniYear: updated.alumniYear,
      },
    });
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
    return NextResponse.json({ error: 'ID pengguna tidak valid.' }, { status: 400 });
  }
  if (id === auth.user.id) {
    return NextResponse.json(
      { error: 'Anda tidak dapat menghapus akun Anda sendiri.' },
      { status: 400 },
    );
  }

  await db.delete(users).where(eq(users.id, id));
  return NextResponse.json({ ok: true });
}
