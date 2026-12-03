'use client';

import { useEffect, useState } from 'react';

let registrationPromise: Promise<ServiceWorkerRegistration> | undefined;

function registerWorker() {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
  registrationPromise ??= navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((error) => {
    registrationPromise = undefined;
    throw error;
  });
  return registrationPromise;
}

export async function postToServiceWorker(message: object, timeout = 120_000) {
  const registration = await registerWorker()?.catch(() => undefined);
  if (!registration) return false;
  let worker = registration.active ?? registration.waiting;
  if (!worker && registration.installing) {
    const installing = registration.installing;
    worker = await new Promise<ServiceWorker | null>((resolve) => {
      const timer = setTimeout(() => finish(null), Math.min(timeout, 5000));
      function finish(result: ServiceWorker | null) {
        clearTimeout(timer);
        installing.removeEventListener('statechange', update);
        resolve(result);
      }
      function update() {
        if (installing.state === 'activated') finish(installing);
        if (installing.state === 'redundant') finish(null);
      }
      installing.addEventListener('statechange', update);
      update();
    });
  }
  if (!worker) return false;
  const target = worker;

  return new Promise<boolean>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => finish(false), timeout);
    function finish(success: boolean) {
      clearTimeout(timer);
      port1.close();
      resolve(success);
    }
    port1.onmessage = (event) => finish(event.data === true);
    try {
      target.postMessage(message, [port2]);
    } catch {
      finish(false);
    }
  });
}

export function ServiceWorkerRegister() {
  const [newVersion, setNewVersion] = useState(false);

  useEffect(() => {
    const registrationRequest = registerWorker();
    if (!registrationRequest) return;

    const hadController = Boolean(navigator.serviceWorker.controller);
    let registration: ServiceWorkerRegistration | undefined;
    let active = true;
    const offerUpdate = () => {
      if (hadController) setNewVersion(true);
    };
    const onWaiting = () => {
      if (registration?.waiting) offerUpdate();
    };

    navigator.serviceWorker.addEventListener('controllerchange', offerUpdate);
    registrationRequest.then((result) => {
      if (!active) return;
      registration = result;
      onWaiting();
      registration.addEventListener('updatefound', onWaiting);
    }).catch(() => {});

    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('controllerchange', offerUpdate);
      registration?.removeEventListener('updatefound', onWaiting);
    };
  }, []);

  if (!newVersion) return null;
  return (
    <button
      type="button"
      className="fixed bottom-5 right-5 z-[1100] rounded-lg bg-[#154d42] px-4 py-3 text-sm font-semibold text-white shadow-lg"
      onClick={async () => {
        (await registerWorker())?.waiting?.postMessage({ type: 'SKIP_WAITING' });
        window.location.reload();
      }}
    >
      Versi baru tersedia · Muat ulang
    </button>
  );
}
