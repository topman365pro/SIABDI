import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq, inArray, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import {
  attendanceRecords,
  classes,
  externalDuties,
  externalDutyStudents,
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

async function authorizeExternalDutyUpload(
  relPath: string,
  user: { id: number; role: string },
): Promise<{ status: 200 | 403 | 404; documentName?: string | null }> {
  const duty = await db
    .select({
      id: externalDuties.id,
      createdById: externalDuties.createdById,
      documentName: externalDuties.documentName,
    })
    .from(externalDuties)
    .where(eq(externalDuties.documentPath, relPath))
    .get();

  if (!duty) return { status: 404 };
  if (user.role === 'ADMIN') {
    return { status: 200, documentName: duty.documentName };
  }
  if (user.role === 'SISWA') {
    const assigned = await db
      .select({ id: externalDutyStudents.id })
      .from(externalDutyStudents)
      .where(
        and(
          eq(externalDutyStudents.dutyId, duty.id),
          eq(externalDutyStudents.userId, user.id),
        ),
      )
      .get();
    return assigned ? { status: 200, documentName: duty.documentName } : { status: 403 };
  }
  if (user.role === 'GURU') {
    if (duty.createdById === user.id) {
      return { status: 200, documentName: duty.documentName };
    }
    const teacherClasses = await db
      .select({ id: classes.id })
      .from(classes)
      .where(eq(classes.homeroomTeacherId, user.id));
    const classIds = teacherClasses.map((c) => c.id);
    if (classIds.length === 0) return { status: 403 };
    const matched = await db
      .select({ id: externalDutyStudents.id })
      .from(externalDutyStudents)
      .innerJoin(users, eq(externalDutyStudents.userId, users.id))
      .where(
        and(
          eq(externalDutyStudents.dutyId, duty.id),
          inArray(users.classId, classIds),
        ),
      )
      .get();
    return matched ? { status: 200, documentName: duty.documentName } : { status: 403 };
  }
  return { status: 403 };
}

export async function GET(
  request: Request,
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

  let downloadFilename = path.basename(absPath);

  if (relPath.startsWith('external-duties/')) {
    const access = await authorizeExternalDutyUpload(relPath, auth.user);
    if (access.status === 404) {
      return NextResponse.json({ error: 'Berkas tidak ditemukan.' }, { status: 404 });
    }
    if (access.status === 403) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }
    if (access.documentName) {
      downloadFilename = access.documentName.replace(/["\r\n]/g, '_');
    }
  } else if (auth.user.role !== 'ADMIN') {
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

  const forceDownload = new URL(request.url).searchParams.get('download') === '1';

  try {
    const buffer = await fs.readFile(absPath);
    const headers: Record<string, string> = {
      'Content-Type': getMimeTypeFromExt(absPath),
      'Cache-Control': 'private, max-age=3600',
    };
    if (forceDownload) {
      headers['Content-Disposition'] = `attachment; filename="${downloadFilename}"`;
    }
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers,
    });
  } catch {
    return NextResponse.json({ error: 'Berkas tidak ditemukan.' }, { status: 404 });
  }
}
