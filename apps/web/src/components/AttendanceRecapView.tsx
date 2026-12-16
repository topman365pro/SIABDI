'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Layers,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  AttendanceDetailModal,
  type AttendanceInspectTarget,
} from '@/components/AttendanceDetailModal';
import { SpoofRiskBadge, StatusBadge } from '@/components/StatusBadge';
import type { ClassSummaryExportRow, RecapExportRow } from '@/lib/export';

import type { AcademicYear } from '@siabdi/db/schema';
import { Field, inputClass } from '@/components/AcademicAdminUI';

interface DailyRow extends AttendanceInspectTarget {
  id: number;
  recordedBy: string;
}

interface ClassOption {
  id: number;
  name: string;
}

function getJakartaTodayDateKey(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function AttendanceRecapView({
  classes,
}: {
  classes: ClassOption[];
}) {
  const today = getJakartaTodayDateKey();
  const monthStart = `${today.slice(0, 7)}-01`;

  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(today);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [academicYearId, setAcademicYearId] = useState('');
  const [semester, setSemester] = useState('');
  const [historicalClasses, setHistoricalClasses] = useState<Record<string, ClassOption[]>>({});
  const visibleClasses = academicYearId ? historicalClasses[academicYearId] ?? [] : classes;
  const [classId, setClassId] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [tab, setTab] = useState<'classes' | 'recap' | 'daily'>(() =>
    classes.length > 1 ? 'classes' : 'recap',
  );
  const [spoofOnly, setSpoofOnly] = useState(false);
  const userChangedTabRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'daily') {
      userChangedTabRef.current = true;
      setTab('daily');
    }
    if (params.get('spoofOnly') === 'true') {
      userChangedTabRef.current = true;
      setTab('daily');
      setSpoofOnly(true);
    }
  }, []);

  const [page, setPage] = useState(1);
  const [totalClasses, setTotalClasses] = useState(0);
  const [totalRecap, setTotalRecap] = useState(0);
  const [totalDaily, setTotalDaily] = useState(0);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [classSummaries, setClassSummaries] = useState<ClassSummaryExportRow[]>([]);
  const [recapRows, setRecapRows] = useState<RecapExportRow[]>([]);
  const [dailyRecords, setDailyRecords] = useState<DailyRow[]>([]);
  const [inspecting, setInspecting] = useState<AttendanceInspectTarget | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/academic-years', { cache: 'no-store', signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json();
        setYears(data.academicYears);
        setHistoricalClasses(data.historicalClasses || {});
      }).catch(() => {});
    return () => controller.abort();
  }, []);

  function selectPeriod(yearId: string, term: string) {
    const year = years.find((item) => String(item.id) === yearId);
    if (yearId !== academicYearId) setClassId('');
    setAcademicYearId(yearId);
    setSemester(term);
    setPage(1);
    setStartDate(year ? term === '1' ? year.semester1Start : term === '2' ? year.semester2Start : year.startDate : monthStart);
    const end = year ? term === '1' ? year.semester1End : term === '2' ? year.semester2End : year.endDate : today;
    setEndDate(end);
  }

  const limit = 50;

  useEffect(() => {
    if (!userChangedTabRef.current && classes.length > 1 && !classId) {
      setTab('classes');
    }
  }, [classes.length, classId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        startDate,
        endDate,
        tab,
        page: String(page),
        limit: String(limit),
      });
      if (classId) params.set('classId', classId);
      if (academicYearId) params.set('academicYearId', academicYearId);
      if (semester) params.set('semester', semester);
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (tab === 'daily' && spoofOnly) params.set('spoofOnly', 'true');

      try {
        const res = await fetch(`/api/attendance/records?${params.toString()}`, {
          cache: 'no-store',
          signal,
        });
        if (res.ok) {
          const json = await res.json();
          setClassSummaries(json.classSummaries || []);
          setRecapRows(json.recapRows || []);
          setDailyRecords(json.dailyRecords || []);
          setTotalClasses(json.totalClasses ?? 0);
          setTotalRecap(json.totalRecap ?? 0);
          setTotalDaily(json.totalDaily ?? 0);
          setTotal(json.total ?? 0);
          setTotalPages(json.totalPages ?? 1);
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.error('[AttendanceRecapView] Gagal memuat data:', err);
        }
      }
    },
    [startDate, endDate, classId, academicYearId, semester, debouncedSearch, tab, page, spoofOnly],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const classIdByName = useMemo(
    () => new Map(visibleClasses.map((c) => [c.name, c.id])),
    [visibleClasses],
  );
  const selectedClassName = useMemo(
    () => visibleClasses.find((c) => String(c.id) === classId)?.name || '',
    [visibleClasses, classId],
  );

  const availableGrades = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const c of classSummaries) {
      if (c.gradeLevel && c.gradeLevel !== '-' && !seen.has(c.gradeLevel)) {
        seen.add(c.gradeLevel);
        list.push(c.gradeLevel);
      }
    }
    return list;
  }, [classSummaries]);

  const filteredClassSummaries = useMemo(() => {
    if (gradeFilter === 'ALL') return classSummaries;
    return classSummaries.filter((c) => c.gradeLevel === gradeFilter);
  }, [classSummaries, gradeFilter]);

  const classTotals = useMemo(() => {
    let students = 0;
    let hadir = 0;
    let terlambat = 0;
    let tugasLuar = 0;
    let sakit = 0;
    let izin = 0;
    let alpha = 0;
    let totalStudentDays = 0;
    for (const c of filteredClassSummaries) {
      students += c.studentCount;
      hadir += c.hadir;
      terlambat += c.terlambat;
      tugasLuar += c.tugasLuar;
      sakit += c.sakit;
      izin += c.izin;
      alpha += c.alpha;
      totalStudentDays += c.totalStudentDays;
    }
    const rate =
      totalStudentDays > 0
        ? Math.round(((hadir + terlambat + tugasLuar) / totalStudentDays) * 100)
        : 0;
    return { students, hadir, terlambat, tugasLuar, sakit, izin, alpha, rate };
  }, [filteredClassSummaries]);

  function getExportUrl(format: 'csv' | 'xlsx', overrideClassId?: number | null) {
    const params = new URLSearchParams({ format, startDate, endDate });
    if (academicYearId) params.set('academicYearId', academicYearId);
    if (semester) params.set('semester', semester);
    const targetClassId =
      overrideClassId !== undefined
        ? overrideClassId
          ? String(overrideClassId)
          : ''
        : classId;
    if (targetClassId) params.set('classId', targetClassId);
    if (overrideClassId === undefined && debouncedSearch) {
      params.set('search', debouncedSearch);
    }
    return `/api/attendance/export?${params.toString()}`;
  }

  function openClassRecap(targetClassId: number) {
    userChangedTabRef.current = true;
    setClassId(String(targetClassId));
    setTab('recap');
    setPage(1);
  }

  function resetToAllClasses() {
    userChangedTabRef.current = true;
    setClassId('');
    setTab(classes.length > 1 ? 'classes' : 'recap');
    setPage(1);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Tahun ajaran">
            <select className={inputClass} value={academicYearId} onChange={(event) => selectPeriod(event.target.value, '')}>
              <option value="">Rentang tanggal</option>
              {[...years].reverse().map((year) => <option key={year.id} value={year.id}>{year.name}{year.status === 'ACTIVE' ? ' · Aktif' : ''}</option>)}
            </select>
          </Field>
          <Field label="Semester">
            <select className={inputClass} value={semester} disabled={!academicYearId} onChange={(event) => selectPeriod(academicYearId, event.target.value)}>
              <option value="">Semua semester</option><option value="1">Ganjil</option><option value="2">Genap</option>
            </select>
          </Field>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#586b60] mb-1">
              Dari Tanggal
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#dfe7e1] px-3 py-1.5 text-sm text-[#15372b]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#586b60] mb-1">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#dfe7e1] px-3 py-1.5 text-sm text-[#15372b]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#586b60] mb-1">
              Kelas
            </label>
            <select
              value={classId}
              onChange={(e) => {
                const next = e.target.value;
                setClassId(next);
                setPage(1);
                if (next && tab === 'classes') {
                  userChangedTabRef.current = true;
                  setTab('recap');
                }
              }}
              className="rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-1.5 text-sm text-[#15372b]"
            >
              <option value="">Semua Kelas</option>
              {visibleClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#586b60] mb-1">
              Cari Siswa
            </label>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#7c8881] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nama / NIS..."
                className="rounded-[8px] border border-[#dfe7e1] pl-8 pr-3 py-1.5 text-sm text-[#15372b]"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={getExportUrl('csv')}
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-white px-3 py-2 text-xs font-bold text-[#15372b] hover:bg-[#f0f5ed]"
          >
            <Download className="h-3.5 w-3.5" />
            {selectedClassName ? `CSV (${selectedClassName})` : 'Unduh CSV (Per Kelas)'}
          </a>
          <a
            href={getExportUrl('xlsx')}
            className="inline-flex items-center gap-1.5 rounded-[7px] bg-[#154d42] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#226351]"
          >
            <Download className="h-3.5 w-3.5 text-[#d5f386]" />
            {selectedClassName
              ? `Excel (${selectedClassName})`
              : 'Unduh Excel Per Kelas (.xlsx)'}
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-[9px] border border-[#dfe7e1] bg-white p-1">
          {(classes.length > 1 || totalClasses > 1) && (
            <button
              type="button"
              onClick={() => {
                userChangedTabRef.current = true;
                setTab('classes');
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[7px] px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                tab === 'classes' ? 'bg-[#154d42] text-white' : 'text-[#586b60]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Per Kelas ({totalClasses.toLocaleString('id-ID')})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              userChangedTabRef.current = true;
              setTab('recap');
              setPage(1);
            }}
            className={`inline-flex items-center gap-1.5 rounded-[7px] px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
              tab === 'recap' ? 'bg-[#154d42] text-white' : 'text-[#586b60]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Rekap Per Siswa ({totalRecap.toLocaleString('id-ID')})
          </button>
          <button
            type="button"
            onClick={() => {
              userChangedTabRef.current = true;
              setTab('daily');
              setPage(1);
            }}
            className={`rounded-[7px] px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
              tab === 'daily' ? 'bg-[#154d42] text-white' : 'text-[#586b60]'
            }`}
          >
            Log Harian ({totalDaily.toLocaleString('id-ID')})
          </button>
        </div>

        {selectedClassName && classes.length > 1 && (
          <button
            type="button"
            onClick={resetToAllClasses}
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-white px-3 py-1.5 text-xs font-bold text-[#15372b] hover:bg-[#edf3ed] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Semua Kelas
          </button>
        )}

        {tab === 'daily' && (
          <button
            type="button"
            onClick={() => {
              setSpoofOnly((prev) => !prev);
              setPage(1);
            }}
            className={`inline-flex items-center gap-1.5 rounded-[7px] border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              spoofOnly
                ? 'border-[#ebc6c2] bg-[#f9ebe8] text-[#8b352c]'
                : 'border-[#dce4de] bg-white text-[#586b60] hover:bg-[#f0f5ed]'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Hanya Terindikasi Spoofing
          </button>
        )}
      </div>

      {tab === 'classes' ? (
        <div className="space-y-3">
          {availableGrades.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setGradeFilter('ALL')}
                className={`rounded-full px-3 py-1 text-xs font-bold border cursor-pointer ${
                  gradeFilter === 'ALL'
                    ? 'border-[#154d42] bg-[#edf3ed] text-[#154d42]'
                    : 'border-[#dfe7e1] bg-white text-[#586b60]'
                }`}
              >
                Semua Tingkat ({classSummaries.length})
              </button>
              {availableGrades.map((grade) => (
                <button
                  key={grade}
                  type="button"
                  onClick={() => setGradeFilter(grade)}
                  className={`rounded-full px-3 py-1 text-xs font-bold border cursor-pointer ${
                    gradeFilter === grade
                      ? 'border-[#154d42] bg-[#edf3ed] text-[#154d42]'
                      : 'border-[#dfe7e1] bg-white text-[#586b60]'
                  }`}
                >
                  Tingkat {grade}
                </button>
              ))}
            </div>
          )}

          <div className="overflow-x-auto rounded-[14px] border border-[#dfe7e1] bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e7ece9] bg-[#f8faf9] text-xs font-bold uppercase tracking-wider text-[#586b60]">
                <tr>
                  <th className="px-4 py-3">Kelas</th>
                  <th className="px-4 py-3 text-center">Siswa</th>
                  <th className="px-4 py-3 text-center">Hadir</th>
                  <th className="px-4 py-3 text-center">Telat</th>
                  <th className="px-4 py-3 text-center">Tugas Luar</th>
                  <th className="px-4 py-3 text-center">Sakit</th>
                  <th className="px-4 py-3 text-center">Izin</th>
                  <th className="px-4 py-3 text-center">Alpha</th>
                  <th className="px-4 py-3 text-right">Kehadiran</th>
                  <th className="px-4 py-3 text-right">Aksi & Ekspor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f3f1]">
                {filteredClassSummaries.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-[#586b60]">
                      Tidak ada data kelas pada filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredClassSummaries.map((c) => (
                    <tr
                      key={`${c.classId ?? 'none'}-${c.className}`}
                      className="hover:bg-[#f8faf9]"
                    >
                      <td className="px-4 py-3 font-display font-bold text-[#15372b]">
                        {c.className === '-' ? 'Tanpa Kelas' : `Kelas ${c.className}`}
                      </td>
                      <td className="px-4 py-3 text-center font-semibold text-[#586b60] tabular-nums">
                        {c.studentCount}
                      </td>
                      <td className="px-4 py-3 text-center font-bold text-[#1c5439] tabular-nums">
                        {c.hadir}
                      </td>
                      <td className="px-4 py-3 text-center font-bold text-[#7a4f13] tabular-nums">
                        {c.terlambat}
                      </td>
                      <td className="px-4 py-3 text-center font-bold text-[#4c2e85] tabular-nums">
                        {c.tugasLuar}
                      </td>
                      <td className="px-4 py-3 text-center text-[#8b352c] tabular-nums">
                        {c.sakit}
                      </td>
                      <td className="px-4 py-3 text-center text-[#27556b] tabular-nums">
                        {c.izin}
                      </td>
                      <td className="px-4 py-3 text-center font-semibold text-[#7d2934] tabular-nums">
                        {c.alpha}
                      </td>
                      <td className="px-4 py-3 text-right font-display font-bold text-[#154d42] tabular-nums">
                        {c.attendanceRatePercent}%
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {c.classId !== null && (
                            <>
                              <button
                                type="button"
                                onClick={() => openClassRecap(c.classId!)}
                                className="inline-flex items-center gap-1 rounded-[6px] border border-[#dce4de] bg-white px-2.5 py-1 text-xs font-semibold text-[#15372b] hover:bg-[#edf3ed] cursor-pointer"
                              >
                                <Users className="h-3 w-3" />
                                Lihat Siswa
                              </button>
                              <a
                                href={getExportUrl('csv', c.classId)}
                                className="inline-flex items-center gap-1 rounded-[6px] border border-[#dce4de] bg-white px-2 py-1 text-xs font-semibold text-[#15372b] hover:bg-[#f0f5ed]"
                              >
                                CSV
                              </a>
                              <a
                                href={getExportUrl('xlsx', c.classId)}
                                className="inline-flex items-center gap-1 rounded-[6px] bg-[#154d42] px-2 py-1 text-xs font-semibold text-white hover:bg-[#226351]"
                              >
                                Excel
                              </a>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredClassSummaries.length > 0 && (
                <tfoot className="border-t border-[#dfe7e1] bg-[#edf3ed]/65 text-xs font-bold text-[#15372b]">
                  <tr>
                    <td className="px-4 py-3">
                      Total ({filteredClassSummaries.length} kelas)
                    </td>
                    <td className="px-4 py-3 text-center tabular-nums">
                      {classTotals.students.toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-3 text-center text-[#1c5439] tabular-nums">
                      {classTotals.hadir.toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-3 text-center text-[#7a4f13] tabular-nums">
                      {classTotals.terlambat.toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-3 text-center text-[#4c2e85] tabular-nums">
                      {classTotals.tugasLuar.toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-3 text-center text-[#8b352c] tabular-nums">
                      {classTotals.sakit.toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-3 text-center text-[#27556b] tabular-nums">
                      {classTotals.izin.toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-3 text-center text-[#7d2934] tabular-nums">
                      {classTotals.alpha.toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-3 text-right text-[#154d42] tabular-nums">
                      {classTotals.rate}%
                    </td>
                    <td className="px-4 py-3" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      ) : tab === 'recap' ? (
        <div className="overflow-x-auto rounded-[14px] border border-[#dfe7e1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e7ece9] bg-[#f8faf9] text-xs font-bold uppercase tracking-wider text-[#586b60]">
              <tr>
                <th className="px-4 py-3">NIS</th>
                <th className="px-4 py-3">Nama Siswa</th>
                <th className="px-4 py-3">Kelas</th>
                <th className="px-4 py-3 text-center">Hadir</th>
                <th className="px-4 py-3 text-center">Telat</th>
                <th className="px-4 py-3 text-center">Tugas Luar</th>
                <th className="px-4 py-3 text-center">Sakit</th>
                <th className="px-4 py-3 text-center">Izin</th>
                <th className="px-4 py-3 text-center">Alpha</th>
                <th className="px-4 py-3 text-right">Kehadiran</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0f3f1]">
              {recapRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[#586b60]">
                    Tidak ada data siswa.
                  </td>
                </tr>
              ) : (
                recapRows.map((r, idx) => {
                  const showGroupHeader =
                    !classId &&
                    (idx === 0 || recapRows[idx - 1].className !== r.className);
                  const groupClassId = classIdByName.get(r.className);

                  return (
                    <React.Fragment key={r.identifier}>
                      {showGroupHeader && (
                        <tr className="bg-[#edf3ed]/75 border-y border-[#dce6dd]">
                          <td colSpan={10} className="px-4 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-display text-xs font-extrabold uppercase tracking-wider text-[#15372b]">
                                {r.className === '-'
                                  ? 'Tanpa Kelas'
                                  : `Kelas ${r.className}`}
                              </span>
                              {groupClassId !== undefined && (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openClassRecap(groupClassId)}
                                    className="rounded-[5px] border border-[#cddbcf] bg-white px-2 py-0.5 text-[11px] font-bold text-[#154d42] hover:bg-[#f4f8f4] cursor-pointer"
                                  >
                                    Filter Kelas Ini
                                  </button>
                                  <a
                                    href={getExportUrl('csv', groupClassId)}
                                    className="rounded-[5px] border border-[#cddbcf] bg-white px-2 py-0.5 text-[11px] font-bold text-[#15372b] hover:bg-[#f4f8f4]"
                                  >
                                    CSV
                                  </a>
                                  <a
                                    href={getExportUrl('xlsx', groupClassId)}
                                    className="rounded-[5px] bg-[#154d42] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-[#226351]"
                                  >
                                    Excel
                                  </a>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                      <tr className="hover:bg-[#f8faf9]">
                        <td className="px-4 py-3 text-xs font-semibold text-[#586b60] tabular-nums">
                          {r.identifier}
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#15372b]">
                          {r.name}
                        </td>
                        <td className="px-4 py-3">{r.className}</td>
                        <td className="px-4 py-3 text-center font-bold text-[#1c5439] tabular-nums">
                          {r.hadir}
                        </td>
                        <td className="px-4 py-3 text-center font-bold text-[#7a4f13] tabular-nums">
                          {r.terlambat}
                        </td>
                        <td className="px-4 py-3 text-center font-bold text-[#4c2e85] tabular-nums">
                          {r.tugasLuar}
                        </td>
                        <td className="px-4 py-3 text-center text-[#8b352c] tabular-nums">
                          {r.sakit}
                        </td>
                        <td className="px-4 py-3 text-center text-[#27556b] tabular-nums">
                          {r.izin}
                        </td>
                        <td className="px-4 py-3 text-center font-semibold text-[#7d2934] tabular-nums">
                          {r.alpha}
                        </td>
                        <td className="px-4 py-3 text-right font-display font-bold text-[#154d42] tabular-nums">
                          {r.attendanceRatePercent}%
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[14px] border border-[#dfe7e1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e7ece9] bg-[#f8faf9] text-xs font-bold uppercase tracking-wider text-[#586b60]">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Siswa</th>
                <th className="px-4 py-3">Kelas</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Masuk / Pulang</th>
                <th className="px-4 py-3">Jarak / Wajah</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0f3f1]">
              {dailyRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#586b60]">
                    Tidak ada log absensi pada rentang tanggal ini.
                  </td>
                </tr>
              ) : (
                dailyRecords.map((d) => (
                  <tr key={d.id} className="hover:bg-[#f8faf9]">
                    <td className="px-4 py-3 text-xs font-semibold tabular-nums">
                      {d.date}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#15372b]">{d.name}</div>
                      <div className="text-xs text-[#586b60]">{d.identifier}</div>
                    </td>
                    <td className="px-4 py-3">{d.className}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={d.status} />
                        {d.spoofFlagged && (
                          <SpoofRiskBadge
                            score={d.spoofScore ?? 0}
                            reviewStatus={d.spoofReviewStatus}
                            compact
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {d.checkInTime || '-'} / {d.checkOutTime || '-'}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {d.distanceMeters !== null ? `${d.distanceMeters} m` : '-'} ·{' '}
                      {d.faceConfidencePercent !== null
                        ? `${d.faceConfidencePercent}%`
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setInspecting({ ...d, recordId: d.id })}
                        className="inline-flex items-center gap-1 rounded-[6px] border border-[#dce4de] px-2.5 py-1 text-xs font-semibold text-[#15372b] hover:bg-[#edf3ed] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Detail / Edit
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab !== 'classes' && total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#dfe7e1] bg-white px-4 py-3 text-xs text-[#586b60]">
          <div className="tabular-nums">
            Menampilkan <strong>{(page - 1) * limit + 1}</strong>–
            <strong>{Math.min(total, page * limit)}</strong> dari{' '}
            <strong>{total.toLocaleString('id-ID')}</strong>{' '}
            {tab === 'recap' ? 'siswa' : 'catatan'}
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

      {inspecting && (
        <AttendanceDetailModal
          target={inspecting}
          onClose={() => setInspecting(null)}
          onUpdated={loadData}
        />
      )}
    </div>
  );
}
