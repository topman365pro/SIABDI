'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  CalendarClock,
  Camera,
  FileCheck2,
  FileText,
  MapPin,
  ScanFace,
} from 'lucide-react';
import { SchoolDayBanner } from '@/components/SchoolDayBanner';
import type { SchoolDayStatus } from '@siabdi/core/attendance-rules';
import type { ActiveExternalDutyInfo } from '@siabdi/core/types';
import { AppShell } from '@/components/AppShell';
import { LiveClock } from '@/components/LiveClock';
import { StatusBadge } from '@/components/StatusBadge';
import { useCurrentUser } from '@/lib/use-current-user';
import { usePendingAttendance } from '@/lib/pending-attendance';

interface MyAttendancePayload {
  today: string;
  todayStatus: SchoolDayStatus;
  activeExternalDuty?: ActiveExternalDutyInfo | null;
  faceEnrolled: boolean;
  todayRecord: {
    status: string;
    checkInTime: string | null;
    checkOutTime: string | null;
    checkInDistanceM: number | null;
    lateMinutes: number;
  } | null;
  summary: {
    hadir: number;
    terlambat: number;
    tugasLuar: number;
    sakit: number;
    izin: number;
    alpha: number;
  };
  records: Array<{
    id: number;
    date: string;
    status: string;
    checkInTime: string | null;
    checkOutTime: string | null;
    lateMinutes: number;
    checkInDistanceM: number | null;
  }>;
  settings: {
    checkInStart: string;
    lateThreshold: string;
    checkOutStart: string;
    radiusMeters: number;
  };
}

