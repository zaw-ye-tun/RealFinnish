const CACHE_NAME = "realfinnish-v2-routes-43";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./navigation.js",
  "./ai-meaning.js",
  "./pronunciation.js",
  "./icons/realfinnish-3d.svg",
  "./style.css",
  "./practice.css",
  "./app.js",
  "./practice.js",
  "./practice-time.js",
  "./yki-writing.js",
  "./yki.js",
  "./data/languages.json",
  "./data/yki/index.json",
  "./data/yki-writing/index.json",
  "./practice-store.js",
  "./practice-content.js",
  "./data/reading/index.json",
  "./practice-language.js",
  "./firebase-config.js",
  "./data/puhekieli.json",
  "./data/puhekieli_2.json",
  "./data/helsinki_slang.json",
  "./data/language-notes.json",
  "./manifest.json",
  "./pic/facebook-share.png",
  "./pic/linkedin-share.png",
  "./pic/messenger-share.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-icon-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((cacheName) => cacheName.startsWith("realfinnish-") && cacheName !== CACHE_NAME)
            .map((cacheName) => caches.delete(cacheName))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).then(response => {
        // A static host may return its 404 document for a client-side route.
        if (!response.ok) return caches.match('./index.html');
        return response;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  if (url.pathname.endsWith("/") || url.pathname.endsWith(".html") || url.pathname.endsWith(".js") || url.pathname.endsWith(".css") || url.pathname.endsWith(".json")) {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          const responseToCache = networkResponse.clone();

          if (networkResponse.ok) event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache)));

          return networkResponse;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;

      return fetch(event.request).then((networkResponse) => {
        const responseToCache = networkResponse.clone();

        if (networkResponse.ok) event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache)));

        return networkResponse;
      });
    })
  );
});
