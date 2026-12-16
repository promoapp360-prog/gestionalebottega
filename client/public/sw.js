// Service worker: rende l'app installabile, veloce ad aprirsi e utilizzabile senza connessione.
// Tiene sul dispositivo la pagina e tutti i file del programma. I dati (/api) non passano da qui:
// li conserva l'app stessa (vedi client/src/lib/fuoriLinea.ts).
// VERSIONE e FILE vengono scritti dalla compilazione (vite.config.ts).
const VERSIONE = "__VERSIONE__";
const CACHE = "bottega-" + VERSIONE;
const BASE = ["/", "/logo.png", "/icon-192.png", "/icon-512.png", "/favicon.png", "/manifest.webmanifest", "/tema.js"];
const FILE = [/*__FILE__*/];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(BASE).then(() => Promise.allSettled(FILE.map((f) => c.add(f)))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim()),
  );
});

const conLimite = (promessa, ms) => new Promise((ok, ko) => {
  const t = setTimeout(() => ko(new Error("tempo scaduto")), ms);
  promessa.then((v) => (clearTimeout(t), ok(v)), (e) => (clearTimeout(t), ko(e)));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api") || url.pathname.startsWith("/p/")) return;
  // pagina: dalla rete se risponde entro 3 secondi, altrimenti quella salvata (rete debole o assente)
  if (req.mode === "navigate") {
    const rete = fetch(req).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put("/", copia)); }
      return r;
    });
    e.respondWith(conLimite(rete, 3000).catch(() => caches.match("/").then((m) => m || rete)));
    return;
  }
  // file del programma e immagini di base: prima quelli salvati
  if (url.pathname.startsWith("/assets/") || BASE.includes(url.pathname)) {
    e.respondWith(caches.match(req).then((m) => m || fetch(req).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
      return r;
    })));
  }
});
