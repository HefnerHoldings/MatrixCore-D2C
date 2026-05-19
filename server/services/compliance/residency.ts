// Task #2755 — Data-residency-helper.
//
// Hver tenant har en `data_residency_region` — 'EU' (default), 'US' eller
// 'global'. Brukes til:
//   * å velge object-storage-bøtte (PRIVATE_OBJECT_DIR_EU / _US) når
//     vi skriver DSR-eksporter eller andre PII-artefakter,
//   * å gate aktivering av integrasjoner som ikke matcher tenantens
//     region (en US-only-leverandør kan ikke kobles til en EU-tenant),
//   * å eksponere status i admin-UI så tenant-eier vet hvor data ligger.
//
// `enforceResidencyForObjectPath` returnerer en path-prefix som object-
// storage-laget kan prepende (eks: `eu/private/...`) — det er en
// soft-guard: hvis ingen region-spesifikk bøtte er konfigurert via
// `PRIVATE_OBJECT_DIR_EU`/`_US` faller vi tilbake til den globale.

import { db } from "../../db";
import { tenants } from "@shared/schema";
import { eq } from "drizzle-orm";

export type ResidencyRegion = "EU" | "US" | "global";

const VALID_REGIONS: ResidencyRegion[] = ["EU", "US", "global"];

export function isValidRegion(r: unknown): r is ResidencyRegion {
  return typeof r === "string" && (VALID_REGIONS as string[]).includes(r);
}

export async function getTenantResidency(tenantId: string): Promise<ResidencyRegion> {
  if (!tenantId) return "EU";
  const [row] = await db.select({
    region: tenants.dataResidencyRegion,
  }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const raw = (row?.region ?? "EU") as string;
  return isValidRegion(raw) ? raw : "EU";
}

export async function setTenantResidency(tenantId: string, region: ResidencyRegion): Promise<void> {
  if (!isValidRegion(region)) {
    throw new Error(`invalid_region: ${region}`);
  }
  await db.update(tenants).set({
    dataResidencyRegion: region,
    updatedAt: new Date(),
  }).where(eq(tenants.id, tenantId));
}

/**
 * Returnerer en path-prefix for region-spesifikk object-storage. Hvis
 * miljøet ikke har konfigurert en region-spesifikk bøtte (mest miljøer
 * gjør ikke det enda) returneres tom streng — kalleren bruker da default
 * `PRIVATE_OBJECT_DIR`.
 */
export function objectPathPrefixForRegion(region: ResidencyRegion): string {
  if (region === "EU" && process.env.PRIVATE_OBJECT_DIR_EU) {
    return process.env.PRIVATE_OBJECT_DIR_EU.replace(/\/+$/, "") + "/";
  }
  if (region === "US" && process.env.PRIVATE_OBJECT_DIR_US) {
    return process.env.PRIVATE_OBJECT_DIR_US.replace(/\/+$/, "") + "/";
  }
  return "";
}

/**
 * Validerer at en connector-leverandør i regionen `connectorRegion` kan
 * kobles til en tenant som har residency `tenantRegion`. Returnerer
 * `{ ok, reason? }` slik at kalleren kan returnere 422 med årsak.
 *
 *  - tenant=EU + connector=EU|global → ok
 *  - tenant=EU + connector=US        → blokkert
 *  - tenant=US + connector=EU        → blokkert
 *  - tenant=global                   → alltid ok
 */
export function residencyAllowsConnector(
  tenantRegion: ResidencyRegion,
  connectorRegion: ResidencyRegion,
): { ok: boolean; reason?: string } {
  if (tenantRegion === "global") return { ok: true };
  if (connectorRegion === "global") return { ok: true };
  if (tenantRegion === connectorRegion) return { ok: true };
  return {
    ok: false,
    reason: `Tenant residency ${tenantRegion} mismatcher leverandør-region ${connectorRegion}`,
  };
}
