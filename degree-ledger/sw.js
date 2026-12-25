const CACHE_NAME = "degree-ledger-cad7d5a094";
const APP_SHELL = [
  "./",
  "./index.html",
  "./icon.svg",
  "./manifest.webmanifest",
  "./assets/index-BrB08Z4L.css",
  "./assets/index-CtCXeRiC.js"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          APP_SHELL.map(async (assetUrl) => {
            const response = await fetch(new Request(assetUrl, { cache: 'reload' }));
            if (!response.ok) {
              throw new Error(`Failed to precache ${assetUrl}: ${response.status}`);
            }
            await cache.put(assetUrl, response);
          }),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('degree-ledger-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function matchFromCache(request, pathname) {
  const direct = await caches.match(request, { ignoreVary: true });
  if (direct) return direct;
  if (pathname) {
    const byPath = await caches.match(pathname, { ignoreVary: true });
    if (byPath) return byPath;
  }
  return undefined;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)),
            );
          }
          return response;
        })
        .catch(async () => {
          const cachedIndex = await caches.match('./index.html', { ignoreVary: true });
          if (cachedIndex) return cachedIndex;
          return caches.match('./', { ignoreVary: true });
        }),
    );
    return;
  }

  event.respondWith(
    matchFromCache(request, url.pathname).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && (response.type === 'basic' || response.type === 'cors')) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)),
          );
        }
        return response;
      });
    }),
  );
});
