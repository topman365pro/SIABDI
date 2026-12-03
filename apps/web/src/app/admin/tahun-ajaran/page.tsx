'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AdminDialog, Feedback, Field, buttonClass, headingClass, inputClass, panelClass, primaryClass, requestJson } from '@/components/AcademicAdminUI';
import type { AcademicYear } from '@siabdi/db/schema';
import { useCurrentUser } from '@/lib/use-current-user';

type ClassOption = { id: number; name: string; gradeLevel: string; studentCount: number };
type Mapping = { sourceClassId: number | null; action: 'PROMOTED' | 'GRADUATED' | 'RETAINED'; targetClassId: number | null };
type Preview = {
  previewToken: string;
  rows: { id: number; name: string; className: string | null; action: Mapping['action']; targetClassName: string | null }[];
  summary: { promoted: number; graduated: number; retained: number };
};
type Draft = Omit<AcademicYear, 'id' | 'status'> & { id?: number };

const labels = { ACTIVE: 'Aktif', UPCOMING: 'Mendatang', ARCHIVED: 'Arsip' };
const actions = { PROMOTED: 'Naik kelas', GRADUATED: 'Lulus', RETAINED: 'Tetap di tingkat yang sama' };
const dates = [
  ['startDate', 'Awal tahun ajaran'], ['endDate', 'Akhir tahun ajaran'],
  ['semester1Start', 'Awal semester ganjil'], ['semester1End', 'Akhir semester ganjil'],
  ['semester2Start', 'Awal semester genap'], ['semester2End', 'Akhir semester genap'],
] as const;
const nextGrade: Record<string, string> = { X: 'XI', XI: 'XII' };

