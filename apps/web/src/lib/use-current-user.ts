'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { postToServiceWorker } from '@/components/ServiceWorkerRegister';
import { studentShellRoutes } from './sw/routes';
import type { AcademicYear, UserRole } from '@siabdi/db/schema';

import type { SchoolDayStatus } from '@siabdi/core/attendance-rules';
import type { ActiveExternalDutyInfo } from '@siabdi/core/types';

export interface MePayload {
  activeAcademicYear: AcademicYear | null;
  todayStatus: SchoolDayStatus;
  activeExternalDuty?: ActiveExternalDutyInfo | null;
  user: {
    id: number;
    name: string;
    email: string;
    identifier: string;
    role: UserRole;
    classId: number | null;
    className: string | null;
    isActive: boolean;
  };
  faceProfile: {
    enrolled: boolean;
    sampleCount: number;
    thumbnailPath: string | null;
    enrolledAt: string | null;
    updatedAt: string | null;
  };
  school: {
    schoolName: string;
    schoolAddress: string;
    timezone: string;
    checkInStart: string;
    lateThreshold: string;
    checkOutStart: string;
    enforceTimeWindow: boolean;
    allowSelfReEnroll: boolean;
    radiusMeters: number;
    latitude: number;
    longitude: number;
  };
}

const warmups = new Map<string, Promise<boolean>>();

function warmStudentApp(profile: MePayload) {
  if (profile.user.role !== 'SISWA' || process.env.NODE_ENV !== 'production' || !navigator.onLine) return;
  const buildId = process.env.SIABDI_BUILD_ID;
  const jobs = [
    ['shell', { type: 'PRECACHE_SHELL', routes: studentShellRoutes }],
    ...(profile.faceProfile.enrolled ? [['models', { type: 'PRECACHE_MODELS' }]] as const : []),
  ] as const;
  for (const [name, message] of jobs) {
    const key = `siabdi-precache-${name}`;
    try {
      if (localStorage.getItem(key) === buildId || warmups.has(key)) continue;
    } catch {
      if (warmups.has(key)) continue;
    }
    const attempt = postToServiceWorker(message).then((ok) => {
      if (ok && buildId) {
        try { localStorage.setItem(key, buildId); } catch {}
      }
      return ok;
    }).finally(() => warmups.delete(key));
    warmups.set(key, attempt);
  }
}

export function useCurrentUser() {
  const [data, setData] = useState<MePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const refreshVersion = useRef(0);
  const currentProfile = useRef<MePayload | null>(null);

  const updateProfile = useCallback((profile: MePayload) => {
    currentProfile.current = profile;
    setData(profile);
    warmStudentApp(profile);
  }, []);

  const load = useCallback(async (cached: boolean) => {
    const version = refreshVersion.current;
    const studentPage = window.location.pathname.startsWith('/siswa');
    try {
      const res = await fetch('/api/auth/me', {
        cache: 'no-store',
        headers: studentPage ? { 'X-SiAbdi-Profile': cached ? 'cached' : 'fresh' } : {},
      });
      if (res.status === 401) {
        await postToServiceWorker({ type: 'CLEAR_USER_DATA' }, 1000);
        window.location.replace('/login');
        return;
      }
      if (!res.ok) throw new Error('Profil tidak dapat dimuat.');
      const profile = (await res.json()) as MePayload;
      if (!cached || refreshVersion.current === version) updateProfile(profile);
    } catch {
      if (studentPage && !currentProfile.current) {
        const response = await window.caches?.match('/api/auth/me', { cacheName: 'siabsen-profile' }).catch(() => undefined);
        if (response) {
          const profile = (await response.json()) as MePayload;
          updateProfile(profile);
          return;
        }
      }
      if (!currentProfile.current) window.location.replace('/login');
    } finally {
      setLoading(false);
    }
  }, [updateProfile]);

  useEffect(() => {
    function receiveProfile(event: MessageEvent) {
      if (event.data?.type !== 'PROFILE_REFRESHED' || !window.location.pathname.startsWith('/siswa')) return;
      refreshVersion.current++;
      if (event.data.unauthorized || (event.data.profile && event.data.profile.user.role !== 'SISWA')) {
        window.location.replace('/login');
      } else if (event.data.profile) {
        updateProfile(event.data.profile);
        setLoading(false);
      }
    }
    navigator.serviceWorker?.addEventListener('message', receiveProfile);
    const refreshOnline = () => { void load(true); };
    window.addEventListener('online', refreshOnline);
    void load(true);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', receiveProfile);
      window.removeEventListener('online', refreshOnline);
    };
  }, [load, updateProfile]);

  const reload = useCallback(() => load(false), [load]);
  return { data, loading, reload };
}
