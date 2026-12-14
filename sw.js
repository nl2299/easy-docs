const CACHE = "dokumente-v6";
const FILES = ["./", "index.html", "scan.js", "manifest.webmanifest", "icon-192.png", "icon-512.png",
  "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs", "vendor/pdf-lib.esm.min.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  // Nur die App-Dateien aus dem Cache; Upload, Status und Download-Links immer live.
  if (e.request.method !== "GET" || u.pathname.startsWith("/api/") || u.pathname.startsWith("/d/")) return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
