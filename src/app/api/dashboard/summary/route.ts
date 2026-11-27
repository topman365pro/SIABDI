import { and, asc, desc, eq, gte, inArray, or, sql, type SQL } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@/db';
import {
  attendanceRecords,
  classes,
  faceProfiles,
  leaveRequests,
  users,
} from '@/db/schema';
import {
  getSchoolDateTime,
  parseActiveDays,
} from '@/lib/attendance-rules';
import { getOrCreateSchoolSettings } from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';
import { naturalSortClassNames } from '@/lib/student-sync';

export async function GET(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const requestedClassIdRaw = searchParams.get('classId');
  const requestedClassId = requestedClassIdRaw
    ? Number(requestedClassIdRaw)
    : undefined;
  const includeRoster =
    auth.user.role === 'GURU' || searchParams.get('includeRoster') === 'true';

  const settings = await getOrCreateSchoolSettings(db);
  const todayInfo = getSchoolDateTime(new Date(), settings.timezone);
  const activeDays = parseActiveDays(settings.activeDays);

  const allClasses = (await db.select().from(classes)).sort((a, b) =>
    naturalSortClassNames(a.name, b.name),
  );
  const scopedClasses =
    auth.user.role === 'GURU'
      ? allClasses.filter((c) => c.homeroomTeacherId === auth.user.id)
      : allClasses;

  const activeClassIds =
    requestedClassId && scopedClasses.some((c) => c.id === requestedClassId)
      ? [requestedClassId]
      : scopedClasses.map((c) => c.id);

  // Build 7 recent active school dates (including today)
  const trendDates: string[] = [];
  const cursor = new Date();
  let guard = 0;
  while (trendDates.length < 7 && guard < 30) {
    const d = getSchoolDateTime(cursor, settings.timezone);
    if (activeDays.includes(d.dayOfWeek) || d.dateKey === todayInfo.dateKey) {
      trendDates.push(d.dateKey);
    }
    cursor.setDate(cursor.getDate() - 1);
    guard += 1;
  }
  trendDates.reverse();
  const minDate = trendDates[0] || todayInfo.dateKey;

  if (auth.user.role === 'GURU' && scopedClasses.length === 0) {
    return NextResponse.json({
      today: todayInfo.dateKey,
      schoolName: settings.schoolName,
      classes: [],
      kpis: {
        totalStudents: 0,
        presentToday: 0,
        hadirToday: 0,
        terlambatToday: 0,
        sakitToday: 0,
        izinToday: 0,
        belumAbsenToday: 0,
        attendanceRateToday: 0,
        pendingLeavesCount: 0,
        faceEnrolledCount: 0,
      },
      trend: trendDates.map((dateStr) => ({
        date: dateStr,
        label: dateStr.slice(5),
        present: 0,
        total: 0,
        rate: 0,
      })),
      classBreakdown: [],
      rosterToday: [],
      recentActivity: [],
    });
  }

  // Scope conditions for KPIs / trend / recent activity
  const studentScopeConds: SQL[] = [
    eq(users.role, 'SISWA'),
    eq(users.isActive, true),
  ];
  if (auth.user.role === 'GURU') {
    studentScopeConds.push(inArray(users.classId, activeClassIds));
  } else if (requestedClassId) {
    studentScopeConds.push(eq(users.classId, requestedClassId));
  }
  const studentScopeWhere = and(...studentScopeConds);

  // Scope conditions for classBreakdown (all classes visible to this user)
  const roleClassConds: SQL[] = [
    eq(users.role, 'SISWA'),
    eq(users.isActive, true),
  ];
  if (auth.user.role === 'GURU') {
    roleClassConds.push(
      inArray(
        users.classId,
        scopedClasses.map((c) => c.id),
      ),
    );
  }
  const roleClassWhere = and(...roleClassConds);

  const [
    totalStudentsRow,
    enrolledFacesRow,
    pendingLeavesRow,
    todayStatusRows,
    trendRows,
    classStudentCountRows,
    classPresentCountRows,
    recentActivityRows,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .where(studentScopeWhere)
      .get(),
    db
      .select({ count: sql<number>`count(*)` })
      .from(faceProfiles)
      .innerJoin(users, eq(faceProfiles.userId, users.id))
      .where(studentScopeWhere)
      .get(),
    db
      .select({ count: sql<number>`count(*)` })
      .from(leaveRequests)
      .innerJoin(users, eq(leaveRequests.userId, users.id))
      .where(and(studentScopeWhere, eq(leaveRequests.status, 'PENDING')))
      .get(),
    db
      .select({
        status: attendanceRecords.status,
        count: sql<number>`count(*)`,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(and(studentScopeWhere, eq(attendanceRecords.date, todayInfo.dateKey)))
      .groupBy(attendanceRecords.status),
    db
      .select({
        date: attendanceRecords.date,
        count: sql<number>`count(*)`,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(
        and(
          studentScopeWhere,
          gte(attendanceRecords.date, minDate),
          inArray(attendanceRecords.status, ['HADIR', 'TERLAMBAT']),
        ),
      )
      .groupBy(attendanceRecords.date),
    db
      .select({
        classId: users.classId,
        count: sql<number>`count(*)`,
      })
      .from(users)
      .where(roleClassWhere)
      .groupBy(users.classId),
    db
      .select({
        classId: users.classId,
        count: sql<number>`count(*)`,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(
        and(
          roleClassWhere,
          eq(attendanceRecords.date, todayInfo.dateKey),
          inArray(attendanceRecords.status, ['HADIR', 'TERLAMBAT']),
        ),
      )
      .groupBy(users.classId),
    db
      .select({
        id: attendanceRecords.id,
        userId: attendanceRecords.userId,
        name: users.name,
        identifier: users.identifier,
        classId: users.classId,
        status: attendanceRecords.status,
        checkInAt: attendanceRecords.checkInAt,
        checkInDistanceM: attendanceRecords.checkInDistanceM,
        checkInPhotoPath: attendanceRecords.checkInPhotoPath,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(
        and(
          studentScopeWhere,
          eq(attendanceRecords.date, todayInfo.dateKey),
          or(
            sql`${attendanceRecords.checkInAt} IS NOT NULL`,
            eq(attendanceRecords.recordedBy, 'LEAVE_APPROVAL'),
          ),
        ),
      )
      .orderBy(desc(attendanceRecords.updatedAt))
      .limit(8),
  ]);

  const totalStudents = Number(totalStudentsRow?.count ?? 0);
  const faceEnrolledCount = Number(enrolledFacesRow?.count ?? 0);
  const pendingLeavesCount = Number(pendingLeavesRow?.count ?? 0);

  let hadirToday = 0;
  let terlambatToday = 0;
  let sakitToday = 0;
  let izinToday = 0;
  for (const row of todayStatusRows) {
    const c = Number(row.count ?? 0);
    if (row.status === 'HADIR') hadirToday = c;
    else if (row.status === 'TERLAMBAT') terlambatToday = c;
    else if (row.status === 'SAKIT') sakitToday = c;
    else if (row.status === 'IZIN') izinToday = c;
  }
  const belumAbsenToday = Math.max(
    0,
    totalStudents - hadirToday - terlambatToday - sakitToday - izinToday,
  );

  const presentByDate = new Map(
    trendRows.map((r) => [r.date, Number(r.count ?? 0)]),
  );
  const trend = trendDates.map((dateStr) => {
    const present = presentByDate.get(dateStr) ?? 0;
    const rate =
      totalStudents > 0 ? Math.round((present / totalStudents) * 100) : 0;
    return {
      date: dateStr,
      label: dateStr.slice(5),
      present,
      total: totalStudents,
      rate,
    };
  });

  const classById = new Map(allClasses.map((c) => [c.id, c]));
  const totalByClassId = new Map<number, number>();
  for (const r of classStudentCountRows) {
    if (r.classId !== null) totalByClassId.set(r.classId, Number(r.count ?? 0));
  }
  const presentByClassId = new Map<number, number>();
  for (const r of classPresentCountRows) {
    if (r.classId !== null) presentByClassId.set(r.classId, Number(r.count ?? 0));
  }

  const classBreakdown = scopedClasses.map((cls) => {
    const clsTotal = totalByClassId.get(cls.id) ?? 0;
    const clsPresent = presentByClassId.get(cls.id) ?? 0;
    return {
      classId: cls.id,
      className: cls.name,
      totalStudents: clsTotal,
      presentToday: clsPresent,
      rate: clsTotal > 0 ? Math.round((clsPresent / clsTotal) * 100) : 0,
    };
  });

  const formatTime = (iso: string | null) =>
    iso ? getSchoolDateTime(new Date(iso), settings.timezone).timeHHMM : null;

  const recentActivity = recentActivityRows.map((r) => ({
    id: r.id,
    userId: r.userId,
    name: r.name,
    identifier: r.identifier,
    className: r.classId ? classById.get(r.classId)?.name || '-' : '-',
    status: r.status,
    checkInTime: formatTime(r.checkInAt),
    distanceMeters:
      r.checkInDistanceM !== null && r.checkInDistanceM !== undefined
        ? Math.round(r.checkInDistanceM)
        : null,
    checkInPhotoPath: r.checkInPhotoPath,
  }));

  let rosterToday: Array<{
    userId: number;
    name: string;
    identifier: string;
    classId: number | null;
    className: string;
    faceEnrolled: boolean;
    recordId: number | null;
    status: string;
    checkInTime: string | null;
    checkOutTime: string | null;
    lateMinutes: number;
    distanceMeters: number | null;
    faceConfidencePercent: number | null;
    checkInPhotoPath: string | null;
    checkOutPhotoPath: string | null;
    checkInLat: number | null;
    checkInLng: number | null;
    recordedBy: string | null;
    notes: string | null;
  }> = [];

  if (includeRoster) {
    const scopedStudents = await db
      .select({
        id: users.id,
        name: users.name,
        identifier: users.identifier,
        classId: users.classId,
      })
      .from(users)
      .where(studentScopeWhere)
      .orderBy(asc(users.name));

    const studentIds = scopedStudents.map((s) => s.id);
    if (studentIds.length > 0) {
      const [enrolledProfiles, todayRecords] = await Promise.all([
        db
          .select({ userId: faceProfiles.userId })
          .from(faceProfiles)
          .innerJoin(users, eq(faceProfiles.userId, users.id))
          .where(studentScopeWhere),
        db
          .select()
          .from(attendanceRecords)
          .innerJoin(users, eq(attendanceRecords.userId, users.id))
          .where(
            and(
              studentScopeWhere,
              eq(attendanceRecords.date, todayInfo.dateKey),
            ),
          ),
      ]);

      const enrolledSet = new Set(enrolledProfiles.map((p) => p.userId));
      const todayRecordByUser = new Map(
        todayRecords.map((row) => [
          row.attendance_records.userId,
          row.attendance_records,
        ]),
      );

      rosterToday = scopedStudents.map((s) => {
        const rec = todayRecordByUser.get(s.id);
        const confidence =
          rec?.checkInFaceDistance !== null &&
          rec?.checkInFaceDistance !== undefined
            ? Math.round(
                Math.max(
                  0,
                  Math.min(100, (1 - rec.checkInFaceDistance / 1.1) * 100),
                ),
              )
            : null;

        return {
          userId: s.id,
          name: s.name,
          identifier: s.identifier,
          classId: s.classId,
          className: s.classId ? classById.get(s.classId)?.name || '-' : '-',
          faceEnrolled: enrolledSet.has(s.id),
          recordId: rec?.id ?? null,
          status: rec?.status ?? 'BELUM_ABSEN',
          checkInTime: formatTime(rec?.checkInAt ?? null),
          checkOutTime: formatTime(rec?.checkOutAt ?? null),
          lateMinutes: rec?.lateMinutes ?? 0,
          distanceMeters:
            rec?.checkInDistanceM !== null &&
            rec?.checkInDistanceM !== undefined
              ? Math.round(rec.checkInDistanceM)
              : null,
          faceConfidencePercent: confidence,
          checkInPhotoPath: rec?.checkInPhotoPath ?? null,
          checkOutPhotoPath: rec?.checkOutPhotoPath ?? null,
          checkInLat: rec?.checkInLat ?? null,
          checkInLng: rec?.checkInLng ?? null,
          recordedBy: rec?.recordedBy ?? null,
          notes: rec?.notes ?? null,
        };
      });
    }
  }

  const presentToday = hadirToday + terlambatToday;
  const attendanceRateToday =
    totalStudents > 0 ? Math.round((presentToday / totalStudents) * 100) : 0;

  return NextResponse.json({
    today: todayInfo.dateKey,
    schoolName: settings.schoolName,
    classes: scopedClasses,
    kpis: {
      totalStudents,
      presentToday,
      hadirToday,
      terlambatToday,
      sakitToday,
      izinToday,
      belumAbsenToday,
      attendanceRateToday,
      pendingLeavesCount,
      faceEnrolledCount,
    },
    trend,
    classBreakdown,
    rosterToday,
    recentActivity,
  });
}
