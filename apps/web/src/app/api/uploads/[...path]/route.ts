import fs from 'node:fs/promises';
import { eq, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import {
  attendanceRecords,
  classes,
  faceProfiles,
  leaveRequests,
  users,
} from '@siabdi/db/schema';
import { requireAuth } from '@/lib/auth';
import { getMimeTypeFromExt, resolveSafeUploadPath } from '@/lib/uploads';

async function resolveOwnerUserId(relPath: string): Promise<number | null> {
  if (relPath.startsWith('faces/')) {
    const fp = await db
      .select({ userId: faceProfiles.userId })
      .from(faceProfiles)
      .where(eq(faceProfiles.thumbnailPath, relPath))
      .get();
    return fp?.userId ?? null;
  }

  if (relPath.startsWith('attendance/')) {
    const rec = await db
      .select({ userId: attendanceRecords.userId })
      .from(attendanceRecords)
      .where(
        or(
          eq(attendanceRecords.checkInPhotoPath, relPath),
          eq(attendanceRecords.checkOutPhotoPath, relPath),
        ),
      )
      .get();
    return rec?.userId ?? null;
  }

  if (relPath.startsWith('leaves/')) {
    const leave = await db
      .select({ userId: leaveRequests.userId })
      .from(leaveRequests)
      .where(eq(leaveRequests.attachmentPath, relPath))
      .get();
    return leave?.userId ?? null;
  }

  return null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { path: segments } = await context.params;
  const relPath = segments.join('/');
  const absPath = resolveSafeUploadPath(relPath);

  if (!absPath) {
    return NextResponse.json({ error: 'Jalur berkas tidak valid.' }, { status: 400 });
  }

  if (auth.user.role !== 'ADMIN') {
    const ownerId = await resolveOwnerUserId(relPath);
    if (!ownerId) {
      return NextResponse.json({ error: 'Berkas tidak ditemukan.' }, { status: 404 });
    }

    if (auth.user.role === 'SISWA' && ownerId !== auth.user.id) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }

    if (auth.user.role === 'GURU') {
      const owner = await db
        .select({ classId: users.classId })
        .from(users)
        .where(eq(users.id, ownerId))
        .get();
      if (!owner?.classId) {
        return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
      }
      const cls = await db
        .select({ homeroomTeacherId: classes.homeroomTeacherId })
        .from(classes)
        .where(eq(classes.id, owner.classId))
        .get();
      if (!cls || cls.homeroomTeacherId !== auth.user.id) {
        return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
      }
    }
  }

  try {
    const buffer = await fs.readFile(absPath);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': getMimeTypeFromExt(absPath),
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Berkas tidak ditemukan.' }, { status: 404 });
  }
}
