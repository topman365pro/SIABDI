import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { classes, faceProfiles, users } from '@siabdi/db/schema';
import { requireAuth } from '@/lib/auth';

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  const { userId: rawId } = await context.params;
  const userId = Number(rawId);
  if (!Number.isFinite(userId) || userId <= 0) {
    return NextResponse.json({ error: 'ID siswa tidak valid.' }, { status: 400 });
  }

  const targetUser = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .get();

  if (!targetUser) {
    return NextResponse.json({ error: 'Siswa tidak ditemukan.' }, { status: 404 });
  }

  if (auth.user.role === 'GURU') {
    if (!targetUser.classId) {
      return NextResponse.json(
        { error: 'Siswa tidak berada di kelas binaan Anda.' },
        { status: 403 },
      );
    }
    const cls = await db
      .select()
      .from(classes)
      .where(eq(classes.id, targetUser.classId))
      .get();
    if (!cls || cls.homeroomTeacherId !== auth.user.id) {
      return NextResponse.json(
        { error: 'Anda hanya dapat mereset wajah siswa kelas binaan Anda.' },
        { status: 403 },
      );
    }
  }

  await db.delete(faceProfiles).where(eq(faceProfiles.userId, userId));
  return NextResponse.json({
    ok: true,
    message: `Profil wajah ${targetUser.name} berhasil direset.`,
  });
}
