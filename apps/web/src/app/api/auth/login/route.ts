import { eq, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { users } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import {
  buildSessionCookieOptions,
  getRoleHomePath,
  hashPassword,
  needsPasswordRehash,
  signSessionToken,
  verifyPassword,
} from '@/lib/auth';

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Email atau NIS/NIP wajib diisi'),
  password: z.string().min(1, 'Kata sandi wajib diisi'),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.parse(body);
    const idLower = parsed.identifier.toLowerCase();

    const user = await db
      .select()
      .from(users)
      .where(
        or(
          eq(users.email, idLower),
          eq(users.identifier, parsed.identifier),
        ),
      )
      .get();

    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: 'Akun tidak ditemukan atau sedang dinonaktifkan.' },
        { status: 401 },
      );
    }

    const valid = await verifyPassword(parsed.password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: 'Email/NIS/NIP atau kata sandi salah.' },
        { status: 401 },
      );
    }

    if (needsPasswordRehash(user.passwordHash)) {
      const userId = user.id;
      const plainPassword = parsed.password;
      void hashPassword(plainPassword)
        .then((newHash) =>
          db
            .update(users)
            .set({ passwordHash: newHash, updatedAt: new Date().toISOString() })
            .where(eq(users.id, userId))
            .run(),
        )
        .catch(() => {});
    }

    const sessionUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      identifier: user.identifier,
      role: user.role,
      classId: user.classId,
    };

    const token = await signSessionToken(sessionUser);
    const response = NextResponse.json({
      user: sessionUser,
      redirectTo: getRoleHomePath(user.role),
    });

    response.cookies.set({
      ...buildSessionCookieOptions(),
      value: token,
    });

    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
