'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ClipboardCheck, Paperclip, X } from 'lucide-react';
import type { LeaveReviewDecision, LeaveStatus } from '@siabdi/core/types';
import { StatusBadge } from '@/components/StatusBadge';

interface LeaveRow {
  id: number;
  studentName: string;
  studentIdentifier: string;
  className: string;
  type: 'SAKIT' | 'IZIN';
  startDate: string;
  endDate: string;
  reason: string;
  attachmentPath: string | null;
  status: LeaveStatus;
  reviewNote: string | null;
  reviewerName: string | null;
}

const FILTER_TABS = [
  { key: 'PENDING', label: 'Menunggu' },
  { key: 'APPROVED', label: 'Disetujui' },
  { key: 'MARKED_PRESENT', label: 'Masuk' },
  { key: 'REJECTED', label: 'Ditolak' },
  { key: 'ALL', label: 'Semua' },
] as const;

const REVIEW_FEEDBACK: Record<LeaveReviewDecision, string> = {
  APPROVED: 'Pengajuan disetujui dan tercatat di rekap absensi.',
  MARKED_PRESENT: 'Siswa ditandai masuk di rekap absensi.',
  REJECTED: 'Pengajuan telah ditolak.',
};

export function LeaveReviewBoard() {
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [filter, setFilter] = useState<'ALL' | LeaveStatus>(
    'PENDING',
  );
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const limit = 30;

  const load = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (filter !== 'ALL') params.set('status', filter);
    const res = await fetch(`/api/leaves?${params.toString()}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const json = await res.json();
      setLeaves(json.leaves || []);
      setTotal(json.total ?? 0);
      setTotalPages(json.totalPages ?? 1);
    }
  }, [filter, page]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleReview(id: number, decision: LeaveReviewDecision) {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/leaves/${id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          reviewNote: notes[id] || '',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback(json.error || 'Gagal memproses pengajuan.');
        return;
      }
      setFeedback(REVIEW_FEEDBACK[decision]);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-[9px] border border-[#dfe7e1] bg-white p-1">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setFilter(tab.key);
                setPage(1);
              }}
              className={`rounded-[7px] px-3 py-1.5 text-xs font-bold cursor-pointer ${
                filter === tab.key
                  ? 'bg-[#154d42] text-white'
                  : 'text-[#586b60] hover:text-[#15372b]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div role="status" className="rounded-[10px] border border-[#b9d4b3] bg-[#edf5ea] px-4 py-2.5 text-xs font-semibold text-[#1c5439]">
          {feedback}
        </div>
      )}

      <div className="space-y-3">
        {leaves.length === 0 ? (
          <div className="rounded-[14px] border border-[#dfe7e1] bg-white px-5 py-10 text-center text-sm text-[#586b60]">
            Tidak ada pengajuan pada kategori ini.
          </div>
        ) : (
          leaves.map((l) => (
            <div
              key={l.id}
              className="rounded-[14px] border border-[#dfe7e1] bg-white p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-base font-bold text-[#15372b]">
                      {l.studentName}
                    </span>
                    <span className="rounded-[5px] bg-[#edf3ed] px-2 py-0.5 text-xs font-bold text-[#154d42]">
                      {l.className}
                    </span>
                    <StatusBadge status={l.type} />
                  </div>
                  <div className="mt-0.5 text-xs text-[#586b60] tabular-nums">
                    NIS {l.studentIdentifier} · Tanggal:{' '}
                    {l.startDate === l.endDate
                      ? l.startDate
                      : `${l.startDate} s.d. ${l.endDate}`}
                  </div>
                </div>
                <StatusBadge status={l.status} />
              </div>

              <p className="text-sm text-[#253832]">{l.reason}</p>

              {l.attachmentPath && (
                <div>
                  <a
                    href={`/api/uploads/${l.attachmentPath}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-[#f8faf9] px-3 py-1.5 text-xs font-semibold text-[#245b43] hover:bg-[#edf3ed]"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    Buka Lampiran Bukti
                  </a>
                </div>
              )}

              {l.status === 'PENDING' ? (
                <div className="flex flex-col gap-2.5 border-t border-[#f0f3f1] pt-3 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={notes[l.id] || ''}
                    onChange={(e) =>
                      setNotes((prev) => ({ ...prev, [l.id]: e.target.value }))
                    }
                    placeholder="Catatan peninjau (opsional)..."
                    className="flex-1 rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-xs text-[#15372b]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === l.id}
                      onClick={() => handleReview(l.id, 'REJECTED')}
                      className="inline-flex items-center gap-1 rounded-[7px] border border-[#ebc6c2] bg-[#f9ebe8] px-3 py-2 text-xs font-bold text-[#8b352c] hover:bg-[#f4dad6] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      Tolak
                    </button>
                    <button
                      type="button"
                      disabled={busyId === l.id}
                      onClick={() => handleReview(l.id, 'APPROVED')}
                      className="inline-flex items-center gap-1 rounded-[7px] bg-[#154d42] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#226351] cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Tandai Izin
                    </button>
                    <button
                      type="button"
                      disabled={busyId === l.id}
                      onClick={() => handleReview(l.id, 'MARKED_PRESENT')}
                      className="inline-flex items-center gap-1 rounded-[7px] border border-[#c6d8cb] bg-[#edf3ed] px-3 py-2 text-xs font-bold text-[#154d42] hover:bg-[#dfeae1] cursor-pointer"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      Tandai Masuk
                    </button>
                  </div>
                </div>
              ) : (
                l.reviewNote && (
                  <div className="rounded-[8px] bg-[#f8faf9] px-3 py-2 text-xs text-[#586b60]">
                    <strong>Catatan {l.reviewerName || 'Peninjau'}:</strong>{' '}
                    {l.reviewNote}
                  </div>
                )
              )}
            </div>
          ))
        )}
      </div>

      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#dfe7e1] bg-white px-4 py-3 text-xs text-[#586b60]">
          <div className="tabular-nums">
            Menampilkan <strong>{(page - 1) * limit + 1}</strong>–
            <strong>{Math.min(total, page * limit)}</strong> dari{' '}
            <strong>{total.toLocaleString('id-ID')}</strong> pengajuan
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-[6px] border border-[#dce4de] bg-white px-2.5 py-1 font-semibold text-[#15372b] hover:bg-[#edf3ed] disabled:opacity-50 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Sebelumnya
              </button>
              <span className="font-semibold text-[#15372b] tabular-nums">
                Hal {page}/{totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-[6px] border border-[#dce4de] bg-white px-2.5 py-1 font-semibold text-[#15372b] hover:bg-[#edf3ed] disabled:opacity-50 cursor-pointer"
              >
                Berikutnya
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
