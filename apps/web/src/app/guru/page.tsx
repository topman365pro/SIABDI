'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Briefcase, Eye, RotateCcw, Users } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  AttendanceDetailModal,
  type AttendanceInspectTarget,
} from '@/components/AttendanceDetailModal';
import { SpoofRiskBadge, StatusBadge } from '@/components/StatusBadge';
import { useCurrentUser } from '@/lib/use-current-user';
import type { SpoofReviewStatus, SpoofSignal } from '@siabdi/core/gps-spoof';

interface RosterRow {
  userId: number;
  recordId: number | null;
  name: string;
  identifier: string;
  classId: number | null;
  className: string;
  faceEnrolled: boolean;
  status: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  lateMinutes: number;
  distanceMeters: number | null;
  faceConfidencePercent: number | null;
  checkInPhotoPath: string | null;
  checkOutPhotoPath: string | null;
  checkInLat: number | null;
  checkInLng: number | null;
  checkInAccuracyM: number | null;
  spoofFlagged: boolean;
  spoofScore: number;
  spoofSignals: SpoofSignal[];
  spoofReviewStatus: SpoofReviewStatus | null;
  spoofReviewNote: string | null;
  notes: string | null;
}

interface SummaryPayload {
  today: string;
  classes: Array<{ id: number; name: string }>;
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
  };
  rosterToday: RosterRow[];
}

