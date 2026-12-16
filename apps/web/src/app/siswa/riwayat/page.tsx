'use client';

import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useCurrentUser } from '@/lib/use-current-user';

interface RecordItem {
  id: number;
  date: string;
  status: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  lateMinutes: number;
  checkInDistanceM: number | null;
  confidencePercent: number | null;
  notes: string | null;
}

export default function SiswaRiwayatPage() {
  const { data: me, loading } = useCurrentUser();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [summary, setSummary] = useState({
    hadir: 0,
    terlambat: 0,
    tugasLuar: 0,
    sakit: 0,
    izin: 0,
    alpha: 0,
  });

  useEffect(() => {
    fetch(`/api/attendance/me?month=${month}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setRecords(d.records || []);
          setSummary(d.summary);
        }
      });
  }, [month]);

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat riwayat kehadiran...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Portal Siswa', 'Riwayat Kehadiran']}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
              REKAP PRIBADI
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
              Riwayat Kehadiran
            </h1>
          </div>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2 text-sm font-semibold text-[#15372b]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          {[
            { label: 'Hadir', value: summary.hadir, color: 'text-[#1c5439]' },
            { label: 'Terlambat', value: summary.terlambat, color: 'text-[#7a4f13]' },
            { label: 'Tugas Luar', value: summary.tugasLuar, color: 'text-[#4c2e85]' },
            { label: 'Sakit', value: summary.sakit, color: 'text-[#8b352c]' },
            { label: 'Izin', value: summary.izin, color: 'text-[#27556b]' },
            { label: 'Alpha', value: summary.alpha, color: 'text-[#7d2934]' },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-[12px] border border-[#dfe7e1] bg-white p-4"
            >
              <div className="text-xs font-semibold text-[#586b60]">{item.label}</div>
              <div
                className={`mt-1 font-display text-2xl font-extrabold tabular-nums ${item.color}`}
              >
                {item.value}
              </div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto rounded-[14px] border border-[#dfe7e1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e7ece9] bg-[#f8faf9] text-xs font-bold uppercase tracking-wider text-[#586b60]">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Masuk</th>
                <th className="px-4 py-3">Pulang</th>
                <th className="px-4 py-3">Jarak GPS</th>
                <th className="px-4 py-3">Kemiripan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0f3f1]">
              {records.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#586b60]">
                    Tidak ada catatan kehadiran di bulan {month}.
                  </td>
                </tr>
              ) : (
                records.map((r) => (
                  <tr key={r.id} className="hover:bg-[#f8faf9]">
                    <td className="px-4 py-3 font-semibold text-[#15372b] tabular-nums">
                      {r.date}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                      {r.lateMinutes > 0 && (
                        <span className="ml-2 text-xs text-[#7a4f13]">
                          +{r.lateMinutes} mnt
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{r.checkInTime || '-'}</td>
                    <td className="px-4 py-3 tabular-nums">{r.checkOutTime || '-'}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {r.checkInDistanceM !== null
                        ? `${Math.round(r.checkInDistanceM)} m`
                        : '-'}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {r.confidencePercent !== null
                        ? `${r.confidencePercent}%`
                        : '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
