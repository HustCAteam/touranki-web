// vite.config.ts prepends the exact public URL → SHA-256 list for this build.
const { version, files } = self.release;
const CACHE_NAME = `touranki-shell-v7-${version}`;
const pages = new Set(["/", "/index.html", "/card-review", "/card-review/", "/role-review", "/role-review/"]);

function publicRequest(path) {
  return new Request(new URL(path, self.location.origin), {
    credentials: "omit",
    redirect: "error",
    cache: "no-cache",
    integrity: files[path],
  });
}

self.addEventListener("install", (event) => {
  // Install all published faces together, so cache membership cannot identify a player's hand.
  // addAll is atomic and rejects failures, redirects and mismatched bytes. Sound is on demand.
  const shell = Object.keys(files).filter(path => !path.startsWith("/audio/"));
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(shell.map(publicRequest))));
});

// Let the last old tab close before retiring the chunks it still needs.
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => /^touranki-shell-v\d+(?:-|$)/.test(key) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function serve(event, path) {
  const cache = await caches.open(CACHE_NAME);
  const request = publicRequest(path);
  if (path !== "/") {
    const cached = await cache.match(request);
    if (cached) return cached;
  }

  // Always request the canonical, anonymous shell, never the user's navigation or its headers.
  // A different release must not replace the HTML until its split chunks have installed too.
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    if (path !== "/") throw error;
    const offline = await cache.match(request);
    if (!offline) throw error;
    return offline;
  }
  if (response.status !== 200 || response.redirected || /private|no-store/i.test(response.headers.get("cache-control"))) {
    return path === "/" ? (await cache.match(request)) ?? response : response;
  }
  event.waitUntil(cache.put(request, response.clone()));
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("authorization") || request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search) return;
  const path = url.pathname;
  if (request.mode === "navigate") {
    if (pages.has(path)) event.respondWith(serve(event, "/"));
  } else if (path !== "/" && Object.hasOwn(files, path)) {
    event.respondWith(serve(event, path));
  }
});
