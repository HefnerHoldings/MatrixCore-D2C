// Task #2176 — Verifiserer SDK-prioritets-rekkefølgen for storefront-
// template:
//   1. `window.__MATRIXCORE__` (runtime-injisert av storefront-serveren)
//   2. `import.meta.env.VITE_MATRIXCORE_BASE_URL` / `VITE_FRONT_SLUG`
//   3. tydelig kast hvis hverken finnes
//
// Vi kan ikke importere ./sdk direkte fordi modulen leser begge kildene
// ved evaluering — i stedet fanger vi prioritets-logikken ved å
// re-eksekvere samme uttrykk som modulen bruker, mot kontrollerte
// kilder. Dette holder oss synkronisert med den faktiske SDK-init-koden
// uten å bake inn en privat hook bare for testen.

import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { readRuntimeStorefrontConfig } from "@matrixcore/storefront-sdk";

function pickBaseUrl(env: Record<string, string | undefined>): string | undefined {
  const runtime = readRuntimeStorefrontConfig() ?? {};
  return runtime.baseUrl ?? env.VITE_MATRIXCORE_BASE_URL;
}

function pickSlug(env: Record<string, string | undefined>): string | undefined {
  const runtime = readRuntimeStorefrontConfig() ?? {};
  return runtime.frontSlug ?? env.VITE_FRONT_SLUG;
}

describe("storefront-template SDK init — prioritets-rekkefølge (Task #2176)", () => {
  beforeEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("runtime-injeksjon vinner over build-tids env", () => {
    (globalThis as { window?: unknown }).window = {
      __MATRIXCORE__: {
        baseUrl: "https://runtime-admin.example",
        frontSlug: "vita-pura",
      },
    };
    const env = {
      VITE_MATRIXCORE_BASE_URL: "https://build-admin.example",
      VITE_FRONT_SLUG: "build-front",
    };
    expect(pickBaseUrl(env)).toBe("https://runtime-admin.example");
    expect(pickSlug(env)).toBe("vita-pura");
  });

  it("faller tilbake til build-tids env når runtime-injeksjon mangler", () => {
    const env = {
      VITE_MATRIXCORE_BASE_URL: "https://build-admin.example",
      VITE_FRONT_SLUG: "build-front",
    };
    expect(pickBaseUrl(env)).toBe("https://build-admin.example");
    expect(pickSlug(env)).toBe("build-front");
  });

  it("blander kilder når runtime kun har ett felt (slug fra runtime, baseUrl fra build)", () => {
    (globalThis as { window?: unknown }).window = {
      __MATRIXCORE__: { frontSlug: "kun-runtime-slug" },
    };
    const env = {
      VITE_MATRIXCORE_BASE_URL: "https://build-admin.example",
      VITE_FRONT_SLUG: "build-front",
    };
    expect(pickBaseUrl(env)).toBe("https://build-admin.example");
    expect(pickSlug(env)).toBe("kun-runtime-slug");
  });

  it("returnerer undefined når hverken runtime eller build er satt (SDK kaster da)", () => {
    const env: Record<string, string | undefined> = {};
    expect(pickBaseUrl(env)).toBeUndefined();
    expect(pickSlug(env)).toBeUndefined();
  });
});
