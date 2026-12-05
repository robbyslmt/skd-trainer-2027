/**
 * SKD Trainer - offline layer.
 * Precache the app shell on install; runtime-cache item banks, mocks and
 * everything else same-origin so the full app runs offline after first load.
 * Cache-first for immutable data files, network-first for navigation so the
 * shell updates when online and falls back to cache when offline.
 */
const CACHE = 'skd-trainer-v1';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './loader.js',
  './diagnostic.js',
  './manifest.webmanifest',
  // Item banks: the app fetches ../data/*.json, precache them so the full
  // app (CAT, mocks, diagnostics) works offline after first load.
  '../data/twk.json',
  '../data/tiu-logic.json',
  '../data/tiu-visual.json',
  '../data/tkp.json',
  '../data/mocks.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL))
      // Banks may not exist yet at install time (writers still running).
      // addAll would fail the whole install; fall back to per-item adds so
      // the shell always caches and data files are filled on first fetch.
      .catch(() => caches.open(CACHE).then((cache) =>
        Promise.all(SHELL.map((u) =>
          cache.add(u).catch(() => { /* offline-tolerant: retry on first use */ })
        ))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigation: network first, fall back to cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put('./index.html', copy));
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Everything else (banks, mocks, css, js): cache first.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy));
        return res;
      });
    })
  );
});