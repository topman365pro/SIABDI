import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { users } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { hashPassword, requireAuth, verifyPassword } from '@/lib/auth';

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Kata sandi saat ini wajib diisi.'),
    newPassword: z
      .string()
      .min(6, 'Kata sandi baru minimal 6 karakter.')
      .max(100, 'Kata sandi terlalu panjang.'),
    confirmPassword: z.string().min(1, 'Konfirmasi kata sandi wajib diisi.'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Konfirmasi kata sandi baru tidak cocok.',
  });

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = changePasswordSchema.parse(body);

    if (parsed.newPassword === parsed.currentPassword) {
      return NextResponse.json(
        { error: 'Kata sandi baru harus berbeda dari kata sandi saat ini.' },
        { status: 400 },
      );
    }

    const user = await db
      .select()
      .from(users)
      .where(eq(users.id, auth.user.id))
      .get();

    if (!user) {
      return NextResponse.json(
        { error: 'Akun tidak ditemukan.' },
        { status: 404 },
      );
    }

    const valid = await verifyPassword(parsed.currentPassword, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: 'Kata sandi saat ini salah.' },
        { status: 400 },
      );
    }

    const newHash = await hashPassword(parsed.newPassword);
    await db
      .update(users)
      .set({
        passwordHash: newHash,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(users.id, user.id));

    return NextResponse.json({
      ok: true,
      message: 'Kata sandi berhasil diperbarui.',
    });
  } catch (err) {
    return handleApiError(err);
  }
}