export default function GuruDashboardPage() {
  const { data: me, loading } = useCurrentUser();
  const [selectedClassId, setSelectedClassId] = useState('');
  const [summary, setSummary] = useState<SummaryPayload | null>(null);
  const [inspecting, setInspecting] = useState<AttendanceInspectTarget | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    const q = selectedClassId ? `?classId=${selectedClassId}` : '';
    const res = await fetch(`/api/dashboard/summary${q}`, { cache: 'no-store' });
    if (res.ok) {
      setSummary(await res.json());
    }
  }, [selectedClassId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  async function handleResetFace(userId: number, name: string) {
    if (!confirm(`Reset profil wajah ${name}? Siswa harus mendaftarkan wajah ulang.`)) {
      return;
    }
    const res = await fetch(`/api/face/reset/${userId}`, { method: 'DELETE' });
    const json = await res.json();
    setToast(res.ok ? json.message : json.error || 'Gagal mereset wajah.');
    await loadSummary();
  }

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat ruang wali kelas...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Ruang Wali Kelas', 'Kelas Hari Ini']}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
              MONITORING HARIAN · {summary?.today || ''}
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
              Kehadiran Kelas Hari Ini
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/guru/tugas-luar"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#d6cbed] bg-[#f7f4fc] px-3.5 py-2 text-xs font-bold text-[#4c2e85] hover:bg-[#efeaf9]"
            >
              <Briefcase className="h-3.5 w-3.5" />
              Kelola Tugas Luar
            </Link>
            {summary && summary.classes.length > 1 && (
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2 text-sm font-semibold text-[#15372b]"
              >
                <option value="">Semua Kelas Binaan</option>
                {summary.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* HABITOP-style KPI Grid */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-5">
            <div className="text-xs font-semibold text-[#586b60]">Total Siswa</div>
            <div className="mt-1 font-display text-3xl font-extrabold text-[#15372b] tabular-nums">
              {summary?.kpis.totalStudents ?? 0}
            </div>
            <div className="mt-1 text-xs text-[#586b60]">
              {summary?.classes.map((c) => c.name).join(', ') || 'Belum ada kelas'}
            </div>
          </div>

          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-5">
            <div className="text-xs font-semibold text-[#586b60]">Hadir & Terlambat</div>
            <div className="mt-1 font-display text-3xl font-extrabold text-[#1c5439] tabular-nums">
              {summary?.kpis.presentToday ?? 0}
              <span className="ml-2 text-sm font-bold text-[#586b60]">
                ({summary?.kpis.attendanceRateToday ?? 0}%)
              </span>
            </div>
            <div className="mt-1 text-xs text-[#586b60]">
              Terlambat: {summary?.kpis.terlambatToday ?? 0} · Tugas Luar:{' '}
              {summary?.kpis.tugasLuarToday ?? 0}
            </div>
          </div>

          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-5">
            <div className="text-xs font-semibold text-[#586b60]">Sakit & Izin</div>
            <div className="mt-1 font-display text-3xl font-extrabold text-[#27556b] tabular-nums">
              {(summary?.kpis.sakitToday ?? 0) + (summary?.kpis.izinToday ?? 0)}
            </div>
            <div className="mt-1 text-xs text-[#586b60]">
              Izin menunggu persetujuan: {summary?.kpis.pendingLeavesCount ?? 0}
            </div>
          </div>

          <div className="rounded-[12px] border border-[#eadbb8] bg-[#faf7ec] p-5">
            <div className="text-xs font-semibold text-[#7a4f13]">
              Belum Absen Hari Ini
            </div>
            <div className="mt-1 font-display text-3xl font-extrabold text-[#7a4f13] tabular-nums">
              {summary?.kpis.belumAbsenToday ?? 0}
            </div>
            <div className="mt-1 text-xs text-[#7a4f13]">
              Klik Detail / Catat untuk koreksi manual
            </div>
          </div>
        </div>

        {toast && (
          <div className="rounded-[10px] border border-[#b9d4b3] bg-[#edf5ea] px-4 py-2.5 text-xs font-semibold text-[#1c5439]">
            {toast}
          </div>
        )}

        <div className="overflow-x-auto rounded-[14px] border border-[#dfe7e1] bg-white">
          <div className="flex items-center gap-2 border-b border-[#e7ece9] px-5 py-4">
            <Users className="h-4 w-4 text-[#245b43]" />
            <h2 className="font-display text-base font-bold text-[#15372b]">
              Daftar Kehadiran Siswa Hari Ini
            </h2>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e7ece9] bg-[#f8faf9] text-xs font-bold uppercase tracking-wider text-[#586b60]">
              <tr>
                <th className="px-4 py-3">Siswa</th>
                <th className="px-4 py-3">Kelas</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Masuk / Pulang</th>
                <th className="px-4 py-3">Jarak / Wajah</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0f3f1]">
              {!summary || summary.rosterToday.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#586b60]">
                    Belum ada siswa di kelas binaan Anda.
                  </td>
                </tr>
              ) : (
                summary.rosterToday.map((r) => (
                  <tr key={r.userId} className="hover:bg-[#f8faf9]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#15372b]">{r.name}</div>
                      <div className="text-xs text-[#586b60]">
                        NIS {r.identifier} ·{' '}
                        {r.faceEnrolled ? (
                          <span className="text-[#1c5439]">Wajah aktif</span>
                        ) : (
                          <span className="text-[#8b352c]">Belum daftar wajah</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">{r.className}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={r.status} />
                        {r.spoofFlagged && (
                          <SpoofRiskBadge
                            score={r.spoofScore}
                            reviewStatus={r.spoofReviewStatus}
                            compact
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {r.checkInTime || '-'} / {r.checkOutTime || '-'}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {r.distanceMeters !== null ? `${r.distanceMeters} m` : '-'} ·{' '}
                      {r.faceConfidencePercent !== null
                        ? `${r.faceConfidencePercent}%`
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setInspecting({
                              ...r,
                              date: summary.today,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-[6px] border border-[#dce4de] px-2.5 py-1 text-xs font-semibold text-[#15372b] hover:bg-[#edf3ed] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Detail / Catat
                        </button>
                        {r.faceEnrolled && (
                          <button
                            type="button"
                            onClick={() => handleResetFace(r.userId, r.name)}
                            className="inline-flex items-center gap-1 rounded-[6px] border border-[#ebc6c2] bg-[#f9ebe8] px-2 py-1 text-xs font-semibold text-[#8b352c] hover:bg-[#f4dad6] cursor-pointer"
                            title="Reset profil wajah"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {inspecting && (
        <AttendanceDetailModal
          target={inspecting}
          onClose={() => setInspecting(null)}
          onUpdated={loadSummary}
        />
      )}
    </AppShell>
  );
}
