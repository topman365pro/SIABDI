'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  FilePlus2,
  MapPin,
  Paperclip,
  Pencil,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';

interface ClassOption {
  id: number;
  name: string;
  gradeLevel: string;
}

interface StudentOption {
  id: number;
  name: string;
  identifier: string;
  classId: number | null;
  className: string;
}

interface DutyStudentItem {
  id: number;
  name: string;
  identifier: string;
  classId: number | null;
  className: string;
  checkedInCount: number;
  checkedInDates: Array<{
    date: string;
    checkInTime: string | null;
    status: string;
  }>;
}

interface DutyItem {
  id: number;
  title: string;
  location: string | null;
  description: string | null;
  startDate: string;
  endDate: string;
  documentPath: string | null;
  documentName: string | null;
  createdByName: string;
  createdByRole: string;
  state: 'ACTIVE' | 'UPCOMING' | 'PAST';
  canManage: boolean;
  students: DutyStudentItem[];
}

const STATE_BADGE: Record<
  DutyItem['state'],
  { label: string; cls: string }
> = {
  ACTIVE: {
    label: 'Sedang Berlangsung',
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

const FILTER_TABS = [
  { key: 'ALL', label: 'Semua' },
  { key: 'ACTIVE', label: 'Aktif Hari Ini' },
  { key: 'UPCOMING', label: 'Akan Datang' },
  { key: 'PAST', label: 'Selesai' },
] as const;

function getJakartaTodayDateKey(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function ExternalDutyBoard({ role }: { role: 'ADMIN' | 'GURU' }) {
  const todayDefault = useMemo(() => getJakartaTodayDateKey(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [duties, setDuties] = useState<DutyItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'UPCOMING' | 'PAST'>('ALL');
  const [listSearch, setListSearch] = useState('');
  const [debouncedListSearch, setDebouncedListSearch] = useState('');
  const [loadingList, setLoadingList] = useState(true);

  // Form state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(todayDefault);
  const [endDate, setEndDate] = useState(todayDefault);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [existingDoc, setExistingDoc] = useState<{
    path: string;
    name: string | null;
  } | null>(null);
  const [removeDocument, setRemoveDocument] = useState(false);

  // Student picker filters
  const [pickerClassId, setPickerClassId] = useState('');
  const [pickerSearch, setPickerSearch] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedListSearch(listSearch.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [listSearch]);

  useEffect(() => {
    fetch('/api/external-duties/students', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setClasses(d.classes || []);
          setStudents(d.students || []);
        }
      })
      .catch(() => {});
  }, []);

  const loadDuties = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams({
        status: filter,
        page: String(page),
        limit: '20',
      });
      if (debouncedListSearch) params.set('search', debouncedListSearch);
      const res = await fetch(`/api/external-duties?${params.toString()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        setDuties(json.duties || []);
        setTotal(json.total ?? 0);
        setTotalPages(json.totalPages ?? 1);
      }
    } finally {
      setLoadingList(false);
    }
  }, [filter, page, debouncedListSearch]);

  useEffect(() => {
    void loadDuties();
  }, [loadDuties]);

  const filteredStudents = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (pickerClassId && String(s.classId ?? '') !== pickerClassId) return false;
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.identifier.toLowerCase().includes(q) &&
        !s.className.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [students, pickerClassId, pickerSearch]);

  const studentById = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students],
  );

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setLocation('');
    setDescription('');
    setStartDate(todayDefault);
    setEndDate(todayDefault);
    setSelectedIds([]);
    setExistingDoc(null);
    setRemoveDocument(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function startEdit(duty: DutyItem) {
    setEditingId(duty.id);
    setTitle(duty.title);
    setLocation(duty.location || '');
    setDescription(duty.description || '');
    setStartDate(duty.startDate);
    setEndDate(duty.endDate);
    setSelectedIds(duty.students.map((s) => s.id));
    setExistingDoc(
      duty.documentPath
        ? { path: duty.documentPath, name: duty.documentName }
        : null,
    );
    setRemoveDocument(false);
    setError(null);
    setFeedback(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function toggleStudent(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function selectAllVisible() {
    const visibleIds = filteredStudents.map((s) => s.id);
    setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  }

  function clearVisible() {
    const visibleSet = new Set(filteredStudents.map((s) => s.id));
    setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (selectedIds.length === 0) {
      setError('Pilih minimal 1 siswa peserta tugas luar.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.set('title', title);
      fd.set('location', location);
      fd.set('description', description);
      fd.set('startDate', startDate);
      fd.set('endDate', endDate);
      fd.set('studentIds', JSON.stringify(selectedIds));
      if (removeDocument) fd.set('removeDocument', 'true');
      const file = fileInputRef.current?.files?.[0];
      if (file) fd.set('document', file);

      const res = await fetch(
        editingId ? `/api/external-duties/${editingId}` : '/api/external-duties',
        {
          method: editingId ? 'PATCH' : 'POST',
          body: fd,
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Gagal menyimpan data tugas luar.');
        return;
      }

      setFeedback(
        editingId
          ? 'Data tugas luar berhasil diperbarui.'
          : 'Status tugas luar berhasil ditambahkan ke siswa terpilih.',
      );
      resetForm();
      await loadDuties();
    } catch {
      setError('Gagal menghubungi server.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(duty: DutyItem) {
    if (
      !window.confirm(
        `Hapus tugas luar "${duty.title}"? Status siswa yang belum absen akan dibersihkan.`,
      )
    ) {
      return;
    }
    setBusyDeleteId(duty.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/external-duties/${duty.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Gagal menghapus tugas luar.');
        return;
      }
      if (editingId === duty.id) resetForm();
      setFeedback('Tugas luar berhasil dihapus.');
      await loadDuties();
    } finally {
      setBusyDeleteId(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      {/* Left: Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 rounded-[14px] border border-[#dfe7e1] bg-white p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-display text-base font-bold text-[#15372b]">
            <FilePlus2 className="h-4 w-4 text-[#245b43]" />
            {editingId ? 'Edit Tugas Luar' : 'Tambah Tugas Luar Siswa'}
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-[6px] border border-[#dce4de] px-2.5 py-1 text-xs font-semibold text-[#586b60] hover:bg-[#f0f5ed] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Batal
            </button>
          )}
        </div>

        <div className="rounded-[10px] border border-[#ddd5f3] bg-[#f7f5fc] px-3.5 py-2.5 text-xs text-[#4c2e85] leading-relaxed">
          Siswa bertugas luar cukup <strong>absen masuk 1x</strong> (bebas geofence,
          keterlambatan, dan absen pulang) serta <strong>tidak tercatat alpha</strong>{' '}
          walaupun tidak melakukan absen.
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#586b60] mb-1">
            Nama Kegiatan / Tugas Luar *
          </label>
          <input
            type="text"
            required
            minLength={3}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contoh: Olimpiade Sains Provinsi / Lomba Paskibra"
            className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm text-[#15372b]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#586b60] mb-1">
              Mulai Tanggal *
            </label>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (endDate < e.target.value) setEndDate(e.target.value);
              }}
              className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm text-[#15372b]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#586b60] mb-1">
              Sampai Tanggal *
            </label>
            <input
              type="date"
              required
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm text-[#15372b]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#586b60] mb-1">
            Lokasi Kegiatan (Opsional)
          </label>
          <input
            type="text"
            maxLength={160}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Contoh: GOR Manahan / Balai Kota Surakarta"
            className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm text-[#15372b]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#586b60] mb-1">
            Keterangan / Nomor Surat (Opsional)
          </label>
          <textarea
            rows={2}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Nomor surat tugas atau catatan pendampingan..."
            className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm text-[#15372b]"
          />
        </div>

        {/* Multi-student picker */}
        <div className="space-y-2 rounded-[10px] border border-[#dfe7e1] bg-[#f8faf9] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#15372b]">
              Peserta Siswa ({selectedIds.length} dipilih)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAllVisible}
                className="text-[11px] font-bold text-[#245b43] hover:underline cursor-pointer"
              >
                Pilih tampil ({filteredStudents.length})
              </button>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={clearVisible}
                  className="text-[11px] font-semibold text-[#8b352c] hover:underline cursor-pointer"
                >
                  Hapus tampil
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {classes.length > 1 && (
              <select
                value={pickerClassId}
                onChange={(e) => setPickerClassId(e.target.value)}
                className="rounded-[7px] border border-[#dfe7e1] bg-white px-2.5 py-1.5 text-xs text-[#15372b]"
              >
                <option value="">
                  {role === 'ADMIN' ? 'Semua Kelas' : 'Semua Kelas Binaan'}
                </option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name}
                  </option>
                ))}
              </select>
            )}
            <div className={`relative ${classes.length > 1 ? '' : 'sm:col-span-2'}`}>
              <Search className="h-3.5 w-3.5 text-[#7c8881] absolute left-2.5 top-2" />
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Cari nama / NIS..."
                className="w-full rounded-[7px] border border-[#dfe7e1] bg-white pl-8 pr-2.5 py-1.5 text-xs text-[#15372b]"
              />
            </div>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-1">
              {selectedIds.map((id) => {
                const st = studentById.get(id);
                if (!st) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleStudent(id)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#b9d4b3] bg-[#edf5ea] px-2 py-0.5 text-[11px] font-semibold text-[#1c5439] cursor-pointer"
                    title="Klik untuk menghapus dari daftar"
                  >
                    <span>
                      {st.name} ({st.className})
                    </span>
                    <X className="h-3 w-3" />
                  </button>
                );
              })}
            </div>
          )}

          <div className="max-h-52 overflow-y-auto divide-y divide-[#e7ece9] rounded-[8px] border border-[#dfe7e1] bg-white">
            {filteredStudents.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[#586b60]">
                {students.length === 0
                  ? 'Belum ada siswa aktif tersedia.'
                  : 'Tidak ada siswa cocok dengan pencarian.'}
              </div>
            ) : (
              filteredStudents.map((s) => {
                const checked = selectedIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-[#f8faf9] ${
                      checked ? 'bg-[#edf5ea]/55' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudent(s.id)}
                        className="h-3.5 w-3.5 shrink-0 accent-[#154d42]"
                      />
                      <span className="truncate font-semibold text-[#15372b]">
                        {s.name}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] text-[#586b60] tabular-nums">
                      {s.className} · {s.identifier}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Surat Tugas Upload */}
        <div className="space-y-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-[#586b60]">
              Dokumen Surat Tugas Luar (Opsional · JPG/PNG/WebP/PDF maks. 5 MB)
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={() => {
                if (fileInputRef.current?.files?.length) setRemoveDocument(false);
              }}
              className="w-full text-xs text-[#586b60] file:mr-3 file:rounded-[7px] file:border file:border-[#dce4de] file:bg-[#f8faf9] file:px-3 file:py-1.5 file:font-semibold file:text-[#15372b]"
            />
          </label>
          {existingDoc && !removeDocument && (
            <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[#dfe7e1] bg-[#f8faf9] px-3 py-2 text-xs">
              <a
                href={`/api/uploads/${existingDoc.path}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-[#245b43] hover:underline truncate"
              >
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {existingDoc.name || 'Surat Tugas Saat Ini'}
                </span>
              </a>
              <button
                type="button"
                onClick={() => setRemoveDocument(true)}
                className="shrink-0 text-[11px] font-semibold text-[#8b352c] hover:underline cursor-pointer"
              >
                Hapus file
              </button>
            </div>
          )}
          {removeDocument && (
            <div className="text-[11px] text-[#8b352c]">
              Dokumen surat tugas akan dihapus saat disimpan.{' '}
              <button
                type="button"
                onClick={() => setRemoveDocument(false)}
                className="underline font-semibold cursor-pointer"
              >
                Batalkan
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-[8px] bg-[#f9ebe8] px-3 py-2 text-xs font-semibold text-[#8b352c]">
            {error}
          </div>
        )}
        {feedback && (
          <div className="rounded-[8px] bg-[#edf5ea] px-3 py-2 text-xs font-semibold text-[#1c5439]">
            {feedback}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-[8px] bg-[#154d42] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#226351] disabled:opacity-50 cursor-pointer"
        >
          {submitting
            ? 'Menyimpan...'
            : editingId
              ? 'Simpan Perubahan Tugas Luar'
              : 'Simpan & Aktifkan Tugas Luar'}
        </button>
      </form>

      {/* Right: Duty list */}
      <div className="lg:col-span-7 space-y-4">
        <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-[9px] border border-[#dfe7e1] bg-[#f8faf9] p-1">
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
          <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
            <Search className="h-3.5 w-3.5 text-[#7c8881] absolute left-3 top-2.5" />
            <input
              type="text"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder="Cari kegiatan, siswa, NIS..."
              className="w-full rounded-[8px] border border-[#dfe7e1] pl-8 pr-3 py-1.5 text-sm text-[#15372b]"
            />
          </div>
        </div>

        <div className="rounded-[14px] border border-[#dfe7e1] bg-white divide-y divide-[#f0f3f1]">
          {loadingList ? (
            <div className="px-5 py-10 text-center text-sm text-[#586b60]">
              Memuat daftar tugas luar...
            </div>
          ) : duties.length === 0 ? (
            <div className="px-5 py-10 text-center space-y-1">
              <Briefcase className="mx-auto h-8 w-8 text-[#94a39a]" />
              <div className="text-sm font-semibold text-[#15372b]">
                Belum ada penugasan tugas luar
              </div>
              <p className="text-xs text-[#586b60]">
                Tambahkan penugasan di formulir samping untuk mengaktifkan absensi 1x
                tugas luar bagi siswa.
              </p>
            </div>
          ) : (
            duties.map((duty) => {
              const badge = STATE_BADGE[duty.state];
              return (
                <div key={duty.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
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

                    {duty.canManage && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEdit(duty)}
                          className="inline-flex items-center gap-1 rounded-[7px] border border-[#dce4de] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#15372b] hover:bg-[#edf3ed] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyDeleteId === duty.id}
                          onClick={() => void handleDelete(duty)}
                          className="inline-flex items-center gap-1 rounded-[7px] border border-[#ebc6c2] bg-[#f9ebe8] px-2.5 py-1.5 text-xs font-semibold text-[#8b352c] hover:bg-[#f4dad6] disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Hapus
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#586b60]">
                    {duty.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-[#245b43]" />
                        {duty.location}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-[#245b43]" />
                      {duty.students.length} siswa · Ditambahkan oleh {duty.createdByName}
                    </span>
                  </div>

                  {duty.description && (
                    <p className="text-sm text-[#253832]">{duty.description}</p>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {duty.students.map((s) => (
                      <span
                        key={s.id}
                        className={`inline-flex items-center gap-1 rounded-[6px] border px-2 py-1 text-xs font-medium ${
                          s.checkedInCount > 0
                            ? 'border-[#b9d4b3] bg-[#edf5ea] text-[#1c5439]'
                            : 'border-[#dfe7e1] bg-[#f8faf9] text-[#253832]'
                        }`}
                      >
                        {s.checkedInCount > 0 && (
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                        )}
                        <span>
                          {s.name} ({s.className})
                        </span>
                        {s.checkedInCount > 0 && (
                          <span className="text-[11px] font-bold">
                            · {s.checkedInCount}x absen
                          </span>
                        )}
                      </span>
                    ))}
                  </div>

                  {duty.documentPath && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <a
                        href={`/api/uploads/${duty.documentPath}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-[#f8faf9] px-3 py-1.5 text-xs font-bold text-[#154d42] hover:bg-[#edf3ed]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Lihat Surat Tugas
                        {duty.documentName ? ` (${duty.documentName})` : ''}
                      </a>
                      <a
                        href={`/api/uploads/${duty.documentPath}?download=1`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#586b60] hover:text-[#15372b] hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Unduh
                      </a>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {total > 0 && totalPages > 1 && (
          <div className="flex items-center justify-between rounded-[14px] border border-[#dfe7e1] bg-white px-4 py-3 text-xs text-[#586b60]">
            <span>
              Total {total} penugasan · Halaman {page}/{totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-[6px] border border-[#dce4de] px-3 py-1 font-semibold text-[#15372b] disabled:opacity-50 cursor-pointer"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-[6px] border border-[#dce4de] px-3 py-1 font-semibold text-[#15372b] disabled:opacity-50 cursor-pointer"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
