export const USER_ROLES = ['ADMIN', 'GURU', 'SISWA'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ATTENDANCE_STATUSES = [
  'HADIR',
  'TERLAMBAT',
  'TUGAS_LUAR',
  'SAKIT',
  'IZIN',
  'ALPHA',
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const LEAVE_TYPES = ['SAKIT', 'IZIN'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_REVIEW_DECISIONS = ['APPROVED', 'MARKED_PRESENT', 'REJECTED'] as const;
export type LeaveReviewDecision = (typeof LEAVE_REVIEW_DECISIONS)[number];

export const LEAVE_STATUSES = ['PENDING', ...LEAVE_REVIEW_DECISIONS] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export const TURN_DIRECTIONS = ['LEFT', 'RIGHT'] as const;
export type TurnDirection = (typeof TURN_DIRECTIONS)[number];

export const RECORDED_BY_SOURCES = [
  'SELF',
  'LEAVE_APPROVAL',
  'EXTERNAL_DUTY',
  'MANUAL',
] as const;
export type RecordedBySource = (typeof RECORDED_BY_SOURCES)[number];

export const SPOOF_REVIEW_STATUSES = [
  'UNREVIEWED',
  'CONFIRMED_VALID',
  'CONFIRMED_SPOOF',
] as const;
export type SpoofReviewStatus = (typeof SPOOF_REVIEW_STATUSES)[number];

export const CALENDAR_CATEGORIES = [
  'LIBUR_NASIONAL',
  'CUTI_BERSAMA',
  'LIBUR_SEKOLAH',
  'KEGIATAN_KHUSUS',
  'JADWAL_KHUSUS',
] as const;
export type CalendarCategory = (typeof CALENDAR_CATEGORIES)[number];

export interface SchoolSettingsSchedule {
  timezone: string;
  checkInStart: string;
  lateThreshold: string;
  checkOutStart: string;
  enforceTimeWindow: boolean;
  activeDays: string;
  weeklySchedulesJson?: string | null;
}

export interface CalendarEventLike {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  category: CalendarCategory;
  isAttendanceClosed: boolean;
  customCheckInStart: string | null;
  customLateThreshold: string | null;
  customCheckOutStart: string | null;
  academicYearId?: number | null;
  notes?: string | null;
  bypassTimeWindow: boolean;
  sourceKey: string | null;
}

export interface AttendanceRecordLike {
  checkInAt: string | null;
  checkOutAt: string | null;
  status: AttendanceStatus;
}

export interface ActiveExternalDutyInfo {
  id: number;
  title: string;
  location: string | null;
  description: string | null;
  startDate: string;
  endDate: string;
  documentPath: string | null;
  documentName: string | null;
}
