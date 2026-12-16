import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { classes, faceProfiles, users } from '@siabdi/db/schema';
import { getOrCreateSchoolSettings } from '@/lib/attendance-service';
import { findActiveExternalDuty } from '@/lib/external-duty-service';
import { requireAuth, SESSION_COOKIE_NAME } from '@/lib/auth';

import { getActiveAcademicYear, resolveTodaySchoolStatus } from '@siabdi/db/calendar';

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const user = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      identifier: users.identifier,
      role: users.role,
      classId: users.classId,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.id, auth.user.id))
    .get();

  if (!user || !user.isActive) {
    const res = NextResponse.json(
      { error: 'Sesi sudah tidak berlaku. Silakan masuk kembali.' },
      { status: 401 },
    );
    res.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: '',
      httpOnly: true,
      path: '/',
      maxAge: 0,
    });
    return res;
  }

  const classInfo = user.classId
    ? await db.select().from(classes).where(eq(classes.id, user.classId)).get()
    : null;

  const faceProfile = await db
    .select({
      id: faceProfiles.id,
      sampleCount: faceProfiles.sampleCount,
      thumbnailPath: faceProfiles.thumbnailPath,
      enrolledAt: faceProfiles.enrolledAt,
      updatedAt: faceProfiles.updatedAt,
    })
    .from(faceProfiles)
    .where(eq(faceProfiles.userId, user.id))
    .get();

  const settings = await getOrCreateSchoolSettings(db);

  const todayStatus = resolveTodaySchoolStatus(settings);
  const activeExternalDuty =
    user.role === 'SISWA'
      ? findActiveExternalDuty(db, user.id, todayStatus.dateKey)
      : null;

  return NextResponse.json({
    todayStatus,
    activeExternalDuty,
    activeAcademicYear: getActiveAcademicYear(),
    user: {
      ...user,
      className: classInfo?.name || null,
    },
    faceProfile: faceProfile
      ? {
          enrolled: true,
          sampleCount: faceProfile.sampleCount,
          thumbnailPath: faceProfile.thumbnailPath,
          enrolledAt: faceProfile.enrolledAt,
          updatedAt: faceProfile.updatedAt,
        }
      : {
          enrolled: false,
          sampleCount: 0,
          thumbnailPath: null,
          enrolledAt: null,
          updatedAt: null,
        },
    school: {
      schoolName: settings.schoolName,
      schoolAddress: settings.schoolAddress,
      timezone: settings.timezone,
      checkInStart: todayStatus.checkInStart,
      lateThreshold: todayStatus.lateThreshold,
      checkOutStart: todayStatus.checkOutStart,
      enforceTimeWindow: todayStatus.enforceTimeWindow,
      allowSelfReEnroll: settings.allowSelfReEnroll,
      radiusMeters: settings.radiusMeters,
      latitude: settings.latitude,
      longitude: settings.longitude,
    },
  });
}
