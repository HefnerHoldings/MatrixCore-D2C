// Task #539 — Tester for den frittstående storefront-serveren.
//
// Verifiserer at:
//   1. /healthz returnerer JSON og rapporterer hvor bundlen ligger
//   2. statiske filer fra DIST_DIR serveres med fornuftige cache-headers
//   3. ukjente paths faller tilbake til index.html (SPA)
//   4. når DIST_DIR mangler index.html, gir SPA-fallback en 500 i
//      stedet for å krasje prosessen
//   5. (Task #568) runtime-config injiseres i index.html for både `/`,
//      `/index.html` og SPA-fallback, og er hentbar via `/config.json`

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

import {
  buildRuntimeConfigScript,
  createStorefrontApp,
  injectRuntimeConfig,
} from "./storefront-server";

function makeFixtureDist(indexHtml = '<!doctype html><html><head><title>Royal Tan</title></head><body><div id="root"></div></body></html>'): string {
  const dir = mkdtempSync(path.join(tmpdir(), "royal-tan-test-"));
  writeFileSync(path.join(dir, "index.html"), indexHtml);
  mkdirSync(path.join(dir, "assets"), { recursive: true });
  writeFileSync(path.join(dir, "assets", "app.js"), "console.log('hi');");
  return dir;
}

async function withApp<T>(
  distDir: string,
  fn: (origin: string) => Promise<T>,
  opts: { adminBaseUrl?: string; frontSlug?: string } = {},
): Promise<T> {
  const { app } = createStorefrontApp({
    distDir,
    adminBaseUrl: opts.adminBaseUrl ?? "https://admin.example",
    frontSlug: opts.frontSlug ?? "royal-tan",
  });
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

// ---- Task #568: runtime-config-injeksjon ---------------------------------

test("injiserer window.__MATRIXCORE__ i index.html på `/`", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(
      dist,
      async (origin) => {
        const res = await fetch(`${origin}/`);
        assert.equal(res.status, 200);
        const body = await res.text();
        assert.match(body, /<script>window\.__MATRIXCORE__=/);
        assert.match(body, /"baseUrl":"https:\/\/admin\.example"/);
        assert.match(body, /"frontSlug":"royal-tan"/);
        // Snippet skal ligge inni <head>, før resten av bundlen
        const headEnd = body.indexOf("</head>");
        const scriptStart = body.indexOf("__MATRIXCORE__");
        assert.ok(scriptStart >= 0 && scriptStart < headEnd);
      },
      { adminBaseUrl: "https://admin.example", frontSlug: "royal-tan" },
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("SPA-fallback injiserer også runtime-config", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(
      dist,
      async (origin) => {
        const res = await fetch(`${origin}/products/some-deep-link`);
        assert.equal(res.status, 200);
        const body = await res.text();
        assert.match(body, /window\.__MATRIXCORE__=/);
        assert.match(body, /"baseUrl":"https:\/\/admin\.example"/);
      },
      { adminBaseUrl: "https://admin.example", frontSlug: "royal-tan" },
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("nye env-verdier reflekteres uten å endre bundlen", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(
      dist,
      async (origin) => {
        const res = await fetch(`${origin}/`);
        const body = await res.text();
        assert.match(body, /"baseUrl":"https:\/\/staging-admin\.matrixcore\.no"/);
        assert.match(body, /"frontSlug":"vita-pura"/);
      },
      {
        adminBaseUrl: "https://staging-admin.matrixcore.no",
        frontSlug: "vita-pura",
      },
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("/config.json speiler runtime-config", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(
      dist,
      async (origin) => {
        const res = await fetch(`${origin}/config.json`);
        assert.equal(res.status, 200);
        const body = (await res.json()) as Record<string, unknown>;
        assert.equal(body.baseUrl, "https://admin.example");
        assert.equal(body.frontSlug, "royal-tan");
      },
      { adminBaseUrl: "https://admin.example", frontSlug: "royal-tan" },
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("/healthz inkluderer frontSlug for drift-introspeksjon", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(
      dist,
      async (origin) => {
        const res = await fetch(`${origin}/healthz`);
        const body = (await res.json()) as Record<string, unknown>;
        assert.equal(body.frontSlug, "royal-tan");
      },
      { adminBaseUrl: "https://admin.example", frontSlug: "royal-tan" },
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("uten adminBaseUrl utelater baseUrl fra snippet (SDK skal feile tydelig)", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(
      dist,
      async (origin) => {
        const res = await fetch(`${origin}/`);
        const body = await res.text();
        assert.match(body, /window\.__MATRIXCORE__=/);
        assert.match(body, /"frontSlug":"royal-tan"/);
        assert.doesNotMatch(body, /"baseUrl":/);

        const cfg = await fetch(`${origin}/config.json`).then((r) => r.json());
        assert.equal((cfg as Record<string, unknown>).baseUrl, null);
      },
      { adminBaseUrl: "", frontSlug: "royal-tan" },
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("buildRuntimeConfigScript escaper </ for å unngå script-utbrudd", () => {
  const snippet = buildRuntimeConfigScript({
    adminBaseUrl: "https://admin.example/</script><script>alert(1)//",
    frontSlug: "royal-tan",
  });
  // HTML-parseren skal ALDRI se en bokstavelig `</script>` inni payload-
  // delen — bare den ene avsluttende `</script>` på slutten av snippet.
  // Vi escaper alle `<` til `\u003c` slik at sluttverdien fortsatt
  // parses som riktig streng av JS-runtimet, men HTML-parseren ikke
  // bryter ut av <script>-blokken.
  const matches = snippet.match(/<\/script>/g) ?? [];
  assert.equal(matches.length, 1, "kun snippet-ets egen avslutning skal være en bokstavelig </script>");
  assert.ok(snippet.endsWith("</script>"));
  assert.match(snippet, /\\u003c\/script>/);
  assert.match(snippet, /\\u003cscript>alert/);
});

test("injectRuntimeConfig er idempotent — kjøres aldri to ganger", () => {
  const html = "<!doctype html><html><head><title>x</title></head><body></body></html>";
  const snippet = buildRuntimeConfigScript({
    adminBaseUrl: "https://a.test",
    frontSlug: "royal-tan",
  });
  const once = injectRuntimeConfig(html, snippet);
  const twice = injectRuntimeConfig(once, snippet);
  assert.equal(once, twice);
  // Skal være nøyaktig én forekomst
  const matches = once.match(/window\.__MATRIXCORE__/g) ?? [];
  assert.equal(matches.length, 1);
});

test("injectRuntimeConfig faller tilbake til <body når </head> mangler", () => {
  const html = "<!doctype html><body><div></div></body>";
  const snippet = buildRuntimeConfigScript({
    adminBaseUrl: "https://a.test",
    frontSlug: "x",
  });
  const out = injectRuntimeConfig(html, snippet);
  assert.match(out, /window\.__MATRIXCORE__/);
  assert.ok(out.indexOf("__MATRIXCORE__") < out.indexOf("<body"));
});

// ---- Task #583: adminPreview-flagg ----

test("buildRuntimeConfigScript utelater adminPreview når flagget ikke er satt", () => {
  const snippet = buildRuntimeConfigScript({
    adminBaseUrl: "https://a.test",
    frontSlug: "royal-tan",
  });
  assert.doesNotMatch(snippet, /adminPreview/);
});

test("buildRuntimeConfigScript utelater adminPreview når flagget eksplisitt er false", () => {
  const snippet = buildRuntimeConfigScript({
    adminBaseUrl: "https://a.test",
    frontSlug: "royal-tan",
    adminPreview: false,
  });
  assert.doesNotMatch(snippet, /adminPreview/);
});

test("buildRuntimeConfigScript emitterer adminPreview:true når strikt true", () => {
  const snippet = buildRuntimeConfigScript({
    adminBaseUrl: "https://a.test",
    frontSlug: "royal-tan",
    adminPreview: true,
  });
  assert.match(snippet, /"adminPreview":true/);
});

test("GET / uten preview-query emitterer ingen adminPreview-flagg (live storefront)", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(dist, async (origin) => {
      const res = await fetch(`${origin}/`);
      const body = await res.text();
      assert.match(body, /window\.__MATRIXCORE__/);
      assert.doesNotMatch(body, /adminPreview/);
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("GET /?__adminPreview=1 injiserer adminPreview:true i runtime-config (admin-iframe)", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(dist, async (origin) => {
      const res = await fetch(`${origin}/?__adminPreview=1`);
      const body = await res.text();
      assert.match(body, /"adminPreview":true/);
      // Sluttkunder må fortsatt få samme bundle/url, så base og slug
      // skal også være med i preview-varianten.
      assert.match(body, /"frontSlug":"royal-tan"/);
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("SPA-fallback respekterer __adminPreview=1 også for ukjente paths", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(dist, async (origin) => {
      const res = await fetch(`${origin}/products/x?__adminPreview=1`);
      const body = await res.text();
      assert.match(body, /"adminPreview":true/);
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("/config.json speiler adminPreview-flagget basert på request", async () => {
  const dist = makeFixtureDist();
  try {
    await withApp(dist, async (origin) => {
      const live = (await fetch(`${origin}/config.json`).then((r) => r.json())) as Record<
        string,
        unknown
      >;
      assert.equal(live.frontSlug, "royal-tan");
      assert.ok(!("adminPreview" in live), "live config skal ikke inneholde adminPreview");

      const preview = (await fetch(`${origin}/config.json?__adminPreview=1`).then((r) =>
        r.json(),
      )) as Record<string, unknown>;
      assert.equal(preview.adminPreview, true);
    });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
