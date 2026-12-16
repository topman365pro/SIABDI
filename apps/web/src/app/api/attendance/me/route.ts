import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { attendanceRecords, faceProfiles } from '@siabdi/db/schema';
import {
  enumerateAttendanceReportingDates,
  getSchoolDateTime,
  parseActiveDays,
  resolveDaySchedule,
} from '@siabdi/core/attendance-rules';
import { getOrCreateSchoolSettings } from '@/lib/attendance-service';
import { findActiveExternalDuty } from '@/lib/external-duty-service';
import { requireAuth } from '@/lib/auth';

import { getActiveAcademicYear, readSchoolCalendar, resolveTodaySchoolStatus } from '@siabdi/db/calendar';

export async function GET(request: Request) {
  const auth = await requireAuth(['SISWA']);
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const settings = await getOrCreateSchoolSettings(db);
  const todayInfo = getSchoolDateTime(new Date(), settings.timezone);
  const monthParam = searchParams.get('month') || todayInfo.dateKey.slice(0, 7);

  const [yearStr, monthStr] = monthParam.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay =
    Number.isFinite(year) && Number.isFinite(month)
      ? new Date(Date.UTC(year, month, 0)).getUTCDate()
      : 31;

  const startDate = `${monthParam}-01`;
  const endDate = `${monthParam}-${String(lastDay).padStart(2, '0')}`;

  const todayRecord = await db
    .select()
    .from(attendanceRecords)
    .where(
      and(
        eq(attendanceRecords.userId, auth.user.id),
        eq(attendanceRecords.date, todayInfo.dateKey),
      ),
    )
    .get();

  const records = await db
    .select()
    .from(attendanceRecords)
    .where(
      and(
        eq(attendanceRecords.userId, auth.user.id),
        gte(attendanceRecords.date, startDate),
        lte(attendanceRecords.date, endDate),
      ),
    )
    .orderBy(desc(attendanceRecords.date));

  const faceProfile = await db
    .select({ id: faceProfiles.id, enrolledAt: faceProfiles.enrolledAt })
    .from(faceProfiles)
    .where(eq(faceProfiles.userId, auth.user.id))
    .get();

  const { events } = readSchoolCalendar();
  const todayStatus = resolveTodaySchoolStatus(settings);
  const activeDays = parseActiveDays(settings.activeDays);
  const effectiveEnd = endDate < todayInfo.dateKey ? endDate : todayInfo.dateKey;
  const activeDates = enumerateAttendanceReportingDates(
    startDate,
    effectiveEnd,
    activeDays,
    events,
    settings.trackingStartDate,
  );
  const recordByDate = new Map(records.map((r) => [r.date, r]));

  let hadir = 0;
  let terlambat = 0;
  let tugasLuar = 0;
  let sakit = 0;
  let izin = 0;
  let alpha = 0;

  for (const r of records) {
    if (r.status === 'HADIR') hadir += 1;
    else if (r.status === 'TERLAMBAT') terlambat += 1;
    else if (r.status === 'TUGAS_LUAR') tugasLuar += 1;
    else if (r.status === 'SAKIT') sakit += 1;
    else if (r.status === 'IZIN') izin += 1;
    else if (r.status === 'ALPHA' && resolveDaySchedule(r.date, settings, events).kind !== 'HOLIDAY') alpha += 1;
  }

  for (const d of activeDates) {
    if (!recordByDate.has(d)) alpha += 1;
  }

  const formatTime = (iso: string | null) =>
    iso ? getSchoolDateTime(new Date(iso), settings.timezone).timeHHMM : null;
  const activeExternalDuty = findActiveExternalDuty(db, auth.user.id, todayInfo.dateKey);

  return NextResponse.json({
    today: todayInfo.dateKey,
    todayStatus,
    activeExternalDuty,
    activeAcademicYear: getActiveAcademicYear(),
    month: monthParam,
    faceEnrolled: Boolean(faceProfile),
    todayRecord: todayRecord
      ? {
          ...todayRecord,
          checkInTime: formatTime(todayRecord.checkInAt),
          checkOutTime: formatTime(todayRecord.checkOutAt),
        }
      : null,
    summary: {
      hadir,
      terlambat,
      tugasLuar,
      sakit,
      izin,
      alpha,
      totalActiveDays: activeDates.length,
    },
    records: records.map((r) => ({
      ...r,
      checkInTime: formatTime(r.checkInAt),
      checkOutTime: formatTime(r.checkOutAt),
      confidencePercent:
        r.checkInFaceDistance !== null && r.checkInFaceDistance !== undefined
          ? Math.round(
              Math.max(0, Math.min(100, (1 - r.checkInFaceDistance / 1.1) * 100)),
            )
          : null,
    })),
    settings: {
      schoolName: settings.schoolName,
      checkInStart: todayStatus.checkInStart,
      lateThreshold: todayStatus.lateThreshold,
      checkOutStart: todayStatus.checkOutStart,
      enforceTimeWindow: todayStatus.enforceTimeWindow,
      radiusMeters: settings.radiusMeters,
    },
  });
}
