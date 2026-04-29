// Task #300 — Seed default tenant for fraud-/atferds-motoren.
//
// Motoren krever at hver eiendom har en rad i `tenant_registry`. matrixCORE
// er default-tenant og brukes som tenantId-default på alle eksisterende
// rader (se `shared/schema/behavioral.ts:DEFAULT_TENANT_ID`). Denne
// seederen er idempotent — den tar `ON CONFLICT DO NOTHING` på primær-
// nøkkel slik at den kan kjøres på hver oppstart uten bivirkninger.
//
// matrixCORE-raden er en intern default-eiendom uten ekstern API-tilgang;
// vi setter derfor `api_key_hash` til en umulig sentinel (samme mønster
// som SHARED_TENANT i engine-api.ts). Skjemaet (Task #302/F5) krever
// at kolonnen er NOT NULL fordi engine-auth gjør timing-safe compare
// mot den.

import { sql } from "drizzle-orm";
import { db } from "./db";
import { tenantRegistry, DEFAULT_TENANT_ID } from "@shared/schema";

const NO_API_ACCESS_HASH =
  "0000000000000000000000000000000000000000000000000000000000000000";

export async function seedTenantRegistry(): Promise<void> {
  await db
    .insert(tenantRegistry)
    .values({
      id: DEFAULT_TENANT_ID,
      displayName: "matrixCORE",
      apiKeyHash: NO_API_ACCESS_HASH,
      scoringWeights: sql`'{}'::jsonb`,
      shareSignaturesIn: true,
      shareSignaturesOut: true,
      rateLimitPerMin: 120,
      retentionDays: 180,
      isActive: true,
    })
    .onConflictDoNothing({ target: tenantRegistry.id });
}