export default function AcademicYearsPage() {
  const { data: me } = useCurrentUser();
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [unassigned, setUnassigned] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(0);
  const [targetId, setTargetId] = useState(0);
  const [mapping, setMapping] = useState<Mapping[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = years.find((year) => year.status === 'ACTIVE');
  const targets = years.filter((year) => year.status === 'UPCOMING' && (!active || year.startDate > active.endDate));

  async function load() {
    const [periods, groups] = await Promise.all([
      requestJson<{ academicYears: AcademicYear[] }>('/api/admin/academic-years'),
      requestJson<{ classes: ClassOption[]; unassignedStudents: number }>('/api/admin/classes'),
    ]);
    setYears(periods.academicYears);
    setClasses(groups.classes);
    setUnassigned(groups.unassignedStudents ?? 0);
  }

  useEffect(() => { void load().catch((err) => { setError(true); setFeedback(err.message); }); }, []);

  async function mutate(action: () => Promise<string | undefined>) {
    setBusy(true);
    setFeedback('');
    setError(false);
    try {
      const message = await action();
      if (message) { setFeedback(message); await load(); }
    } catch (err) {
      setError(true);
      setFeedback(err instanceof Error ? err.message : 'Permintaan gagal.');
    } finally {
      setBusy(false);
    }
  }

  function add() {
    const lastYear = years[years.length - 1];
    const first = lastYear ? Number(lastYear.name.split('/')[1]) : new Date().getFullYear();
    setFeedback('');
    setDraft({
      name: `${first}/${first + 1}`, startDate: `${first}-07-01`, endDate: `${first + 1}-06-30`,
      semester1Start: `${first}-07-01`, semester1End: `${first}-12-31`,
      semester2Start: `${first + 1}-01-01`, semester2End: `${first + 1}-06-30`, activeSemester: 1, notes: null,
    });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    void mutate(async () => {
      await requestJson(draft.id ? `/api/admin/academic-years/${draft.id}` : '/api/admin/academic-years', draft.id ? 'PATCH' : 'POST', draft);
      setDraft(null);
      return 'Tahun ajaran tersimpan.';
    });
  }

  function startWizard() {
    setFeedback('');
    setTargetId(targets[0]?.id ?? 0);
    setPreview(null);
    setMapping(classes.filter((group) => group.studentCount > 0).map((group): Mapping => ({
      sourceClassId: group.id,
      action: group.gradeLevel === 'XII' ? 'GRADUATED' : nextGrade[group.gradeLevel] ? 'PROMOTED' : 'RETAINED',
      targetClassId: group.gradeLevel === 'XII' || nextGrade[group.gradeLevel] ? null : group.id,
    })).concat(unassigned > 0 ? [{ sourceClassId: null, action: 'RETAINED', targetClassId: null }] : []));
    setStep(1);
  }

  function runRollover(dryRun: boolean) {
    if (!active) return;
    void mutate(async () => {
      const result = await requestJson<Preview>(`/api/admin/academic-years/${active.id}/rollover`, 'POST', {
        targetYearId: targetId, mappings: mapping, dryRun, previewToken: dryRun ? undefined : preview?.previewToken,
      });
      if (dryRun) {
        setPreview(result);
        setStep(3);
        return;
      }
      setStep(0);
      setPreview(null);
      return `Tahun ajaran baru aktif. ${result.summary.promoted} naik kelas, ${result.summary.retained} tetap, dan ${result.summary.graduated} lulus.`;
    });
  }

  if (!me) return <div className="p-6 text-sm text-[#586b60]">Memuat tahun ajaran…</div>;
  return (
    <AppShell user={me.user} schoolName={me.school.schoolName} timezone={me.school.timezone} breadcrumb={['Manajemen', 'Tahun Ajaran']}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className={headingClass}>Tahun Ajaran</h1>
          <button className={`${primaryClass} inline-flex items-center gap-2`} onClick={add}><Plus size={16} /> Tambah tahun ajaran</button>
        </div>
        {!draft && !step && <Feedback message={feedback} error={error} />}
        {active && <section className="flex flex-wrap items-end justify-between gap-5 rounded-xl bg-[#154d42] p-5 text-white sm:p-6">
          <div>
            <p className="text-sm font-semibold text-[#d5f386]">Tahun ajaran aktif</p>
            <h2 className="mt-1 font-display text-3xl font-extrabold">{active.name}</h2>
            <p className="mt-1 text-sm text-[#e1eee5]">{active.startDate} – {active.endDate}</p>
          </div>
          <label className="grid gap-1.5 text-sm font-semibold">Semester aktif
            <select className={inputClass} disabled={busy} value={active.activeSemester} onChange={(event) => {
              const activeSemester = Number(event.target.value);
              void mutate(async () => {
                await requestJson(`/api/admin/academic-years/${active.id}`, 'PATCH', { activeSemester });
                return 'Semester aktif diperbarui.';
              });
            }}><option value={1}>Ganjil</option><option value={2}>Genap</option></select>
          </label>
        </section>}
        <section className={panelClass}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-[#15372b]">Daftar tahun ajaran</h2>
            <button className={buttonClass} disabled={!active || targets.length === 0 || busy} onClick={startWizard}>Kenaikan kelas & kelulusan</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[#586b60]"><tr><th className="py-2 pr-4">Tahun</th><th className="pr-4">Rentang</th><th className="pr-4">Status</th><th><span className="sr-only">Tindakan</span></th></tr></thead>
              <tbody>{[...years].reverse().map((year) => <tr key={year.id} className="border-t border-[#dfe7e1]">
                <td className="py-3 pr-4 font-bold">{year.name}</td>
                <td className="pr-4 tabular-nums">{year.startDate} – {year.endDate}</td>
                <td className="pr-4">{labels[year.status]}</td>
                <td><div className="flex flex-wrap gap-2">
                  <button className={buttonClass} onClick={() => { setFeedback(''); setDraft(year); }}>Edit</button>
                  {year.status === 'UPCOMING' && <button className={buttonClass} disabled={busy} onClick={() => {
                    if (window.confirm(`Aktifkan ${year.name} dengan kelas siswa saat ini?`)) void mutate(async () => {
                      await requestJson(`/api/admin/academic-years/${year.id}`, 'PATCH', { activate: true });
                      return `${year.name} sekarang aktif.`;
                    });
                  }}>Aktifkan dengan kelas saat ini</button>}
                </div></td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      </div>

      {draft && <AdminDialog title={draft.id ? 'Edit tahun ajaran' : 'Tambah tahun ajaran'} onClose={() => { if (!busy) setDraft(null); }}>
        <form onSubmit={save} className="grid gap-4">
          <Field label="Nama tahun ajaran"><input className={inputClass} required placeholder="2027/2028" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {dates.map(([key, label]) => <Field key={key} label={label}><input type="date" className={inputClass} required value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} /></Field>)}
          </div>
          <Field label="Catatan"><textarea className={inputClass} value={draft.notes ?? ''} maxLength={1000} onChange={(event) => setDraft({ ...draft, notes: event.target.value || null })} /></Field>
          <Feedback message={feedback} error={error} />
          <div className="flex justify-between gap-2">
            {draft.id && years.find((year) => year.id === draft.id)?.status !== 'ACTIVE' && <button type="button" className={buttonClass} disabled={busy} onClick={() => {
              if (window.confirm(`Hapus tahun ajaran ${draft.name}?`)) void mutate(async () => {
                await requestJson(`/api/admin/academic-years/${draft.id}`, 'DELETE'); setDraft(null); return 'Tahun ajaran dihapus.';
              });
            }}>Hapus tahun ajaran</button>}
            <button type="submit" className={`${primaryClass} ml-auto`} disabled={busy}>Simpan tahun ajaran</button>
          </div>
        </form>
      </AdminDialog>}

      {step > 0 && <AdminDialog title="Kenaikan kelas & kelulusan" onClose={() => { if (!busy) setStep(0); }}>
        <ol className="mb-5 grid grid-cols-3 gap-2 text-xs sm:text-sm">
          {['Tahun tujuan', 'Pemetaan kelas', 'Pratinjau'].map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined}
            className={`border-b-2 pb-2 ${step === index + 1 ? 'border-[#154d42] font-bold' : 'border-[#dfe7e1] text-[#586b60]'}`}>{index + 1}. {label}</li>)}
        </ol>
        {step === 1 && <div className="space-y-4">
          <p className="text-sm">Tahun asal <strong>{active?.name}</strong></p>
          <Field label="Tahun ajaran tujuan"><select className={inputClass} value={targetId} onChange={(event) => setTargetId(Number(event.target.value))}>
            {targets.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
          </select></Field>
        </div>}
        {step === 2 && <div className="grid gap-3">
          {mapping.map((entry, index) => {
            const from = classes.find((cls) => cls.id === entry.sourceClassId);
            const grade = from?.gradeLevel ?? '';
            const toGrade = entry.action === 'PROMOTED' ? nextGrade[grade] : grade;
            const choices = classes.filter((cls) => cls.gradeLevel === toGrade);
            function update(change: Partial<Mapping>) { setMapping((rows) => rows.map((row, i) => i === index ? { ...row, ...change } : row)); }
            return <div key={entry.sourceClassId ?? 'unassigned'} className="grid gap-2 border-b border-[#dfe7e1] pb-3 sm:grid-cols-3 sm:items-center">
              <div className="text-sm font-bold">{from?.name ?? 'Tanpa kelas'} <span className="font-normal text-[#586b60]">· {from?.studentCount ?? unassigned} siswa</span></div>
              <select aria-label={`Tindakan ${from?.name ?? 'tanpa kelas'}`} className={inputClass} value={entry.action} onChange={(event) => {
                const action = event.target.value as Mapping['action'];
                update({ action, targetClassId: action === 'RETAINED' ? entry.sourceClassId : null });
              }}>
                {nextGrade[grade] && <option value="PROMOTED">Naik kelas</option>}
                <option value="RETAINED">Tetap</option>
                {grade === 'XII' && <option value="GRADUATED">Lulus</option>}
              </select>
              {from && entry.action !== 'GRADUATED' && <select aria-label={`Kelas tujuan ${from.name}`} className={inputClass} value={entry.targetClassId ?? ''} onChange={(event) => update({ targetClassId: Number(event.target.value) || null })}>
                <option value="">Pilih kelas tujuan</option>{choices.map((cls) => <option key={cls.id} value={cls.id}>{cls.name}</option>)}
              </select>}
            </div>;
          })}
        </div>}
        {step === 3 && preview && <div className="space-y-3">
          <p className="text-sm">Pratinjau perpindahan dari {active?.name} ke {targets.find((year) => year.id === targetId)?.name}.</p>
          <p className="rounded-lg bg-[#e8f3eb] p-3 text-sm font-semibold">{preview.summary.promoted} naik kelas · {preview.summary.retained} tetap · {preview.summary.graduated} lulus</p>
          <ul className="max-h-60 divide-y divide-[#dfe7e1] overflow-y-auto text-sm">
            {preview.rows.map((row) => <li key={row.id} className="flex flex-wrap justify-between gap-1 py-2">
              <span className="font-semibold">{row.name}</span>
              <span>{row.className ?? 'Tanpa kelas'} → {row.targetClassName ?? (row.action === 'GRADUATED' ? 'Alumni' : 'Tanpa kelas')} · {actions[row.action]}</span>
            </li>)}
          </ul>
        </div>}
        <div className="mt-4"><Feedback message={feedback} error={error} /></div>
        <div className="mt-4 flex justify-between gap-2">
          {step > 1 && <button className={buttonClass} disabled={busy} onClick={() => { setFeedback(''); setStep(step - 1); }}>Kembali</button>}
          {step < 3 ? <button className={`${primaryClass} ml-auto inline-flex items-center gap-2`} disabled={busy || !targetId || (step === 2 && mapping.some((entry) => entry.sourceClassId && entry.action !== 'GRADUATED' && !entry.targetClassId))}
            onClick={() => step === 1 ? setStep(2) : runRollover(true)}>{step === 1 ? 'Lanjutkan' : 'Jalankan simulasi'} <ArrowRight size={16} /></button> :
            <button className={`${primaryClass} ml-auto`} disabled={busy || !preview} onClick={() => runRollover(false)}>Terapkan kenaikan & kelulusan</button>}
        </div>
      </AdminDialog>}
    </AppShell>
  );
}
