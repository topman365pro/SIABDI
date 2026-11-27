import { describe, expect, it } from 'vitest';
import { calculateDistanceMeters, validateGeofence } from '@/lib/geo';

describe('geo utilities', () => {
  const schoolLat = -7.5546;
  const schoolLng = 110.8241;

  it('returns 0 meters for identical coordinates', () => {
    expect(calculateDistanceMeters(schoolLat, schoolLng, schoolLat, schoolLng)).toBe(0);
  });

  it('computes ~111 km per 1 degree latitude at equator/Surakarta', () => {
    const d = calculateDistanceMeters(schoolLat, schoolLng, schoolLat + 1, schoolLng);
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(112_500);
  });

  it('allows coordinates inside geofence radius with acceptable accuracy', () => {
    const res = validateGeofence({
      latitude: -7.5549,
      longitude: 110.8243,
      accuracy: 25,
      schoolLat,
      schoolLng,
      radiusMeters: 150,
      maxGpsAccuracyMeters: 250,
    });
    expect(res.allowed).toBe(true);
    expect(res.distanceMeters).toBeLessThan(150);
  });

  it('rejects coordinates outside geofence radius', () => {
    const res = validateGeofence({
      latitude: -7.56,
      longitude: 110.83,
      accuracy: 20,
      schoolLat,
      schoolLng,
      radiusMeters: 150,
      maxGpsAccuracyMeters: 250,
    });
    expect(res.allowed).toBe(false);
    expect(res.distanceMeters).toBeGreaterThan(150);
    expect(res.reason).toContain('di luar area sekolah');
  });

  it('rejects low-accuracy GPS readings', () => {
    const res = validateGeofence({
      latitude: schoolLat,
      longitude: schoolLng,
      accuracy: 600,
      schoolLat,
      schoolLng,
      radiusMeters: 150,
      maxGpsAccuracyMeters: 250,
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain('Akurasi GPS terlalu rendah');
  });

  it('rejects out-of-range coordinates', () => {
    const res = validateGeofence({
      latitude: 95,
      longitude: 200,
      accuracy: 10,
      schoolLat,
      schoolLng,
      radiusMeters: 150,
      maxGpsAccuracyMeters: 250,
    });
    expect(res.allowed).toBe(false);
  });
});
