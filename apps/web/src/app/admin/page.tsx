'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Briefcase, Eye, ScanFace, Settings, ShieldAlert, Users } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { SpoofRiskBadge, StatusBadge } from '@/components/StatusBadge';
import { TrendChart, type TrendPoint } from '@/components/TrendChart';
import { useCurrentUser } from '@/lib/use-current-user';
import {
  AttendanceDetailModal,
  type AttendanceInspectTarget,
} from '@/components/AttendanceDetailModal';
import type { SpoofReviewStatus, SpoofSignal } from '@siabdi/core/gps-spoof';

import { Feedback, Field, buttonClass, inputClass, panelClass, primaryClass, requestJson } from '@/components/AcademicAdminUI';
import { SchoolDayBanner } from '@/components/SchoolDayBanner';
import type { AcademicYear, AttendanceStatus, CalendarEvent } from '@siabdi/db/schema';
import type { SchoolDayStatus } from '@siabdi/core/attendance-rules';

const correctionStatuses: AttendanceStatus[] = ['HADIR', 'TERLAMBAT', 'TUGAS_LUAR', 'SAKIT', 'IZIN', 'ALPHA'];
const unmarkedLimit = 25;

interface AdminSummaryPayload {
  today: string;
  selectedDate: string;
  todayStatus: SchoolDayStatus;
  selectedStatus: SchoolDayStatus;
  activeAcademicYear: AcademicYear | null;
  upcomingEvents: CalendarEvent[];
  classes: { id: number; name: string; gradeLevel: string }[];
  unmarkedStudents: { userId: number; name: string; identifier: string; className: string }[];
  kpis: {
    totalStudents: number;
    presentToday: number;
    hadirToday: number;
    terlambatToday: number;
    tugasLuarToday: number;
    sakitToday: number;
    izinToday: number;
    belumAbsenToday: number;
    attendanceRateToday: number;
    pendingLeavesCount: number;
    faceEnrolledCount: number;
    spoofFlaggedCount: number;
    spoofTotalToday: number;
  };
  trend: TrendPoint[];
  classBreakdown: Array<{
    classId: number;
    className: string;
    totalStudents: number;
    presentToday: number;
    rate: number;
  }>;
  recentActivity: Array<{
    id: number;
    name: string;
    identifier: string;
    className: string;
    status: string;
    checkInTime: string | null;
    distanceMeters: number | null;
    spoofFlagged?: boolean;
    spoofScore?: number;
    spoofReviewStatus?: SpoofReviewStatus | null;
  }>;
  spoofAlerts: Array<
    AttendanceInspectTarget & {
      recordId: number;
      spoofFlagged: boolean;
      spoofScore: number;
      spoofSignals: SpoofSignal[];
      spoofReviewStatus: SpoofReviewStatus;
    }
  >;
}

