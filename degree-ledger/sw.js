const CACHE_NAME = "degree-ledger-ea6768d1c2";
const APP_SHELL = [
  "./",
  "./index.html",
  "./icon.svg",
  "./manifest.webmanifest",
  "./assets/index-2CHroRJx.js",
  "./assets/index-BoEpBX3P.css"
];
const ROOT_PATH = new URL('./', self.location).pathname;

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

  if (request.mode === 'navigate' && (url.pathname === ROOT_PATH || url.pathname === ROOT_PATH + 'index.html')) {
    // Only installation replaces the offline document, together with its matching assets.
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return cache.match('./index.html', { ignoreVary: true });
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
