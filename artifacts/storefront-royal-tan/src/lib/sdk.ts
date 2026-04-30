// Sentral SDK-instans for Royal Tan. Ikke instansier andre steder.
//
// Royal Tan har ÉN måte å snakke med admin på: gjennom denne klienten.
// Hvis noe i UI-en trenger data som SDK-en ikke eksponerer, så er det en
// indikator om at kontrakten i `shared/contracts/storefront-v1.ts` skal
// utvides — IKKE at man skal sneake inn et `fetch("/api/...")`-kall.
import { createStorefrontClient } from "@matrixcore/storefront-sdk";

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

const baseUrl = env.VITE_MATRIXCORE_BASE_URL;
const frontSlug = env.VITE_FRONT_SLUG ?? "royal-tan";

if (!baseUrl) {
  throw new Error(
    "VITE_MATRIXCORE_BASE_URL er ikke satt. Kopier .env.example til .env.",
  );
}

export const sdk = createStorefrontClient({ baseUrl, frontSlug });
export const FRONT_SLUG = frontSlug;
