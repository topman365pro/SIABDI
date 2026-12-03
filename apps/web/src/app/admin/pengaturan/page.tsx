'use client';

import React, { useEffect, useState } from 'react';
import { LocateFixed, Save } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { GeofenceMap } from '@/components/GeofenceMap';
import { useCurrentUser } from '@/lib/use-current-user';

import { buttonClass, Field, inputClass, panelClass } from '@/components/AcademicAdminUI';
import type { ScheduleHours, WeeklySchedules } from '@siabdi/core/attendance-rules';

const DAYS = [
  { id: 1, label: 'Sen' },
  { id: 2, label: 'Sel' },
  { id: 3, label: 'Rab' },
  { id: 4, label: 'Kam' },
  { id: 5, label: 'Jum' },
  { id: 6, label: 'Sab' },
  { id: 0, label: 'Min' },
];

export default function AdminPengaturanPage() {
  const { data: me, loading, reload } = useCurrentUser();
  const [form, setForm] = useState({
    schoolName: 'SMA Negeri 1 Surakarta',
    schoolAddress: 'Jl. Monginsidi No. 40, Gilingan, Banjarsari, Surakarta',
    latitude: -7.5546,
    longitude: 110.8241,
    radiusMeters: 150,
    maxGpsAccuracyMeters: 250,
    timezone: 'Asia/Jakarta',
    checkInStart: '06:00',
    lateThreshold: '07:15',
    checkOutStart: '14:00',
    enforceTimeWindow: true,
    activeDays: [1, 2, 3, 4, 5],
    faceMatchThreshold: 0.5,
    allowSelfReEnroll: true,
    weeklySchedules: {} as WeeklySchedules,
    trackingStartDate: null as string | null,
  });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.settings) {
          setForm({
            schoolName: d.settings.schoolName,
            schoolAddress: d.settings.schoolAddress,
            latitude: d.settings.latitude,
            longitude: d.settings.longitude,
            radiusMeters: d.settings.radiusMeters,
            maxGpsAccuracyMeters: d.settings.maxGpsAccuracyMeters,
            timezone: d.settings.timezone,
            checkInStart: d.settings.checkInStart,
            lateThreshold: d.settings.lateThreshold,
            checkOutStart: d.settings.checkOutStart,
            enforceTimeWindow: Boolean(d.settings.enforceTimeWindow),
            activeDays: d.settings.activeDaysList || [1, 2, 3, 4, 5],
            faceMatchThreshold: d.settings.faceMatchThreshold,
            allowSelfReEnroll: Boolean(d.settings.allowSelfReEnroll),
            weeklySchedules: d.settings.weeklySchedules ?? {},
            trackingStartDate: d.settings.trackingStartDate ?? null,
          });
        }
      });
  }, []);

  function useCurrentLocation() {
    if (!('geolocation' in navigator)) {
      setToast('Browser tidak mendukung geolocation.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        }));
        setToast(
          'Koordinat lokasi Anda saat ini diterapkan ke peta. Klik Simpan untuk menyimpan.',
        );
      },
      () => setToast('Gagal membaca lokasi perangkat. Pastikan izin lokasi aktif.'),
      { enableHighAccuracy: true },
    );
  }

  function toggleDay(dayId: number) {
    setForm((prev) => {
      const exists = prev.activeDays.includes(dayId);
      const next = exists
        ? prev.activeDays.filter((d) => d !== dayId)
        : [...prev.activeDays, dayId];
      return { ...prev, activeDays: next.length > 0 ? next : [dayId] };
    });
  }

  function setWeeklyTime(day: number, key: keyof ScheduleHours, value: string) {
    setForm((previous) => {
      const hours = { ...previous.weeklySchedules[day] };
      if (value) hours[key] = value;
      else delete hours[key];
      return { ...previous, weeklySchedules: { ...previous.weeklySchedules, [day]: hours } };
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast(json.error || 'Gagal menyimpan pengaturan.');
        return;
      }
      setToast('Pengaturan geofence, jadwal, dan wajah berhasil disimpan.');
      await reload();
    } finally {
      setSaving(false);
    }
  }

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat pengaturan sekolah...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Manajemen', 'Geofence & Aturan']}
    >
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
              KONFIGURASI SISTEM
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
              Lokasi Geofence, Jadwal & Pengenalan Wajah
            </h1>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-[8px] bg-[#154d42] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#226351] disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-4 w-4 text-[#d5f386]" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>

        {toast && (
          <div className="rounded-[10px] border border-[#b9d4b3] bg-[#edf5ea] px-4 py-3 text-xs font-semibold text-[#1c5439]">
            {toast}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Map Picker */}
          <div className="lg:col-span-7 rounded-[14px] border border-[#dfe7e1] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#15372b]">
                  Peta Zona Geofence Sekolah
                </h2>
                <p className="text-xs text-[#586b60]">
                  Klik peta atau geser pin untuk memindahkan titik pusat sekolah.
                </p>
              </div>
              <button
                type="button"
                onClick={useCurrentLocation}
                className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-[#f8faf9] px-3 py-1.5 text-xs font-bold text-[#154d42] hover:bg-[#edf3ed] cursor-pointer"
              >
                <LocateFixed className="h-3.5 w-3.5" />
                Gunakan Lokasi Saya Saat Ini
              </button>
            </div>

            <GeofenceMap
              mode="picker"
              schoolLat={form.latitude}
              schoolLng={form.longitude}
              radiusMeters={form.radiusMeters}
              onSchoolCoordsChange={(lat, lng) =>
                setForm((prev) => ({ ...prev, latitude: lat, longitude: lng }))
              }
              heightClass="h-[340px]"
            />

            <div className="grid gap-3 sm:grid-cols-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Latitude
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={form.latitude}
                  onChange={(e) =>
                    setForm({ ...form, latitude: Number(e.target.value) })
                  }
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Longitude
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={form.longitude}
                  onChange={(e) =>
                    setForm({ ...form, longitude: Number(e.target.value) })
                  }
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Radius (meter)
                </label>
                <input
                  type="number"
                  min={20}
                  max={5000}
                  value={form.radiusMeters}
                  onChange={(e) =>
                    setForm({ ...form, radiusMeters: Number(e.target.value) })
                  }
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* School Info, Schedule & Face Rules */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-5 space-y-3 text-sm">
              <h2 className="font-display text-base font-bold text-[#15372b]">
                Identitas & Jadwal Sekolah
              </h2>
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Nama Sekolah
                </label>
                <input
                  type="text"
                  required
                  value={form.schoolName}
                  onChange={(e) => setForm({ ...form, schoolName: e.target.value })}
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Alamat Sekolah
                </label>
                <input
                  type="text"
                  required
                  value={form.schoolAddress}
                  onChange={(e) => setForm({ ...form, schoolAddress: e.target.value })}
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#586b60] mb-1">
                    Zona Waktu
                  </label>
                  <select
                    value={form.timezone}
                    onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                    className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2"
                  >
                    <option value="Asia/Jakarta">WIB (Asia/Jakarta)</option>
                    <option value="Asia/Makassar">WITA (Asia/Makassar)</option>
                    <option value="Asia/Jayapura">WIT (Asia/Jayapura)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#586b60] mb-1">
                    Maks. Akurasi GPS (m)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={5000}
                    value={form.maxGpsAccuracyMeters}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        maxGpsAccuracyMeters: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[#586b60] mb-1">
                    Mulai Masuk
                  </label>
                  <input
                    type="time"
                    value={form.checkInStart}
                    onChange={(e) =>
                      setForm({ ...form, checkInStart: e.target.value })
                    }
                    className="w-full rounded-[8px] border border-[#dfe7e1] px-2.5 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#586b60] mb-1">
                    Batas Telat
                  </label>
                  <input
                    type="time"
                    value={form.lateThreshold}
                    onChange={(e) =>
                      setForm({ ...form, lateThreshold: e.target.value })
                    }
                    className="w-full rounded-[8px] border border-[#dfe7e1] px-2.5 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#586b60] mb-1">
                    Mulai Pulang
                  </label>
                  <input
                    type="time"
                    value={form.checkOutStart}
                    onChange={(e) =>
                      setForm({ ...form, checkOutStart: e.target.value })
                    }
                    className="w-full rounded-[8px] border border-[#dfe7e1] px-2.5 py-2 tabular-nums"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-[#586b60] mb-1.5">
                  Hari Sekolah Aktif
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map((d) => {
                    const active = form.activeDays.includes(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => toggleDay(d.id)}
                        className={`rounded-[6px] px-2.5 py-1 text-xs font-bold cursor-pointer ${
                          active
                            ? 'bg-[#154d42] text-white'
                            : 'border border-[#dfe7e1] bg-[#f8faf9] text-[#586b60]'
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-start gap-2 pt-1 text-xs text-[#253832]">
                <input
                  type="checkbox"
                  checked={form.enforceTimeWindow}
                  onChange={(e) =>
                    setForm({ ...form, enforceTimeWindow: e.target.checked })
                  }
                  className="mt-0.5"
                />
                <span>
                  <strong>Terapkan pembatasan jam absen</strong> (nonaktifkan sementara
                  jika ingin menguji absen masuk/pulang di luar jam sekolah)
                </span>
              </label>
            </div>

            <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-5 space-y-3 text-sm">
              <h2 className="font-display text-base font-bold text-[#15372b]">
                Keamanan Pengenalan Wajah
              </h2>
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#586b60] mb-1">
                  <span>Ambang Batas Jarak Euclidean (Threshold)</span>
                  <span className="font-bold text-[#15372b] tabular-nums">
                    {form.faceMatchThreshold.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={0.65}
                  step={0.01}
                  value={form.faceMatchThreshold}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      faceMatchThreshold: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#154d42]"
                />
                <div className="flex justify-between text-[11px] text-[#7c8881]">
                  <span>0.35 (Sangat Ketat)</span>
                  <span>0.50 (Rekomendasi)</span>
                  <span>0.65 (Longgar)</span>
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-[#253832]">
                <input
                  type="checkbox"
                  checked={form.allowSelfReEnroll}
                  onChange={(e) =>
                    setForm({ ...form, allowSelfReEnroll: e.target.checked })
                  }
                  className="mt-0.5"
                />
                <span>
                  Izinkan siswa memperbarui foto wajah secara mandiri
                </span>
              </label>
            </div>
          </div>
        </div>
        <section className={panelClass}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-[#15372b]">Jadwal khusus per hari</h2>
            <button type="button" className={buttonClass} onClick={() => setWeeklyTime(5, 'checkOutStart', '11:30')}>Jumat pulang 11.30</button>
          </div>
          <p className="mb-3 text-sm text-[#586b60]">Jam yang dikosongkan mengikuti jadwal sekolah. Tanggal merah dan agenda khusus mengikuti kalender.</p>
          <div className="divide-y divide-[#dfe7e1]">
            {DAYS.map(({ id, label }) => <div key={id} className="grid grid-cols-2 items-end gap-2 py-3 sm:grid-cols-[80px_repeat(3,minmax(0,1fr))]">
              <div className="col-span-2 self-center text-sm font-bold text-[#15372b] sm:col-span-1">{label} {!form.activeDays.includes(id) && <span className="block text-xs font-normal text-[#586b60]">Nonaktif</span>}</div>
              {([['checkInStart', 'Jam masuk'], ['lateThreshold', 'Batas terlambat'], ['checkOutStart', 'Jam pulang']] as const).map(([key, title]) =>
                <Field key={key} label={title}><input type="time" aria-label={`${title} ${label}`} className={inputClass} value={form.weeklySchedules[id]?.[key] ?? ''} onChange={(event) => setWeeklyTime(id, key, event.target.value)} /></Field>)}
            </div>)}
          </div>
        </section>
        <section className={panelClass}>
          <div className="max-w-xs">
            <Field label="Tanggal mulai pelacakan rekap"><input type="date" className={inputClass} value={form.trackingStartDate ?? ''} onChange={(event) => setForm({ ...form, trackingStartDate: event.target.value || null })} /></Field>
          </div>
          <p className="mt-2 text-sm text-[#586b60]">Alpha otomatis dihitung mulai tanggal ini. Kosongkan untuk menghitung seluruh rentang rekap.</p>
        </section>
      </form>
    </AppShell>
  );
}
