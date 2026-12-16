'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  CheckCircle2,
  Compass,
  ExternalLink,
  MapPin,
  RefreshCw,
  ScanFace,
} from 'lucide-react';
import { SchoolDayBanner } from '@/components/SchoolDayBanner';
import { AppShell } from '@/components/AppShell';
import {
  FaceAttendanceCamera,
} from '@/components/FaceAttendanceCamera';
import { GeofenceMap } from '@/components/GeofenceMap';
import { StatusBadge } from '@/components/StatusBadge';
import { calculateDistanceMeters } from '@siabdi/core/geo';
import type { GpsClientTelemetry, GpsSample } from '@siabdi/core/gps-spoof';
import { useCurrentUser } from '@/lib/use-current-user';
import { usePendingAttendance } from '@/lib/pending-attendance';
import type { AttendanceSessionInfo, AttendanceSubmitSuccess } from '@siabdi/core/attendance-session';

function detectGeolocationApiTampering(): boolean {
  try {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return false;
    const geo = navigator.geolocation;
    if (
      Object.prototype.hasOwnProperty.call(geo, 'getCurrentPosition') ||
      Object.prototype.hasOwnProperty.call(geo, 'watchPosition')
    ) {
      return true;
    }
    const getPosStr = Function.prototype.toString.call(geo.getCurrentPosition);
    const watchPosStr = Function.prototype.toString.call(geo.watchPosition);
    return !getPosStr.includes('[native code]') || !watchPosStr.includes('[native code]');
  } catch {
    return false;
  }
}

