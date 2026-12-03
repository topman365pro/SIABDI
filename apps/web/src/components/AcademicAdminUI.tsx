'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export const panelClass = 'rounded-xl border border-[#dfe7e1] bg-white p-4 sm:p-5';
export const inputClass = 'min-w-0 rounded-lg border border-[#cddbd1] bg-white px-3 py-2 text-sm text-[#15372b] focus-visible:outline-2 focus-visible:outline-[#235b45]';
export const buttonClass = 'rounded-lg border border-[#cddbd1] bg-white px-3 py-2 text-sm font-semibold text-[#15372b] hover:bg-[#edf3ed] disabled:opacity-50';
export const primaryClass = 'rounded-lg bg-[#154d42] px-3 py-2 text-sm font-semibold text-white hover:bg-[#226351] disabled:opacity-50';
export const headingClass = 'font-display text-2xl font-extrabold tracking-tight text-[#15372b] sm:text-3xl';

export async function requestJson<T>(url: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method, cache: 'no-store', signal,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Permintaan gagal.');
  return result;
}

export function AdminDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={(event) => { event.preventDefault(); onClose(); }}
      aria-label={title}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-[#dfe7e1] bg-white p-5 text-[#15372b] backdrop:bg-black/40 sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-4">
        <h2 className="font-display text-xl font-bold">{title}</h2>
        <button type="button" className={buttonClass} onClick={onClose}>Tutup</button>
      </div>
      {children}
    </dialog>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-semibold text-[#15372b]">{label}{children}</label>;
}

export function Feedback({ message, error }: { message: string; error?: boolean }) {
  return message ? <p role={error ? 'alert' : 'status'} className={error ? 'text-sm text-red-700' : 'text-sm text-[#245b43]'}>{message}</p> : null;
}
