/* Korn version 2: skal och verifierat innehåll har separata livscykler. */
importScripts("./korn-data.js?v=6");

const CACHE_NAME = "korn-v6";
const MEDIA_CACHE = "korn-media-v1";
const BASE = self.registration.scope;
const SHELL_ASSETS = ["./", "./index.html", "./style.css?v=6", "./korn-data.js?v=6",
  "./app.js?v=6", "./manifest.json", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_ASSETS.map(path => new Request(new URL(path, BASE), { cache: "reload" })));
    // Innehållet lagras atomärt i ett enda cacheobjekt, aldrig som två oberoende filer.
    if (!(await KornData.savedPair(BASE))) {
      await KornData.rememberPair(BASE, await KornData.fetchPair(BASE));
      if (!(await KornData.savedPair(BASE))) throw new Error("Korn kunde inte verifiera offlineinnehållet.");
      // Om detta misslyckas avbryts installationen; den tidigare workern behålls.
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const media = await caches.open(MEDIA_CACHE);
    for (const key of await caches.keys()) {
      if (!/^korn-v\d+$/.test(key) || key === CACHE_NAME) continue;
      const old = await caches.open(key);
      // Bevara redan hämtade bilder från äldre versioner.
      for (const req of await old.keys()) {
        if (req.url.startsWith(new URL("images/", BASE).href)) {
          try {
            const res = await old.match(req);
            if (res?.ok && !(await media.match(req))) await media.put(req, res);
          } catch { /* Kvotfel ska inte blockera aktivering. */ }
        }
      }
      await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (!url.href.startsWith(BASE)) return;
  const path = url.pathname;
  // Admin, service worker och råa datafiler hämtas alltid direkt. Admin-token cachas aldrig.
  if (["/admin.html", "/sw.js", "/posts.json", "/subjects.json"].some(s => path.endsWith(s))) return;

  if (path.startsWith(new URL("images/", BASE).pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(MEDIA_CACHE);
      const old = await cache.match(request);
      if (old) return old;
      const res = await fetch(request);
      if (res.ok) {
        try { await cache.put(request, res.clone()); } catch {}
      }
      return res;
    })());
    return;
  }
  // Ett komplett, versionsbundet skal. Ny publicering blir aktiv via SW-uppdateringen.
  const isHome = path === new URL("./", BASE).pathname || path === new URL("index.html", BASE).pathname;
  const shellUrl = isHome ? new URL("index.html", BASE).href : url.href;
  if (isHome || SHELL_ASSETS.some(p => new URL(p, BASE).href === shellUrl)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(shellUrl)) || fetch(request);
    })());
  }
});
