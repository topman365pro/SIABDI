const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Menghitung jarak antara dua koordinat GPS menggunakan formula Haversine (dalam meter).
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export interface GeofenceCheckInput {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  schoolLat: number;
  schoolLng: number;
  radiusMeters: number;
  maxGpsAccuracyMeters: number;
}

export interface GeofenceCheckResult {
  allowed: boolean;
  distanceMeters: number;
  reason?: string;
}

export function validateGeofence(input: GeofenceCheckInput): GeofenceCheckResult {
  const {
    latitude,
    longitude,
    accuracy,
    schoolLat,
    schoolLng,
    radiusMeters,
    maxGpsAccuracyMeters,
  } = input;

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return {
      allowed: false,
      distanceMeters: Infinity,
      reason: 'Koordinat GPS tidak valid.',
    };
  }

  const distanceMeters = Math.round(
    calculateDistanceMeters(latitude, longitude, schoolLat, schoolLng),
  );

  if (
    accuracy !== undefined &&
    accuracy !== null &&
    maxGpsAccuracyMeters > 0 &&
    (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > maxGpsAccuracyMeters)
  ) {
    return {
      allowed: false,
      distanceMeters,
      reason: `Akurasi GPS terlalu rendah (±${Math.round(Number(accuracy) || 0)} m, batas maksimal ${maxGpsAccuracyMeters} m). Pastikan GPS aktif di area terbuka.`,
    };
  }

  if (distanceMeters > radiusMeters) {
    return {
      allowed: false,
      distanceMeters,
      reason: `Anda berada di luar area sekolah (${distanceMeters} m dari titik sekolah, batas radius ${radiusMeters} m).`,
    };
  }

  return {
    allowed: true,
    distanceMeters,
  };
}
