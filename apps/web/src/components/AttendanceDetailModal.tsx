'use client';

import React, { useState } from 'react';
import { MapPin, ScanFace, X } from 'lucide-react';
import { StatusBadge } from '@/components/StatusBadge';

export interface AttendanceInspectTarget {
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
  faceConfidencePercent?: number | null;
  checkInPhotoPath?: string | null;
  checkOutPhotoPath?: string | null;
  checkInLat?: number | null;
  checkInLng?: number | null;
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
