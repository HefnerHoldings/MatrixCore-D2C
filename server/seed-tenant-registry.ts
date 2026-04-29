// Task #300 — Seed default tenant for fraud-/atferds-motoren.
//
// Motoren krever at hver eiendom har en rad i `tenant_registry`. matrixCORE
// er default-tenant og brukes som tenantId-default på alle eksisterende
// rader (se `shared/schema/behavioral.ts:DEFAULT_TENANT_ID`). Denne
// seederen er idempotent — den tar `ON CONFLICT DO NOTHING` på primær-
// nøkkel slik at den kan kjøres på hver oppstart uten bivirkninger.

import { sql } from "drizzle-orm";
import { db } from "./db";
import { tenantRegistry, DEFAULT_TENANT_ID } from "@shared/schema";

export async function seedTenantRegistry(): Promise<void> {
  await db
    .insert(tenantRegistry)
    .values({
      id: DEFAULT_TENANT_ID,
      displayName: "matrixCORE",
      apiKeyHash: null,
      scoringWeights: sql`'{}'::jsonb`,
      shareSignaturesIn: true,
      shareSignaturesOut: true,
      rateLimitPerMin: 120,
      retentionDays: 180,
      isActive: true,
    })
    .onConflictDoNothing({ target: tenantRegistry.id });
}
