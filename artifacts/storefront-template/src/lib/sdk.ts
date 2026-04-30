// Sentral SDK-instans for fronten — ikke instansier andre steder.
import { createStorefrontClient } from "@matrixcore/storefront-sdk";

const baseUrl = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MATRIXCORE_BASE_URL;
const frontSlug = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_FRONT_SLUG;

if (!baseUrl) throw new Error("VITE_MATRIXCORE_BASE_URL er ikke satt i .env");
if (!frontSlug) throw new Error("VITE_FRONT_SLUG er ikke satt i .env");

export const sdk = createStorefrontClient({ baseUrl, frontSlug });
