// Service worker semplice: rende l'app installabile e tiene in cache i file statici.
// Le chiamate ai dati (/api) vanno sempre al server.
const CACHE = "bottega-v1";
const BASE = ["/", "/logo.png", "/icon-192.png", "/icon-512.png", "/favicon.png", "/manifest.webmanifest", "/tema.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api") || url.pathname.startsWith("/p/")) return;
  // pagine: prima la rete, poi la cache (così l'app si apre anche con rete debole)
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((r) => { const copia = r.clone(); caches.open(CACHE).then((c) => c.put("/", copia)); return r; }).catch(() => caches.match("/")));
    return;
  }
  // file statici con nome univoco: prima la cache
  if (url.pathname.startsWith("/assets/")) {
    e.respondWith(caches.match(req).then((m) => m || fetch(req).then((r) => { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); return r; })));
  }
});
