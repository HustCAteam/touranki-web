import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const origin = "https://touranki.example";
const worker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const shell = ["/", "/assets/index-A.js", "/assets/App-B.js", "/assets/card-review-C.js", "/assets/card-review-D.css",
  "/card-review.json", "/role-review.json", "/cards/cirno.webp", "/materials/portrait.webp", "/fonts/serif.woff2"];
const sound = "/audio/move.wav";
const files = Object.fromEntries([...shell, sound].map(path => [path, `sha256-${path}`]));
const version = "current";

function register({ fetch, caches, claim }) {
  const handlers = new Map();
  runInNewContext(worker, {
    URL, Request, fetch, caches,
    self: {
      location: { origin }, release: { files, version }, clients: { claim },
      addEventListener: (type, handler) => handlers.set(type, handler),
    },
  });
  return async (type, request) => {
    let response;
    const work = [];
    handlers.get(type)({
      request,
      respondWith: value => { response = value; },
      waitUntil: value => work.push(value),
    });
    const result = await response;
    await Promise.all(work);
    return result;
  };
}

function navigation(path) {
  return { method: "GET", url: origin + path, mode: "navigate", headers: new Headers() };
}

function cacheStore() {
  const stored = new Map();
  const cache = {
    put: async (request, response) => { stored.set(request.url, response); },
    match: async request => stored.get(request.url)?.clone(),
  };
  return { stored, cache, open: async () => cache };
}

test("authority, private routes, cross-origin, credential-bearing and non-GET requests bypass worker caching", async () => {
  const unexpected = () => assert.fail("private requests must bypass worker fetch/cache");
  const dispatch = register({ fetch: unexpected, caches: { open: unexpected, match: unexpected } });
  for (const path of ["/api", "/api/v1/rooms", "/api/v1/rooms/room-1/state?since_seq=12", "/api/v1/sessions",
    "/session", "/private/card.webp", "/cards/private.webp", "/rooms/one", "/card-review/draft.json",
    "/assets/unlisted.js", "/assets/index-A.js.map", "/?token=a", "/role-review?session=a", "/audio/move.wav?id=x"]) {
    for (const request of [new Request(origin + path), navigation(path)]) {
      assert.equal(await dispatch("fetch", request), undefined, `${request.mode} ${path}`);
    }
  }
  for (const request of [
    new Request(origin + "/api/v1/sessions", { method: "POST" }),
    new Request(origin + "/upload", { method: "POST" }),
    new Request(origin + sound, { method: "POST" }),
    new Request(origin + sound, { headers: { Range: "bytes=1-3" } }),
    new Request(origin + "/card-review.json", { headers: { Authorization: "Bearer example" } }),
    new Request("https://other.example/cards/cirno.webp"),
  ]) assert.equal(await dispatch("fetch", request), undefined, request.url);
});

test("install includes the split app and both review routes before the first controlled visit; activation retires only our old shells", async () => {
  const caches = cacheStore();
  const deleted = [];
  let claimed = false;
  let installedCache;
  caches.cache.addAll = async requests => {
    for (const req of requests) {
      const path = new URL(req.url).pathname;
      assert.equal(req.credentials, "omit");
      assert.equal(req.redirect, "error");
      assert.equal(req.integrity, files[path]);
      await caches.cache.put(req, new Response(path));
    }
  };
  const dispatch = register({
    fetch: async () => { throw new Error("offline"); },
    claim: () => { claimed = true; },
    caches: {
      open: async key => { installedCache = key; return caches.cache; },
      keys: async () => ["touranki-shell-v6", "touranki-shell-v7-previous", installedCache, "unrelated"],
      delete: async key => deleted.push(key),
    },
  });
  await dispatch("install");
  assert.deepEqual([...caches.stored.keys()].sort(), shell.map(path => origin + path).sort());
  assert.equal(claimed, false);
  await dispatch("activate");
  assert.equal(claimed, true);
  assert.deepEqual(deleted, ["touranki-shell-v6", "touranki-shell-v7-previous"]);
  for (const path of ["/", "/index.html", "/card-review", "/role-review/"]) {
    assert.equal(await (await dispatch("fetch", navigation(path))).text(), "/");
  }
  for (const path of shell.slice(1)) {
    assert.equal(await (await dispatch("fetch", new Request(origin + path))).text(), path);
  }
});

test("offline navigation serves the last successful public page, never an error or private response", async () => {
  const caches = cacheStore();
  let next;
  const dispatch = register({ caches, fetch: async request => {
    assert.equal(request.url, `${origin}/`);
    assert.equal(request.credentials, "omit");
    if (!next) throw new Error("offline");
    return next;
  } });
  const visit = async path => (await dispatch("fetch", navigation(path))).text();
  next = new Response("previous");
  assert.equal(await visit("/"), "previous");
  next = new Response("current");
  assert.equal(await visit("/"), "current");
  next = new Response("bad gateway", { status: 502 });
  assert.equal(await visit("/card-review"), "current");
  next = new Response("private", { headers: { "Cache-Control": "private, no-store" } });
  assert.equal(await visit("/"), "current");
  next = undefined;
  assert.equal(await visit("/role-review"), "current");
});

test("a missing or private sample is not cached; a published success is reused", async () => {
  const caches = cacheStore();
  const responses = [new Response("absent", { status: 404 }), new Response("private", { headers: { "Cache-Control": "private" } }), new Response("sample")];
  const dispatch = register({ caches, fetch: async request => {
    assert.equal(request.credentials, "omit");
    assert.equal(request.integrity, files[sound]);
    return responses.shift();
  } });
  for (const expected of ["absent", "private", "sample", "sample"]) {
    const response = await dispatch("fetch", new Request(origin + sound));
    assert.equal(await response.text(), expected);
  }
});
