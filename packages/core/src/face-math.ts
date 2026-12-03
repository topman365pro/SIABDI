export const DESCRIPTOR_LENGTH = 128;

export interface Point2D {
  x: number;
  y: number;
}

export function validateDescriptor(vec: unknown): vec is number[] {
  if (!Array.isArray(vec) || vec.length !== DESCRIPTOR_LENGTH) {
    return false;
  }
  return vec.every((val) => typeof val === 'number' && Number.isFinite(val));
}

export function euclideanDistance(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    throw new Error('Panjang vektor descriptor tidak sama.');
  }
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function validateEnrollmentConsistency(
  descriptors: number[][],
  maxPairwiseDistance = 0.6,
): { valid: boolean; maxDistance: number; reason?: string } {
  if (descriptors.length < 3) {
    return {
      valid: false,
      maxDistance: Infinity,
      reason: 'Minimal diperlukan 3 sampel wajah untuk pendaftaran.',
    };
  }

  for (const desc of descriptors) {
    if (!validateDescriptor(desc)) {
      return {
        valid: false,
        maxDistance: Infinity,
        reason: 'Format descriptor wajah tidak valid (harus 128 angka).',
      };
    }
  }

  let maxDistance = 0;
  for (let i = 0; i < descriptors.length; i++) {
    for (let j = i + 1; j < descriptors.length; j++) {
      const dist = euclideanDistance(descriptors[i], descriptors[j]);
      if (dist > maxDistance) maxDistance = dist;
    }
  }

  if (maxDistance > maxPairwiseDistance) {
    return {
      valid: false,
      maxDistance,
      reason:
        'Sampel wajah kurang konsisten (terlihat seperti orang berbeda atau pencahayaan terlalu berubah). Silakan ulangi pengambilan wajah.',
    };
  }

  return { valid: true, maxDistance };
}

export function verifyFaceMatch(
  liveDescriptor: number[],
  storedDescriptors: number[][],
  threshold: number,
): { matched: boolean; minDistance: number; confidencePercent: number } {
  if (!validateDescriptor(liveDescriptor) || storedDescriptors.length === 0) {
    return { matched: false, minDistance: Infinity, confidencePercent: 0 };
  }

  let minDistance = Infinity;
  for (const stored of storedDescriptors) {
    if (!validateDescriptor(stored)) continue;
    const dist = euclideanDistance(liveDescriptor, stored);
    if (dist < minDistance) {
      minDistance = dist;
    }
  }

  if (!Number.isFinite(minDistance)) {
    return { matched: false, minDistance: Infinity, confidencePercent: 0 };
  }

  const matched = minDistance <= threshold;
  const confidencePercent = Math.round(
    Math.max(0, Math.min(100, (1 - minDistance / 1.1) * 100)),
  );

  return {
    matched,
    minDistance: Number(minDistance.toFixed(4)),
    confidencePercent,
  };
}

/**
 * Menghitung rasio yaw kepala berdasarkan posisi ujung hidung (30) terhadap rahang kiri (0) & kanan (16).
 * Nilai negatif berarti hidung bergeser ke kiri gambar, positif ke kanan gambar.
 */
export function computeHeadYawRatio(landmarks68: Point2D[]): number {
  if (landmarks68.length < 48) return 0;
  const leftJaw = landmarks68[0];
  const rightJaw = landmarks68[16];
  const noseTip = landmarks68[30];
  const jawWidth = rightJaw.x - leftJaw.x;
  if (Math.abs(jawWidth) < 1) return 0;
  const jawMidX = (leftJaw.x + rightJaw.x) / 2;
  return (noseTip.x - jawMidX) / (jawWidth / 2);
}

/**
 * Mengklasifikasikan arah toleh kepala.
 * Pada kamera depan (selfie) yang ditampilkan mirror (scale-x-[-1]),
 * saat pengguna menoleh ke kiri (arah kiri penglihatan mereka), hidung bergeser ke sisi kanan koordinat raw video (+).
 */
export function classifyHeadTurn(
  yawRatio: number,
  mirroredPreview = true,
  deadband = 0.16,
): 'CENTER' | 'LEFT' | 'RIGHT' {
  if (Math.abs(yawRatio) < deadband) return 'CENTER';
  if (mirroredPreview) {
    return yawRatio > 0 ? 'LEFT' : 'RIGHT';
  }
  return yawRatio < 0 ? 'LEFT' : 'RIGHT';
}

import type { TurnDirection } from './types';

export type LivenessStep = 'CALIBRATING' | 'TURN' | 'PASSED';

