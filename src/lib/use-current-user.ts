'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UserRole } from '@/db/schema';

export interface MePayload {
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

export function useCurrentUser() {
  const router = useRouter();
  const [data, setData] = useState<MePayload | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!res.ok) {
        if (res.status !== 401) {
          await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
        }
        window.location.replace('/login');
        return;
      }
      const json = (await res.json()) as MePayload;
      setData(json);
    } catch {
      router.push('/login');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, loading, reload };
}
