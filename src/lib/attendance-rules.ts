import type { AttendanceRecordRow, SchoolSettings } from '@/db/schema';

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

export interface CheckInEvaluation {
  allowed: boolean;
  status: 'HADIR' | 'TERLAMBAT';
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
  >,
): CheckInEvaluation {
  const dt = getSchoolDateTime(now, settings.timezone);
  const startMin = parseHHMMToMinutes(settings.checkInStart);
  const lateMin = parseHHMMToMinutes(settings.lateThreshold);

  if (settings.enforceTimeWindow) {
    const activeDays = parseActiveDays(settings.activeDays);
    if (!activeDays.includes(dt.dayOfWeek)) {
      return {
        allowed: false,
        status: 'HADIR',
        lateMinutes: 0,
        dateKey: dt.dateKey,
        reason: 'Hari ini bukan hari sekolah aktif untuk absensi.',
      };
    }

    if (dt.minutesFromMidnight < startMin) {
      return {
        allowed: false,
        status: 'HADIR',
        lateMinutes: 0,
        dateKey: dt.dateKey,
        reason: `Absen masuk belum dibuka (mulai pukul ${settings.checkInStart} WIB).`,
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
  >,
  existingRecord?: Pick<AttendanceRecordRow, 'checkInAt' | 'checkOutAt' | 'status'> | null,
): CheckOutEvaluation {
  const dt = getSchoolDateTime(now, settings.timezone);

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

  const checkOutMin = parseHHMMToMinutes(settings.checkOutStart);
  if (settings.enforceTimeWindow && dt.minutesFromMidnight < checkOutMin) {
    return {
      allowed: false,
      dateKey: dt.dateKey,
      reason: `Absen pulang baru dibuka mulai pukul ${settings.checkOutStart}.`,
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
): string[] {
  const result: string[] = [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return result;
  }

  const cursor = new Date(start);
  let safety = 0;
  while (cursor <= end && safety < 400) {
    const day = cursor.getUTCDay();
    if (activeDays.includes(day)) {
      result.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety += 1;
  }
  return result;
}