export interface LivenessFrameResult {
  step: LivenessStep;
  requiredTurn: TurnDirection;
  turnDone: boolean;
  passed: boolean;
  yawRatio: number;
  baselineYaw: number;
  relativeYaw: number;
  turnProgress: number;
  detectedPose: 'CENTER' | 'LEFT' | 'RIGHT';
  instruction: string;
}

const CALIBRATION_FRAMES = 4;
const MAX_CALIBRATION_YAW = 0.22;
const MAX_BASELINE_YAW = 0.15;
const TURN_THRESHOLD = 0.16;
const REQUIRED_HOLD_FRAMES = 2;
const MAX_MISSED_FRAMES_CALIBRATION = 5;

export function createLivenessTracker(
  options: {
    requiredTurn?: TurnDirection;
    mirroredPreview?: boolean;
  } = {},
) {
  const requiredTurn: TurnDirection = options.requiredTurn ?? 'LEFT';
  const mirroredPreview = options.mirroredPreview ?? true;

  const calibrationSamples: number[] = [];
  let baselineYaw = 0;
  let step: LivenessStep = 'CALIBRATING';
  let turnDone = false;
  let turnHoldFrames = 0;
  let missedFrames = 0;

  return {
    notifyFaceLost() {
      missedFrames += 1;
      turnHoldFrames = 0;
      if (
        step === 'CALIBRATING' &&
        missedFrames >= MAX_MISSED_FRAMES_CALIBRATION
      ) {
        calibrationSamples.length = 0;
      }
    },

    processFrame(
      landmarks68: Point2D[],
      _timestampMs = Date.now(),
    ): LivenessFrameResult {
      missedFrames = 0;

      const yawRatio = Number(computeHeadYawRatio(landmarks68).toFixed(4));
      let relativeYaw = Number((yawRatio - baselineYaw).toFixed(4));
      let detectedPose = classifyHeadTurn(
        relativeYaw,
        mirroredPreview,
        TURN_THRESHOLD,
      );
      let turnProgress = turnDone ? 100 : 0;

      const dirLabel = requiredTurn === 'LEFT' ? 'kiri' : 'kanan';
      const expectedSign = mirroredPreview
        ? requiredTurn === 'LEFT'
          ? 1
          : -1
        : requiredTurn === 'LEFT'
          ? -1
          : 1;
      let signedRatio = 0;

      if (step === 'CALIBRATING') {
        if (Math.abs(yawRatio) < MAX_CALIBRATION_YAW) {
          calibrationSamples.push(yawRatio);
        }
        if (calibrationSamples.length >= CALIBRATION_FRAMES) {
          const sorted = [...calibrationSamples].sort((a, b) => a - b);
          const avg =
            sorted.length >= 4
              ? (sorted[1] + sorted[2]) / 2
              : sorted.reduce((acc, v) => acc + v, 0) / sorted.length;
          const clamped = Math.max(
            -MAX_BASELINE_YAW,
            Math.min(MAX_BASELINE_YAW, avg),
          );
          baselineYaw = Number(clamped.toFixed(4));
          relativeYaw = Number((yawRatio - baselineYaw).toFixed(4));
          detectedPose = classifyHeadTurn(
            relativeYaw,
            mirroredPreview,
            TURN_THRESHOLD,
          );
          step = 'TURN';
        }
      } else if (step === 'TURN') {
        signedRatio = (expectedSign * relativeYaw) / TURN_THRESHOLD;
        turnProgress = Math.max(0, Math.min(100, Math.round(signedRatio * 100)));

        if (detectedPose === requiredTurn) {
          turnHoldFrames += 1;
          if (turnHoldFrames >= REQUIRED_HOLD_FRAMES) {
            turnDone = true;
            turnProgress = 100;
            step = 'PASSED';
          }
        } else {
          turnHoldFrames = 0;
        }
      }

      let instruction = 'Hadapkan wajah lurus ke kamera...';
      if (step === 'TURN') {
        instruction =
          signedRatio <= -0.5
            ? `Arah terbalik — tolehkan wajah ke ${dirLabel}`
            : `Tolehkan wajah sedikit ke ${dirLabel}`;
      } else if (step === 'PASSED') {
        instruction = 'Verifikasi toleh kepala berhasil! Memproses absensi...';
      }

      return {
        step,
        requiredTurn,
        turnDone,
        passed: step === 'PASSED',
        yawRatio,
        baselineYaw,
        relativeYaw,
        turnProgress,
        detectedPose,
        instruction,
      };
    },
  };
}
