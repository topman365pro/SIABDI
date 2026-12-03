'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'siabsen_pwa_dismissed_at';
const INSTALLED_KEY = 'siabsen_pwa_installed';
const DISMISS_TTL_MS = 24 * 60 * 60 * 1000;

export function PwaInstallModal() {
  const [open, setOpen] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const nav = navigator as Navigator & { standalone?: boolean };
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      nav.standalone === true;

    if (isStandalone || localStorage.getItem(INSTALLED_KEY) === '1') {
      return;
    }

    const ua = navigator.userAgent || '';
    const iosDevice =
      /iPhone|iPad|iPod/i.test(ua) ||
      (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    const mobileDevice =
      iosDevice ||
      /Android|webOS|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua) ||
      window.matchMedia('(max-width: 768px)').matches;

    if (!mobileDevice) return;
    setIsIos(iosDevice);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstalled = () => {
      localStorage.setItem(INSTALLED_KEY, '1');
      setOpen(false);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);

    const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0);
    const recentlyDismissed =
      Number.isFinite(dismissedAt) &&
      dismissedAt > 0 &&
      Date.now() - dismissedAt < DISMISS_TTL_MS;

    const timer = !recentlyDismissed
      ? setTimeout(() => setOpen(true), 250)
      : null;

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  function handleDismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors in private mode
    }
    setOpen(false);
  }

  async function handleNativeInstall() {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        localStorage.setItem(INSTALLED_KEY, '1');
        setOpen(false);
      }
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-[#15372b]/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-title"
    >
      <div className="w-full max-w-md rounded-t-[20px] border border-[#dfe7e1] bg-white p-5 pb-7 shadow-2xl sm:rounded-[16px] sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <span className="inline-flex items-center gap-1 rounded-full bg-[#edf3ed] px-2.5 py-0.5 text-[11px] font-bold text-[#154d42]">
              <Smartphone className="h-3 w-3" />
              Aplikasi HP
            </span>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="rounded-lg p-1.5 text-[#586b60] hover:bg-[#edf3ed] cursor-pointer"
            aria-label="Tutup"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4">
          <h2
            id="pwa-install-title"
            className="font-display text-xl font-extrabold tracking-[-0.03em] text-[#15372b]"
          >
            Pasang SiAbdi di Layar Utama
          </h2>
          <p className="mt-1 text-sm text-[#586b60] leading-relaxed">
            Pasang SiAbdi (Sistem Absensi Digital) sebagai aplikasi (PWA) agar absen
            wajah, kamera, dan lokasi GPS terbuka lebih cepat dalam tampilan layar penuh.
          </p>
        </div>

        <div className="mt-4 space-y-2 rounded-[12px] border border-[#e7ece9] bg-[#f8faf9] p-3.5 text-xs text-[#253832]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#245b43]" />
            <span>Akses satu ketukan langsung dari layar utama HP</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#245b43]" />
            <span>Model pengenalan wajah tersimpan di perangkat (lebih cepat)</span>
          </div>
        </div>

        {deferredPrompt ? (
          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={handleNativeInstall}
              disabled={installing}
              className="flex w-full items-center justify-center gap-2 rounded-[9px] bg-[#154d42] px-4 py-3 text-sm font-bold text-white hover:bg-[#226351] disabled:opacity-60 cursor-pointer"
            >
              <Download className="h-4 w-4 text-[#d5f386]" />
              {installing ? 'Memasang Aplikasi...' : 'Pasang Aplikasi Sekarang'}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="w-full rounded-[9px] border border-[#dce4de] bg-white px-4 py-2.5 text-xs font-semibold text-[#586b60] hover:bg-[#f0f5ed] cursor-pointer"
            >
              Lanjutkan di Browser
            </button>
          </div>
        ) : isIos ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-[12px] border border-[#eadbb8] bg-[#faf7ec] p-3.5 text-xs text-[#15372b] space-y-2">
              <div className="font-bold text-[#7a4f13]">
                Cara Pasang di Safari iPhone / iPad:
              </div>
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#154d42] text-[11px] font-bold text-white">
                  1
                </span>
                <span className="flex items-center gap-1 flex-wrap">
                  Ketuk ikon <strong>Bagikan</strong>{' '}
                  <Share className="inline h-3.5 w-3.5 text-[#154d42]" /> di bilah
                  bawah Safari
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#154d42] text-[11px] font-bold text-white">
                  2
                </span>
                <span className="flex items-center gap-1 flex-wrap">
                  Pilih <strong>Tambahkan ke Layar Utama</strong>{' '}
                  <PlusSquare className="inline h-3.5 w-3.5 text-[#154d42]" />
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#154d42] text-[11px] font-bold text-white">
                  3
                </span>
                <span>
                  Ketuk <strong>Tambah</strong> di pojok kanan atas
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              className="w-full rounded-[9px] bg-[#154d42] px-4 py-3 text-sm font-bold text-white hover:bg-[#226351] cursor-pointer"
            >
              Mengerti, Lanjutkan
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="rounded-[12px] border border-[#dfe7e1] bg-[#edf3ed] p-3.5 text-xs text-[#15372b] space-y-2">
              <div className="font-bold text-[#154d42]">
                Cara Pasang di Browser Android:
              </div>
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#154d42] text-[11px] font-bold text-white">
                  1
                </span>
                <span className="flex items-center gap-1 flex-wrap">
                  Ketuk menu <strong>⋮</strong>{' '}
                  <MoreVertical className="inline h-3.5 w-3.5 text-[#154d42]" /> di
                  pojok kanan atas Chrome
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#154d42] text-[11px] font-bold text-white">
                  2
                </span>
                <span>
                  Pilih <strong>Tambahkan ke layar utama</strong> atau{' '}
                  <strong>Instal aplikasi</strong>
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              className="w-full rounded-[9px] bg-[#154d42] px-4 py-3 text-sm font-bold text-white hover:bg-[#226351] cursor-pointer"
            >
              Lanjutkan ke Aplikasi
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