export default function AdminDashboardPage() {
  const { data: me, loading } = useCurrentUser();
  const [summary, setSummary] = useState<AdminSummaryPayload | null>(null);

  const [date, setDate] = useState('');
  const [grade, setGrade] = useState('');
  const [classId, setClassId] = useState('');
  const [selection, setSelection] = useState<number[]>([]);
  const [correction, setCorrection] = useState<AttendanceStatus>('IZIN');
  const [rosterPage, setRosterPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loadedQuery, setLoadedQuery] = useState('');
  const queryKey = JSON.stringify([date, grade, classId, refresh]);
  const isLoadingScope = loadedQuery !== queryKey;
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [inspecting, setInspecting] = useState<AttendanceInspectTarget | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ includeUnmarked: 'true' });
    if (date) params.set('date', date);
    if (grade) params.set('gradeLevel', grade);
    if (classId) params.set('classId', classId);
    void requestJson<AdminSummaryPayload>(`/api/dashboard/summary?${params}`, 'GET', undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setSummary(data);
          setLoadedQuery(queryKey);
        }
      }).catch((err) => {
        if (!controller.signal.aborted) { setFeedback(err.message); setError(true); }
      });
    return () => controller.abort();
  }, [date, grade, classId, queryKey]);

  function clearSelection() {
    setSelection([]);
    setRosterPage(0);
  }

  async function perform(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setFeedback('');
    setError(false);
    try {
      await action();
      clearSelection();
      setRefresh((value) => value + 1);
      setFeedback(message);
    } catch (err) {
      setError(true);
      setFeedback(err instanceof Error ? err.message : 'Permintaan gagal.');
    } finally {
      setBusy(false);
    }
  }

  function updateToday(dailyAction: 'close' | 'lock-hours' | 'open-hours') {
    if (!summary) return;
    const title = dailyAction === 'close' ? 'Libur sekolah' : dailyAction === 'lock-hours' ? 'Absensi dikunci' : 'Absensi dibuka';
    void perform(() => requestJson('/api/admin/calendar', 'POST', {
      title,
      startDate: summary.today,
      endDate: summary.today,
      category: dailyAction === 'close' ? 'LIBUR_SEKOLAH' : 'JADWAL_KHUSUS',
      isAttendanceClosed: dailyAction === 'close',
      dailyAction,
    }), `${title} untuk hari ini.`);
  }

  function saveCorrection(ids: number[]) {
    if (!summary || !ids.length || isLoadingScope) return;
    void perform(() => requestJson('/api/attendance/records', 'POST', {
      onlyIfUnmarked: true,
      records: ids.map((userId) => ({ userId, date: summary.selectedDate, status: correction })),
    }), `Status ${ids.length} siswa diperbarui menjadi ${correction}.`);
  }

  const unmarked = isLoadingScope ? [] : summary?.unmarkedStudents ?? [];
  const visible = unmarked.slice(rosterPage * unmarkedLimit, (rosterPage + 1) * unmarkedLimit);
  const allVisibleSelected = visible.length > 0 && visible.every((row) => selection.includes(row.userId));

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat panel administrator...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Sekolah', 'Ringkasan']}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
              PANEL ADMINISTRATOR · {summary?.today || ''}
            </div>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold tracking-[-0.04em] text-[#15372b]">
              Ringkasan Kehadiran Sekolah
            </h1>
            <p className="mt-0.5 text-sm text-[#586b60]">
              Pemantauan kehadiran siswa {me.school.schoolName} secara real-time.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/tugas-luar"
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#d6cbed] bg-[#f7f4fc] px-3.5 py-2 text-xs font-bold text-[#4c2e85] hover:bg-[#efeaf9]"
            >
              <Briefcase className="h-3.5 w-3.5" />
              Kelola Tugas Luar
            </Link>
            <Link
              href="/admin/pengaturan"
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-white px-3.5 py-2 text-xs font-bold text-[#15372b] hover:bg-[#f0f5ed]"
            >
              <Settings className="h-3.5 w-3.5" />
              Atur Geofence &amp; Jam
            </Link>
          </div>
        </div>

        {summary && <div className="space-y-2">
          <SchoolDayBanner status={summary.todayStatus} year={summary.activeAcademicYear?.name} />
          <div className="flex flex-wrap gap-2">
            {summary.todayStatus.kind !== 'HOLIDAY' && <button type="button" className={buttonClass} disabled={busy} onClick={() => {
              if (window.confirm('Tandai hari ini libur dan tutup absensi siswa?')) updateToday('close');
            }}>Tandai hari ini libur</button>}
            {summary.todayStatus.event?.sourceKey?.startsWith('daily:close:') && <button type="button" className={buttonClass} disabled={busy} onClick={() =>
              void perform(() => requestJson(`/api/admin/calendar/${summary.todayStatus.event?.id}`, 'DELETE'), 'Penandaan libur hari ini dibatalkan.')}>Batalkan libur hari ini</button>}
            {summary.todayStatus.isOpen && <button type="button" className={buttonClass} disabled={busy}
              onClick={() => updateToday(summary.todayStatus.isManuallyLocked ? 'open-hours' : 'lock-hours')}>
              {summary.todayStatus.isManuallyLocked ? 'Buka jam absen' : 'Kunci jam absen'}
            </button>}
            {summary.todayStatus.timeOverride && <button type="button" className={buttonClass} disabled={busy}
              onClick={() => void perform(() => requestJson(`/api/admin/calendar/${summary.todayStatus.timeOverride?.id}`, 'DELETE'), 'Jam absen kembali mengikuti jadwal.')}>Kembalikan jadwal hari ini</button>}
          </div>
        </div>}
        <Feedback message={feedback} error={error} />
        <section className={`${panelClass} flex flex-wrap items-end gap-3`} aria-label="Filter kehadiran">
          <Field label="Tanggal"><input type="date" className={inputClass} max={summary?.today} value={date || summary?.today || ''} onChange={(event) => { setDate(event.target.value); setGrade(''); setClassId(''); clearSelection(); }} /></Field>
          <Field label="Tingkat"><select className={inputClass} value={grade} onChange={(event) => { setGrade(event.target.value); setClassId(''); clearSelection(); }}>
            <option value="">Semua tingkat</option>
            {[...new Set(summary?.classes.map((item) => item.gradeLevel) ?? [])].map((item) => <option key={item}>{item}</option>)}
          </select></Field>
          <Field label="Kelas"><select className={inputClass} value={classId} onChange={(event) => { setClassId(event.target.value); clearSelection(); }}>
            <option value="">Semua kelas</option>
            {summary?.classes.filter((item) => !grade || item.gradeLevel === grade).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select></Field>
          {date && date !== summary?.today && <button type="button" className={buttonClass} onClick={() => { setDate(''); setGrade(''); setClassId(''); clearSelection(); }}>Kembali ke hari ini</button>}
        </section>

        {/* HABITOP-inspired 3 + 1 KPI row */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#586b60]">
              <span>Persentase hadir</span>
              <Users className="h-4 w-4 text-[#245b43]" />
            </div>
            <div className="mt-2 font-display text-3xl font-extrabold text-[#15372b] tabular-nums">
              {summary?.kpis.attendanceRateToday ?? 0}
              <span className="text-base font-bold text-[#586b60]">%</span>
            </div>
            <div className="mt-1 text-xs text-[#586b60]">
              {summary?.kpis.presentToday ?? 0} dari {summary?.kpis.totalStudents ?? 0}{' '}
              siswa aktif
            </div>
          </div>

          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#586b60]">
              <span>Profil Wajah Terdaftar</span>
              <ScanFace className="h-4 w-4 text-[#245b43]" />
            </div>
            <div className="mt-2 font-display text-3xl font-extrabold text-[#1c5439] tabular-nums">
              {summary?.kpis.faceEnrolledCount ?? 0}
              <span className="text-base font-bold text-[#586b60]">
                /{summary?.kpis.totalStudents ?? 0}
              </span>
            </div>
            <div className="mt-1 text-xs text-[#586b60]">
              Terlambat: {summary?.kpis.terlambatToday ?? 0} · Tugas Luar:{' '}
              {summary?.kpis.tugasLuarToday ?? 0}
            </div>
          </div>

          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-5">
            <div className="text-xs font-semibold text-[#586b60]">
              Sakit / Izin
            </div>
            <div className="mt-2 font-display text-3xl font-extrabold text-[#27556b] tabular-nums">
              {(summary?.kpis.sakitToday ?? 0) + (summary?.kpis.izinToday ?? 0)}
            </div>
            <div className="mt-1 text-xs text-[#586b60]">
              Belum absen: {summary?.kpis.belumAbsenToday ?? 0} siswa
            </div>
          </div>

          <Link
            href="/admin/izin"
            className="rounded-[12px] border border-[#eadbb8] bg-[#faf7ec] p-5 transition-colors hover:bg-[#f5efd9]"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#7a4f13]">
              <span>Prioritas Tinjauan Izin</span>
              <ArrowUpRight className="h-4 w-4" />
            </div>
            <div className="mt-2 font-display text-3xl font-extrabold text-[#7a4f13] tabular-nums">
              {summary?.kpis.pendingLeavesCount ?? 0}
            </div>
            <div className="mt-1 text-xs font-semibold text-[#7a4f13]">
              Pengajuan menunggu persetujuan →
            </div>
          </Link>
        </div>

        {/* Panel: Terindikasi Spoofing */}
        <section
          aria-label="Terindikasi Spoofing"
          className={`rounded-xl border bg-white p-4 sm:p-5 ${
            (summary?.kpis.spoofFlaggedCount ?? 0) > 0
              ? 'border-[#ebc6c2]'
              : 'border-[#dfe7e1]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                  (summary?.kpis.spoofFlaggedCount ?? 0) > 0
                    ? 'bg-[#f9ebe8] text-[#8b352c]'
                    : 'bg-[#edf5ea] text-[#1c5439]'
                }`}
              >
                <ShieldAlert className="h-4 w-4" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-bold text-[#15372b]">
                    Terindikasi Spoofing
                  </h2>
                  {(summary?.kpis.spoofFlaggedCount ?? 0) > 0 ? (
                    <span className="rounded-full bg-[#f9ebe8] px-2.5 py-0.5 text-xs font-bold text-[#8b352c] tabular-nums">
                      {summary?.kpis.spoofFlaggedCount} perlu ditinjau
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#edf5ea] px-2.5 py-0.5 text-xs font-bold text-[#1c5439] tabular-nums">
                      Aman · {summary?.kpis.spoofTotalToday ?? 0} indikasi
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#586b60]">
                  Deteksi heuristik anomali GPS pada {summary?.selectedDate || 'hari ini'} sesuai filter.
                </p>
              </div>
            </div>
            <Link
              href="/admin/rekap?tab=daily&spoofOnly=true"
              className="text-xs font-bold text-[#245b43] hover:underline"
            >
              Lihat riwayat di Rekap →
            </Link>
          </div>

          {!summary || isLoadingScope ? (
            <p className="mt-3 text-sm text-[#586b60]">Memeriksa anomali GPS…</p>
          ) : summary.spoofAlerts.length === 0 ? (
            <p className="mt-3 rounded-[10px] bg-[#f8faf9] px-4 py-3 text-sm text-[#586b60]">
              Tidak ada indikasi GPS spoofing pada tanggal ini.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-[#f0f3f1] rounded-[10px] border border-[#f0e2e0] bg-[#fffdfc]">
              {summary.spoofAlerts.map((item) => (
                <div
                  key={item.recordId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#15372b]">{item.name}</span>
                      <span className="text-xs text-[#586b60]">
                        ({item.className} · {item.identifier})
                      </span>
                      <StatusBadge status={item.status} />
                      <SpoofRiskBadge
                        score={item.spoofScore}
                        reviewStatus={item.spoofReviewStatus}
                      />
                      <span className="text-xs font-bold text-[#8b352c] tabular-nums">
                        Skor {item.spoofScore}
                      </span>
                    </div>
                    <div className="text-xs text-[#586b60] tabular-nums">
                      Masuk {item.checkInTime || '-'} · Pulang {item.checkOutTime || '-'}
                      {item.distanceMeters !== null ? ` · Jarak ${item.distanceMeters} m` : ''}
                      {item.checkInAccuracyM !== null && item.checkInAccuracyM !== undefined
                        ? ` · Akurasi ±${item.checkInAccuracyM} m`
                        : ''}
                    </div>
                    {item.spoofSignals.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {item.spoofSignals.slice(0, 3).map((sig) => (
                          <span
                            key={sig.code}
                            title={sig.detail}
                            className="rounded-[5px] border border-[#ebc6c2] bg-[#f9ebe8] px-2 py-0.5 text-[11px] font-semibold text-[#8b352c]"
                          >
                            {sig.label} (+{sig.points})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspecting(item)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-white px-3 py-1.5 text-xs font-bold text-[#15372b] hover:bg-[#edf3ed] cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Tinjau
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
          <section className={panelClass}>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-[#15372b]">Belum Absen</h2>
              <span className="text-sm text-[#586b60]">{isLoadingScope ? '' : `${unmarked.length} siswa · ${summary?.selectedDate}`}</span>
            </div>
            {visible.length > 0 ? <>
              <div className="my-3 flex flex-wrap items-end gap-2">
                <Field label="Status koreksi"><select className={inputClass} value={correction} onChange={(event) => setCorrection(event.target.value as AttendanceStatus)}>
                  {correctionStatuses.map((status) => <option key={status}>{status}</option>)}
                </select></Field>
                <button type="button" className={primaryClass} disabled={busy || !selection.length || selection.length > 250} onClick={() => saveCorrection(selection)}>Terapkan ke {selection.length} siswa</button>
              </div>
              <label className="flex items-center gap-2 border-b border-[#dfe7e1] py-2 text-sm font-semibold">
                <input type="checkbox" checked={allVisibleSelected} onChange={() => setSelection((current) => allVisibleSelected
                  ? current.filter((id) => !visible.some((row) => row.userId === id))
                  : [...new Set([...current, ...visible.map((row) => row.userId)])])} /> Pilih semua pada halaman ini
              </label>
              <ul className="divide-y divide-[#dfe7e1]">
                {visible.map((row) => <li key={row.userId} className="flex items-center justify-between gap-2 py-2">
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <input type="checkbox" checked={selection.includes(row.userId)} onChange={() => setSelection((current) =>
                      current.includes(row.userId) ? current.filter((id) => id !== row.userId) : [...current, row.userId])} />
                    <span className="min-w-0"><span className="block font-semibold">{row.name}</span><span className="text-xs text-[#586b60]">{row.identifier} · {row.className}</span></span>
                  </label>
                  <button type="button" className={buttonClass} aria-label={`Koreksi absensi ${row.name}`} disabled={busy} onClick={() => saveCorrection([row.userId])}>Terapkan</button>
                </li>)}
              </ul>
              {unmarked.length > unmarkedLimit && <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                <button type="button" className={buttonClass} disabled={rosterPage === 0} onClick={() => setRosterPage((page) => page - 1)}>Sebelumnya</button>
                <span>{rosterPage + 1} / {Math.ceil(unmarked.length / unmarkedLimit)}</span>
                <button type="button" className={buttonClass} disabled={(rosterPage + 1) * unmarkedLimit >= unmarked.length} onClick={() => setRosterPage((page) => page + 1)}>Berikutnya</button>
              </div>}
            </> : <p className="mt-3 text-sm text-[#586b60]">{isLoadingScope ? 'Memuat daftar siswa…' : summary?.selectedStatus.isOpen === false ? summary.selectedStatus.title : 'Tidak ada siswa yang perlu ditandai.'}</p>}
          </section>
          <section className={panelClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#15372b]">Agenda terdekat</h2>
              <Link className="text-sm font-semibold text-[#245b43] underline" href="/admin/kalender">Buka kalender</Link>
            </div>
            {summary?.upcomingEvents.length ? <ul className="mt-2 divide-y divide-[#dfe7e1]">
              {summary.upcomingEvents.map((event) => <li key={event.id} className="py-3 text-sm">
                <div className="font-semibold text-[#15372b]">{event.title}</div>
                <div className="text-xs text-[#586b60]">{event.startDate}{event.endDate !== event.startDate && ` – ${event.endDate}`}{event.isAttendanceClosed && ' · Absensi ditutup'}</div>
              </li>)}
            </ul> : <p className="mt-3 text-sm text-[#586b60]">Belum ada agenda mendatang.</p>}
          </section>
        </div>

        {/* Trend & Class Breakdown */}
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-[14px] border border-[#dfe7e1] bg-white p-5">
            <div className="mb-3">
              <h2 className="font-display text-base font-bold text-[#15372b]">
                Tren Kehadiran 7 Hari Aktif
              </h2>
              <p className="text-xs text-[#586b60]">
                Persentase siswa hadir dan terlambat sesuai filter.
              </p>
            </div>
            <TrendChart data={summary?.trend ?? []} />
          </div>

          <div className="lg:col-span-5 rounded-[14px] border border-[#dfe7e1] bg-white p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#15372b]">
                Capaian per kelas
              </h2>
              <p className="text-xs text-[#586b60]">
                Distribusi siswa hadir berdasarkan rombongan belajar.
              </p>
            </div>

            <div className="space-y-3">
              {summary?.classBreakdown.map((cls) => (
                <div key={cls.classId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#15372b]">
                      Kelas {cls.className}
                    </span>
                    <span className="text-[#586b60] tabular-nums">
                      {cls.presentToday}/{cls.totalStudents} ({cls.rate}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#edf3ed]">
                    <div
                      className="h-2 rounded-full bg-[#235b45] transition-all"
                      style={{ width: `${cls.rate}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recent Activity */}
        <div className="rounded-[14px] border border-[#dfe7e1] bg-white">
          <div className="flex items-center justify-between border-b border-[#e7ece9] px-5 py-4">
            <h2 className="font-display text-base font-bold text-[#15372b]">
              Aktivitas Absensi Hari Ini
            </h2>
            <Link
              href="/admin/rekap"
              className="text-xs font-bold text-[#245b43] hover:underline"
            >
              Buka rekap lengkap →
            </Link>
          </div>
          <div className="divide-y divide-[#f0f3f1]">
            {!summary || summary.recentActivity.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-[#586b60]">
                Belum ada siswa yang melakukan absensi hari ini.
              </div>
            ) : (
              summary.recentActivity.map((act) => (
                <div
                  key={act.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-sm"
                >
                  <div>
                    <span className="font-semibold text-[#15372b]">{act.name}</span>{' '}
                    <span className="text-xs text-[#586b60]">
                      ({act.className} · {act.identifier})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs text-[#586b60] tabular-nums">
                      {act.checkInTime || '-'}{' '}
                      {act.distanceMeters !== null ? `· ${act.distanceMeters} m` : ''}
                    </span>
                    {act.spoofFlagged && (
                      <SpoofRiskBadge
                        score={act.spoofScore ?? 0}
                        reviewStatus={act.spoofReviewStatus}
                        compact
                      />
                    )}
                    <StatusBadge status={act.status} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {inspecting && (
        <AttendanceDetailModal
          target={inspecting}
          onClose={() => setInspecting(null)}
          onUpdated={() => setRefresh((value) => value + 1)}
        />
      )}
    </AppShell>
  );
}
