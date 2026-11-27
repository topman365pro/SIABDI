const CACHE_NAME = 'siabsen-models-v1';
const inFlightModelFetches = new Map();

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/models/') && event.request.method === 'GET') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;

        const key = url.pathname;
        let pending = inFlightModelFetches.get(key);
        if (!pending) {
          pending = fetch(event.request)
            .then(async (fresh) => {
              if (fresh.ok) {
                await cache.put(event.request, fresh.clone());
              }
              return fresh;
            })
            .finally(() => {
              inFlightModelFetches.delete(key);
            });
          inFlightModelFetches.set(key, pending);
        }

        const response = await pending;
        return response.clone();
      }),
    );
  }
});
