import { describe, expect, it } from 'vitest';
import {
  classifyHeadTurn,
  computeHeadYawRatio,
  createLivenessTracker,
  euclideanDistance,
  validateDescriptor,
  validateEnrollmentConsistency,
  verifyFaceMatch,
  type Point2D,
} from '@/lib/face-math';

function makeDescriptor(base: number, jitter = 0): number[] {
  return Array.from({ length: 128 }, (_, i) =>
    Number((Math.sin(i + base) * 0.25 + jitter * (i % 3 === 0 ? 1 : -1)).toFixed(6)),
  );
}

function make68Landmarks({
  noseShift = 0,
}: {
  noseShift?: number;
} = {}): Point2D[] {
  const pts: Point2D[] = Array.from({ length: 68 }, () => ({ x: 100, y: 100 }));
  // Jaw: 0 (left) and 16 (right)
  pts[0] = { x: 50, y: 120 };
  pts[16] = { x: 150, y: 120 };
  // Nose tip: 30
  pts[30] = { x: 100 + noseShift * 50, y: 110 };
  return pts;
}

describe('face-math utilities', () => {
  it('validates 128-dim finite descriptors', () => {
    expect(validateDescriptor(makeDescriptor(1))).toBe(true);
    expect(validateDescriptor(new Array(127).fill(0))).toBe(false);
    expect(validateDescriptor([NaN, ...new Array(127).fill(0)])).toBe(false);
  });

  it('computes Euclidean distance and verifies multi-sample match', () => {
    const enrolled = [
      makeDescriptor(1, 0),
      makeDescriptor(1, 0.01),
      makeDescriptor(1, 0.02),
    ];
    const samePerson = makeDescriptor(1, 0.015);
    const otherPerson = makeDescriptor(5, 0);

    expect(euclideanDistance(enrolled[0], enrolled[0])).toBe(0);

    const matchRes = verifyFaceMatch(samePerson, enrolled, 0.5);
    expect(matchRes.matched).toBe(true);
    expect(matchRes.minDistance).toBeLessThan(0.5);
    expect(matchRes.confidencePercent).toBeGreaterThan(60);

    const mismatchRes = verifyFaceMatch(otherPerson, enrolled, 0.5);
    expect(mismatchRes.matched).toBe(false);
    expect(mismatchRes.minDistance).toBeGreaterThan(0.5);
  });

  it('validates enrollment consistency across 3 samples', () => {
    const coherent = [
      makeDescriptor(2, 0),
      makeDescriptor(2, 0.01),
      makeDescriptor(2, 0.015),
    ];
    expect(validateEnrollmentConsistency(coherent).valid).toBe(true);

    const mixed = [
      makeDescriptor(2, 0),
      makeDescriptor(2, 0.01),
      makeDescriptor(5, 0),
    ];
    expect(validateEnrollmentConsistency(mixed).valid).toBe(false);
  });

  it('computes head yaw ratio and classifies head turns for mirrored preview', () => {
    const centered = make68Landmarks({ noseShift: 0 });
    expect(computeHeadYawRatio(centered)).toBeCloseTo(0, 2);
    expect(classifyHeadTurn(0, true)).toBe('CENTER');

    const turnedLeftMirrored = make68Landmarks({ noseShift: 0.25 });
    const yawLeft = computeHeadYawRatio(turnedLeftMirrored);
    expect(yawLeft).toBeCloseTo(0.25, 2);
    expect(classifyHeadTurn(yawLeft, true)).toBe('LEFT');

    const turnedRightMirrored = make68Landmarks({ noseShift: -0.25 });
    const yawRight = computeHeadYawRatio(turnedRightMirrored);
    expect(yawRight).toBeCloseTo(-0.25, 2);
    expect(classifyHeadTurn(yawRight, true)).toBe('RIGHT');
  });

  it('completes liveness tracker after calibration and required LEFT head turn', () => {
    const tracker = createLivenessTracker({
      requiredTurn: 'LEFT',
      mirroredPreview: true,
    });

    const centered = make68Landmarks({ noseShift: 0 });
    const turnedLeft = make68Landmarks({ noseShift: 0.22 });

    let state = tracker.processFrame(centered);
    for (let i = 1; i < 4; i++) {
      state = tracker.processFrame(centered);
    }
    expect(state.step).toBe('TURN');
    expect(state.turnDone).toBe(false);
    expect(state.passed).toBe(false);

    state = tracker.processFrame(turnedLeft);
    expect(state.step).toBe('TURN');
    expect(state.turnProgress).toBe(100);
    expect(state.passed).toBe(false);

    state = tracker.processFrame(turnedLeft);
    expect(state.turnDone).toBe(true);
    expect(state.turnProgress).toBe(100);
    expect(state.passed).toBe(true);
    expect(state.step).toBe('PASSED');
  });

  it('completes liveness tracker for required RIGHT head turn', () => {
    const tracker = createLivenessTracker({
      requiredTurn: 'RIGHT',
      mirroredPreview: true,
    });

    const centered = make68Landmarks({ noseShift: 0 });
    const turnedRight = make68Landmarks({ noseShift: -0.24 });

    for (let i = 0; i < 4; i++) {
      tracker.processFrame(centered);
    }

    tracker.processFrame(turnedRight);
    const state = tracker.processFrame(turnedRight);
    expect(state.requiredTurn).toBe('RIGHT');
    expect(state.turnDone).toBe(true);
    expect(state.passed).toBe(true);
    expect(state.step).toBe('PASSED');
  });

  it('compensates for off-center resting head posture via baselineYaw calibration', () => {
    const tracker = createLivenessTracker({
      requiredTurn: 'LEFT',
      mirroredPreview: true,
    });

    const slightlyOffCenter = make68Landmarks({ noseShift: 0.08 });
    const insufficientTurn = make68Landmarks({ noseShift: 0.2 }); // +0.12 relative < 0.16
    const sufficientTurn = make68Landmarks({ noseShift: 0.26 }); // +0.18 relative >= 0.16

    let state = tracker.processFrame(slightlyOffCenter);
    for (let i = 1; i < 4; i++) {
      state = tracker.processFrame(slightlyOffCenter);
    }
    expect(state.step).toBe('TURN');
    expect(state.baselineYaw).toBeCloseTo(0.08, 2);

    tracker.processFrame(insufficientTurn);
    state = tracker.processFrame(insufficientTurn);
    expect(state.passed).toBe(false);

    tracker.processFrame(sufficientTurn);
    state = tracker.processFrame(sufficientTurn);
    expect(state.passed).toBe(true);
    expect(state.step).toBe('PASSED');
  });

  it('rejects opposite head turn and guides user to turn the correct way', () => {
    const tracker = createLivenessTracker({
      requiredTurn: 'LEFT',
      mirroredPreview: true,
    });

    const centered = make68Landmarks({ noseShift: 0 });
    const turnedRight = make68Landmarks({ noseShift: -0.22 });

    for (let i = 0; i < 4; i++) {
      tracker.processFrame(centered);
    }

    tracker.processFrame(turnedRight);
    const state = tracker.processFrame(turnedRight);
    expect(state.passed).toBe(false);
    expect(state.turnDone).toBe(false);
    expect(state.turnProgress).toBe(0);
    expect(state.instruction).toContain('Arah terbalik');
  });

  it('requires 2 consecutive turned frames and resets hold count on notifyFaceLost', () => {
    const tracker = createLivenessTracker({
      requiredTurn: 'LEFT',
      mirroredPreview: true,
    });

    const centered = make68Landmarks({ noseShift: 0 });
    const turnedLeft = make68Landmarks({ noseShift: 0.24 });

    for (let i = 0; i < 4; i++) {
      tracker.processFrame(centered);
    }

    let state = tracker.processFrame(turnedLeft);
    expect(state.passed).toBe(false);

    tracker.notifyFaceLost();
    state = tracker.processFrame(turnedLeft);
    expect(state.passed).toBe(false);

    state = tracker.processFrame(turnedLeft);
    expect(state.passed).toBe(true);
  });

  it('supports non-mirrored preview direction mapping', () => {
    const tracker = createLivenessTracker({
      requiredTurn: 'LEFT',
      mirroredPreview: false,
    });

    const centered = make68Landmarks({ noseShift: 0 });
    const rawLeftTurn = make68Landmarks({ noseShift: -0.22 });

    for (let i = 0; i < 4; i++) {
      tracker.processFrame(centered);
    }

    tracker.processFrame(rawLeftTurn);
    const state = tracker.processFrame(rawLeftTurn);
    expect(state.detectedPose).toBe('LEFT');
    expect(state.passed).toBe(true);
  });
});
