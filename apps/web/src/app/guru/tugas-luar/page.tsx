'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import { ExternalDutyBoard } from '@/components/ExternalDutyBoard';
import { useCurrentUser } from '@/lib/use-current-user';

export default function GuruTugasLuarPage() {
  const { data: me, loading } = useCurrentUser();

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat ruang tugas luar...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Ruang Wali Kelas', 'Tugas Luar']}
    >
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
            PENUGASAN KELAS BINAAN
          </div>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
            Tugas Luar Siswa Binaan
          </h1>
          <p className="mt-1 text-sm text-[#586b60]">
            Tambahkan status tugas luar untuk siswa di kelas binaan Anda agar siswa cukup
            absen masuk 1x tanpa batas lokasi maupun keterlambatan.
          </p>
        </div>
        <ExternalDutyBoard role="GURU" />
      </div>
    </AppShell>
  );
}
