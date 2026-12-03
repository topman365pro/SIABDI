'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import { LeaveReviewBoard } from '@/components/LeaveReviewBoard';
import { useCurrentUser } from '@/lib/use-current-user';

export default function GuruIzinPage() {
  const { data: me, loading } = useCurrentUser();

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat persetujuan izin...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Ruang Wali Kelas', 'Persetujuan Izin']}
    >
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
            TINJAUAN WALI KELAS
          </div>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
            Persetujuan Sakit & Izin Siswa
          </h1>
          <p className="mt-1 text-sm text-[#586b60]">
            Pengajuan yang disetujui akan otomatis mengisi catatan absensi siswa pada
            rentang tanggal sekolah aktif.
          </p>
        </div>

        <LeaveReviewBoard />
      </div>
    </AppShell>
  );
}
