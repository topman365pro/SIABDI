import { calculateDistanceMeters } from './geo';
import type { SpoofReviewStatus } from './types';

export type { SpoofReviewStatus };

export const SPOOF_SUSPECT_THRESHOLD = 40;
export const SPOOF_HIGH_THRESHOLD = 70;

export interface GpsSample {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  altitude: number | null;
  altitudeAccuracy: number | null;
  speed: number | null;
  heading: number | null;
  timestamp: number;
}

export interface GpsClientTelemetry {
  samples: GpsSample[];
  apiTampered: boolean;
}

export type SpoofSignalCode =
  | 'API_TAMPERED'
  | 'IMPOSSIBLE_SPEED'
  | 'ZERO_OR_PERFECT_ACCURACY'
  | 'STATIC_COORDINATES'
  | 'STALE_OR_FUTURE_TIMESTAMP'
  | 'EXACT_SCHOOL_PIN'
  | 'REPEATED_EXACT_COORDS'
  | 'SHARED_EXACT_COORDS';

export interface SpoofSignal {
  code: SpoofSignalCode;
  points: number;
  label: string;
  detail: string;
}

export type SpoofRiskLevel = 'NORMAL' | 'SUSPECT' | 'HIGH';

export interface GpsSpoofEvaluationInput {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  schoolLat: number;
  schoolLng: number;
  capturedAtMs: number;
  telemetry?: GpsClientTelemetry | null;
  previousSameDayPoint?: {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    timestampMs: number;
  } | null;
  priorUserPoints?: Array<{ date: string; latitude: number; longitude: number }>;
  otherUsersTodayPoints?: Array<{ userId: number; latitude: number; longitude: number }>;
}

export interface GpsSpoofEvaluationResult {
  score: number;
  riskLevel: SpoofRiskLevel;
  flagged: boolean;
  signals: SpoofSignal[];
}

export function getSpoofRiskLevel(score: number): SpoofRiskLevel {
  if (score >= SPOOF_HIGH_THRESHOLD) return 'HIGH';
  if (score >= SPOOF_SUSPECT_THRESHOLD) return 'SUSPECT';
  return 'NORMAL';
}

export function parseSpoofSignals(json: string | null | undefined): SpoofSignal[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SpoofSignal =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.code === 'string' &&
        typeof item.points === 'number' &&
        typeof item.label === 'string' &&
        typeof item.detail === 'string',
    );
  } catch {
    return [];
  }
}

export function countDecimals(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const str = String(value);
  if (str.includes('e') || str.includes('E')) {
    const [coeff, expPart] = str.toLowerCase().split('e');
    const exp = Number(expPart);
    const fracLen = coeff.includes('.') ? coeff.split('.')[1].length : 0;
    return Math.max(0, fracLen - exp);
  }
  const dot = str.indexOf('.');
  return dot === -1 ? 0 : str.length - dot - 1;
}

function isValidCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function evaluateGpsSpoof(input: GpsSpoofEvaluationInput): GpsSpoofEvaluationResult {
  const signals: SpoofSignal[] = [];

  const validSamples = (input.telemetry?.samples ?? [])
    .filter((s) => isValidCoord(s.latitude, s.longitude) && Number.isFinite(s.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);

  // 1. API_TAMPERED (+60)
  if (input.telemetry?.apiTampered === true) {
    signals.push({
      code: 'API_TAMPERED',
      points: 60,
      label: 'API lokasi dimodifikasi',
      detail: 'Fungsi browser navigator.geolocation terdeteksi telah di-override.',
    });
  }

  // 2. IMPOSSIBLE_SPEED (+55)
  let worstSpeedJump: { dist: number; dtSec: number; speedKmh: number } | null = null;
  const checkJump = (
    lat1: number,
    lng1: number,
    acc1: number | null | undefined,
    ts1: number,
    lat2: number,
    lng2: number,
    acc2: number | null | undefined,
    ts2: number,
  ) => {
    const dtSec = (ts2 - ts1) / 1000;
    if (dtSec <= 0.5) return;
    const dist = calculateDistanceMeters(lat1, lng1, lat2, lng2);
    const margin = Math.max(acc1 ?? 0, acc2 ?? 0) * 1.5;
    const speedMs = dist / dtSec;
    if (dist > 120 && dist > margin && speedMs > 50) {
      const speedKmh = Math.round(speedMs * 3.6);
      if (!worstSpeedJump || speedKmh > worstSpeedJump.speedKmh) {
        worstSpeedJump = { dist: Math.round(dist), dtSec: Math.round(dtSec * 10) / 10, speedKmh };
      }
    }
  };

  for (let i = 1; i < validSamples.length; i += 1) {
    const a = validSamples[i - 1];
    const b = validSamples[i];
    checkJump(a.latitude, a.longitude, a.accuracy, a.timestamp, b.latitude, b.longitude, b.accuracy, b.timestamp);
  }

  if (
    input.previousSameDayPoint &&
    isValidCoord(input.previousSameDayPoint.latitude, input.previousSameDayPoint.longitude)
  ) {
    const prev = input.previousSameDayPoint;
    checkJump(
      prev.latitude,
      prev.longitude,
      prev.accuracy,
      prev.timestampMs,
      input.latitude,
      input.longitude,
      input.accuracy,
      input.capturedAtMs,
    );
  }

  if (worstSpeedJump) {
    const jump = worstSpeedJump as { dist: number; dtSec: number; speedKmh: number };
    signals.push({
      code: 'IMPOSSIBLE_SPEED',
      points: 55,
      label: 'Kecepatan perpindahan tidak wajar',
      detail: `Perpindahan ${jump.dist} m dalam ${jump.dtSec} dtk (~${jump.speedKmh} km/jam).`,
    });
  }

  // 3. REPEATED_EXACT_COORDS (+30 for 1 prior day, +50 for >= 2 prior days)
  const matchedDates = new Set<string>();
  for (const p of input.priorUserPoints ?? []) {
    if (
      Math.abs(p.latitude - input.latitude) < 1e-6 &&
      Math.abs(p.longitude - input.longitude) < 1e-6
    ) {
      matchedDates.add(p.date);
    }
  }
  if (matchedDates.size >= 2) {
    signals.push({
      code: 'REPEATED_EXACT_COORDS',
      points: 50,
      label: 'Koordinat identik berulang',
      detail: `Koordinat persis sama (≤ 11 cm) tercatat pada ${matchedDates.size} hari sebelumnya.`,
    });
  } else if (matchedDates.size === 1) {
    signals.push({
      code: 'REPEATED_EXACT_COORDS',
      points: 30,
      label: 'Koordinat identik berulang',
      detail: 'Koordinat persis sama (≤ 11 cm) dengan absensi hari sebelumnya.',
    });
  }

  // 4. SHARED_EXACT_COORDS (+45)
  const matchedUsers = new Set<number>();
  for (const p of input.otherUsersTodayPoints ?? []) {
    if (
      Math.abs(p.latitude - input.latitude) < 1e-6 &&
      Math.abs(p.longitude - input.longitude) < 1e-6
    ) {
      matchedUsers.add(p.userId);
    }
  }
  if (matchedUsers.size >= 1) {
    signals.push({
      code: 'SHARED_EXACT_COORDS',
      points: 45,
      label: 'Koordinat identik dengan siswa lain',
      detail: `Titik koordinat persis sama dengan ${matchedUsers.size} siswa lain hari ini.`,
    });
  }

  // 5. EXACT_SCHOOL_PIN (+35)
  if (isValidCoord(input.latitude, input.longitude) && isValidCoord(input.schoolLat, input.schoolLng)) {
    const distFromCenter = calculateDistanceMeters(
      input.latitude,
      input.longitude,
      input.schoolLat,
      input.schoolLng,
    );
    if (distFromCenter < 1.5) {
      signals.push({
        code: 'EXACT_SCHOOL_PIN',
        points: 35,
        label: 'Titik persis di pin sekolah',
        detail: `Koordinat berjarak ${distFromCenter.toFixed(2)} m dari titik pusat sekolah.`,
      });
    }
  }

  // 6. ZERO_OR_PERFECT_ACCURACY (+30)
  const zeroAcc =
    input.accuracy !== null && input.accuracy !== undefined && Number.isFinite(input.accuracy) && input.accuracy < 1;
  const integerAccSamples = validSamples
    .map((s) => s.accuracy)
    .filter((acc): acc is number => acc !== null && Number.isFinite(acc) && Number.isInteger(acc));
  const constantIntAccLowPrecision =
    validSamples.length >= 3 &&
    integerAccSamples.length === validSamples.length &&
    new Set(integerAccSamples).size === 1 &&
    countDecimals(input.latitude) <= 4 &&
    countDecimals(input.longitude) <= 4;

  if (zeroAcc || constantIntAccLowPrecision) {
    signals.push({
      code: 'ZERO_OR_PERFECT_ACCURACY',
      points: 30,
      label: 'Akurasi GPS tidak wajar',
      detail: zeroAcc
        ? `Akurasi GPS terlalu sempurna (±${input.accuracy} m).`
        : 'Akurasi bulat konstan disertai presisi koordinat rendah (≤ 4 desimal).',
    });
  }

  // 7. STATIC_COORDINATES (+25)
  if (validSamples.length >= 4) {
    const uniqueTimestamps = new Set(validSamples.map((s) => s.timestamp));
    const spanMs = validSamples[validSamples.length - 1].timestamp - validSamples[0].timestamp;
    if (uniqueTimestamps.size >= 4 && spanMs >= 4000) {
      const first = validSamples[0];
      const allIdentical = validSamples.every(
        (s) => s.latitude === first.latitude && s.longitude === first.longitude,
      );
      if (allIdentical) {
        signals.push({
          code: 'STATIC_COORDINATES',
          points: 25,
          label: 'Koordinat statis tanpa variasi',
          detail: `${uniqueTimestamps.size} sampel selama ${Math.round(spanMs / 1000)} dtk memiliki koordinat identik mutlak.`,
        });
      }
    }
  }

  // 8. STALE_OR_FUTURE_TIMESTAMP (+25)
  if (validSamples.length > 0 && Number.isFinite(input.capturedAtMs)) {
    const latest = validSamples[validSamples.length - 1];
    const ageMs = input.capturedAtMs - latest.timestamp;
    if (ageMs > 5 * 60_000) {
      signals.push({
        code: 'STALE_OR_FUTURE_TIMESTAMP',
        points: 25,
        label: 'Timestamp GPS tidak sinkron',
        detail: `Sinyal GPS tertinggal ${Math.round(ageMs / 60_000)} menit dari waktu pengambilan.`,
      });
    } else if (-ageMs > 2 * 60_000) {
      signals.push({
        code: 'STALE_OR_FUTURE_TIMESTAMP',
        points: 25,
        label: 'Timestamp GPS tidak sinkron',
        detail: `Timestamp GPS mendahului waktu perangkat sebesar ${Math.round(-ageMs / 60_000)} menit.`,
      });
    }
  }

  const rawScore = signals.reduce((sum, s) => sum + s.points, 0);
  const score = Math.max(0, Math.min(100, rawScore));

  return {
    score,
    riskLevel: getSpoofRiskLevel(score),
    flagged: score >= SPOOF_SUSPECT_THRESHOLD,
    signals,
  };
}
