// Task #539 — Tester for den frittstående storefront-serveren.
//
// Verifiserer at:
//   1. /healthz returnerer JSON og rapporterer hvor bundlen ligger
//   2. statiske filer fra DIST_DIR serveres med fornuftige cache-headers
//   3. ukjente paths faller tilbake til index.html (SPA)
//   4. når DIST_DIR mangler index.html, gir SPA-fallback en 500 i
//      stedet for å krasje prosessen

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

import { createStorefrontApp } from "./storefront-server";

function makeFixtureDist(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "royal-tan-test-"));
  writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>Royal Tan</title>");
  mkdirSync(path.join(dir, "assets"), { recursive: true });
  writeFileSync(path.join(dir, "assets", "app.js"), "console.log('hi');");
  return dir;
}

async function withApp<T>(distDir: string, fn: (origin: string) => Promise<T>): Promise<T> {
  const { app } = createStorefrontApp({ distDir, adminBaseUrl: "https://admin.example" });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", () => r()));
  const { port } = server.address() as AddressInfo;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

test("/healthz reports ok and admin base url", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(dist, async (origin) => {
      const res = await fetch(`${origin}/healthz`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.ok, true);
      assert.equal(body.service, "storefront-royal-tan");
      assert.equal(body.adminBaseUrl, "https://admin.example");
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("serves index.html with no-cache headers", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(dist, async (origin) => {
      const res = await fetch(`${origin}/index.html`);
      assert.equal(res.status, 200);
      const cache = res.headers.get("cache-control") ?? "";
      assert.match(cache, /no-cache/);
      const body = await res.text();
      assert.match(body, /Royal Tan/);
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("serves hashed assets with immutable cache", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(dist, async (origin) => {
      const res = await fetch(`${origin}/assets/app.js`);
      assert.equal(res.status, 200);
      const cache = res.headers.get("cache-control") ?? "";
      assert.match(cache, /max-age=31536000/);
      assert.match(cache, /immutable/);
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("unknown paths fall back to index.html (SPA)", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(dist, async (origin) => {
      const res = await fetch(`${origin}/products/some-deep-link`);
      assert.equal(res.status, 200);
      const body = await res.text();
      assert.match(body, /Royal Tan/);
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("missing index.html surfaces as 500, not crash", async () => {
  const dist = mkdtempSync(path.join(tmpdir(), "royal-tan-empty-"));
  try {
    await withApp(dist, async (origin) => {
      const res = await fetch(`${origin}/anything`);
      assert.equal(res.status, 500);
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
