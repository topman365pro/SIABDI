'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useCurrentUser } from '@/lib/use-current-user';

interface UserRow {
  id: number;
  name: string;
  email: string;
  identifier: string;
  role: 'ADMIN' | 'GURU' | 'SISWA';
  classId: number | null;
  className: string | null;
  isActive: boolean;
  alumniYear: string | null;
  faceEnrolled: boolean;
  faceSampleCount: number;
}

interface ClassRow {
  id: number;
  name: string;
}

export default function AdminPenggunaPage() {
  const { data: me, loading } = useCurrentUser();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [classFilter, setClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [syncing, setSyncing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: '',
    email: '',
    identifier: '',
    password: '',
    role: 'SISWA' as 'ADMIN' | 'GURU' | 'SISWA',
    classId: '',
    isActive: true,
  });

  const limit = 50;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const loadUsers = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (roleFilter === 'ALUMNI') params.set('status', 'ALUMNI');
      else if (roleFilter !== 'ALL') params.set('role', roleFilter);
      if (classFilter && roleFilter !== 'ALUMNI') params.set('classId', classFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);

      try {
        const res = await fetch(`/api/admin/users?${params.toString()}`, {
          cache: 'no-store',
          signal,
        });
        if (res.ok) {
          const json = await res.json();
          setUsers(json.users || []);
          setClasses(json.classes || []);
          setTotal(json.total ?? 0);
          setTotalPages(json.totalPages ?? 1);
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.error('[AdminPenggunaPage] Gagal memuat pengguna:', err);
        }
      }
    },
    [roleFilter, classFilter, debouncedSearch, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadUsers(controller.signal);
    return () => controller.abort();
  }, [loadUsers]);

  function openCreate() {
    setEditing(null);
    setForm({
      name: '',
      email: '',
      identifier: '',
      password: '',
      role: 'SISWA',
      classId: classes[0]?.id ? String(classes[0].id) : '',
      isActive: true,
    });
    setModalOpen(true);
  }

  function openEdit(u: UserRow) {
    setEditing(u);
    setForm({
      name: u.name,
      email: u.email,
      identifier: u.identifier,
      password: '',
      role: u.role,
      classId: u.classId ? String(u.classId) : '',
      isActive: u.isActive,
    });
    setModalOpen(true);
  }

  async function handleSyncStudents() {
    setSyncing(true);
    setToast(null);
    try {
      const res = await fetch('/api/admin/sync-students', { method: 'POST' });
      const json = await res.json();
      setToast(
        res.ok
          ? json.message || 'Sinkronisasi siswa berhasil.'
          : json.error || 'Gagal menyinkronkan data siswa.',
      );
      setPage(1);
      await loadUsers();
    } catch {
      setToast('Gagal menghubungi server untuk sinkronisasi.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setToast(null);
    const payload: Record<string, unknown> = {
      name: form.name,
      email: form.email,
      identifier: form.identifier,
      role: form.role,
      classId: form.classId ? Number(form.classId) : null,
      isActive: form.isActive,
    };
    if (form.password.trim()) payload.password = form.password.trim();

    const url = editing ? `/api/admin/users/${editing.id}` : '/api/admin/users';
    const method = editing ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      setToast(json.error || 'Gagal menyimpan pengguna.');
      return;
    }
    setModalOpen(false);
    setToast(editing ? 'Data pengguna diperbarui.' : 'Pengguna baru ditambahkan.');
    await loadUsers();
  }

  async function handleResetFace(userId: number, name: string) {
    if (!confirm(`Reset profil wajah ${name}?`)) return;
    const res = await fetch(`/api/face/reset/${userId}`, { method: 'DELETE' });
    const json = await res.json();
    setToast(res.ok ? json.message : json.error);
    await loadUsers();
  }

  async function handleDelete(userId: number, name: string) {
    if (!confirm(`Hapus akun ${name}?`)) return;
    const res = await fetch(`/api/admin/users/${userId}`, { method: 'DELETE' });
    const json = await res.json();
    setToast(res.ok ? 'Pengguna dihapus.' : json.error);
    await loadUsers();
  }

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat manajemen pengguna...
      </div>
    );
  }

  const startIdx = total === 0 ? 0 : (page - 1) * limit + 1;
  const endIdx = Math.min(total, page * limit);

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Manajemen', 'Pengguna & Wajah']}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
              DATA AKUN SEKOLAH
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
              Manajemen Pengguna & Profil Wajah
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSyncStudents}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-[8px] border border-[#dce4de] bg-white px-4 py-2.5 text-sm font-bold text-[#15372b] hover:bg-[#f0f5ed] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Menyinkronkan...' : 'Sinkron Data Siswa'}
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-[8px] bg-[#154d42] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#226351] cursor-pointer"
            >
              <Plus className="h-4 w-4 text-[#d5f386]" />
              Tambah Pengguna
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#dfe7e1] bg-white p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-[9px] border border-[#dfe7e1] bg-[#f8faf9] p-1">
              {[
                { key: 'ALL', label: 'Semua' },
                { key: 'SISWA', label: 'Siswa' },
                { key: 'GURU', label: 'Guru' },
                { key: 'ADMIN', label: 'Admin' },
                { key: 'ALUMNI', label: 'Alumni' },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => {
                    setRoleFilter(t.key);
                    setPage(1);
                  }}
                  className={`rounded-[7px] px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    roleFilter === t.key ? 'bg-[#154d42] text-white' : 'text-[#586b60]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-1.5 text-sm text-[#15372b]"
            >
              <option value="">Semua Kelas</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  Kelas {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#7c8881] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama, NIS/NIP, email..."
              className="rounded-[8px] border border-[#dfe7e1] pl-8 pr-3 py-1.5 text-sm text-[#15372b]"
            />
          </div>
        </div>

        {toast && (
          <div className="rounded-[10px] border border-[#b9d4b3] bg-[#edf5ea] px-4 py-2.5 text-xs font-semibold text-[#1c5439]">
            {toast}
          </div>
        )}

        <div className="overflow-x-auto rounded-[14px] border border-[#dfe7e1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e7ece9] bg-[#f8faf9] text-xs font-bold uppercase tracking-wider text-[#586b60]">
              <tr>
                <th className="px-4 py-3">Nama & Email</th>
                <th className="px-4 py-3">NIS / NIP</th>
                <th className="px-4 py-3">Peran</th>
                <th className="px-4 py-3">Kelas</th>
                <th className="px-4 py-3">Profil Wajah</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0f3f1]">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#586b60]">
                    Tidak ada pengguna yang cocok.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#f8faf9]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#15372b]">
                        {u.name}
                        {u.alumniYear && <span className="ml-1 rounded bg-[#eaf4ed] px-2 py-0.5 text-xs font-semibold text-[#154d42]">Alumni {u.alumniYear}</span>}
                        {!u.isActive && !u.alumniYear && (
                          <span className="ml-2 rounded bg-[#f3e8e9] px-1.5 py-0.5 text-[10px] text-[#7d2934]">
                            Nonaktif
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#586b60]">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold tabular-nums">
                      {u.identifier}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-[5px] bg-[#edf3ed] px-2 py-0.5 text-xs font-bold text-[#154d42]">
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs">{u.className || '-'}</td>
                    <td className="px-4 py-3 text-xs">
                      {u.role !== 'SISWA' ? (
                        <span className="text-[#7c8881]">-</span>
                      ) : u.faceEnrolled ? (
                        <span className="inline-flex items-center gap-1 rounded-[5px] bg-[#edf5ea] px-2 py-0.5 font-semibold text-[#1c5439]">
                          <UserCheck className="h-3 w-3" />
                          Terdaftar ({u.faceSampleCount})
                        </span>
                      ) : (
                        <span className="rounded-[5px] bg-[#faf2df] px-2 py-0.5 font-semibold text-[#7a4f13]">
                          Belum daftar
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="rounded-[6px] border border-[#dce4de] px-2.5 py-1 text-xs font-semibold text-[#15372b] hover:bg-[#edf3ed] cursor-pointer"
                        >
                          Ubah
                        </button>
                        {u.faceEnrolled && (
                          <button
                            type="button"
                            onClick={() => handleResetFace(u.id, u.name)}
                            className="rounded-[6px] border border-[#eadbb8] bg-[#faf7ec] p-1.5 text-[#7a4f13] hover:bg-[#f5efd9] cursor-pointer"
                            title="Reset Wajah"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {u.id !== me.user.id && (
                          <button
                            type="button"
                            onClick={() => handleDelete(u.id, u.name)}
                            className="rounded-[6px] border border-[#ebc6c2] bg-[#f9ebe8] p-1.5 text-[#8b352c] hover:bg-[#f4dad6] cursor-pointer"
                            title="Hapus"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e7ece9] bg-[#f8faf9] px-4 py-3 text-xs text-[#586b60]">
            <div className="tabular-nums">
              Menampilkan <strong>{startIdx}</strong>–<strong>{endIdx}</strong> dari{' '}
              <strong>{total.toLocaleString('id-ID')}</strong> pengguna
            </div>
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
          </div>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#15372b]/45 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-[14px] border border-[#dfe7e1] bg-white p-6 space-y-4 smansa-shadow"
          >
            <h2 className="font-display text-lg font-bold text-[#15372b]">
              {editing ? 'Ubah Data Pengguna' : 'Tambah Pengguna Baru'}
            </h2>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#586b60] mb-1">
                    NIS / NIP
                  </label>
                  <input
                    type="text"
                    required
                    value={form.identifier}
                    onChange={(e) => setForm({ ...form, identifier: e.target.value })}
                    className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#586b60] mb-1">
                    Peran
                  </label>
                  <select
                    value={form.role}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        role: e.target.value as 'ADMIN' | 'GURU' | 'SISWA',
                      })
                    }
                    className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2"
                  >
                    <option value="SISWA">Siswa</option>
                    <option value="GURU">Guru / Wali Kelas</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Kelas (untuk Siswa / Wali Kelas)
                </label>
                <select
                  value={form.classId}
                  onChange={(e) => setForm({ ...form, classId: e.target.value })}
                  className="w-full rounded-[8px] border border-[#dfe7e1] bg-white px-3 py-2"
                >
                  <option value="">- Tidak ada -</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#586b60] mb-1">
                  Kata Sandi {editing ? '(kosongkan jika tidak diubah)' : ''}
                </label>
                <input
                  type="password"
                  required={!editing}
                  minLength={6}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full rounded-[8px] border border-[#dfe7e1] px-3 py-2"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-[#15372b]">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  disabled={Boolean(editing?.alumniYear)}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                />
                Akun Aktif
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-[7px] border border-[#dce4de] px-4 py-2 text-sm font-semibold text-[#253832] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-[7px] bg-[#154d42] px-4 py-2 text-sm font-bold text-white cursor-pointer"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
