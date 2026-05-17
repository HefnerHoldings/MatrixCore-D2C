// Task #2558 — Registry for domain-provider-adaptere.
//
// Statisk registry (kun innebygde providere). Senere kan vi gjøre den
// pluggbar ved å lese fra DB/disk slik som connector-registry-en, men
// for nå er en hardkodet liste enkleste mulige API.

import type { DomainProviderAdapter, DomainProviderKind } from "./types";
import { domeneshopAdapter } from "./domeneshop-adapter";
import { cloudflareAdapter } from "./cloudflare-adapter";
import { godaddyAdapter } from "./godaddy-adapter";

const adapters: Record<DomainProviderKind, DomainProviderAdapter> = {
  domeneshop: domeneshopAdapter,
  cloudflare: cloudflareAdapter,
  godaddy: godaddyAdapter,
};

export function listProviders(): DomainProviderAdapter[] {
  return Object.values(adapters);
}

export function getAdapter(kind: string): DomainProviderAdapter | null {
  return (adapters as Record<string, DomainProviderAdapter | undefined>)[kind] ?? null;
}

export function isKnownProvider(kind: string): kind is DomainProviderKind {
  return kind in adapters;
}
