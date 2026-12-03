import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import type { UserRole } from '@siabdi/db/schema';

export {
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from '@siabdi/core/password';

export const SESSION_COOKIE_NAME = 'siabsen_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 hari

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  identifier: string;
  role: UserRole;
  classId: number | null;
}

function getSecretKey(): Uint8Array {
  const raw =
    process.env.AUTH_SECRET ||
    'siabsen-smansaska-dev-secret-change-in-production-32chars';
  return new TextEncoder().encode(raw);
}

export async function signSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    sub: String(user.id),
    name: user.name,
    email: user.email,
    identifier: user.identifier,
    role: user.role,
    classId: user.classId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(
  token: string,
): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    const id = Number(payload.sub);
    if (!Number.isFinite(id) || id <= 0) return null;
    const role = payload.role as UserRole;
    if (!['ADMIN', 'GURU', 'SISWA'].includes(role)) return null;

    return {
      id,
      name: String(payload.name || ''),
      email: String(payload.email || ''),
      identifier: String(payload.identifier || ''),
      role,
      classId:
        payload.classId === null || payload.classId === undefined
          ? null
          : Number(payload.classId),
    };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return '/admin';
    case 'GURU':
      return '/guru';
    case 'SISWA':
      return '/siswa';
  }
}

export async function requireAuth(
  allowedRoles?: UserRole[],
): Promise<
  { user: SessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }
> {
  const session = await getSession();
  const { db } = await import('@siabdi/db');
  const account = session ? await db.query.users.findFirst({
    where: (users, { eq }) => eq(users.id, session.id),
    columns: { id: true, role: true, name: true, identifier: true, classId: true, email: true, isActive: true },
  }) : null;
  if (!account?.isActive) {
    const response = NextResponse.json(
      { error: 'Sesi tidak berlaku. Silakan masuk kembali.' }, { status: 401 },
    );
    response.cookies.set({ ...buildSessionCookieOptions(), value: '', maxAge: 0 });
    return { errorResponse: response };
  }
  const { isActive: _isActive, ...user } = account;

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Anda tidak memiliki izin untuk mengakses fitur ini.' },
        { status: 403 },
      ),
    };
  }

  return { user };
}

export function buildSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production' && process.env.ALLOW_INSECURE_COOKIE !== 'true',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  };
}
