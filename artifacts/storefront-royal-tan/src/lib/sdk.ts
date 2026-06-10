// Sentral SDK-instans for Ditt Produkt. Ikke instansier andre steder.
//
// Ditt Produkt har ÉN måte å snakke med admin på: gjennom denne klienten.
// Hvis noe i UI-en trenger data som SDK-en ikke eksponerer, så er det en
// indikator om at kontrakten i `shared/contracts/storefront-v1.ts` skal
// utvides — IKKE at man skal sneake inn et `fetch("/api/...")`-kall.
//
// Konfig-rekkefølge (Task #568):
//   1. `window.__MATRIXCORE__` — runtime-injisert av storefront-serveren
//      i `index.html` ved oppstart. Dette gjør at admin-URL kan byttes
//      ved bare å restarte storefront-prosessen med en ny env-variabel,
//      uten å bygge bundlen på nytt.
//   2. `import.meta.env.VITE_*` — build-tids fallback for vanlig
//      `npm run dev` der ingen runtime-injektor er aktiv.
// Hvis hverken finnes feiler vi tydelig så hverken admin-URL eller
// front-slug kan ende opp som "undefined" i SDK-kallene.
import { createStorefrontClient, readRuntimeStorefrontConfig } from "@matrixcore/storefront-sdk";

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const runtime = readRuntimeStorefrontConfig() ?? {};

const baseUrl = runtime.baseUrl ?? env.VITE_MATRIXCORE_BASE_URL;
// Task #2176 — Slug-en MÅ komme fra runtime eller build, ikke en
// hardkodet fallback. Hvis vi defaulter til "royal-tan" stille kan
// samme bundle bli servert som feil front uten at noen merker det.
const frontSlug = runtime.frontSlug ?? env.VITE_FRONT_SLUG;

if (!baseUrl) {
  throw new Error(
    "MatrixCORE admin-base-URL mangler — verken `window.__MATRIXCORE__.baseUrl` " +
      "(runtime-injeksjon fra storefront-serveren) eller `VITE_MATRIXCORE_BASE_URL` " +
      "(build-tid via .env) er satt. Sett `STOREFRONT_ADMIN_BASE_URL` på " +
      "storefront-prosessen i prod, eller kopier .env.example til .env i dev.",
  );
}

if (!frontSlug) {
  throw new Error(
    "Front-slug mangler — verken `window.__MATRIXCORE__.frontSlug` " +
      "(runtime-injeksjon fra storefront-serveren) eller `VITE_FRONT_SLUG` " +
      "(build-tid via .env) er satt. Sett `STOREFRONT_FRONT_SLUG` på " +
      "storefront-prosessen i prod, eller kopier .env.example til .env i dev.",
  );
}

export const sdk = createStorefrontClient({ baseUrl, frontSlug });
export const FRONT_SLUG = frontSlug;
