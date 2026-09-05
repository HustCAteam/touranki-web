import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("manifest contains installable standalone metadata", async () => {
  const manifest = JSON.parse(await readFile("public/app.webmanifest", "utf8"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.deepEqual(
    manifest.icons.map((icon) => icon.sizes),
    ["192x192", "512x512"],
  );
});

test("service worker excludes authority API responses from caching", async () => {
  const worker = await readFile("public/sw.js", "utf8");
  assert.match(worker, /url\.pathname\.startsWith\("\/api\/"\)/);
});
