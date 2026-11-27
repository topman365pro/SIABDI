'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ScanFace, Settings, Users } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { TrendChart, type TrendPoint } from '@/components/TrendChart';
import { useCurrentUser } from '@/lib/use-current-user';

interface AdminSummaryPayload {
  today: string;
  kpis: {
    totalStudents: number;
    presentToday: number;
    hadirToday: number;
    terlambatToday: number;
    sakitToday: number;
    izinToday: number;
    belumAbsenToday: number;
    attendanceRateToday: number;
    pendingLeavesCount: number;
    faceEnrolledCount: number;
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
  }>;
}

export default function AdminDashboardPage() {
  const { data: me, loading } = useCurrentUser();
  const [summary, setSummary] = useState<AdminSummaryPayload | null>(null);

  useEffect(() => {
    fetch('/api/dashboard/summary', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setSummary(d);
      });
  }, []);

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
          <Link
            href="/admin/pengaturan"
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-white px-3.5 py-2 text-xs font-bold text-[#15372b] hover:bg-[#f0f5ed]"
          >
            <Settings className="h-3.5 w-3.5" />
            Atur Geofence & Jam
          </Link>
        </div>

        {/* HABITOP-inspired 3 + 1 KPI row */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#586b60]">
              <span>Persentase Hadir Hari Ini</span>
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
              Terlambat hari ini: {summary?.kpis.terlambatToday ?? 0} siswa
            </div>
          </div>

          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-5">
            <div className="text-xs font-semibold text-[#586b60]">
              Sakit / Izin Hari Ini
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

        {/* Trend & Class Breakdown */}
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-[14px] border border-[#dfe7e1] bg-white p-5">
            <div className="mb-3">
              <h2 className="font-display text-base font-bold text-[#15372b]">
                Tren Kehadiran 7 Hari Aktif
              </h2>
              <p className="text-xs text-[#586b60]">
                Persentase siswa hadir dan terlambat di seluruh sekolah.
              </p>
            </div>
            <TrendChart data={summary?.trend ?? []} />
          </div>

          <div className="lg:col-span-5 rounded-[14px] border border-[#dfe7e1] bg-white p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#15372b]">
                Capaian Per Kelas Hari Ini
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
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-[#586b60] tabular-nums">
                      {act.checkInTime || '-'}{' '}
                      {act.distanceMeters !== null ? `· ${act.distanceMeters} m` : ''}
                    </span>
                    <StatusBadge status={act.status} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
