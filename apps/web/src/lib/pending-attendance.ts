'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ATTENDANCE_RETRY_MS,
  type AttendanceSubmission,
  type AttendanceSubmitSuccess,
} from '@siabdi/core/attendance-session';

const STORE = 'submissions';
type Pending = { payload: AttendanceSubmission; expiresAt: number };
type Delivery = { state: 'sent'; result: AttendanceSubmitSuccess } | { state: 'rejected'; message: string };
type Flush = Delivery | { state: 'waiting' | 'empty' };

const inFlight = new Map<number, Promise<Flush>>();
const listeners = new EventTarget();

async function pendingStore<T>(
  mode: IDBTransactionMode,
  request: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open('siabdi-attendance', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });

  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const operation = request(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(operation.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function savePending(payload: AttendanceSubmission) {
  const pending: Pending = { payload, expiresAt: Date.parse(payload.capturedAt) + ATTENDANCE_RETRY_MS };
  // A new scan must never overwrite an earlier scan that could already be recorded.
  await pendingStore('readwrite', (store) => store.add(pending, payload.userId));
  listeners.dispatchEvent(new CustomEvent('pending', { detail: payload.userId }));
}

export function getPending(userId: number): Promise<Pending | undefined> {
  return pendingStore('readonly', (store) => store.get(userId));
}

export function clearPending(userId: number, expectedChallengeId?: string) {
  return pendingStore('readwrite', (store) => {
    if (!expectedChallengeId) return store.delete(userId);
    const lookup = store.get(userId);
    lookup.onsuccess = () => {
      if (lookup.result?.payload.challengeId === expectedChallengeId) store.delete(userId);
    };
    return lookup;
  });
}

export async function sendAttendance(payload: AttendanceSubmission): Promise<Delivery> {
  const response = await fetch('/api/attendance/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const json = await response.json().catch(() => null);
    return { state: 'rejected', message: json?.error || 'Verifikasi absensi ditolak oleh server.' };
  }
  return { state: 'sent', result: await response.json() as AttendanceSubmitSuccess };
}

export function flushPending(userId: number): Promise<Flush> {
  const running = inFlight.get(userId);
  if (running) return running;

  const flush = (async (): Promise<Flush> => {
    const pending = await getPending(userId);
    if (!pending) return { state: 'empty' };
    if (Date.now() >= pending.expiresAt) {
      await clearPending(userId, pending.payload.challengeId);
      return { state: 'rejected', message: 'Waktu pengiriman habis. Silakan verifikasi wajah kembali.' };
    }
    if (!navigator.onLine) return { state: 'waiting' };

    let delivery: Delivery;
    try {
      delivery = await sendAttendance(pending.payload);
    } catch {
      return { state: 'waiting' };
    }
    await clearPending(userId, pending.payload.challengeId);
    return delivery;
  })().finally(() => inFlight.delete(userId));

  inFlight.set(userId, flush);
  return flush;
}

const waitingMessage = 'Data absen tersimpan di HP · mengirim otomatis saat koneksi kembali';

export function usePendingAttendance(userId?: number) {
  const [queue, setQueue] = useState<{
    checking: boolean;
    waiting: boolean;
    message?: string;
    result?: AttendanceSubmitSuccess;
  }>({ checking: true, waiting: false });

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let running = false;
    let timer: ReturnType<typeof setTimeout>;
    let backoff = 0;
    const delays = [2000, 5000, 10_000, 20_000, 30_000];

    async function retry() {
      if (!active || running || !userId) return;
      running = true;
      clearTimeout(timer);
      try {
        const outcome = await flushPending(userId);
        if (!active) return;
        if (outcome.state === 'waiting') {
          setQueue({ checking: false, waiting: true, message: waitingMessage });
          timer = setTimeout(retry, delays[Math.min(backoff++, delays.length - 1)]);
        } else if (outcome.state === 'sent') {
          setQueue({ checking: false, waiting: false, result: outcome.result });
        } else if (outcome.state === 'rejected') {
          setQueue({ checking: false, waiting: false, message: outcome.message });
        } else {
          setQueue((previous) => ({ ...previous, checking: false }));
        }
      } catch {
        if (active) setQueue({ checking: false, waiting: false });
      } finally {
        running = false;
      }
    }

    function onSaved(event: Event) {
      if ((event as CustomEvent<number>).detail !== userId) return;
      setQueue({ checking: false, waiting: true, message: waitingMessage });
      clearTimeout(timer);
      timer = setTimeout(retry, delays[0]);
    }

    listeners.addEventListener('pending', onSaved);
    window.addEventListener('online', retry);
    void retry();
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('online', retry);
      listeners.removeEventListener('pending', onSaved);
    };
  }, [userId]);

  const dismiss = useCallback(() => setQueue({ checking: false, waiting: false }), []);
  return { ...queue, dismiss };
}
