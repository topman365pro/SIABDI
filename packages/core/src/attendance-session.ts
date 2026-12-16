import type { SchoolDayStatus } from './attendance-rules';
import type { GpsClientTelemetry } from './gps-spoof';
import type { ActiveExternalDutyInfo } from './types';

export const ATTENDANCE_RETRY_MS = 15 * 60_000;

export interface AttendanceSessionInfo {
  todayStatus: SchoolDayStatus;
  activeExternalDuty?: ActiveExternalDutyInfo | null;
  todayRecord: {
    status: string;
    checkInTime: string | null;
    checkOutTime: string | null;
  } | null;
}

export interface AttendanceSubmitSuccess extends AttendanceSessionInfo {
  type: 'IN' | 'OUT';
  status: string;
  distanceMeters: number | null;
  confidencePercent: number;
  lateMinutes: number;
  alreadyRecorded: boolean;
}

export interface AttendanceSubmission {
  userId: number;
  type: 'IN' | 'OUT';
  challengeId: string;
  descriptor: number[];
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  livenessPassed: boolean;
  snapshotDataUrl: string | null;
  capturedAt: string;
  gpsTelemetry?: GpsClientTelemetry;
}
