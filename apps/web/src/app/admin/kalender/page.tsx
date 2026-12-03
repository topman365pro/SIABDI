'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AdminDialog, Feedback, Field, buttonClass, headingClass, inputClass, panelClass, primaryClass, requestJson } from '@/components/AcademicAdminUI';
import { CALENDAR_CATEGORIES, type AcademicYear, type CalendarEvent } from '@siabdi/db/schema';
import { getSchoolDateTime } from '@siabdi/core/attendance-rules';
import { useCurrentUser } from '@/lib/use-current-user';

const categoryNames: Record<CalendarEvent['category'], string> = {
  LIBUR_NASIONAL: 'Libur nasional', CUTI_BERSAMA: 'Cuti bersama', LIBUR_SEKOLAH: 'Libur sekolah',
  KEGIATAN_KHUSUS: 'Kegiatan khusus', JADWAL_KHUSUS: 'Jadwal khusus',
};
const days = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const monthLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', month: 'long', year: 'numeric' });
type Draft = Omit<CalendarEvent, 'id' | 'sourceKey' | 'bypassTimeWindow'> & { id?: number };

export default function CalendarPage() {
  const { data: me } = useCurrentUser();
  const today = getSchoolDateTime(new Date(), me?.school.timezone).dateKey;
  const [month, setMonth] = useState(() => new Date(`${today.slice(0, 7)}-01T00:00:00Z`));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [selected, setSelected] = useState(today);
  const [preset, setPreset] = useState(2026);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    const data = await requestJson<{ events: CalendarEvent[]; academicYears: AcademicYear[] }>('/api/admin/calendar');
    setEvents(data.events);
    setYears(data.academicYears);
  }
  useEffect(() => { void load().catch((err) => { setError(true); setFeedback(err.message); }); }, []);

  const firstDay = (month.getUTCDay() + 6) % 7;
  const monthDays = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  const monthEnd = `${dateKey(month).slice(0, 7)}-${monthDays}`;
  const monthEvents = events.filter((event) => event.startDate <= monthEnd && event.endDate >= dateKey(month));

  function moveMonth(offset: number) {
    const nextMonth = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + offset, 1));
    setMonth(nextMonth);
    setSelected(dateKey(nextMonth));
  }

  async function mutate(action: () => Promise<string>) {
    setBusy(true);
    setFeedback('');
    setError(false);
    try {
      setFeedback(await action());
      await load();
    } catch (err) {
      setError(true);
      setFeedback(err instanceof Error ? err.message : 'Permintaan gagal.');
    } finally {
      setBusy(false);
    }
  }

  function createDraft(day: string) {
    setFeedback('');
    setDraft({
      title: '', category: 'LIBUR_SEKOLAH', startDate: day, endDate: day, isAttendanceClosed: true,
      customCheckInStart: null, customLateThreshold: null, customCheckOutStart: null,
      academicYearId: null, notes: null,
    });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    void mutate(async () => {
      await requestJson(draft.id ? `/api/admin/calendar/${draft.id}` : '/api/admin/calendar', draft.id ? 'PATCH' : 'POST', draft);
      setDraft(null);
      return 'Agenda tersimpan.';
    });
  }

  if (!me) return <div className="p-6 text-sm text-[#586b60]">Memuat kalender…</div>;
  return (
    <AppShell user={me.user} schoolName={me.school.schoolName} timezone={me.school.timezone} breadcrumb={['Manajemen', 'Kalender & Libur']}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className={headingClass}>Kalender & Libur</h1>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Tahun preset libur" className={inputClass} value={preset} onChange={(event) => setPreset(Number(event.target.value))}>
              {[2025, 2026, 2027].map((year) => <option key={year}>{year}</option>)}
            </select>
            <button className={buttonClass} disabled={busy} onClick={() => void mutate(async () => {
              const data = await requestJson<{ added: number; skipped: number }>('/api/admin/calendar/import-preset', 'POST', { year: preset });
              return `${data.added} agenda ditambahkan, ${data.skipped} sudah ada.`;
            })}>Impor Libur Nasional RI</button>
            <button className={`${primaryClass} inline-flex items-center gap-2`} onClick={() => createDraft(selected)}><Plus size={16} /> Tambah agenda</button>
          </div>
        </div>
        {!draft && <Feedback message={feedback} error={error} />}
        <section className={panelClass} aria-label="Kalender bulanan">
          <div className="mb-4 flex items-center justify-between">
            <button aria-label="Bulan sebelumnya" className={buttonClass} onClick={() => moveMonth(-1)}><ChevronLeft size={18} /></button>
            <h2 className="font-display text-lg font-bold capitalize text-[#15372b]">{monthLabel.format(month)}</h2>
            <button aria-label="Bulan berikutnya" className={buttonClass} onClick={() => moveMonth(1)}><ChevronRight size={18} /></button>
          </div>
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-[#dfe7e1] bg-[#dfe7e1]">
            {days.map((day) => <div key={day} className="bg-[#edf3ed] py-2 text-center text-xs font-bold text-[#586b60]">{day}</div>)}
            {Array.from({ length: firstDay }, (_, index) => <div key={`empty-${index}`} className="bg-[#f6f8f7]" />)}
            {Array.from({ length: monthDays }, (_, index) => {
              const date = `${dateKey(month).slice(0, 7)}-${String(index + 1).padStart(2, '0')}`;
              const agenda = monthEvents.filter((item) => item.startDate <= date && item.endDate >= date);
              const closed = agenda.some((item) => item.isAttendanceClosed);
              return (
                <button key={date} type="button" aria-label={`${date}${agenda.length ? ` · ${agenda.map((item) => item.title).join(', ')}` : ' · Tambah agenda'}`}
                  aria-current={date === today ? 'date' : undefined}
                  className={`flex min-h-12 min-w-0 flex-col items-start p-1.5 text-left text-xs hover:brightness-95 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-[#245b43] sm:min-h-20 sm:p-2 ${closed ? 'bg-[#fff2ee] text-[#8b3029]' : agenda.length ? 'bg-[#e8f3eb] text-[#245b43]' : 'bg-white text-[#15372b]'}`}
                  onClick={() => { setSelected(date); if (agenda[0]) { setFeedback(''); setDraft(agenda[0]); } else createDraft(date); }}>
                  <span className={date === today ? 'inline-grid size-6 place-items-center rounded-full bg-[#154d42] font-bold text-white' : 'font-bold'}>{index + 1}</span>
                  {agenda.length > 0 && <span className="mt-1 block w-full truncate font-medium"><span className="sm:hidden">●</span><span className="hidden sm:inline">{agenda[0].title}{agenda.length > 1 ? ` +${agenda.length - 1}` : ''}</span></span>}
                </button>
              );
            })}
            {Array.from({ length: (7 - (firstDay + monthDays) % 7) % 7 }, (_, index) =>
              <div key={`end-${index}`} className="bg-[#f6f8f7]" />)}
          </div>
        </section>
        <section className={panelClass}>
          <h2 className="mb-3 font-display text-lg font-bold text-[#15372b]">Agenda {monthLabel.format(month)}</h2>
          <div className="overflow-x-auto">
            {monthEvents.length === 0 ? <p className="text-sm text-[#586b60]">Belum ada agenda pada bulan ini.</p> :
              <table className="w-full text-left text-sm">
                <thead className="text-[#586b60]"><tr><th className="py-2 pr-4">Tanggal</th><th className="pr-4">Agenda</th><th className="pr-4">Absensi</th><th><span className="sr-only">Tindakan</span></th></tr></thead>
                <tbody>{monthEvents.map((item) => <tr key={item.id} className="border-t border-[#dfe7e1]">
                  <td className="py-3 pr-4 tabular-nums">{item.startDate}{item.endDate !== item.startDate && ` – ${item.endDate}`}</td>
                  <td className="pr-4"><div className="font-semibold">{item.title}</div><div className="text-xs text-[#586b60]">{categoryNames[item.category]}</div></td>
                  <td className="pr-4">{item.isAttendanceClosed ? 'Ditutup' : 'Dibuka'}</td>
                  <td><button className={buttonClass} onClick={() => { setFeedback(''); setDraft(item); }}>Edit</button></td>
                </tr>)}</tbody>
              </table>}
          </div>
        </section>
      </div>
      {draft && (
        <AdminDialog title={draft.id ? 'Edit agenda' : 'Tambah agenda'} onClose={() => { if (!busy) setDraft(null); }}>
          <form onSubmit={save} className="grid gap-4">
            <Field label="Nama agenda"><input className={inputClass} required maxLength={160} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tanggal mulai"><input type="date" className={inputClass} required value={draft.startDate} onChange={(event) => setDraft({ ...draft, startDate: event.target.value, endDate: draft.endDate < event.target.value ? event.target.value : draft.endDate })} /></Field>
              <Field label="Tanggal akhir"><input type="date" className={inputClass} required min={draft.startDate} value={draft.endDate} onChange={(event) => setDraft({ ...draft, endDate: event.target.value })} /></Field>
              <Field label="Kategori"><select className={inputClass} value={draft.category} onChange={(event) => {
                const category = event.target.value as CalendarEvent['category'];
                setDraft({ ...draft, category, isAttendanceClosed: category.startsWith('LIBUR') || category === 'CUTI_BERSAMA' });
              }}>{CALENDAR_CATEGORIES.map((key) => <option key={key} value={key}>{categoryNames[key]}</option>)}</select></Field>
              <Field label="Tahun ajaran"><select className={inputClass} value={draft.academicYearId ?? ''} onChange={(event) => setDraft({ ...draft, academicYearId: Number(event.target.value) || null })}>
                <option value="">Semua tahun ajaran</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
              </select></Field>
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={draft.isAttendanceClosed} onChange={(event) => setDraft({ ...draft, isAttendanceClosed: event.target.checked })} /> Tutup absensi selama agenda</label>
            {!draft.isAttendanceClosed && <div className="grid gap-3 sm:grid-cols-3">
              {([['customCheckInStart', 'Jam masuk'], ['customLateThreshold', 'Batas terlambat'], ['customCheckOutStart', 'Jam pulang']] as const).map(([key, label]) =>
                <Field key={key} label={label}><input type="time" className={inputClass} value={draft[key] ?? ''} onChange={(event) => setDraft({ ...draft, [key]: event.target.value || null })} /></Field>)}
              <p className="text-xs text-[#586b60] sm:col-span-3">Kolom kosong mengikuti jadwal mingguan atau jam sekolah.</p>
            </div>}
            <Field label="Catatan"><textarea className={inputClass} value={draft.notes ?? ''} maxLength={1000} onChange={(event) => setDraft({ ...draft, notes: event.target.value || null })} /></Field>
            <Feedback message={feedback} error={error} />
            <div className="flex flex-wrap justify-between gap-2">
              {draft.id && <button type="button" className={buttonClass} disabled={busy} onClick={() => {
                if (window.confirm(`Hapus agenda “${draft.title}”?`)) void mutate(async () => {
                  await requestJson(`/api/admin/calendar/${draft.id}`, 'DELETE'); setDraft(null); return 'Agenda dihapus.';
                });
              }}>Hapus agenda</button>}
              <button type="submit" className={`${primaryClass} ml-auto`} disabled={busy}>Simpan agenda</button>
            </div>
          </form>
        </AdminDialog>
      )}
    </AppShell>
  );
}
