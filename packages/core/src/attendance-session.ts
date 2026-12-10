import type { SchoolDayStatus } from './attendance-rules';
import type { GpsClientTelemetry } from './gps-spoof';

export const ATTENDANCE_RETRY_MS = 15 * 60_000;

export interface AttendanceSessionInfo {
  todayStatus: SchoolDayStatus;
  todayRecord: {
    status: string;
    checkInTime: string | null;
    checkOutTime: string | null;
  } | null;
}

export interface AttendanceSubmitSuccess extends AttendanceSessionInfo {
  type: 'IN' | 'OUT';
  status: string;
  distanceMeters: number;
  confidencePercent: number;
  lateMinutes: number;
  alreadyRecorded: boolean;
}

export interface AttendanceSubmission {
  userId: number;
  type: 'IN' | 'OUT';
  challengeId: string;
  descriptor: number[];
  latitude: number;
  longitude: number;
  accuracy: number | null;
  livenessPassed: boolean;
  snapshotDataUrl: string | null;
  capturedAt: string;
  gpsTelemetry?: GpsClientTelemetry;
}
