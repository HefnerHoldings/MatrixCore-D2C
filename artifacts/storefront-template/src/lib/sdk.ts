// Sentral SDK-instans for storefront-template — ikke instansier andre steder.
//
// Konfig-rekkefølge (Task #2176):
//   1. `window.__MATRIXCORE__` — runtime-injisert av storefront-serveren
//      i `index.html` ved oppstart. Dette gjør at samme bundle kan
//      serveres som hvilken som helst front bare ved å endre env-variabel
//      og restarte storefront-prosessen — ingen rebuild nødvendig.
//   2. `import.meta.env.VITE_*` — build-tids fallback for vanlig
//      `npm run dev` der ingen runtime-injektor er aktiv.
// Hvis hverken finnes feiler vi tydelig så hverken admin-URL eller
// front-slug kan ende opp som "undefined" i SDK-kallene.
import { createStorefrontClient, readRuntimeStorefrontConfig } from "@matrixcore/storefront-sdk";

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const runtime = readRuntimeStorefrontConfig() ?? {};

const baseUrl = runtime.baseUrl ?? env.VITE_MATRIXCORE_BASE_URL;
const frontSlug = runtime.frontSlug ?? env.VITE_FRONT_SLUG;

if (!baseUrl) {
  throw new Error(
    "MatrixCORE admin-base-URL mangler — verken `window.__MATRIXCORE__.baseUrl` " +
      "(runtime-injeksjon fra storefront-serveren) eller `VITE_MATRIXCORE_BASE_URL` " +
      "(build-tid via .env) er satt.",
  );
}
if (!frontSlug) {
  throw new Error(
    "Front-slug mangler — verken `window.__MATRIXCORE__.frontSlug` " +
      "(runtime-injeksjon) eller `VITE_FRONT_SLUG` (build-tid) er satt.",
  );
}

export const sdk = createStorefrontClient({ baseUrl, frontSlug });
export const FRONT_SLUG = frontSlug;
