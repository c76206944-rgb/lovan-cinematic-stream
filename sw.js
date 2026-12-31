// LOVAN app-shell cache. Keeps the lightweight interface and intro available offline.
// Large media, API responses, authentication and third-party ad requests are never cached.
const CACHE_NAME = "lovan-shell-v1";
const APP_ROUTES = ["/", "/home"];
const MAX_ASSETS = 140;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(APP_ROUTES.map(async (path) => {
      try {
        const response = await fetch(path, { cache: "reload" });
        if (response.ok && response.headers.get("content-type")?.includes("text/html")) {
          await cache.put(path, response);
        }
      } catch { /* First install can complete even if a route is temporarily offline. */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("lovan-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function trimAssets(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_ASSETS) return;
  await Promise.all(keys.slice(0, keys.length - MAX_ASSETS).map((key) => cache.delete(key)));
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (/^\/(api|auth|rest|storage|functions)\//.test(url.pathname)) return;
  if (/\.(mp4|m4v|mov|webm|m3u8|ts|m4s|mp3|aac|wav|vtt|srt)$/i.test(url.pathname)) return;

  if (request.mode === "navigate") {
    if (!APP_ROUTES.includes(url.pathname)) return;
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok && response.headers.get("content-type")?.includes("text/html")) {
          await cache.put(url.pathname, response.clone());
        }
        return response;
      } catch {
        return (await cache.match(url.pathname)) || (await cache.match("/home")) || (await cache.match("/")) || Response.error();
      }
    })());
    return;
  }

  const isAppAsset = request.destination === "script" ||
    request.destination === "style" ||
    request.destination === "font" ||
    url.pathname.startsWith("/assets/") ||
    /^\/(manifest\.webmanifest|favicon\.png|icon-(192|512)\.png)$/.test(url.pathname);
  if (!isAppAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    const network = fetch(request).then((response) => {
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        void cache.put(request, copy).then(() => trimAssets(cache));
      }
      return response;
    });
    if (cached) {
      event.waitUntil(network.catch(() => {}));
      return cached;
    }
    try { return await network; }
    catch { return cached || Response.error(); }
  })());
});
