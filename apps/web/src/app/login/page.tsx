'use client';

import React, { useState } from 'react';
import { postToServiceWorker } from '@/components/ServiceWorkerRegister';
import { LogIn, MapPin, ScanFace, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';

export default function LoginPage() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal masuk. Periksa kembali akun Anda.');
        return;
      }
      if (!(await postToServiceWorker({ type: 'CLEAR_USER_DATA' }, 1000))) {
        await window.caches?.delete('siabsen-profile').catch(() => {});
      }
      void navigator.storage?.persist?.().catch(() => {});
      window.location.replace(data.redirectTo || '/');
    } catch {
      setError('Tidak dapat terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f8f8f0] text-[#15372b] flex flex-col">
      <header className="border-b border-[#d9ddd0] bg-[#f8f8f0]">
        <div className="mx-auto flex h-[70px] max-w-6xl items-center justify-between px-5 sm:px-8">
          <BrandLogo variant="editorial" />
          <span className="text-xs font-bold uppercase tracking-[0.11em] text-[#415247]">
            SMA Negeri 1 Surakarta
          </span>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-5 py-10 sm:px-8 lg:grid-cols-12">
        {/* Left: Editorial Form */}
        <div className="lg:col-span-6 space-y-6">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#245b43]">
              SMAN 1 SURAKARTA · SISTEM ABSENSI DIGITAL
            </div>
            <h1 className="mt-2 font-display text-4xl sm:text-5xl font-bold tracking-[-0.06em] leading-[0.98] text-[#15372b]">
              Absensi wajah{' '}
              <span className="block font-editorial-italic font-normal text-[1.12em] text-[#245b43] tracking-[-0.03em]">
                Untuk SMANSA
              </span>
            </h1>
            <p className="mt-3 max-w-md text-sm sm:text-base text-[#415247] leading-relaxed">
              Catat kehadiran harian dengan verifikasi pengenalan wajah dan lokasi
              geofence sekolah yang akurat dan transparan.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            className="max-w-md space-y-4 rounded-[14px] border border-[#d9ddd0] bg-[#fdfdf8] p-6 smansa-shadow"
          >
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#415247] mb-1.5">
                NIS / Email / NIP
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Contoh: 26049"
                className="w-full rounded-[8px] border border-[#d9ddd0] bg-white px-3.5 py-2.5 text-sm text-[#15372b] placeholder:text-[#8b9890]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#415247] mb-1.5">
                Kata Sandi
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan kata sandi"
                className="w-full rounded-[8px] border border-[#d9ddd0] bg-white px-3.5 py-2.5 text-sm text-[#15372b] placeholder:text-[#8b9890]"
              />
              <p className="mt-1.5 text-[11px] text-[#586b60]">
                Siswa: username adalah <strong>NIS</strong> dan kata sandi awal adalah{' '}
                <span className="font-mono font-semibold text-[#15372b]">NIS_NIS</span>.
              </p>
            </div>

            {error && (
              <div className="rounded-[8px] border border-[#ebc6c2] bg-[#f9ebe8] px-3.5 py-2.5 text-xs font-semibold text-[#8b352c]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-[7px] bg-[#15372b] px-4 py-3 text-sm font-bold text-[#f8f8f0] transition-colors hover:bg-[#245b43] disabled:opacity-60 cursor-pointer"
            >
              <LogIn className="h-4 w-4" />
              {loading ? 'Memeriksa Akun...' : 'Masuk ke SiAbdi'}
            </button>
          </form>
        </div>

        {/* Right: SMANSA Dot-Matrix Art Preview */}
        <div className="hidden lg:block lg:col-span-6">
          <div className="smansa-dot-canvas rounded-[14px] p-8 smansa-shadow">
            <div className="rounded-[14px] border border-[#dfe7e1] bg-[#fdfdf8] p-6 smansa-shadow space-y-5">
              <div className="flex items-center justify-between border-b border-[#e1e6da] pb-4">
                <BrandLogo size="sm" />
                <span className="rounded-full bg-[#edf3ed] px-3 py-1 text-xs font-bold text-[#154d42]">
                  SURAKARTA · WIB
                </span>
              </div>

              <div className="smansa-hero-card rounded-[12px] p-5 text-white">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#d5f386]">
                    <span className="h-2 w-2 rounded-full bg-[#d5f386]" />
                    Verifikasi Aktif
                  </span>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 border border-white/20">
                    Radius 150 m
                  </span>
                </div>
                <div className="mt-3 font-display text-xl font-bold">
                  Hadir Tepat Waktu
                </div>
                <p className="mt-1 text-xs text-white/80">
                  Pengenalan wajah + liveness toleh kepala & GPS tervalidasi di server.
                </p>
                <div className="mt-4 h-1.5 w-full rounded-full bg-white/15">
                  <div className="h-1.5 w-4/5 rounded-full bg-[#d5f386]" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-[10px] bg-[#edf2e5] p-3">
                  <ScanFace className="h-4 w-4 text-[#245b43] mb-1.5" />
                  <div className="font-bold text-[#15372b]">128-Dim AI</div>
                  <div className="text-[#586b60]">Lokal & cepat</div>
                </div>
                <div className="rounded-[10px] bg-[#edf2e5] p-3">
                  <ShieldCheck className="h-4 w-4 text-[#245b43] mb-1.5" />
                  <div className="font-bold text-[#15372b]">Anti-Foto</div>
                  <div className="text-[#586b60]">Toleh kepala</div>
                </div>
                <div className="rounded-[10px] bg-[#edf2e5] p-3">
                  <MapPin className="h-4 w-4 text-[#245b43] mb-1.5" />
                  <div className="font-bold text-[#15372b]">Geofence</div>
                  <div className="text-[#586b60]">Radius SMANSA</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
