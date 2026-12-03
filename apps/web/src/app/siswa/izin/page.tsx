'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FilePlus2, Paperclip } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useCurrentUser } from '@/lib/use-current-user';

interface LeaveItem {
  id: number;
  type: 'SAKIT' | 'IZIN';
  startDate: string;
  endDate: string;
  reason: string;
  attachmentPath: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewNote: string | null;
  reviewerName: string | null;
  createdAt: string;
}

export default function SiswaIzinPage() {
  const { data: me, loading } = useCurrentUser();
  const [leaves, setLeaves] = useState<LeaveItem[]>([]);
  const [type, setType] = useState<'SAKIT' | 'IZIN'>('SAKIT');
  const [startDate, setStartDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [endDate, setEndDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadLeaves = useCallback(async () => {
    const res = await fetch('/api/leaves', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setLeaves(json.leaves || []);
    }
  }, []);

  useEffect(() => {
    loadLeaves();
  }, [loadLeaves]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const fd = new FormData(form);
      fd.set('type', type);

      const res = await fetch('/api/leaves', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Gagal mengirim pengajuan.');
        return;
      }

      form.reset();
      setReason('');
      setSuccess('Pengajuan berhasil dikirim dan menunggu persetujuan Wali Kelas.');
      await loadLeaves();
    } catch {
      setError('Gagal menghubungi server.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat halaman izin...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Portal Siswa', 'Sakit / Izin']}
    >
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
            LAYANAN SURAT KETIDAKHADIRAN
          </div>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
            Pengajuan Sakit & Izin
          </h1>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 rounded-[14px] border border-[#dfe7e1] bg-white p-5 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#15372b]">
              <FilePlus2 className="h-4 w-4 text-[#245b43]" />
              Buat Pengajuan Baru
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['SAKIT', 'IZIN'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setType(opt)}
                  className={`rounded-[8px] border py-2 text-xs font-bold cursor-pointer ${
                    type === opt
                      ? 'border-[#154d42] bg-[#edf3ed] text-[#154d42]'
                      : 'border-[#dfe7e1] bg-white text-[#586b60]'
                  }`}
                >
                  {opt === 'SAKIT' ? 'Sakit' : 'Izin Keperluan'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Mulai Tanggal
                </label>
                <input
                  type="date"
                  name="startDate"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm text-[#15372b]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Sampai Tanggal
                </label>
                <input
                  type="date"
                  name="endDate"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm text-[#15372b]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#586b60] mb-1">
                Keterangan / Alasan
              </label>
              <textarea
                name="reason"
                required
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Tuliskan keterangan sakit atau keperluan izin secara jelas..."
                className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm text-[#15372b]"
              />
            </div>

            {type === 'SAKIT' && (
              <label className="flex items-start gap-2 text-sm text-[#253832]">
                <input
                  type="checkbox"
                  name="notifiedSchool"
                  value="true"
                  required
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#154d42]"
                />
                <span>
                  saya sudah menginformasikan wali kelas dan guru BK secara langsung melalui japri WA atau metode lainnya
                </span>
              </label>
            )}

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-[#586b60]">
                {type === 'SAKIT'
                  ? 'Bukti Surat Dokter / Orang Tua (Opsional)'
                  : 'Dokumen Pendukung (Wajib)'}
                {' · JPG/PNG/WebP/PDF maks. 5 MB'}
              </span>
              <input
                type="file"
                name="attachment"
                required={type === 'IZIN'}
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="w-full text-xs text-[#586b60] file:mr-3 file:rounded-[7px] file:border file:border-[#dce4de] file:bg-[#f8faf9] file:px-3 file:py-1.5 file:font-semibold file:text-[#15372b]"
              />
            </label>

            {error && (
              <div className="rounded-[8px] bg-[#f9ebe8] px-3 py-2 text-xs font-semibold text-[#8b352c]">
                {error}
              </div>
            )}
            {success && (
              <div className="rounded-[8px] bg-[#edf5ea] px-3 py-2 text-xs font-semibold text-[#1c5439]">
                {success}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-[8px] bg-[#154d42] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#226351] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Mengirim...' : 'Kirim Pengajuan'}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-[14px] border border-[#dfe7e1] bg-white">
            <div className="border-b border-[#e7ece9] px-5 py-4 font-display text-base font-bold text-[#15372b]">
              Daftar Pengajuan Saya
            </div>
            <div className="divide-y divide-[#f0f3f1]">
              {leaves.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-[#586b60]">
                  Belum ada pengajuan sakit atau izin.
                </div>
              ) : (
                leaves.map((l) => (
                  <div key={l.id} className="p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={l.type} />
                        <span className="text-sm font-bold text-[#15372b] tabular-nums">
                          {l.startDate === l.endDate
                            ? l.startDate
                            : `${l.startDate} s.d. ${l.endDate}`}
                        </span>
                      </div>
                      <StatusBadge status={l.status} />
                    </div>
                    <p className="text-sm text-[#253832]">{l.reason}</p>
                    {l.attachmentPath && (
                      <a
                        href={`/api/uploads/${l.attachmentPath}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#245b43] hover:underline"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        Lihat Lampiran Bukti
                      </a>
                    )}
                    {l.reviewNote && (
                      <div className="rounded-[8px] bg-[#f8faf9] px-3 py-2 text-xs text-[#586b60]">
                        <strong>Catatan {l.reviewerName || 'Peninjau'}:</strong>{' '}
                        {l.reviewNote}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