export default function SiswaHomePage() {
  const { data: me, loading: meLoading } = useCurrentUser();
  const queue = usePendingAttendance(me?.user.id);
  const [att, setAtt] = useState<MyAttendancePayload | null>(null);

  useEffect(() => {
    fetch('/api/attendance/me', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setAtt(d);
      }).catch(() => {});
  }, [queue.result]);

  useEffect(() => {
    if (!me?.faceProfile.enrolled || !navigator.onLine) return;
    const preloadTimer = setTimeout(() => {
      import('@/lib/face-client')
        .then((m) => m.preloadAllFaceModels('/models'))
        .catch(() => {});
      import('leaflet').catch(() => {});
    }, 800);
    return () => clearTimeout(preloadTimer);
  }, [me?.faceProfile.enrolled]);

  if (meLoading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat portal siswa...
      </div>
    );
  }

  const todayRec = att?.todayRecord;
  const activeDuty = att?.activeExternalDuty ?? me.activeExternalDuty ?? null;
  const isExternalDuty = Boolean(activeDuty);
  const needsCheckIn = !todayRec || (isExternalDuty && !todayRec.checkInTime);
  const todayStatus = att?.todayStatus ?? me.todayStatus;
  const attendanceClosed = !isExternalDuty && (!todayStatus.isOpen || todayStatus.isManuallyLocked);
  const needsCheckOut = !isExternalDuty && Boolean(todayRec?.checkInTime && !todayRec?.checkOutTime);
  const doneToday = isExternalDuty
    ? Boolean(todayRec?.checkInTime)
    : Boolean(todayRec?.checkInTime && todayRec?.checkOutTime);

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Portal Siswa', 'Beranda']}
    >
      {(queue.message || queue.result) && (
        <div role="status" className="mb-4 rounded-[10px] border border-[#eadbb8] bg-[#faf7ec] px-4 py-3 text-sm text-[#735018]">
          {queue.message ?? 'Data absen berhasil dikirim.'}
        </div>
      )}
      <div className="space-y-6">
        {/* Header Row */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
              KEHADIRAN HARIAN · {me.user.className || 'SISWA'}
            </div>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold tracking-[-0.04em] text-[#15372b]">
              Halo, {me.user.name.split(' ')[0]}.
            </h1>
            <p className="mt-0.5 text-sm text-[#586b60]">
              Batas tepat waktu masuk pukul {me.school.lateThreshold} · Pulang mulai{' '}
              {me.school.checkOutStart}.
            </p>
          </div>
          <LiveClock timezone={me.school.timezone} />
        </div>

        <SchoolDayBanner status={todayStatus} year={me.activeAcademicYear?.name} />

        {/* Face Enrollment Warning Banner if not enrolled */}
        {!me.faceProfile.enrolled && (
          <div className="flex flex-col justify-between gap-3 rounded-[14px] border border-[#eadbb8] bg-[#faf7ec] p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 shrink-0 text-[#9c6919] mt-0.5" />
              <div>
                <div className="font-display text-sm font-bold text-[#15372b]">
                  Profil Wajah Belum Terdaftar
                </div>
                <p className="text-xs text-[#586b60]">
                  Lakukan pendaftaran wajah 3 pose satu kali sebelum dapat melakukan
                  absensi masuk dan pulang.
                </p>
              </div>
            </div>
            <Link
              href="/siswa/daftar-wajah"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[7px] bg-[#154d42] px-4 py-2 text-xs font-bold text-white hover:bg-[#226351]"
            >
              <ScanFace className="h-4 w-4 text-[#d5f386]" />
              Daftar Wajah Sekarang
            </Link>
          </div>
        )}

        {/* Dayline-inspired Hero Status Card + Quick Actions */}
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 smansa-hero-card rounded-[14px] p-6 text-white flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.11em] text-[#d5f386]">
                  <span className="h-2 w-2 rounded-full bg-[#d5f386]" />
                  STATUS HARI INI
                </span>
                <span className="rounded-full border border-white/20 bg-white/10 px-3 py-0.5 text-xs font-medium">
                  {att?.today || 'Hari Ini'}
                </span>
              </div>

              <div className="mt-4">
                <h2 className="font-display text-2xl font-extrabold tracking-[-0.03em]">
                  {attendanceClosed
                    ? 'Absensi hari ini ditutup'
                    : isExternalDuty
                      ? doneToday
                        ? 'Absen Masuk Tugas Luar Selesai'
                        : `Tugas Luar · ${activeDuty?.title}`
                      : needsCheckIn
                        ? 'Belum Absen Masuk'
                        : doneToday
                          ? 'Absensi Hari Ini Lengkap'
                          : todayRec?.status === 'SAKIT' || todayRec?.status === 'IZIN'
                            ? `Tercatat ${todayRec.status}`
                            : 'Sudah Absen Masuk'}
                </h2>
                <p className="mt-1 text-sm text-white/80">
                  {attendanceClosed
                    ? todayStatus.title
                    : isExternalDuty
                      ? todayRec?.checkInTime
                        ? `Absen masuk tercatat pukul ${todayRec.checkInTime} · Tidak perlu absen pulang.`
                        : 'Bebas geofence & keterlambatan. Cukup absen masuk 1x (tidak tercatat alpha bila berhalangan).'
                      : todayRec?.checkInTime
                        ? `Masuk pukul ${todayRec.checkInTime}${todayRec.lateMinutes > 0 ? ` (terlambat ${todayRec.lateMinutes} menit)` : ''} · Jarak ${todayRec.checkInDistanceM ?? '-'} m`
                        : 'Pastikan Anda berada dalam radius sekolah untuk absensi wajah.'}
                </p>
                {todayRec?.checkOutTime && (
                  <p className="mt-0.5 text-sm text-[#d5f386]">
                    Pulang tercatat pukul {todayRec.checkOutTime}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-6 space-y-3">
              <div className="h-1.5 w-full rounded-full bg-white/15">
                <div
                  className="h-1.5 rounded-full bg-[#d5f386] transition-all"
                  style={{
                    width: doneToday
                      ? '100%'
                      : todayRec || isExternalDuty
                        ? '55%'
                        : '10%',
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {!attendanceClosed && me.faceProfile.enrolled && (needsCheckIn || needsCheckOut) && (
                  <a
                    href="/siswa/absen"
                    className="inline-flex items-center gap-2 rounded-[7px] bg-[#d5f386] px-4 py-2.5 text-sm font-bold text-[#15372b] hover:bg-[#e6ef9d]"
                  >
                    <Camera className="h-4 w-4" />
                    {needsCheckOut
                      ? 'Absen Pulang Sekarang'
                      : isExternalDuty
                        ? 'Absen Masuk Tugas Luar (1x)'
                        : 'Absen Masuk Sekarang'}
                    <ArrowRight className="h-4 w-4" />
                  </a>
                )}
                {!me.faceProfile.enrolled && (
                  <Link
                    href="/siswa/daftar-wajah"
                    className="inline-flex items-center gap-2 rounded-[7px] bg-[#d5f386] px-4 py-2.5 text-sm font-bold text-[#15372b]"
                  >
                    <ScanFace className="h-4 w-4" />
                    Daftarkan Wajah
                  </Link>
                )}
                {isExternalDuty ? (
                  <>
                    <Link
                      href="/siswa/tugas-luar"
                      className="inline-flex items-center gap-2 rounded-[7px] border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
                    >
                      <Briefcase className="h-4 w-4" />
                      Panel Tugas Luar
                    </Link>
                    {activeDuty?.documentPath && (
                      <a
                        href={`/api/uploads/${activeDuty.documentPath}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-[7px] border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
                      >
                        <FileText className="h-4 w-4" />
                        Surat Tugas
                      </a>
                    )}
                  </>
                ) : (
                  <Link
                    href="/siswa/izin"
                    className="inline-flex items-center gap-2 rounded-[7px] border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
                  >
                    <FileCheck2 className="h-4 w-4" />
                    Ajukan Sakit / Izin
                  </Link>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#586b60]">
                  Ringkasan Bulan Ini
                </span>
                <MapPin className="h-4 w-4 text-[#245b43]" />
              </div>
              <div className="mt-3 grid grid-cols-5 gap-2 text-center">
                <div className="rounded-[8px] bg-[#edf5ea] p-2">
                  <div className="font-display text-lg font-extrabold text-[#1c5439] tabular-nums">
                    {att?.summary.hadir ?? 0}
                  </div>
                  <div className="text-[11px] font-semibold text-[#1c5439]">Hadir</div>
                </div>
                <div className="rounded-[8px] bg-[#faf2df] p-2">
                  <div className="font-display text-lg font-extrabold text-[#7a4f13] tabular-nums">
                    {att?.summary.terlambat ?? 0}
                  </div>
                  <div className="text-[11px] font-semibold text-[#7a4f13]">Telat</div>
                </div>
                <div className="rounded-[8px] bg-[#ede9f8] p-2">
                  <div className="font-display text-lg font-extrabold text-[#4c2e85] tabular-nums">
                    {att?.summary.tugasLuar ?? 0}
                  </div>
                  <div className="text-[11px] font-semibold text-[#4c2e85]">Tugas</div>
                </div>
                <div className="rounded-[8px] bg-[#e7f0f4] p-2">
                  <div className="font-display text-lg font-extrabold text-[#27556b] tabular-nums">
                    {(att?.summary.sakit ?? 0) + (att?.summary.izin ?? 0)}
                  </div>
                  <div className="text-[11px] font-semibold text-[#27556b]">S/I</div>
                </div>
                <div className="rounded-[8px] bg-[#f3e8e9] p-2">
                  <div className="font-display text-lg font-extrabold text-[#7d2934] tabular-nums">
                    {att?.summary.alpha ?? 0}
                  </div>
                  <div className="text-[11px] font-semibold text-[#7d2934]">Alpha</div>
                </div>
              </div>
            </div>

            <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-5 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#586b60]">
                  Profil Biometrik
                </div>
                <div className="mt-1 font-display text-base font-bold text-[#15372b]">
                  {me.faceProfile.enrolled
                    ? `Aktif (${me.faceProfile.sampleCount} sampel)`
                    : 'Belum Terdaftar'}
                </div>
                <div className="text-xs text-[#586b60]">
                  Radius geofence: {me.school.radiusMeters} meter
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href="/siswa/daftar-wajah"
                  className="rounded-[7px] border border-[#dce4de] bg-[#f8faf9] px-3 py-2 text-xs font-semibold text-[#15372b] hover:bg-[#edf3ed]"
                >
                  Kelola
                </Link>
                <Link
                  href="/siswa/kata-sandi"
                  className="rounded-[7px] border border-[#dce4de] bg-white px-3 py-2 text-xs font-semibold text-[#586b60] hover:bg-[#edf3ed] hover:text-[#15372b]"
                >
                  Ganti Sandi
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Attendance */}
        <div className="rounded-[14px] border border-[#dfe7e1] bg-white">
          <div className="flex items-center justify-between border-b border-[#e7ece9] px-5 py-4">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#245b43]" />
              <h3 className="font-display text-base font-bold text-[#15372b]">
                Riwayat Kehadiran Terbaru
              </h3>
            </div>
            <Link
              href="/siswa/riwayat"
              className="text-xs font-bold text-[#245b43] hover:underline"
            >
              Lihat semua →
            </Link>
          </div>
          <div className="divide-y divide-[#f0f3f1]">
            {att?.records && att.records.length > 0 ? (
              att.records.slice(0, 6).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-sm"
                >
                  <div>
                    <div className="font-semibold text-[#15372b] tabular-nums">
                      {r.date}
                    </div>
                    <div className="text-xs text-[#586b60] tabular-nums">
                      Masuk: {r.checkInTime || '-'} · Pulang: {r.checkOutTime || '-'}
                      {r.checkInDistanceM !== null
                        ? ` · Jarak ${Math.round(r.checkInDistanceM)} m`
                        : ''}
                    </div>
                  </div>
                  <StatusBadge status={r.status} />
                </div>
              ))
            ) : (
              <div className="px-5 py-8 text-center text-sm text-[#586b60]">
                Belum ada catatan kehadiran pada bulan ini.
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
