import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const origin = "https://touranki.example";
const worker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");

function dispatchFetch(overrides = {}) {
  const handlers = new Map();
  const unexpectedAccess = () => assert.fail("private requests must bypass worker fetch/cache");
  runInNewContext(worker, {
    URL,
    self: {
      location: { origin },
      addEventListener: (type, handler) => handlers.set(type, handler),
    },
    fetch: unexpectedAccess,
    caches: { open: unexpectedAccess, match: unexpectedAccess },
    ...overrides,
  });
  return (request) => {
    let response;
    handlers.get("fetch")({
      request,
      respondWith: (value) => { response = value; },
    });
    return response;
  };
}

test("authority, streamed audio, cross-origin and non-GET requests bypass worker caching", () => {
  const dispatch = dispatchFetch();
  for (const [url, method] of [
    [`${origin}/api/v1/rooms`, "GET"],
    [`${origin}/api/v1/rooms/room-1/state?since_seq=12`, "GET"],
    [`${origin}/api/v1/sessions`, "POST"],
    [`${origin}/audio/yunliu.m4a`, "GET"],
    [`${origin}/upload`, "POST"],
    ["https://other.example/image.webp", "GET"],
  ]) {
    assert.equal(dispatch(new Request(url, { method })), undefined, `${method} ${url}`);
  }
});

test("offline navigation serves the last successfully fetched public page", async () => {
  const stored = new Map();
  let online = true;
  let html = "<html><body>previous release</body></html>";
  const dispatch = dispatchFetch({
    fetch: async () => {
      if (!online) throw new Error("offline");
      return new Response(html);
    },
    caches: {
      open: async () => ({
        put: async (key, response) => { stored.set(key, response); },
      }),
      match: async (key) => stored.get(key)?.clone(),
    },
  });
  const request = { url: `${origin}/`, method: "GET", mode: "navigate" };
  assert.equal(await (await dispatch(request)).text(), html);
  html = "<html><body>current release</body></html>";
  assert.equal(await (await dispatch(request)).text(), html);
  online = false;
  assert.equal(await (await dispatch(request)).text(), "<html><body>current release</body></html>");
});
