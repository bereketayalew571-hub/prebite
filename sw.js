const CACHE_NAME = "prebite-cache-v1";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/menu.html",
  "/checkout.html",
  "/order-details.html",
  "/admin.html",
  "/manifest.json",
  "/ethiopian-food.jpg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // API ጥያቄዎችን በ cache አታቆይ — ሁልጊዜ ትኩስ መረጃ ከሰርቨር ይምጣ
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // GET ጥያቄዎችን ብቻ በ cache አስተናግድ
  if (event.request.method !== "GET") {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).then((networkResponse) => {
        if (
          networkResponse &&
          networkResponse.status === 200 &&
          networkResponse.type === "basic"
        ) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return networkResponse;
      });
    })
  );
});