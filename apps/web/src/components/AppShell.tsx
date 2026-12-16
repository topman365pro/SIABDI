'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BarChart3,
  BookOpen,
  Briefcase,
  CalendarClock,
  Camera,
  ChevronRight,
  Download,
  FileCheck2,
  Home,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  ScanFace,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { LiveClock } from '@/components/LiveClock';
import { postToServiceWorker } from './ServiceWorkerRegister';
import { clearPending } from '@/lib/pending-attendance';
import type { UserRole } from '@siabdi/db/schema';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group?: string;
}

const NAV_BY_ROLE: Record<UserRole, NavItem[]> = {
  SISWA: [
    { href: '/siswa', label: 'Beranda', icon: Home, group: 'Kehadiran Saya' },
    { href: '/siswa/absen', label: 'Absen Wajah', icon: Camera, group: 'Kehadiran Saya' },
    { href: '/siswa/riwayat', label: 'Riwayat', icon: CalendarClock, group: 'Kehadiran Saya' },
    { href: '/siswa/tugas-luar', label: 'Tugas Luar', icon: Briefcase, group: 'Kehadiran Saya' },
    { href: '/siswa/izin', label: 'Sakit / Izin', icon: FileCheck2, group: 'Layanan' },
    { href: '/siswa/daftar-wajah', label: 'Daftar Wajah', icon: ScanFace, group: 'Layanan' },
    { href: '/siswa/kata-sandi', label: 'Ganti Sandi', icon: KeyRound, group: 'Layanan' },
  ],
  GURU: [
    { href: '/guru', label: 'Kelas Hari Ini', icon: LayoutDashboard, group: 'Ruang Wali Kelas' },
    { href: '/guru/tugas-luar', label: 'Tugas Luar', icon: Briefcase, group: 'Ruang Wali Kelas' },
    { href: '/guru/izin', label: 'Persetujuan Izin', icon: FileCheck2, group: 'Ruang Wali Kelas' },
    { href: '/guru/rekap', label: 'Rekap & Ekspor', icon: BarChart3, group: 'Laporan' },
  ],
  ADMIN: [
    { href: '/admin', label: 'Ringkasan', icon: LayoutDashboard, group: 'Data Sekolah' },
    { href: '/admin/rekap', label: 'Rekap & Ekspor', icon: BarChart3, group: 'Data Sekolah' },
    { href: '/admin/tugas-luar', label: 'Tugas Luar', icon: Briefcase, group: 'Data Sekolah' },
    { href: '/admin/izin', label: 'Pengajuan Izin', icon: FileCheck2, group: 'Data Sekolah' },
    { href: '/admin/pengguna', label: 'Pengguna & Wajah', icon: Users, group: 'Manajemen' },
    { href: '/admin/kelas', label: 'Daftar Kelas', icon: BookOpen, group: 'Manajemen' },
    { href: '/admin/kalender', label: 'Kalender & Libur', icon: CalendarClock, group: 'Manajemen' },
    { href: '/admin/tahun-ajaran', label: 'Tahun Ajaran', icon: BookOpen, group: 'Manajemen' },
    { href: '/admin/pengaturan', label: 'Geofence & Aturan', icon: Settings, group: 'Manajemen' },
  ],
};

