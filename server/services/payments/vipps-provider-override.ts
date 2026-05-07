// Task #835 — Provider-override for Vipps webhook-dispatcheren.
//
// Vipps Senere gjenbruker `handleVippsEvent`, men `payments`-lookups må
// matche `provider="vipps_senere"` istedenfor `"vipps"`. AsyncLocalStorage
// gir en trygg, request-scoped måte å overstyre provider-strengen på
// uten å forurense `handleVippsEvent`-signaturen for alle kallere.

import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<{ provider: string }>();

/** Sett provider-override for nåværende async-kontekst. Returnerer en
 *  release-funksjon som restorer overriden (no-op idag, men holder
 *  call-site-API likt med en counter-basert variant for fremtiden). */
export function setVippsProviderOverride(provider: string): () => void {
  // AsyncLocalStorage.enterWith setter konteksten for resten av denne
  // async-kjeden. Vi har ingen "leave" — kallet er scoped til en webhook
  // pr. request, og hver request har sin egen kjede.
  storage.enterWith({ provider });
  return () => { /* no-op; konteksten dør med kjeden */ };
}

/** Hent gjeldende override (eller default). */
export function getVippsProviderOverride(defaultProvider: "vipps" | "vipps_senere" = "vipps"): string {
  return storage.getStore()?.provider ?? defaultProvider;
}
