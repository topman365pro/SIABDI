import type {
  AttendanceRecordLike as AttendanceRecordRow,
  CalendarEventLike as CalendarEvent,
  SchoolSettingsSchedule as SchoolSettings,
} from './types';

export interface SchoolDateTimeInfo {
  dateKey: string; // YYYY-MM-DD
  timeHHMM: string; // HH:mm
  minutesFromMidnight: number;
  dayOfWeek: number; // 0=Sun .. 6=Sat
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = dateTimeFormatterCache.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
    });
    dateTimeFormatterCache.set(timezone, formatter);
  }
  return formatter;
}

export function getSchoolDateTime(
  date: Date,
  timezone = 'Asia/Jakarta',
): SchoolDateTimeInfo {
  const formatter = getDateTimeFormatter(timezone);

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const rawHour = map.hour === '24' ? '00' : map.hour;
  const hourNum = Number(rawHour);
  const minuteNum = Number(map.minute);

  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    timeHHMM: `${rawHour}:${map.minute}`,
    minutesFromMidnight: hourNum * 60 + minuteNum,
    dayOfWeek: WEEKDAY_MAP[map.weekday] ?? 1,
  };
}

export function parseHHMMToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function parseActiveDays(activeDaysJson: string): number[] {
  try {
    const parsed = JSON.parse(activeDaysJson);
    if (Array.isArray(parsed)) {
      return parsed.filter((n) => typeof n === 'number' && n >= 0 && n <= 6);
    }
  } catch {
    // fallback
  }
  return [1, 2, 3, 4, 5];
}

export type ScheduleHours = Pick<SchoolSettings, 'checkInStart' | 'lateThreshold' | 'checkOutStart'>;
export type WeeklySchedules = Partial<Record<number, Partial<ScheduleHours>>>;

export const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseWeeklySchedules(json?: string | null): WeeklySchedules {
  const result: WeeklySchedules = {};
  if (!json) return result;
  try {
    const parsed = JSON.parse(json);
    for (let day = 0; day <= 6; day++) {
      const schedule: Partial<ScheduleHours> = {};
      for (const key of ['checkInStart', 'lateThreshold', 'checkOutStart'] as const) {
        const value = parsed?.[day]?.[key];
        if (typeof value === 'string' && clockPattern.test(value)) schedule[key] = value;
      }
      if (Object.keys(schedule).length) result[day] = schedule;
    }
  } catch {
    return {};
  }
  return result;
}

export type ScheduleSettings = Partial<ScheduleHours & Pick<SchoolSettings, 'activeDays' | 'weeklySchedulesJson' | 'enforceTimeWindow'>>;

export function resolveDaySchedule(
  dateKey: string,
  settings: ScheduleSettings,
  calendarEvents: CalendarEvent[] = [],
) {
  const dayOfWeek = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  const events = calendarEvents.filter((event) => event.startDate <= dateKey && dateKey <= event.endDate);
  // Closures win. Among events of the same kind, a narrower range takes precedence.
  events.sort((a, b) => Number(b.isAttendanceClosed) - Number(a.isAttendanceClosed)
    || (Date.parse(a.endDate) - Date.parse(a.startDate)) - (Date.parse(b.endDate) - Date.parse(b.startDate))
    || b.id - a.id);
  const timeOverride = events.find((item) => /^daily:(open-hours|lock-hours):/.test(item.sourceKey ?? ''));
  const event = events.find((item) => !/^daily:(open-hours|lock-hours):/.test(item.sourceKey ?? ''));
  const isManuallyLocked = timeOverride?.sourceKey?.startsWith('daily:lock-hours:') ?? false;
  const weekly = parseWeeklySchedules(settings.weeklySchedulesJson)[dayOfWeek];
  const isOpen = event ? !event.isAttendanceClosed
    : settings.activeDays === undefined || parseActiveDays(settings.activeDays).includes(dayOfWeek);
  return {
    dateKey,
    isOpen,
    timeOverride: timeOverride ?? null,
    isManuallyLocked,
    kind: event?.isAttendanceClosed ? 'HOLIDAY' as const : event || weekly ? 'SPECIAL' as const : 'NORMAL' as const,
    event: event ?? null,
    title: event?.title ?? (isOpen ? weekly ? 'Jadwal khusus mingguan' : 'Hari sekolah aktif' : 'Hari sekolah tidak aktif'),
    checkInStart: event?.customCheckInStart ?? weekly?.checkInStart ?? settings.checkInStart ?? '06:00',
    lateThreshold: event?.customLateThreshold ?? weekly?.lateThreshold ?? settings.lateThreshold ?? '07:15',
    checkOutStart: event?.customCheckOutStart ?? weekly?.checkOutStart ?? settings.checkOutStart ?? '14:00',
    enforceTimeWindow: !timeOverride?.bypassTimeWindow && !event?.bypassTimeWindow && (settings.enforceTimeWindow ?? true),
  };
}

export type SchoolDayStatus = ReturnType<typeof resolveDaySchedule>;

export interface CheckInEvaluation {
  allowed: boolean;
  status: 'HADIR' | 'TERLAMBAT' | 'TUGAS_LUAR';
  lateMinutes: number;
  dateKey: string;
  reason?: string;
}