const ROLE_LABEL: Record<UserRole, string> = {
  SISWA: 'Portal Siswa',
  GURU: 'Ruang Wali Kelas',
  ADMIN: 'Panel Administrator',
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export function AppShell({
  user,
  schoolName = 'SMA Negeri 1 Surakarta',
  timezone = 'Asia/Jakarta',
  breadcrumb,
  children,
}: {
  user: {
    id?: number;
    name: string;
    identifier: string;
    role: UserRole;
    className?: string | null;
  };
  schoolName?: string;
  timezone?: string;
  breadcrumb: string[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const navItems = NAV_BY_ROLE[user.role];
  const groups = Array.from(new Set(navItems.map((i) => i.group || 'Menu')));

  const isActive = (href: string) => {
    if (href === '/siswa' || href === '/guru' || href === '/admin') {
      return pathname === href;
    }
    return pathname.startsWith(href);
  };

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError(false);
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Gagal keluar.');
      const cleared = await postToServiceWorker({ type: 'CLEAR_USER_DATA' }, 1000);
      if (!cleared) await window.caches?.delete('siabsen-profile').catch(() => {});
      if (user.id) await clearPending(user.id).catch(() => {});
      window.location.replace('/login');
    } catch {
      setLogoutError(true);
      setLoggingOut(false);
    }
  }

  async function handleInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto bg-white px-4 py-5">
      <div className="space-y-5">
        <div className="px-1">
          <BrandLogo size="sm" />
        </div>

        <div className="rounded-[10px] border border-[#dfe7e1] bg-[#f8faf9] p-3">
          <div className="text-[11px] font-bold uppercase tracking-[0.09em] text-[#586b60]">
            {ROLE_LABEL[user.role]}
          </div>
          <div className="mt-0.5 font-display text-sm font-bold text-[#15372b] leading-snug">
            {schoolName}
          </div>
          <div className="mt-1 text-xs text-[#586b60] truncate">
            {user.name} {user.className ? `· ${user.className}` : ''}
          </div>
        </div>

        <nav className="space-y-5">
          {groups.map((grp) => (
            <div key={grp} className="space-y-1">
              <div className="px-2.5 text-[11px] font-bold uppercase tracking-[0.11em] text-[#7c8881]">
                {grp}
              </div>
              {navItems
                .filter((i) => (i.group || 'Menu') === grp)
                .map((item) => {
                  const active = isActive(item.href);
                  const Icon = item.icon;
                  const NavLink = user.role === 'SISWA' ? 'a' : Link;
                  return (
                    <NavLink
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center justify-between rounded-[8px] px-3 py-2 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#edf3ed] font-semibold text-[#154d42]'
                          : 'text-[#415247] hover:bg-[#f4f7f5] hover:text-[#15372b]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        {item.label}
                      </span>
                      {active && (
                        <span className="h-1.5 w-1.5 rounded-full bg-[#709544]" />
                      )}
                    </NavLink>
                  );
                })}
            </div>
          ))}
        </nav>
      </div>

      <div className="space-y-3 border-t border-[#e7ece9] pt-4">
        <div className="flex items-center justify-between gap-2.5 rounded-[10px] border border-[#e7ece9] bg-[#f8faf7] p-3 text-xs text-[#586b60]">
          <div className="min-w-0">
            <div className="wrap-anywhere font-semibold text-[#15372b]">
              SMANSA - {user.identifier}
            </div>
            <div className="mt-0.5 leading-snug">Tiada Hari Tanpa Prestasi</div>
          </div>
          <img
            src="/icons/logo-smansa.png"
            alt="Logo SMA Negeri 1 Surakarta"
            className="h-10 w-10 shrink-0 object-contain"
          />
        </div>
        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="flex w-full items-center justify-center gap-2 rounded-[7px] border border-[#dce4de] bg-white px-3 py-2 text-sm font-semibold text-[#253832] transition-colors hover:bg-[#f0f5ed] disabled:opacity-60 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          {loggingOut ? 'Keluar...' : 'Keluar Akun'}
        </button>
        {logoutError && <p role="alert" className="mt-2 text-xs text-[#8b352c]">Sambungkan internet dan coba keluar kembali.</p>}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-[#253832]">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] border-r border-[#e7ece9] bg-white lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#15372b]/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-[264px] max-w-[85vw] border-r border-[#e7ece9] bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-md p-1.5 text-[#586b60] hover:bg-[#edf3ed]"
              aria-label="Tutup menu"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-h-screen flex-col lg:pl-[236px]">
        {/* Top Breadcrumb Bar */}
        <header className="sticky top-0 z-20 flex h-[66px] items-center justify-between border-b border-[#e7ece9] bg-white px-4 sm:px-7">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#dfe7e1] bg-white text-[#15372b] lg:hidden"
              aria-label="Buka menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-1.5 text-sm truncate">
              {breadcrumb.map((crumb, idx) => {
                const isLast = idx === breadcrumb.length - 1;
                return (
                  <React.Fragment key={`${crumb}-${idx}`}>
                    {idx > 0 && (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#9aa8a0]" />
                    )}
                    <span
                      className={
                        isLast
                          ? 'font-semibold text-[#15372b] truncate'
                          : 'text-[#7c8881] truncate hidden sm:inline'
                      }
                    >
                      {crumb}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {offline && (
              <span role="status" className="rounded-full bg-[#faf2df] px-2.5 py-1 text-xs font-bold text-[#735018]">
                Offline
              </span>
            )}
            <LiveClock timezone={timezone} compact />
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstall}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-[7px] border border-[#dce4de] bg-white px-3 py-1.5 text-xs font-semibold text-[#15372b] hover:bg-[#f0f5ed] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Pasang Aplikasi
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 py-6 pb-24 sm:px-7 lg:pb-10">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>

      {/* Mobile Bottom Nav for Siswa */}
      {user.role === 'SISWA' && (
        <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[#e7ece9] bg-white px-1 py-1.5 lg:hidden">
          {navItems.slice(0, 5).map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center gap-0.5 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  active ? 'text-[#154d42] font-bold' : 'text-[#586b60]'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-[#154d42]' : ''}`} />
                <span>{item.label.replace(' Wajah', '')}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
