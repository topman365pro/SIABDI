'use client';

import React, { useState } from 'react';
import { CheckCircle2, MapPin, ScanFace, ShieldAlert, X } from 'lucide-react';
import { SpoofRiskBadge, StatusBadge } from '@/components/StatusBadge';
import type { SpoofReviewStatus, SpoofSignal } from '@siabdi/core/gps-spoof';

export interface AttendanceInspectTarget {
  id?: number;
  recordId?: number | null;
  userId: number;
  name: string;
  identifier: string;
  className: string;
  date: string;
  status: string;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  lateMinutes?: number;
  distanceMeters?: number | null;
  checkInAccuracyM?: number | null;
  checkOutAccuracyM?: number | null;
  faceConfidencePercent?: number | null;
  checkInPhotoPath?: string | null;
  checkOutPhotoPath?: string | null;
  checkInLat?: number | null;
  checkInLng?: number | null;
  spoofFlagged?: boolean;
  spoofScore?: number;
  spoofSignals?: SpoofSignal[];
  spoofReviewStatus?: SpoofReviewStatus | string | null;
  spoofReviewNote?: string | null;
  notes?: string | null;
}

export function AttendanceDetailModal({
  target,
  onClose,
  onUpdated,
}: {
  target: AttendanceInspectTarget;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [status, setStatus] = useState<string>(
    target.status === 'BELUM_ABSEN' ? 'HADIR' : target.status,
  );
  const [lateMinutes, setLateMinutes] = useState<number>(target.lateMinutes ?? 0);
  const [notes, setNotes] = useState<string>(target.notes || '');
  const [spoofReviewNote, setSpoofReviewNote] = useState<string>(
    target.spoofReviewNote || '',
  );
  const [reviewingSpoof, setReviewingSpoof] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveRecordId = target.recordId ?? target.id ?? null;
  const showSpoofPanel = Boolean(
    target.spoofFlagged || (target.spoofSignals && target.spoofSignals.length > 0),
  );

  async function handleSpoofReview(
    decision: 'CONFIRMED_VALID' | 'CONFIRMED_SPOOF',
    markAsAlpha = false,
  ) {
    if (!effectiveRecordId) return;
    setReviewingSpoof(true);
    setError(null);
    try {
      const res = await fetch('/api/attendance/spoof-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordId: effectiveRecordId,
          decision,
          markAsAlpha,
          reviewNote: spoofReviewNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal menyimpan tinjauan GPS spoofing.');
        return;
      }
      onUpdated();
      onClose();
    } catch {
      setError('Terjadi kesalahan koneksi.');
    } finally {
      setReviewingSpoof(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/attendance/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: target.userId,
          date: target.date,
          status,
          lateMinutes: status === 'TERLAMBAT' ? Number(lateMinutes) || 0 : 0,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal menyimpan koreksi absensi.');
        return;
      }
      onUpdated();
      onClose();
    } catch {
      setError('Terjadi kesalahan koneksi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#15372b]/45 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl overflow-hidden rounded-[14px] border border-[#dfe7e1] bg-white smansa-shadow max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-[#e7ece9] px-5 py-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#586b60]">
              Detail Kehadiran · {target.date}
            </div>
            <h3 className="font-display text-lg font-bold text-[#15372b]">
              {target.name} ({target.className})
            </h3>
            <div className="text-xs text-[#586b60]">NIS: {target.identifier}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#586b60] hover:bg-[#edf3ed] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-[10px] border border-[#dfe7e1] bg-[#f8faf9] p-3">
              <div className="text-xs text-[#586b60]">Status Saat Ini</div>
              <div className="mt-1.5">
                <StatusBadge status={target.status} />
              </div>
            </div>
            <div className="rounded-[10px] border border-[#dfe7e1] bg-[#f8faf9] p-3">
              <div className="text-xs text-[#586b60]">Jam Masuk / Pulang</div>
              <div className="mt-1 font-display text-base font-bold text-[#15372b] tabular-nums">
                {target.checkInTime || '-'} / {target.checkOutTime || '-'}
              </div>
            </div>
            <div className="rounded-[10px] border border-[#dfe7e1] bg-[#f8faf9] p-3">
              <div className="text-xs text-[#586b60]">Lokasi & Kemiripan Wajah</div>
              <div className="mt-1 flex items-center gap-3 text-xs font-semibold text-[#15372b] tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#245b43]" />
                  {target.distanceMeters !== null && target.distanceMeters !== undefined
                    ? `${target.distanceMeters} m`
                    : '-'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ScanFace className="h-3.5 w-3.5 text-[#245b43]" />
                  {target.faceConfidencePercent !== null &&
                  target.faceConfidencePercent !== undefined
                    ? `${target.faceConfidencePercent}%`
                    : '-'}
                </span>
              </div>
            </div>
          </div>

          {showSpoofPanel && (
            <div className="space-y-3 rounded-[12px] border border-[#ebc6c2] bg-[#fdf6f5] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-[#8b352c]" />
                  <span className="font-display text-sm font-bold text-[#15372b]">
                    Analisis Anomali GPS
                  </span>
                  <SpoofRiskBadge
                    score={target.spoofScore ?? 0}
                    reviewStatus={target.spoofReviewStatus}
                  />
                </div>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-[#8b352c] border border-[#ebc6c2] tabular-nums">
                  Skor {target.spoofScore ?? 0}/100
                </span>
              </div>

              {(target.checkInLat != null && target.checkInLng != null) && (
                <div className="text-xs text-[#586b60] tabular-nums">
                  Koordinat masuk:{' '}
                  <span className="font-semibold text-[#15372b]">
                    {target.checkInLat.toFixed(6)}, {target.checkInLng.toFixed(6)}
                  </span>
                  {target.checkInAccuracyM !== null && target.checkInAccuracyM !== undefined
                    ? ` · Akurasi ±${target.checkInAccuracyM} m`
                    : ''}
                </div>
              )}

              {target.spoofSignals && target.spoofSignals.length > 0 && (
                <ul className="space-y-1.5">
                  {target.spoofSignals.map((sig) => (
                    <li
                      key={sig.code}
                      className="flex items-start justify-between gap-3 rounded-[8px] border border-[#f0d8d5] bg-white px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-[#15372b]">{sig.label}</div>
                        <div className="text-[#586b60]">{sig.detail}</div>
                      </div>
                      <span className="shrink-0 font-bold text-[#8b352c] tabular-nums">
                        +{sig.points}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {effectiveRecordId && (
                <div className="space-y-2 border-t border-[#f0d8d5] pt-3">
                  <input
                    type="text"
                    value={spoofReviewNote}
                    onChange={(e) => setSpoofReviewNote(e.target.value)}
                    placeholder="Catatan tinjauan (opsional)..."
                    className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-1.5 text-xs text-[#15372b]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={reviewingSpoof}
                      onClick={() => void handleSpoofReview('CONFIRMED_VALID', false)}
                      className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#b9d4b3] bg-[#edf5ea] px-3 py-1.5 text-xs font-bold text-[#1c5439] hover:bg-[#e1efdc] disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Tandai Valid
                    </button>
                    <button
                      type="button"
                      disabled={reviewingSpoof}
                      onClick={() => void handleSpoofReview('CONFIRMED_SPOOF', true)}
                      className="inline-flex items-center gap-1.5 rounded-[7px] bg-[#8b352c] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#722820] disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Konfirmasi Spoof &amp; Ubah Alpha
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {(target.checkInPhotoPath || target.checkOutPhotoPath) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {target.checkInPhotoPath && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[#586b60]">
                    Foto Bukti Masuk
                  </div>
                  <img
                    src={`/api/uploads/${target.checkInPhotoPath}`}
                    alt="Foto bukti absen masuk"
                    className="h-44 w-full rounded-[10px] border border-[#dfe7e1] object-cover bg-[#f6f8f7]"
                  />
                </div>
              )}
              {target.checkOutPhotoPath && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[#586b60]">
                    Foto Bukti Pulang
                  </div>
                  <img
                    src={`/api/uploads/${target.checkOutPhotoPath}`}
                    alt="Foto bukti absen pulang"
                    className="h-44 w-full rounded-[10px] border border-[#dfe7e1] object-cover bg-[#f6f8f7]"
                  />
                </div>
              )}
            </div>
          )}

          <form
            onSubmit={handleSave}
            className="space-y-3 rounded-[12px] border border-[#dfe7e1] bg-[#f8faf7] p-4"
          >
            <div className="text-sm font-bold text-[#15372b]">
              Catat / Koreksi Kehadiran Manual
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Status Kehadiran
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2 text-sm text-[#15372b]"
                >
                  <option value="HADIR">Hadir</option>
                  <option value="TERLAMBAT">Terlambat</option>
                  <option value="TUGAS_LUAR">Tugas Luar</option>
                  <option value="SAKIT">Sakit</option>
                  <option value="IZIN">Izin</option>
                  <option value="ALPHA">Alpha</option>
                </select>
              </div>
              {status === 'TERLAMBAT' && (
                <div>
                  <label className="block text-xs font-semibold text-[#586b60] mb-1">
                    Keterlambatan (Menit)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={lateMinutes}
                    onChange={(e) => setLateMinutes(Number(e.target.value))}
                    className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2 text-sm text-[#15372b]"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#586b60] mb-1">
                Catatan Guru / Admin
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Kendala jaringan / hadir sesuai pantauan kelas"
                className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2 text-sm text-[#15372b]"
              />
            </div>

            {error && <p className="text-xs font-semibold text-[#8b352c]">{error}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-[7px] border border-[#dce4de] bg-white px-4 py-2 text-sm font-semibold text-[#253832] hover:bg-[#f0f5ed] cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-[7px] bg-[#154d42] px-4 py-2 text-sm font-bold text-white hover:bg-[#226351] disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Koreksi'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