export default function SiswaAbsenPage() {
  const { data: me, loading } = useCurrentUser();
  const queue = usePendingAttendance(me?.user.id);
  const [session, setSession] = useState<AttendanceSessionInfo | null>(null);
  const [selectedMode, setMode] = useState<'IN' | 'OUT' | null>(null);
  const gpsSamplesRef = useRef<GpsSample[]>([]);
  const [gps, setGps] = useState<{
    lat: number | null;
    lng: number | null;
    accuracy: number | null;
    error: string | null;
    loading: boolean;
  }>({ lat: null, lng: null, accuracy: null, error: null, loading: true });

  const recordGpsSample = useCallback((pos: GeolocationPosition) => {
    const sample: GpsSample = {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
      altitude: pos.coords.altitude ?? null,
      altitudeAccuracy: pos.coords.altitudeAccuracy ?? null,
      speed: pos.coords.speed ?? null,
      heading: pos.coords.heading ?? null,
      timestamp: pos.timestamp || Date.now(),
    };
    const prev = gpsSamplesRef.current;
    const last = prev[prev.length - 1];
    if (
      last &&
      last.timestamp === sample.timestamp &&
      last.latitude === sample.latitude &&
      last.longitude === sample.longitude
    ) {
      return;
    }
    gpsSamplesRef.current = [...prev.slice(-9), sample];
  }, []);

  const getGpsTelemetry = useCallback((): GpsClientTelemetry => {
    return {
      samples: [...gpsSamplesRef.current],
      apiTampered: detectGeolocationApiTampering(),
    };
  }, []);

  const [submitted, setSubmitted] = useState<AttendanceSubmitSuccess | null>(null);
  const successResult = submitted ?? queue.result;
  const attendance = successResult ?? session;
  const todayRecord = attendance?.todayRecord;
  const activeDuty = attendance?.activeExternalDuty ?? me?.activeExternalDuty ?? null;
  const isExternalDuty = Boolean(activeDuty);
  const mode = isExternalDuty
    ? 'IN'
    : (selectedMode ?? (todayRecord?.checkInTime && !todayRecord.checkOutTime ? 'OUT' : 'IN'));

  const refreshGps = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGps({
        lat: null,
        lng: null,
        accuracy: null,
        error: 'Perangkat tidak mendukung Geolocation GPS.',
        loading: false,
      });
      return;
    }

    setGps((prev) => ({ ...prev, loading: true, error: null }));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        recordGpsSample(pos);
        setGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
          error: null,
          loading: false,
        });
      },
      (err) => {
        setGps({
          lat: null,
          lng: null,
          accuracy: null,
          error:
            err.code === 1
              ? 'Izin lokasi ditolak. Aktifkan izin lokasi di pengaturan browser.'
              : 'Gagal mendapatkan sinyal GPS. Coba lagi di area terbuka.',
          loading: false,
        });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  }, [recordGpsSample]);

  useEffect(() => {
    refreshGps();
    if (!('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        recordGpsSample(pos);
        setGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
          error: null,
          loading: false,
        });
      },
      () => {
        // Keep last state; manual refresh remains available
      },
      { enableHighAccuracy: true, maximumAge: 2000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [refreshGps, recordGpsSample]);

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat halaman absensi...
      </div>
    );
  }

  const distanceMeters =
    gps.lat !== null && gps.lng !== null
      ? Math.round(
          calculateDistanceMeters(
            gps.lat,
            gps.lng,
            me.school.latitude,
            me.school.longitude,
          ),
        )
      : null;

  const insideGeofence =
    distanceMeters !== null && distanceMeters <= me.school.radiusMeters;

  const todayStatus = attendance?.todayStatus ?? me.todayStatus;
  const attendanceClosed =
    !isExternalDuty && attendance && (!todayStatus.isOpen || todayStatus.isManuallyLocked);
  const alreadyComplete = isExternalDuty
    ? Boolean(todayRecord?.checkInTime)
    : Boolean(todayRecord?.checkInTime && todayRecord?.checkOutTime);
  const onLeaveToday =
    todayRecord?.status === 'SAKIT' || todayRecord?.status === 'IZIN';

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Portal Siswa', 'Absen Wajah']}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
              {isExternalDuty ? 'ABSENSI 1X TUGAS LUAR · BEBAS GEOFENCE' : 'VERIFIKASI BIOMETRIK & GEOFENCE'}
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
              {isExternalDuty
                ? 'Absen Masuk Tugas Luar'
                : `Absensi ${mode === 'IN' ? 'Masuk' : 'Pulang'} Sekolah`}
            </h1>
          </div>

          {!isExternalDuty && (
            <div className="inline-flex rounded-[9px] border border-[#dfe7e1] bg-white p-1">
              <button
                type="button"
                onClick={() => setMode('IN')}
                className={`rounded-[7px] px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  mode === 'IN'
                    ? 'bg-[#154d42] text-white'
                    : 'text-[#586b60] hover:text-[#15372b]'
                }`}
              >
                Absen Masuk
              </button>
              <button
                type="button"
                onClick={() => setMode('OUT')}
                className={`rounded-[7px] px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  mode === 'OUT'
                    ? 'bg-[#154d42] text-white'
                    : 'text-[#586b60] hover:text-[#15372b]'
                }`}
              >
                Absen Pulang
              </button>
            </div>
          )}
        </div>

        {activeDuty && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#d6cbed] bg-[#f7f4fc] px-4 py-3.5 text-xs text-[#4c2e85]">
            <div className="flex items-start gap-2.5">
              <Briefcase className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-sm text-[#15372b]">
                  Tugas Luar Aktif: {activeDuty.title}
                </div>
                <div className="mt-0.5 text-[#586b60]">
                  {activeDuty.startDate === activeDuty.endDate
                    ? activeDuty.startDate
                    : `${activeDuty.startDate} s.d. ${activeDuty.endDate}`}
                  {activeDuty.location ? ` · ${activeDuty.location}` : ''} · Cukup absen masuk
                  1x tanpa absen pulang, keterlambatan, atau geofence.
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeDuty.documentPath && (
                <a
                  href={`/api/uploads/${activeDuty.documentPath}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-[7px] border border-[#d6cbed] bg-white px-3 py-1.5 font-bold text-[#4c2e85] hover:bg-[#efeaf9]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Surat Tugas
                </a>
              )}
              <Link
                href="/siswa/tugas-luar"
                className="inline-flex items-center gap-1 rounded-[7px] border border-[#dce4de] bg-white px-3 py-1.5 font-semibold text-[#15372b] hover:bg-[#f0f5ed]"
              >
                Panel Tugas Luar
              </Link>
            </div>
          </div>
        )}

        {!isExternalDuty && (
          <SchoolDayBanner status={todayStatus} year={me.activeAcademicYear?.name} />
        )}
        {queue.message && (
          <div role="status" className="rounded-[10px] border border-[#eadbb8] bg-[#faf7ec] px-4 py-3 text-sm text-[#735018]">
            {queue.message}
            {!queue.waiting && (
              <button type="button" className="ml-3 underline" onClick={queue.dismiss}>Tutup</button>
            )}
          </div>
        )}
        {queue.waiting || queue.checking || attendanceClosed ? null : !me.faceProfile.enrolled ? (
          <div className="rounded-[14px] border border-[#eadbb8] bg-[#faf7ec] p-6 text-center space-y-3">
            <ScanFace className="mx-auto h-10 w-10 text-[#9c6919]" />
            <h2 className="font-display text-lg font-bold text-[#15372b]">
              Anda Belum Mendaftarkan Wajah
            </h2>
            <p className="text-sm text-[#586b60] max-w-md mx-auto">
              Silakan daftarkan 3 sampel wajah terlebih dahulu sebelum melakukan
              absensi masuk atau pulang.
            </p>
            <Link
              href="/siswa/daftar-wajah"
              className="inline-flex items-center gap-2 rounded-[8px] bg-[#154d42] px-5 py-2.5 text-sm font-bold text-white"
            >
              Buka Pendaftaran Wajah
            </Link>
          </div>
        ) : successResult ? (
          <div className="rounded-[14px] border border-[#b9d4b3] bg-white p-7 text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#edf5ea] text-[#1c5439]">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-extrabold text-[#15372b]">
                Absen {successResult.type === 'IN' ? 'Masuk' : 'Pulang'} Berhasil!
              </h2>
              <p className="mt-1 text-sm text-[#586b60]">
                {successResult.status === 'TUGAS_LUAR'
                  ? 'Absen masuk Tugas Luar berhasil tercatat (1x tanpa perlu absen pulang).'
                  : 'Kehadiran Anda telah diverifikasi wajah & lokasi di server.'}
              </p>
            </div>
            <div className="mx-auto grid max-w-md grid-cols-3 gap-3 text-xs">
              <div className="rounded-[10px] bg-[#f6f8f7] p-3">
                <div className="text-[#586b60]">Status</div>
                <div className="mt-1">
                  <StatusBadge status={successResult.status} />
                </div>
              </div>
              <div className="rounded-[10px] bg-[#f6f8f7] p-3">
                <div className="text-[#586b60]">Jarak Sekolah</div>
                <div className="mt-1 font-display text-base font-bold text-[#15372b] tabular-nums">
                  {successResult.status === 'TUGAS_LUAR'
                    ? 'Bebas Geofence'
                    : successResult.distanceMeters !== null
                      ? `${successResult.distanceMeters} m`
                      : '-'}
                </div>
              </div>
              <div className="rounded-[10px] bg-[#f6f8f7] p-3">
                <div className="text-[#586b60]">Kemiripan</div>
                <div className="mt-1 font-display text-base font-bold text-[#15372b] tabular-nums">
                  {successResult.confidencePercent}%
                </div>
              </div>
            </div>
            <div className="pt-2">
              <Link
                href="/siswa"
                className="inline-flex rounded-[8px] bg-[#154d42] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#226351]"
              >
                Kembali ke Beranda
              </Link>
            </div>
          </div>
        ) : alreadyComplete || onLeaveToday ? (
          <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-6 text-center space-y-2">
            <StatusBadge status={todayRecord?.status || 'HADIR'} />
            <h2 className="font-display text-lg font-bold text-[#15372b]">
              {onLeaveToday
                ? `Anda tercatat ${todayRecord?.status} hari ini`
                : isExternalDuty
                  ? 'Absen Masuk Tugas Luar Hari Ini Sudah Selesai'
                  : 'Absensi Masuk dan Pulang Hari Ini Sudah Selesai'}
            </h2>
            <p className="text-sm text-[#586b60]">
              {isExternalDuty
                ? `Masuk tercatat pukul ${todayRecord?.checkInTime || '-'} · Tidak perlu absen pulang.`
                : `Masuk: ${todayRecord?.checkInTime || '-'} · Pulang: ${todayRecord?.checkOutTime || '-'}`}
            </p>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left: Camera & Liveness */}
            <div className="lg:col-span-7">
              <FaceAttendanceCamera
                userId={me.user.id}
                mode={mode}
                gpsReady={isExternalDuty || insideGeofence}
                bypassGeofence={isExternalDuty}
                latitude={gps.lat}
                longitude={gps.lng}
                accuracy={gps.accuracy}
                getGpsTelemetry={getGpsTelemetry}
                onSessionInfo={setSession}
                onSuccess={setSubmitted}
              />
            </div>

            {/* Right: GPS & Geofence Map */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-display text-sm font-bold text-[#15372b]">
                    <MapPin className="h-4 w-4 text-[#245b43]" />
                    {isExternalDuty ? 'Status Lokasi (Bebas Geofence)' : 'Status Radius Lokasi'}
                  </div>
                  <button
                    type="button"
                    onClick={refreshGps}
                    className="inline-flex items-center gap-1 rounded-[6px] border border-[#dce4de] px-2.5 py-1 text-xs font-semibold text-[#15372b] hover:bg-[#f0f5ed] cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Perbarui GPS
                  </button>
                </div>

                {isExternalDuty ? (
                  <div className="rounded-[10px] border border-[#d6cbed] bg-[#f7f4fc] p-3 text-xs text-[#4c2e85]">
                    <div className="font-bold text-sm">
                      Mode Tugas Luar · Geofence Dinonaktifkan
                    </div>
                    <div className="mt-1 tabular-nums">
                      Anda dapat melakukan absen masuk 1x dari lokasi kegiatan mana pun
                      {distanceMeters !== null ? ` (jarak ke sekolah ±${distanceMeters} m)` : ''}.
                    </div>
                  </div>
                ) : gps.error ? (
                  <div className="rounded-[8px] border border-[#ebc6c2] bg-[#f9ebe8] p-3 text-xs font-medium text-[#8b352c]">
                    {gps.error}
                  </div>
                ) : gps.loading && distanceMeters === null ? (
                  <div className="flex items-center gap-2 rounded-[8px] bg-[#f6f8f7] p-3 text-xs text-[#586b60]">
                    <Compass className="h-4 w-4 animate-spin" />
                    Mencari koordinat GPS perangkat...
                  </div>
                ) : (
                  <div
                    className={`rounded-[10px] border p-3 text-xs ${
                      insideGeofence
                        ? 'border-[#b9d4b3] bg-[#edf5ea] text-[#1c5439]'
                        : 'border-[#ebc6c2] bg-[#f9ebe8] text-[#8b352c]'
                    }`}
                  >
                    <div className="font-bold text-sm">
                      {insideGeofence
                        ? 'Di Dalam Area Sekolah'
                        : 'Di Luar Area Sekolah'}
                    </div>
                    <div className="mt-1 tabular-nums">
                      Jarak ke sekolah: <strong>{distanceMeters} m</strong> (batas{' '}
                      {me.school.radiusMeters} m) · Akurasi ±{gps.accuracy ?? '-'} m
                    </div>
                  </div>
                )}

                <GeofenceMap
                  mode="viewer"
                  schoolLat={me.school.latitude}
                  schoolLng={me.school.longitude}
                  radiusMeters={me.school.radiusMeters}
                  studentLat={gps.lat}
                  studentLng={gps.lng}
                  studentAccuracy={gps.accuracy}
                  heightClass="h-[260px]"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
