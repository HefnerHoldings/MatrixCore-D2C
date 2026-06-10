// Task #2176 — Ditt Produkt SDK skal feile tydelig når slug-kilden mangler.
//
// Tidligere defaultet vi til "royal-tan" — det betød at samme bundle
// stille kunne bli servert som feil front. Nå skal modul-init kaste
// hvis hverken `window.__MATRIXCORE__.frontSlug` eller
// `VITE_FRONT_SLUG` (build-tid) er satt.
//
// Vi importerer modulen dynamisk under `vi.resetModules()` for å
// kontrollere window-state per test.

import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";

// Vi kontrollerer kilde-prioriteten via `window.__MATRIXCORE__`
// (runtime-injeksjon). Det er det eneste vi trygt kan styre fra
// vitest — `import.meta.env.VITE_*` blir håndtert av Vite på
// transform-tid og er ikke pålitelig muterbart per test. Build-tids-
// fallbacken testes separat i storefront-template/src/lib/sdk-init.test.ts
// som tester pickBaseUrl/pickSlug-uttrykket isolert.

describe("Ditt Produkt SDK init — slug-prioritet (Task #2176)", () => {
  beforeEach(() => {
    vi.resetModules();
    delete (globalThis as { window?: unknown }).window;
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("kaster tydelig når runtime gir baseUrl men ikke slug, og build-env-slug mangler", async () => {
    (globalThis as { window?: unknown }).window = {
      __MATRIXCORE__: { baseUrl: "https://runtime-admin.example" },
    };
    await expect(import("./sdk?missing-slug")).rejects.toThrow(/Front-slug mangler/);
  });

  it("kaster tydelig når runtime gir slug men ikke baseUrl, og build-env-baseUrl mangler", async () => {
    (globalThis as { window?: unknown }).window = {
      __MATRIXCORE__: { frontSlug: "vita-pura" },
    };
    await expect(import("./sdk?missing-base")).rejects.toThrow(/admin-base-URL mangler/);
  });

  it("bruker runtime-injisert baseUrl + slug uten å falle tilbake til hardkodet 'royal-tan'", async () => {
    (globalThis as { window?: unknown }).window = {
      __MATRIXCORE__: {
        baseUrl: "https://runtime-admin.example",
        frontSlug: "vita-pura",
      },
    };
    const mod = await import("./sdk?runtime-only");
    // Eksplisitt: en runtime-slug på "vita-pura" skal aldri overskrives
    // av en hardkodet "royal-tan"-default.
    expect(mod.FRONT_SLUG).toBe("vita-pura");
  });
});
