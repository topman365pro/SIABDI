import { studentShellRoutes } from './routes';

export const disabledWorkerSource = `
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('siabsen-')).map((name) => caches.delete(name)));
    await self.clients.claim();
    await self.registration.unregister();
  })());
});
`;

export function getWorkerSource(buildId: string) {
  return `
const BUILD_ID = ${JSON.stringify(buildId)};
const SHELL_PREFIX = 'siabsen-shell-';
const SHELL = SHELL_PREFIX + BUILD_ID;
const STATIC = 'siabsen-static';
const MODELS = 'siabsen-models-v1';
const DATA = 'siabsen-profile';
const PROFILE = '/api/auth/me';
const ROUTES = new Set(${JSON.stringify(studentShellRoutes)});
const MODEL_FILES = [
  'tiny_face_detector_model', 'face_landmark_68_model', 'face_recognition_model',
].flatMap((name) => ['/models/' + name + '.bin', '/models/' + name + '-weights_manifest.json']);
` + String.raw`
const assetFetches = new Map();
let profileGeneration = 0;
let profileRefresh;
let profileWrites = Promise.resolve();
let shellPrecache;
let modelPrecache;
const staticAccess = new Map();

self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(SHELL_PREFIX) && name !== SHELL)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function cacheFirst(name, request, limit) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (limit && hit) staticAccess.set(hit.url || new URL(request.url ?? request, self.location.origin).href, Date.now());
  if (hit) return hit;

  const fresh = await fetch(request);
  if (fresh.ok && !fresh.redirected) {
    if (limit) staticAccess.set(fresh.url, Date.now());
    await cache.put(request, fresh.clone()).then(async () => {
      if (!limit) return;
      const keys = await cache.keys();
      if (keys.length <= limit) return;
      keys.sort((a, b) => (staticAccess.get(a.url) ?? 0) - (staticAccess.get(b.url) ?? 0));
      await Promise.all(keys.slice(0, keys.length - limit).map((key) => {
        staticAccess.delete(key.url);
        return cache.delete(key);
      }));
    }).catch(() => {});
  }
  return fresh;
}

function fetchAsset(name, request, limit) {
  const key = new URL(request.url ?? request, self.location.origin).href;
  if (!assetFetches.has(key)) {
    assetFetches.set(key, cacheFirst(name, request, limit).finally(() => assetFetches.delete(key)));
  }
  return assetFetches.get(key).then((response) => response.clone());
}

async function broadcast(message) {
  const clients = await self.clients.matchAll({ type: 'window' });
  clients.forEach((client) => client.postMessage(message));
}

function clearProfile() {
  profileGeneration++;
  profileRefresh = undefined;
  profileWrites = profileWrites.catch(() => {}).then(() => caches.delete(DATA));
  return profileWrites;
}

function refreshProfile() {
  if (!profileRefresh) {
    const generation = profileGeneration;
    const refresh = fetch(PROFILE, { cache: 'no-store', credentials: 'same-origin' }).then(async (response) => {
      if (!response.ok && response.status !== 401) return response;
      const profile = response.ok ? await response.clone().json() : null;
      profileWrites = profileWrites.catch(() => {}).then(async () => {
        if (generation !== profileGeneration) return;
        if (profile?.user.role === 'SISWA') {
          const cache = await caches.open(DATA);
          const { thumbnailPath, ...faceProfile } = profile.faceProfile;
          await cache.put(PROFILE, new Response(JSON.stringify({ ...profile, faceProfile: {
            ...faceProfile, thumbnailPath: null,
          } }), { headers: { 'Content-Type': 'application/json' } }));
        } else {
          await caches.delete(DATA);
        }
        await broadcast({ type: 'PROFILE_REFRESHED', profile, unauthorized: response.status === 401 });
      });
      await profileWrites.catch(() => {});
      return response;
    }).finally(() => {
      if (profileRefresh === refresh) profileRefresh = undefined;
    });
    profileRefresh = refresh;
  }
  return profileRefresh.then((response) => response.clone());
}

async function precacheShell(routes) {
  const cache = await caches.open(SHELL);
  await Promise.all(routes.map(async (route) => {
    const request = new Request(new URL(route, self.location.origin), {
      credentials: route === '/login' ? 'omit' : 'include',
      headers: { Accept: 'text/html' },
    });
    const response = await fetch(request);
    if (!response.ok || response.redirected || !response.headers.get('Content-Type')?.includes('text/html')) {
      throw new Error('Shell unavailable: ' + route);
    }

    const html = await response.clone().text();
    const assets = new Set(html.match(/\/_next\/static\/[^\s"'\\<>]+/g) || []);
    await Promise.all([...assets].map(async (asset) => {
      const result = await fetchAsset(STATIC, asset, 400);
      if (!result.ok) throw new Error('Shell asset unavailable: ' + asset);
    }));
    await cache.put(route, response);
  }));
  await Promise.all(['/icons/logo-smansa.png', '/icons/icon-192.png'].map((asset) => fetchAsset(STATIC, asset, 400)));
}

self.addEventListener('message', (event) => {
  const { type, routes } = event.data ?? {};
  let task;
  if (type === 'PRECACHE_SHELL') {
    shellPrecache ??= precacheShell(Array.isArray(routes) ? routes.filter((route) => ROUTES.has(route)) : ['/login'])
      .then(async () => {
        if (!(await caches.match(PROFILE, { cacheName: DATA }))) await refreshProfile();
      })
      .finally(() => { shellPrecache = undefined; });
    task = shellPrecache;
  } else if (type === 'PRECACHE_MODELS') {
    modelPrecache ??= Promise.all(MODEL_FILES.map(async (file) => {
      if (!(await fetchAsset(MODELS, file)).ok) throw new Error('Model unavailable: ' + file);
    })).finally(() => { modelPrecache = undefined; });
    task = modelPrecache;
  } else if (type === 'CLEAR_USER_DATA') {
    task = clearProfile();
  } else if (type === 'SKIP_WAITING') {
    task = self.skipWaiting();
  }
  if (task) event.waitUntil(task.then(
    () => event.ports[0]?.postMessage(true),
    () => event.ports[0]?.postMessage(false),
  ));
});

async function navigate(request, pathname) {
  const profile = await caches.match(PROFILE, { cacheName: DATA });
  const cache = await caches.open(SHELL);
  if (profile && pathname === '/' && await cache.match('/siswa')) {
    return Response.redirect(new URL('/siswa', self.location.origin), 302);
  }
  if (profile && pathname !== '/login') {
    const cached = await cache.match(pathname);
    if (cached) return cached;
  }

  try {
    return await fetch(request);
  } catch {
    const login = await cache.match('/login');
    if (login && !profile) {
      return pathname === '/login' ? login : Response.redirect(new URL('/login', self.location.origin), 302);
    }
    return Response.error();
  }
}

async function fetchRsc(request) {
  const cache = await caches.open(SHELL);
  try {
    const response = await fetch(request, { signal: AbortSignal.timeout(2500) });
    if (response.ok && !response.redirected && response.headers.get('Content-Type')?.includes('text/x-component')) {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return (await cache.match(request)) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === 'POST' && ['/api/auth/login', '/api/auth/logout'].includes(url.pathname)) {
    event.respondWith(fetch(request).then(async (response) => {
      if (response.ok) await clearProfile().catch(() => {});
      return response;
    }));
    return;
  }
  if (request.method !== 'GET') return;
  if (url.pathname.startsWith('/models/')) {
    event.respondWith(fetchAsset(MODELS, request));
  } else if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(fetchAsset(STATIC, request, 400));
  } else if (url.pathname === PROFILE && request.headers.has('X-SiAbdi-Profile')) {
    const refresh = refreshProfile();
    event.waitUntil(refresh.catch(() => {}));
    event.respondWith(request.headers.get('X-SiAbdi-Profile') === 'cached'
      ? caches.match(PROFILE, { cacheName: DATA }).then((cached) => cached ?? refresh)
      : refresh);
  } else if (request.mode === 'navigate' && (url.pathname === '/' || ROUTES.has(url.pathname))) {
    event.respondWith(navigate(request, url.pathname));
  } else if (ROUTES.has(url.pathname) && request.headers.get('RSC') === '1') {
    event.respondWith(fetchRsc(request));
  }
});
`;
}
