import { NextResponse, type NextRequest } from 'next/server';
import {
  getRoleHomePath,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '@/lib/auth';

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (pathname === '/') {
    const dest = session ? getRoleHomePath(session.role) : '/login';
    return NextResponse.redirect(new URL(dest, request.url));
  }

  if (pathname === '/login') {
    if (session) {
      return NextResponse.redirect(
        new URL(getRoleHomePath(session.role), request.url),
      );
    }
    return NextResponse.next();
  }

  const protectedRolePrefixes: Array<{ prefix: string; role: 'SISWA' | 'GURU' | 'ADMIN' }> = [
    { prefix: '/siswa', role: 'SISWA' },
    { prefix: '/guru', role: 'GURU' },
    { prefix: '/admin', role: 'ADMIN' },
  ];

  const matchedPrefix = protectedRolePrefixes.find((item) =>
    pathname.startsWith(item.prefix),
  );

  if (matchedPrefix) {
    if (!session) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (session.role !== matchedPrefix.role) {
      return NextResponse.redirect(
        new URL(getRoleHomePath(session.role), request.url),
      );
    }
  }

  return NextResponse.next();
}

// The service worker at /sw.js must stay outside the auth matcher.
export const config = {
  matcher: ['/', '/login', '/siswa/:path*', '/guru/:path*', '/admin/:path*'],
};
