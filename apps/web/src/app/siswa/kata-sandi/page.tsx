'use client';

import React, { useState } from 'react';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useCurrentUser } from '@/lib/use-current-user';

export default function SiswaKataSandiPage() {
  const { data: me, loading } = useCurrentUser();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Gagal mengganti kata sandi.');
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(
        'Kata sandi berhasil diperbarui. Gunakan kata sandi baru pada login berikutnya.',
      );
    } catch {
      setError('Gagal menghubungi server.');
    } finally {
      setSaving(false);
    }
  }

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat pengaturan akun...
      </div>
    );
  }

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Portal Siswa', 'Ganti Kata Sandi']}
    >
      <div className="max-w-lg space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
            KEAMANAN AKUN · NIS {me.user.identifier}
          </div>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
            Ganti Kata Sandi
          </h1>
          <p className="mt-1 text-sm text-[#586b60]">
            Kata sandi awal siswa adalah{' '}
            <span className="font-mono font-semibold text-[#15372b]">
              {me.user.identifier}_{me.user.identifier}
            </span>
            . Segera ubah demi keamanan akun Anda.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-[14px] border border-[#dfe7e1] bg-white p-6 space-y-4"
        >
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#586b60] mb-1.5">
              Kata Sandi Saat Ini
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Masukkan kata sandi saat ini"
              className="w-full rounded-[8px] border border-[#dfe7e1] px-3.5 py-2.5 text-sm text-[#15372b]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#586b60] mb-1.5">
              Kata Sandi Baru (Minimal 6 Karakter)
            </label>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Masukkan kata sandi baru"
              className="w-full rounded-[8px] border border-[#dfe7e1] px-3.5 py-2.5 text-sm text-[#15372b]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#586b60] mb-1.5">
              Konfirmasi Kata Sandi Baru
            </label>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Ulangi kata sandi baru"
              className="w-full rounded-[8px] border border-[#dfe7e1] px-3.5 py-2.5 text-sm text-[#15372b]"
            />
          </div>

          {error && (
            <div className="rounded-[8px] border border-[#ebc6c2] bg-[#f9ebe8] px-3.5 py-2.5 text-xs font-semibold text-[#8b352c]">
              {error}
            </div>
          )}

          {success && (
            <div className="flex items-center gap-2 rounded-[8px] border border-[#b9d4b3] bg-[#edf5ea] px-3.5 py-2.5 text-xs font-semibold text-[#1c5439]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {success}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] bg-[#154d42] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#226351] disabled:opacity-60 cursor-pointer"
          >
            <KeyRound className="h-4 w-4 text-[#d5f386]" />
            {saving ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
          </button>
        </form>
      </div>
    </AppShell>
  );
}
