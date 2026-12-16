'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  Calendar,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useCurrentUser } from '@/lib/use-current-user';

interface StudentDutyHistoryItem {
  id: number;
  title: string;
  location: string | null;
  description: string | null;
  startDate: string;
  endDate: string;
  documentPath: string | null;
  documentName: string | null;
  createdByName: string;
  state: 'ACTIVE' | 'UPCOMING' | 'PAST';
  myAttendance: Array<{
    date: string;
    status: string;
    checkInTime: string | null;
    recordedByDuty: boolean;
  }>;
}

const STATE_BADGE: Record<
  StudentDutyHistoryItem['state'],
  { label: string; cls: string }
> = {
  ACTIVE: {
    label: 'Sedang Aktif',
    cls: 'bg-[#ede9f8] text-[#4c2e85]',
  },
  UPCOMING: {
    label: 'Akan Datang',
    cls: 'bg-[#faf2df] text-[#7a4f13]',
  },
  PAST: {
    label: 'Selesai',
    cls: 'bg-[#f1f4f2] text-[#586b60]',
  },
};

export default function SiswaTugasLuarPage() {
  const { data: me, loading } = useCurrentUser();
  const [duties, setDuties] = useState<StudentDutyHistoryItem[]>([]);
  const [todayKey, setTodayKey] = useState('');
  const [loadingDuties, setLoadingDuties] = useState(true);

  const loadDuties = useCallback(async () => {
    setLoadingDuties(true);
    try {
      const res = await fetch('/api/external-duties?limit=100', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        setDuties(json.duties || []);
        setTodayKey(json.today || '');
      }
    } finally {
      setLoadingDuties(false);
    }
  }, []);

  useEffect(() => {
    void loadDuties();
  }, [loadDuties]);

  const activeDuties = useMemo(
    () => duties.filter((d) => d.state === 'ACTIVE'),
    [duties],
  );
  const docsCount = useMemo(
    () => duties.filter((d) => Boolean(d.documentPath)).length,
    [duties],
  );

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat panel tugas luar...
      </div>
    );
  }

  const primaryActive = activeDuties[0] ?? null;
  const checkedInToday = primaryActive?.myAttendance.find(
    (a) => a.date === todayKey && Boolean(a.checkInTime),
  );

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Portal Siswa', 'Tugas Luar']}
    >
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
            PENUGASAN RESMI &amp; SURAT TUGAS
          </div>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
            Riwayat &amp; Dokumen Tugas Luar
          </h1>
          <p className="mt-1 text-sm text-[#586b60]">
            Selama bertugas luar, Anda cukup absen masuk 1x tanpa geofence dan tanpa
            keterlambatan, serta tidak tercantum sebagai alpha meskipun tidak absen.
          </p>
        </div>

        {/* Highlight card if currently assigned to Tugas Luar */}
        {primaryActive && (
          <div className="rounded-[14px] border border-[#d6cbed] bg-[#f7f4fc] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[#4c2e85] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
                  <Briefcase className="h-3 w-3" />
                  Tugas Luar Aktif Hari Ini
                </div>
                <h2 className="font-display text-xl font-extrabold text-[#15372b]">
                  {primaryActive.title}
                </h2>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#586b60]">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Calendar className="h-3.5 w-3.5 text-[#4c2e85]" />
                    {primaryActive.startDate === primaryActive.endDate
                      ? primaryActive.startDate
                      : `${primaryActive.startDate} s.d. ${primaryActive.endDate}`}
                  </span>
                  {primaryActive.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[#4c2e85]" />
                      {primaryActive.location}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {checkedInToday ? (
                  <span className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#b9d4b3] bg-[#edf5ea] px-3.5 py-2 text-xs font-bold text-[#1c5439]">
                    <CheckCircle2 className="h-4 w-4" />
                    Sudah Absen Masuk ({checkedInToday.checkInTime})
                  </span>
                ) : (
                  <a
                    href="/siswa/absen"
                    className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#154d42] px-4 py-2 text-xs font-bold text-white hover:bg-[#226351]"
                  >
                    <Camera className="h-4 w-4 text-[#d5f386]" />
                    Absen Masuk 1x (Bebas Geofence)
                  </a>
                )}

                {primaryActive.documentPath && (
                  <a
                    href={`/api/uploads/${primaryActive.documentPath}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#d6cbed] bg-white px-3.5 py-2 text-xs font-bold text-[#4c2e85] hover:bg-[#efeaf9]"
                  >
                    <FileText className="h-4 w-4" />
                    Buka Surat Tugas
                  </a>
                )}
              </div>
            </div>

            {primaryActive.description && (
              <p className="text-sm text-[#253832]">{primaryActive.description}</p>
            )}
          </div>
        )}

        {/* Summary KPI cards */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-4">
            <div className="text-xs font-semibold text-[#586b60]">Total Tugas Luar</div>
            <div className="mt-1 font-display text-2xl font-extrabold text-[#15372b] tabular-nums">
              {duties.length}
            </div>
          </div>
          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-4">
            <div className="text-xs font-semibold text-[#586b60]">Sedang Aktif</div>
            <div className="mt-1 font-display text-2xl font-extrabold text-[#4c2e85] tabular-nums">
              {activeDuties.length}
            </div>
          </div>
          <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-4">
            <div className="text-xs font-semibold text-[#586b60]">Surat Tugas</div>
            <div className="mt-1 font-display text-2xl font-extrabold text-[#1c5439] tabular-nums">
              {docsCount}
            </div>
          </div>
        </div>

        {/* History & Surat Tugas list */}
        <div className="rounded-[14px] border border-[#dfe7e1] bg-white">
          <div className="flex items-center justify-between border-b border-[#e7ece9] px-5 py-4">
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-[#245b43]" />
              <h2 className="font-display text-base font-bold text-[#15372b]">
                Riwayat Tugas Luar Saya
              </h2>
            </div>
            <Link
              href="/siswa/riwayat"
              className="text-xs font-bold text-[#245b43] hover:underline"
            >
              Lihat rekap bulanan →
            </Link>
          </div>

          <div className="divide-y divide-[#f0f3f1]">
            {loadingDuties ? (
              <div className="px-5 py-10 text-center text-sm text-[#586b60]">
                Memuat riwayat tugas luar...
              </div>
            ) : duties.length === 0 ? (
              <div className="px-5 py-10 text-center space-y-1.5">
                <Briefcase className="mx-auto h-8 w-8 text-[#94a39a]" />
                <div className="text-sm font-semibold text-[#15372b]">
                  Belum ada riwayat tugas luar
                </div>
                <p className="text-xs text-[#586b60]">
                  Jika Anda ditugaskan mewakili sekolah di luar sekolah, admin atau wali
                  kelas akan menambahkannya di sini beserta surat tugasnya.
                </p>
              </div>
            ) : (
              duties.map((duty) => {
                const badge = STATE_BADGE[duty.state];
                const checkIns = duty.myAttendance.filter((a) => Boolean(a.checkInTime));

                return (
                  <div key={duty.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-[5px] px-2.5 py-0.5 text-xs font-bold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#586b60] tabular-nums">
                            <Calendar className="h-3.5 w-3.5" />
                            {duty.startDate === duty.endDate
                              ? duty.startDate
                              : `${duty.startDate} s.d. ${duty.endDate}`}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-bold text-[#15372b]">
                          {duty.title}
                        </h3>
                      </div>

                      <StatusBadge status="TUGAS_LUAR" />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#586b60]">
                      {duty.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-[#245b43]" />
                          {duty.location}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-[#245b43]" />
                        Ditetapkan oleh {duty.createdByName}
                      </span>
                    </div>

                    {duty.description && (
                      <p className="text-sm text-[#253832]">{duty.description}</p>
                    )}

                    {/* Attendance summary inside duty */}
                    <div className="rounded-[10px] border border-[#e7ece9] bg-[#f8faf9] px-3.5 py-2.5 text-xs text-[#253832]">
                      {checkIns.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#1c5439]">
                            Absen masuk tercatat:
                          </span>
                          {checkIns.map((ci) => (
                            <span
                              key={ci.date}
                              className="rounded-[5px] border border-[#b9d4b3] bg-[#edf5ea] px-2 py-0.5 font-semibold text-[#1c5439] tabular-nums"
                            >
                              {ci.date} · {ci.checkInTime}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[#586b60]">
                          Belum ada absen masuk wajah pada rentang ini · Status tetap
                          tercatat <strong>Tugas Luar</strong> (tidak alpha).
                        </span>
                      )}
                    </div>

                    {/* Surat Tugas document section */}
                    {duty.documentPath ? (
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <a
                          href={`/api/uploads/${duty.documentPath}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#d6cbed] bg-[#f7f4fc] px-3 py-1.5 text-xs font-bold text-[#4c2e85] hover:bg-[#efeaf9]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Lihat Surat Tugas Luar
                          {duty.documentName ? ` · ${duty.documentName}` : ''}
                        </a>
                        <a
                          href={`/api/uploads/${duty.documentPath}?download=1`}
                          className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-white px-3 py-1.5 text-xs font-semibold text-[#15372b] hover:bg-[#f0f5ed]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Unduh Dokumen
                        </a>
                      </div>
                    ) : (
                      <div className="text-xs italic text-[#7c8881]">
                        Belum ada dokumen surat tugas yang diunggah.
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
