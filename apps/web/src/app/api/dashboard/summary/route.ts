import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import {
  attendanceRecords,
  classes,
  faceProfiles,
  leaveRequests,
  studentEnrollments,
  users,
} from '@siabdi/db/schema';
import {
  getSchoolDateTime,
  isDateKey,
  enumerateAttendanceReportingDates,
  resolveDaySchedule,
  parseActiveDays,
} from '@siabdi/core/attendance-rules';
import {
  combineRecordSpoofInfo,
  getOrCreateSchoolSettings,
} from '@/lib/attendance-service';
import { requireAuth } from '@/lib/auth';
import { naturalSortClassNames } from '@siabdi/db/student-sync';

import { getActiveAcademicYear, getEnrollmentRoster, readSchoolCalendar } from '@siabdi/db/calendar';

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

  const includeUnmarked = searchParams.get('includeUnmarked') === 'true';
  const gradeLevel = searchParams.get('gradeLevel');
  const settings = await getOrCreateSchoolSettings(db);
  const todayInfo = getSchoolDateTime(new Date(), settings.timezone);
  const selectedDate = searchParams.get('date') || todayInfo.dateKey;
  if (!isDateKey(selectedDate) || selectedDate > todayInfo.dateKey) {
    return NextResponse.json({ error: 'Tanggal dasbor tidak valid.' }, { status: 400 });
  }
  const { events, years } = readSchoolCalendar();
  const todayStatus = resolveDaySchedule(todayInfo.dateKey, settings, events);
  const selectedStatus = resolveDaySchedule(selectedDate, settings, events);
  const activeAcademicYear = getActiveAcademicYear();
  const upcomingEvents = events.filter((event) => event.endDate >= todayInfo.dateKey
    && !/^daily:(open-hours|lock-hours):/.test(event.sourceKey ?? '')).slice(0, 5);
  const calendarSummary = { todayStatus, selectedStatus, activeAcademicYear, upcomingEvents, selectedDate };

  const currentClasses = db.select().from(classes).all();
  const historicalYear = years.find((year) => year.status === 'ARCHIVED'
    && year.startDate <= selectedDate && year.endDate >= selectedDate);
  const archivedClasses = historicalYear ? db.selectDistinct({
    id: studentEnrollments.classId, name: studentEnrollments.classNameSnapshot,
    gradeLevel: studentEnrollments.gradeLevelSnapshot,
  }).from(studentEnrollments).where(eq(studentEnrollments.academicYearId, historicalYear.id)).all()
    .flatMap((row) => row.id === null || row.name === null ? [] : [{
      id: row.id, name: row.name, gradeLevel: row.gradeLevel ?? '-',
      homeroomTeacherId: currentClasses.find((cls) => cls.id === row.id)?.homeroomTeacherId ?? null,
    }]) : null;
  const allClasses = (archivedClasses ?? currentClasses).sort((a, b) => naturalSortClassNames(a.name, b.name));
  const scopedClasses = auth.user.role === 'GURU'
    ? allClasses.filter((cls) => cls.homeroomTeacherId === auth.user.id) : allClasses;
  const roster = getEnrollmentRoster(historicalYear?.id);
  const rosterClassId = roster.classId;

  const filteredClasses = scopedClasses.filter((cls) =>
    (!gradeLevel || cls.gradeLevel === gradeLevel) && (!requestedClassId || cls.id === requestedClassId));
  const activeClassIds = filteredClasses.map((cls) => cls.id);

  const cursor = new Date(`${selectedDate}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() - 90);
  const trendDates = enumerateAttendanceReportingDates(cursor.toISOString().slice(0, 10), selectedDate,
    parseActiveDays(settings.activeDays), events, settings.trackingStartDate).slice(-7);


  if (auth.user.role === 'GURU' && scopedClasses.length === 0) {
    return NextResponse.json({
      today: todayInfo.dateKey,
      ...calendarSummary,
      unmarkedStudents: [],
      schoolName: settings.schoolName,
      classes: [],
      kpis: {
        totalStudents: 0,
        presentToday: 0,
        hadirToday: 0,
        terlambatToday: 0,
        tugasLuarToday: 0,
        sakitToday: 0,
        izinToday: 0,
        belumAbsenToday: 0,
        attendanceRateToday: 0,
        pendingLeavesCount: 0,
        faceEnrolledCount: 0,
        spoofFlaggedCount: 0,
        spoofTotalToday: 0,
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
      spoofAlerts: [],
    });
  }

  const studentScopeConds: SQL[] = [roster.where];
  if (auth.user.role === 'GURU' || gradeLevel || requestedClassId) {
    studentScopeConds.push(inArray(rosterClassId, activeClassIds));
  }
  const studentScopeWhere = and(...studentScopeConds);

  const [
    totalStudentsRow,
    enrolledFacesRow,
    pendingLeavesRow,
    todayStatusRows,
    trendRows,
    classStudentCountRows,
    classPresentCountRows,
    recentActivityRows,
    spoofCountRow,
    spoofAlertRows,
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
      .where(and(studentScopeWhere, eq(attendanceRecords.date, selectedDate)))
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
          inArray(attendanceRecords.date, trendDates),
          inArray(attendanceRecords.status, ['HADIR', 'TERLAMBAT', 'TUGAS_LUAR']),
        ),
      )
      .groupBy(attendanceRecords.date),
    db
      .select({
        classId: rosterClassId,
        count: sql<number>`count(*)`,
      })
      .from(users)
      .where(studentScopeWhere)
      .groupBy(rosterClassId),
    db
      .select({
        classId: rosterClassId,
        count: sql<number>`count(*)`,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(
        and(
          studentScopeWhere,
          eq(attendanceRecords.date, selectedDate),
          inArray(attendanceRecords.status, ['HADIR', 'TERLAMBAT', 'TUGAS_LUAR']),
        ),
      )
      .groupBy(rosterClassId),
    db
      .select({
        id: attendanceRecords.id,
        userId: attendanceRecords.userId,
        name: users.name,
        identifier: users.identifier,
        classId: rosterClassId,
        status: attendanceRecords.status,
        checkInAt: attendanceRecords.checkInAt,
        checkInDistanceM: attendanceRecords.checkInDistanceM,
        checkInPhotoPath: attendanceRecords.checkInPhotoPath,
        spoofFlagged: attendanceRecords.spoofFlagged,
        checkInSpoofScore: attendanceRecords.checkInSpoofScore,
        checkInSpoofSignalsJson: attendanceRecords.checkInSpoofSignalsJson,
        checkOutSpoofScore: attendanceRecords.checkOutSpoofScore,
        checkOutSpoofSignalsJson: attendanceRecords.checkOutSpoofSignalsJson,
        spoofReviewStatus: attendanceRecords.spoofReviewStatus,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(
        and(
          studentScopeWhere,
          eq(attendanceRecords.date, selectedDate),
        ),
      )
      .orderBy(desc(attendanceRecords.updatedAt))
      .limit(8),
    db
      .select({
        totalFlagged: sql<number>`count(*)`,
        unreviewedCount: sql<number>`coalesce(sum(case when ${attendanceRecords.spoofReviewStatus} = 'UNREVIEWED' then 1 else 0 end), 0)`,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(
        and(
          studentScopeWhere,
          eq(attendanceRecords.date, selectedDate),
          eq(attendanceRecords.spoofFlagged, true),
        ),
      )
      .get(),
    db
      .select({
        record: attendanceRecords,
        name: users.name,
        identifier: users.identifier,
        classId: rosterClassId,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.userId, users.id))
      .where(
        and(
          studentScopeWhere,
          eq(attendanceRecords.date, selectedDate),
          eq(attendanceRecords.spoofFlagged, true),
        ),
      )
      .orderBy(
        sql`CASE WHEN ${attendanceRecords.spoofReviewStatus} = 'UNREVIEWED' THEN 0 ELSE 1 END`,
        desc(sql`MAX(${attendanceRecords.checkInSpoofScore}, ${attendanceRecords.checkOutSpoofScore})`),
        desc(attendanceRecords.updatedAt),
      )
      .limit(25),
  ]);

  const totalStudents = Number(totalStudentsRow?.count ?? 0);
  const faceEnrolledCount = Number(enrolledFacesRow?.count ?? 0);
  const pendingLeavesCount = Number(pendingLeavesRow?.count ?? 0);

  let hadirToday = 0;
  let terlambatToday = 0;
  let tugasLuarToday = 0;
  let sakitToday = 0;
  let izinToday = 0;
  let alphaToday = 0;
  for (const row of todayStatusRows) {
    const c = Number(row.count ?? 0);
    if (row.status === 'HADIR') hadirToday = c;
    else if (row.status === 'TERLAMBAT') terlambatToday = c;
    else if (row.status === 'TUGAS_LUAR') tugasLuarToday = c;
    else if (row.status === 'SAKIT') sakitToday = c;
    else if (row.status === 'IZIN') izinToday = c;
    else if (row.status === 'ALPHA') alphaToday = c;
  }
  const belumAbsenToday = selectedStatus.isOpen ? Math.max(
    0,
    totalStudents - hadirToday - terlambatToday - tugasLuarToday - sakitToday - izinToday - alphaToday,
  ) : 0;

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

  const classBreakdown = filteredClasses.map((cls) => {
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

  const recentActivity = recentActivityRows.map((r) => {
    const spoof = combineRecordSpoofInfo(r);
    return {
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
      spoofFlagged: r.spoofFlagged,
      spoofScore: spoof.spoofScore,
      spoofRiskLevel: spoof.spoofRiskLevel,
      spoofReviewStatus: r.spoofReviewStatus,
    };
  });

  const spoofAlerts = spoofAlertRows.map(({ record: r, name, identifier, classId }) => {
    const spoof = combineRecordSpoofInfo(r);
    const confidence =
      r.checkInFaceDistance !== null && r.checkInFaceDistance !== undefined
        ? Math.round(
            Math.max(0, Math.min(100, (1 - r.checkInFaceDistance / 1.1) * 100)),
          )
        : null;

    return {
      recordId: r.id,
      userId: r.userId,
      name,
      identifier,
      className: r.classNameSnapshot ?? (classId ? classById.get(classId)?.name || '-' : '-'),
      date: r.date,
      status: r.status,
      checkInTime: formatTime(r.checkInAt),
      checkOutTime: formatTime(r.checkOutAt),
      lateMinutes: r.lateMinutes,
      distanceMeters:
        r.checkInDistanceM !== null && r.checkInDistanceM !== undefined
          ? Math.round(r.checkInDistanceM)
          : null,
      checkInAccuracyM:
        r.checkInAccuracyM !== null && r.checkInAccuracyM !== undefined
          ? Math.round(r.checkInAccuracyM)
          : null,
      checkOutAccuracyM:
        r.checkOutAccuracyM !== null && r.checkOutAccuracyM !== undefined
          ? Math.round(r.checkOutAccuracyM)
          : null,
      faceConfidencePercent: confidence,
      checkInPhotoPath: r.checkInPhotoPath,
      checkOutPhotoPath: r.checkOutPhotoPath,
      checkInLat: r.checkInLat,
      checkInLng: r.checkInLng,
      notes: r.notes,
      spoofFlagged: r.spoofFlagged,
      spoofScore: spoof.spoofScore,
      spoofRiskLevel: spoof.spoofRiskLevel,
      spoofSignals: spoof.spoofSignals,
      spoofReviewStatus: r.spoofReviewStatus,
      spoofReviewNote: r.spoofReviewNote,
    };
  });

  const spoofFlaggedCount = Number(spoofCountRow?.unreviewedCount ?? 0);
  const spoofTotalToday = Number(spoofCountRow?.totalFlagged ?? 0);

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
    checkInAccuracyM: number | null;
    spoofFlagged: boolean;
    spoofScore: number;
    spoofSignals: ReturnType<typeof combineRecordSpoofInfo>['spoofSignals'];
    spoofReviewStatus: string | null;
    spoofReviewNote: string | null;
    recordedBy: string | null;
    notes: string | null;
  }> = [];

  if (includeRoster) {
    const scopedStudents = await db
      .select({
        id: users.id,
        name: users.name,
        identifier: users.identifier,
        classId: rosterClassId,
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
              eq(attendanceRecords.date, selectedDate),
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
        const spoof = rec ? combineRecordSpoofInfo(rec) : null;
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
          checkInAccuracyM:
            rec?.checkInAccuracyM !== null && rec?.checkInAccuracyM !== undefined
              ? Math.round(rec.checkInAccuracyM)
              : null,
          spoofFlagged: rec?.spoofFlagged ?? false,
          spoofScore: spoof?.spoofScore ?? 0,
          spoofSignals: spoof?.spoofSignals ?? [],
          spoofReviewStatus: rec?.spoofReviewStatus ?? null,
          spoofReviewNote: rec?.spoofReviewNote ?? null,
          recordedBy: rec?.recordedBy ?? null,
          notes: rec?.notes ?? null,
        };
      });
    }
  }

  const unmarkedStudents = includeUnmarked && selectedStatus.isOpen
    ? db.select({ userId: users.id, name: users.name, identifier: users.identifier, classId: rosterClassId })
      .from(users).leftJoin(attendanceRecords, and(eq(attendanceRecords.userId, users.id), eq(attendanceRecords.date, selectedDate)))
      .where(and(studentScopeWhere, sql`${attendanceRecords.id} IS NULL`)).orderBy(asc(users.name)).all()
      .map((student) => ({ ...student, className: student.classId ? classById.get(student.classId)?.name ?? '-' : '-' }))
    : [];

  const presentToday = hadirToday + terlambatToday + tugasLuarToday;
  const attendanceRateToday =
    totalStudents > 0 ? Math.round((presentToday / totalStudents) * 100) : 0;

  return NextResponse.json({
    today: todayInfo.dateKey,
    ...calendarSummary,
    unmarkedStudents,
    schoolName: settings.schoolName,
    classes: scopedClasses,
    kpis: {
      totalStudents,
      presentToday,
      hadirToday,
      terlambatToday,
      tugasLuarToday,
      sakitToday,
      izinToday,
      belumAbsenToday,
      attendanceRateToday,
      pendingLeavesCount,
      faceEnrolledCount,
      spoofFlaggedCount,
      spoofTotalToday,
    },
    trend,
    classBreakdown,
    rosterToday,
    recentActivity,
    spoofAlerts,
  });
}
