/* ============================================================
   TaskCraft Service Worker
   - Permite instalar la app en el teléfono (PWA)
   - Guarda una copia para que funcione sin internet
   IMPORTANTE: cada vez que cambies el código, sube el número
   de versión (CACHE_VERSION) para forzar la actualización.
   ============================================================ */
const CACHE_VERSION = "taskcraft-v4";

// Archivos propios de la app (se guardan siempre)
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

// Recursos externos (CDN) que la app necesita.
// Se cachean "best-effort": si alguno falla no rompe la instalación.
const CDN_ASSETS = [
  "https://cdn.tailwindcss.com",
  "https://unpkg.com/lucide@latest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      await cache.addAll(CORE_ASSETS);
      // CDN: intentar cachear pero sin fallar si no se puede
      await Promise.allSettled(
        CDN_ASSETS.map((url) =>
          fetch(url, { mode: "no-cors" })
            .then((res) => cache.put(url, res))
            .catch(() => {})
        )
      );
      self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      );
      self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  // Nunca cachear las peticiones de Firebase (necesitan estar frescas / en red)
  if (req.url.includes("firebase") || req.url.includes("googleapis")) {
    return; // deja que el navegador maneje la red normalmente
  }

  // Para la página (HTML): buscar primero en la red para recibir actualizaciones,
  // y usar la copia guardada solo si no hay internet.
  const isNavigation = req.mode === "navigate" ||
    (req.headers.get("accept") || "").includes("text/html");
  if (isNavigation) {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          const cache = await caches.open(CACHE_VERSION);
          cache.put("./index.html", res.clone());
          return res;
        } catch (err) {
          const cached = await caches.match(req) || await caches.match("./index.html");
          if (cached) return cached;
          throw err;
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        // Cachear respuestas nuevas del mismo origen para uso offline
        if (res && res.status === 200 && req.url.startsWith(self.location.origin)) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put(req, res.clone());
        }
        return res;
      } catch (err) {
        // Sin red y sin cache: intentar devolver el index como fallback
        const fallback = await caches.match("./index.html");
        if (fallback) return fallback;
        throw err;
      }
    })()
  );
});
