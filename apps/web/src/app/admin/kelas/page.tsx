'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useCurrentUser } from '@/lib/use-current-user';

interface ClassItem {
  id: number;
  name: string;
  gradeLevel: string;
  academicYear: string;
  homeroomTeacherId: number | null;
  homeroomTeacherName: string | null;
  studentCount: number;
}

interface TeacherOption {
  id: number;
  name: string;
  identifier: string;
}

export default function AdminKelasPage() {
  const { data: me, loading } = useCurrentUser();
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('X');
  const [academicYear, setAcademicYear] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/classes', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setClasses(json.classes || []);
      setAcademicYear((value) => value || json.activeAcademicYear?.name || '');
      setTeachers(json.teachers || []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setToast(null);
    const res = await fetch('/api/admin/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        gradeLevel,
        academicYear: academicYear || undefined,
        homeroomTeacherId: teacherId ? Number(teacherId) : null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setToast(json.error || 'Gagal menambah kelas.');
      return;
    }
    setName('');
    setToast('Kelas baru berhasil ditambahkan.');
    await load();
  }

  async function handleAssignTeacher(classId: number, newTeacherId: string) {
    const res = await fetch(`/api/admin/classes/${classId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        homeroomTeacherId: newTeacherId ? Number(newTeacherId) : null,
      }),
    });
    if (res.ok) {
      setToast('Wali kelas diperbarui.');
      await load();
    }
  }

  async function handleDelete(classId: number, className: string) {
    if (!confirm(`Hapus kelas ${className}?`)) return;
    const res = await fetch(`/api/admin/classes/${classId}`, { method: 'DELETE' });
    if (res.ok) {
      setToast('Kelas dihapus.');
      await load();
    }
  }

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat manajemen kelas...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Manajemen', 'Daftar Kelas']}
    >
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
            ROMBONGAN BELAJAR
          </div>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
            Manajemen Kelas & Wali Kelas
          </h1>
        </div>

        <form
          onSubmit={handleCreate}
          className="rounded-[14px] border border-[#dfe7e1] bg-white p-5 grid gap-3 sm:grid-cols-5 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-[#586b60] mb-1">
              Nama Kelas
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: X.2"
              className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#586b60] mb-1">
              Tingkat
            </label>
            <select
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2 text-sm"
            >
              <option value="X">X</option>
              <option value="XI">XI</option>
              <option value="XII">XII</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#586b60] mb-1">
              Tahun Pelajaran
            </label>
            <input
              type="text"
              required
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#586b60] mb-1">
              Wali Kelas
            </label>
            <select
              value={teacherId}
              onChange={(e) => setTeacherId(e.target.value)}
              className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2 text-sm"
            >
              <option value="">- Pilih Guru -</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#154d42] px-4 py-2 text-sm font-bold text-white hover:bg-[#226351] cursor-pointer"
          >
            <Plus className="h-4 w-4 text-[#d5f386]" />
            Tambah Kelas
          </button>
        </form>

        {toast && (
          <div className="rounded-[10px] border border-[#b9d4b3] bg-[#edf5ea] px-4 py-2.5 text-xs font-semibold text-[#1c5439]">
            {toast}
          </div>
        )}

        <div className="overflow-x-auto rounded-[14px] border border-[#dfe7e1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e7ece9] bg-[#f8faf9] text-xs font-bold uppercase tracking-wider text-[#586b60]">
              <tr>
                <th className="px-4 py-3">Kelas</th>
                <th className="px-4 py-3">Tingkat</th>
                <th className="px-4 py-3">Tahun Pelajaran</th>
                <th className="px-4 py-3">Jumlah Siswa</th>
                <th className="px-4 py-3">Wali Kelas</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0f3f1]">
              {classes.map((c) => (
                <tr key={c.id} className="hover:bg-[#f8faf9]">
                  <td className="px-4 py-3 font-display font-bold text-[#15372b]">
                    {c.name}
                  </td>
                  <td className="px-4 py-3">{c.gradeLevel}</td>
                  <td className="px-4 py-3 tabular-nums">{c.academicYear}</td>
                  <td className="px-4 py-3 tabular-nums">{c.studentCount} siswa</td>
                  <td className="px-4 py-3">
                    <select
                      value={c.homeroomTeacherId ?? ''}
                      onChange={(e) => handleAssignTeacher(c.id, e.target.value)}
                      className="rounded-[7px] border border-[#dfe7e1] bg-white px-2.5 py-1 text-xs font-semibold text-[#15372b]"
                    >
                      <option value="">- Belum ditugaskan -</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleDelete(c.id, c.name)}
                      className="inline-flex items-center rounded-[6px] border border-[#ebc6c2] bg-[#f9ebe8] p-1.5 text-[#8b352c] hover:bg-[#f4dad6] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
