'use client';

import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { AttendanceRecapView } from '@/components/AttendanceRecapView';
import { useCurrentUser } from '@/lib/use-current-user';

export default function GuruRekapPage() {
  const { data: me, loading } = useCurrentUser();
  const [classes, setClasses] = useState<Array<{ id: number; name: string }>>([]);

  useEffect(() => {
    fetch('/api/admin/classes', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.classes) setClasses(d.classes);
      });
  }, []);

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat rekap kelas...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Ruang Wali Kelas', 'Rekap & Ekspor']}
    >
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
            LAPORAN KEHADIRAN
          </div>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
            Rekap & Ekspor Absensi Kelas
          </h1>
        </div>
        <AttendanceRecapView classes={classes} />
      </div>
    </AppShell>
  );
}
