import { describe, expect, it } from 'vitest';
import {
  SPOOF_HIGH_THRESHOLD,
  SPOOF_SUSPECT_THRESHOLD,
  evaluateGpsSpoof,
  getSpoofRiskLevel,
  parseSpoofSignals,
  type GpsSample,
} from '../gps-spoof';

function makeSample(
  lat: number,
  lng: number,
  timestamp: number,
  accuracy: number | null = 15,
): GpsSample {
  return {
    latitude: lat,
    longitude: lng,
    accuracy,
    altitude: null,
    altitudeAccuracy: null,
    speed: null,
    heading: null,
    timestamp,
  };
}

describe('gps-spoof heuristics', () => {
  const schoolLat = -7.5546;
  const schoolLng = 110.8241;
  const baseTime = Date.parse('2026-12-04T00:00:00.000Z');

  it('scores 0 for natural multi-sample GPS with slight jitter and realistic accuracy', () => {
    const res = evaluateGpsSpoof({
      latitude: -7.554921,
      longitude: 110.824318,
      accuracy: 16.4,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime + 5000,
      telemetry: {
        apiTampered: false,
        samples: [
          makeSample(-7.554911, 110.824305, baseTime + 1000, 18.2),
          makeSample(-7.554918, 110.824312, baseTime + 2500, 15.7),
          makeSample(-7.554925, 110.824321, baseTime + 4000, 14.9),
          makeSample(-7.554921, 110.824318, baseTime + 4800, 16.4),
        ],
      },
    });

    expect(res.score).toBe(0);
    expect(res.flagged).toBe(false);
    expect(res.riskLevel).toBe('NORMAL');
    expect(res.signals).toHaveLength(0);
  });

  it('flags API_TAMPERED when geolocation API is overridden', () => {
    const res = evaluateGpsSpoof({
      latitude: -7.5549,
      longitude: 110.8243,
      accuracy: 15,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime + 2000,
      telemetry: {
        apiTampered: true,
        samples: [makeSample(-7.5549, 110.8243, baseTime + 1500, 15)],
      },
    });

    expect(res.score).toBeGreaterThanOrEqual(60);
    expect(res.flagged).toBe(true);
    expect(res.signals.map((s) => s.code)).toContain('API_TAMPERED');
  });

  it('flags IMPOSSIBLE_SPEED on > 500 m jump in 2 seconds, but ignores jumps within accuracy margin', () => {
    const spoofed = evaluateGpsSpoof({
      latitude: -7.5549,
      longitude: 110.8243,
      accuracy: 15,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime + 5000,
      telemetry: {
        apiTampered: false,
        samples: [
          makeSample(-7.561, 110.8243, baseTime + 1000, 15), // ~680 m south
          makeSample(-7.5549, 110.8243, baseTime + 3000, 15),
        ],
      },
    });
    expect(spoofed.flagged).toBe(true);
    expect(spoofed.signals.map((s) => s.code)).toContain('IMPOSSIBLE_SPEED');

    // Within accuracy circle (accuracy 300 m -> margin 450 m > ~180 m jump)
    const noisy = evaluateGpsSpoof({
      latitude: -7.5549,
      longitude: 110.8243,
      accuracy: 20,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime + 5000,
      telemetry: {
        apiTampered: false,
        samples: [
          makeSample(-7.5565, 110.8243, baseTime + 1000, 300),
          makeSample(-7.5549, 110.8243, baseTime + 2000, 20),
        ],
      },
    });
    expect(noisy.signals.map((s) => s.code)).not.toContain('IMPOSSIBLE_SPEED');
  });

  it('does not flag EXACT_SCHOOL_PIN alone, but flags when combined with STATIC_COORDINATES', () => {
    const pinOnly = evaluateGpsSpoof({
      latitude: schoolLat,
      longitude: schoolLng,
      accuracy: 18.5,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime + 2000,
    });
    expect(pinOnly.score).toBe(35);
    expect(pinOnly.flagged).toBe(false);
    expect(pinOnly.riskLevel).toBe('NORMAL');

    const pinPlusStatic = evaluateGpsSpoof({
      latitude: schoolLat,
      longitude: schoolLng,
      accuracy: 18.5,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime + 6000,
      telemetry: {
        apiTampered: false,
        samples: [
          makeSample(schoolLat, schoolLng, baseTime + 1000, 18.5),
          makeSample(schoolLat, schoolLng, baseTime + 2500, 18.5),
          makeSample(schoolLat, schoolLng, baseTime + 4000, 18.5),
          makeSample(schoolLat, schoolLng, baseTime + 5500, 18.5),
        ],
      },
    });
    expect(pinPlusStatic.score).toBe(60);
    expect(pinPlusStatic.flagged).toBe(true);
    expect(pinPlusStatic.riskLevel).toBe('SUSPECT');
  });

  it('flags ZERO_OR_PERFECT_ACCURACY combined with STATIC_COORDINATES', () => {
    const res = evaluateGpsSpoof({
      latitude: -7.555123,
      longitude: 110.824456,
      accuracy: 0,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime + 6000,
      telemetry: {
        apiTampered: false,
        samples: [
          makeSample(-7.555123, 110.824456, baseTime + 1000, 0),
          makeSample(-7.555123, 110.824456, baseTime + 2500, 0),
          makeSample(-7.555123, 110.824456, baseTime + 4000, 0),
          makeSample(-7.555123, 110.824456, baseTime + 5500, 0),
        ],
      },
    });
    expect(res.score).toBe(55);
    expect(res.flagged).toBe(true);
    expect(res.signals.map((s) => s.code)).toEqual(
      expect.arrayContaining(['ZERO_OR_PERFECT_ACCURACY', 'STATIC_COORDINATES']),
    );
  });

  it('scores REPEATED_EXACT_COORDS +30 for 1 prior day and +50 (flagged) for >= 2 prior days', () => {
    const oneDay = evaluateGpsSpoof({
      latitude: -7.554911,
      longitude: 110.824305,
      accuracy: 14,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime,
      priorUserPoints: [{ date: '2026-12-03', latitude: -7.554911, longitude: 110.824305 }],
    });
    expect(oneDay.score).toBe(30);
    expect(oneDay.flagged).toBe(false);

    const twoDays = evaluateGpsSpoof({
      latitude: -7.554911,
      longitude: 110.824305,
      accuracy: 14,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime,
      priorUserPoints: [
        { date: '2026-12-02', latitude: -7.554911, longitude: 110.824305 },
        { date: '2026-12-03', latitude: -7.554911, longitude: 110.824305 },
      ],
    });
    expect(twoDays.score).toBe(50);
    expect(twoDays.flagged).toBe(true);
  });

  it('flags SHARED_EXACT_COORDS when another student submits the exact same point today', () => {
    const res = evaluateGpsSpoof({
      latitude: -7.554911,
      longitude: 110.824305,
      accuracy: 15,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime,
      otherUsersTodayPoints: [
        { userId: 99, latitude: -7.554911, longitude: 110.824305 },
      ],
    });
    expect(res.score).toBe(45);
    expect(res.flagged).toBe(true);
    expect(res.signals.map((s) => s.code)).toContain('SHARED_EXACT_COORDS');
  });

  it('detects STALE_OR_FUTURE_TIMESTAMP relative to capturedAtMs', () => {
    const stale = evaluateGpsSpoof({
      latitude: -7.554911,
      longitude: 110.824305,
      accuracy: 15,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime + 10 * 60_000,
      telemetry: {
        apiTampered: false,
        samples: [makeSample(-7.554911, 110.824305, baseTime, 15)],
      },
    });
    expect(stale.signals.map((s) => s.code)).toContain('STALE_OR_FUTURE_TIMESTAMP');

    const future = evaluateGpsSpoof({
      latitude: -7.554911,
      longitude: 110.824305,
      accuracy: 15,
      schoolLat,
      schoolLng,
      capturedAtMs: baseTime,
      telemetry: {
        apiTampered: false,
        samples: [makeSample(-7.554911, 110.824305, baseTime + 5 * 60_000, 15)],
      },
    });
    expect(future.signals.map((s) => s.code)).toContain('STALE_OR_FUTURE_TIMESTAMP');
  });

  it('maps risk levels and parses spoof signals safely', () => {
    expect(getSpoofRiskLevel(0)).toBe('NORMAL');
    expect(getSpoofRiskLevel(SPOOF_SUSPECT_THRESHOLD)).toBe('SUSPECT');
    expect(getSpoofRiskLevel(SPOOF_HIGH_THRESHOLD)).toBe('HIGH');

    expect(parseSpoofSignals(null)).toEqual([]);
    expect(parseSpoofSignals('not-json')).toEqual([]);
    expect(
      parseSpoofSignals(
        JSON.stringify([
          { code: 'EXACT_SCHOOL_PIN', points: 35, label: 'Pin', detail: 'Detail' },
        ]),
      ),
    ).toHaveLength(1);
  });
});