export function evaluateCheckIn(
  now: Date,
  settings: Pick<
    SchoolSettings,
    | 'timezone'
    | 'checkInStart'
    | 'lateThreshold'
    | 'enforceTimeWindow'
    | 'activeDays'
  > & ScheduleSettings,
  calendarEvents?: CalendarEvent[],
  options?: { isExternalDuty?: boolean },
): CheckInEvaluation {
  const dt = getSchoolDateTime(now, settings.timezone);
  if (options?.isExternalDuty) {
    return {
      allowed: true,
      status: 'TUGAS_LUAR',
      lateMinutes: 0,
      dateKey: dt.dateKey,
    };
  }
  const schedule = resolveDaySchedule(dt.dateKey, settings, calendarEvents);
  const startMin = parseHHMMToMinutes(schedule.checkInStart);
  const lateMin = parseHHMMToMinutes(schedule.lateThreshold);

  if (schedule.isManuallyLocked || (!schedule.isOpen && (calendarEvents !== undefined || settings.enforceTimeWindow))) {
    return {
      allowed: false, status: 'HADIR', lateMinutes: 0, dateKey: dt.dateKey,
      reason: schedule.isManuallyLocked ? 'Absensi sedang dikunci oleh administrator.' : schedule.event ? `Absensi ditutup · ${schedule.title}` : 'Hari ini bukan hari sekolah aktif untuk absensi.',
    };
  }

  if (schedule.enforceTimeWindow) {
    if (dt.minutesFromMidnight < startMin) {
      return {
        allowed: false,
        status: 'HADIR',
        lateMinutes: 0,
        dateKey: dt.dateKey,
        reason: `Absen masuk belum dibuka (mulai pukul ${schedule.checkInStart}).`,
      };
    }
  }

  const lateMinutes = Math.max(0, dt.minutesFromMidnight - lateMin);
  const status = lateMinutes > 0 ? 'TERLAMBAT' : 'HADIR';

  return {
    allowed: true,
    status,
    lateMinutes,
    dateKey: dt.dateKey,
  };
}

export interface CheckOutEvaluation {
  allowed: boolean;
  dateKey: string;
  reason?: string;
}

export function evaluateCheckOut(
  now: Date,
  settings: Pick<
    SchoolSettings,
    'timezone' | 'checkOutStart' | 'enforceTimeWindow'
  > & ScheduleSettings,
  existingRecord?: Pick<AttendanceRecordRow, 'checkInAt' | 'checkOutAt' | 'status'> | null,
  calendarEvents?: CalendarEvent[],
  options?: { isExternalDuty?: boolean },
): CheckOutEvaluation {
  const dt = getSchoolDateTime(now, settings.timezone);

  if (options?.isExternalDuty || existingRecord?.status === 'TUGAS_LUAR') {
    return {
      allowed: false,
      dateKey: dt.dateKey,
      reason: 'Siswa dengan status Tugas Luar cukup absen masuk 1x tanpa absen pulang.',
    };
  }

  const schedule = resolveDaySchedule(dt.dateKey, settings, calendarEvents);
  if (schedule.isManuallyLocked || (!schedule.isOpen && calendarEvents !== undefined)) {
    return {
      allowed: false, dateKey: dt.dateKey,
      reason: schedule.isManuallyLocked ? 'Absensi sedang dikunci oleh administrator.' : schedule.event ? `Absensi ditutup · ${schedule.title}` : 'Hari ini bukan hari sekolah aktif untuk absensi.',
    };
  }

  if (!existingRecord || !existingRecord.checkInAt) {
    return {
      allowed: false,
      dateKey: dt.dateKey,
      reason: 'Anda belum melakukan absen masuk hari ini.',
    };
  }

  if (existingRecord.checkOutAt) {
    return {
      allowed: false,
      dateKey: dt.dateKey,
      reason: 'Anda sudah melakukan absen pulang hari ini.',
    };
  }

  const checkOutMin = parseHHMMToMinutes(schedule.checkOutStart);
  if (schedule.enforceTimeWindow && dt.minutesFromMidnight < checkOutMin) {
    return {
      allowed: false,
      dateKey: dt.dateKey,
      reason: `Absen pulang baru dibuka mulai pukul ${schedule.checkOutStart}.`,
    };
  }

  return {
    allowed: true,
    dateKey: dt.dateKey,
  };
}

export function enumerateActiveSchoolDates(
  startDate: string,
  endDate: string,
  activeDays: number[],
  calendarEvents: CalendarEvent[] = [],
): string[] {
  const result: string[] = [];
  if (!isDateKey(startDate) || !isDateKey(endDate)) return result;
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  const settings = { activeDays: JSON.stringify(activeDays) };
  while (cursor <= end) {
    const key = cursor.toISOString().slice(0, 10);
    if (resolveDaySchedule(key, settings, calendarEvents).isOpen) result.push(key);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}

export function enumerateAttendanceReportingDates(
  startDate: string,
  endDate: string,
  activeDays: number[],
  calendarEvents: CalendarEvent[] = [],
  trackingStartDate?: string | null,
): string[] {
  const trackingStart = trackingStartDate === undefined
    ? process.env.ATTENDANCE_TRACKING_START_DATE?.trim()
    : trackingStartDate;
  const start = trackingStart && isDateKey(trackingStart) && trackingStart > startDate
    ? trackingStart : startDate;
  return enumerateActiveSchoolDates(start, endDate, activeDays, calendarEvents);
}
