// Task #1376 — Utvider meta-testen fra Task #878 til ALLE schema-moduler.
//
// Bakgrunnen er den samme familien av bug-er bak Tasks #580/#597/#601/#878:
// en `uniqueIndex(...)` deklarert i `shared/schema/*` kan bli stille hoppet
// over av `drizzle-kit push`, og fraværet av indeksen blir først oppdaget
// i runtime når `ON CONFLICT`-spørringer feiler.
//
// Task #878 dekket bare `shared/schema/connectors.ts`. De andre schema-
// modulene (orders, content, customers, payments, …) har nøyaktig samme
// risiko. Denne testen importerer alle schema-moduler under
// `shared/schema/` og kjører `collectUniqueIndexesFromModule()` mot hver
// av dem — så enhver ny `uniqueIndex(...)` i en hvilken som helst modul
// vil bli verifisert mot `pg_indexes` etter `drizzle-kit push`.
//
// Som i connectors-versjonen kalles IKKE noen self-heal i `before`-hook;
// hele poenget er å verifisere ren post-push-tilstand. Self-heal-er
// (f.eks. `ensureCriticalConnectorIndexes`) testes separat.
//
// Krever DATABASE_URL — hopper over hvis ikke satt.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { collectUniqueIndexesFromModule } from "./schema-drift-utils";

import * as accountingSchema from "@shared/schema/accounting";
import * as adminModulesSchema from "@shared/schema/admin-modules";
import * as aiPromptsSchema from "@shared/schema/ai-prompts";
import * as behavioralSchema from "@shared/schema/behavioral";
import * as billingSchema from "@shared/schema/billing";
import * as checkoutSchema from "@shared/schema/checkout";
import * as connectorsSchema from "@shared/schema/connectors";
import * as contentSchema from "@shared/schema/content";
import * as coreSchema from "@shared/schema/core";
import * as driftKonsollSchema from "@shared/schema/drift-konsoll";
import * as featureTogglesSchema from "@shared/schema/feature-toggles";
import * as frontsSchema from "@shared/schema/fronts";
import * as i18nSchema from "@shared/schema/i18n";
import * as intelligenceSchema from "@shared/schema/intelligence";
import * as inventoryExtSchema from "@shared/schema/inventory-ext";
import * as liveShoppingSchema from "@shared/schema/live-shopping";
import * as marketingSchema from "@shared/schema/marketing";
import * as mcpSchema from "@shared/schema/mcp";
import * as ordersSchema from "@shared/schema/orders";
import * as paymentsSchema from "@shared/schema/payments";
import * as salesEngineSchema from "@shared/schema/sales-engine";
import * as storeImportSchema from "@shared/schema/store-import";
import * as surveysSchema from "@shared/schema/surveys";
import * as systemSchema from "@shared/schema/system";
import * as tenantBillingSchema from "@shared/schema/tenant-billing";
import * as trackingTestResultsSchema from "@shared/schema/tracking-test-results";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// Alle schema-moduler under shared/schema/ — eksplisitt opplistet slik at
// nye moduler må adopteres bevisst (en enkel sanity-check nederst varsler
// hvis noen i fremtiden glemmer å legge til en ny modul her).
const SCHEMA_MODULES: Array<{
  name: string;
  module: Record<string, unknown>;
}> = [
  { name: "accounting", module: accountingSchema as unknown as Record<string, unknown> },
  { name: "admin-modules", module: adminModulesSchema as unknown as Record<string, unknown> },
  { name: "ai-prompts", module: aiPromptsSchema as unknown as Record<string, unknown> },
  { name: "behavioral", module: behavioralSchema as unknown as Record<string, unknown> },
  { name: "billing", module: billingSchema as unknown as Record<string, unknown> },
  { name: "checkout", module: checkoutSchema as unknown as Record<string, unknown> },
  { name: "connectors", module: connectorsSchema as unknown as Record<string, unknown> },
  { name: "content", module: contentSchema as unknown as Record<string, unknown> },
  { name: "core", module: coreSchema as unknown as Record<string, unknown> },
  { name: "drift-konsoll", module: driftKonsollSchema as unknown as Record<string, unknown> },
  { name: "feature-toggles", module: featureTogglesSchema as unknown as Record<string, unknown> },
  { name: "fronts", module: frontsSchema as unknown as Record<string, unknown> },
  { name: "i18n", module: i18nSchema as unknown as Record<string, unknown> },
  { name: "intelligence", module: intelligenceSchema as unknown as Record<string, unknown> },
  { name: "inventory-ext", module: inventoryExtSchema as unknown as Record<string, unknown> },
  { name: "live-shopping", module: liveShoppingSchema as unknown as Record<string, unknown> },
  { name: "marketing", module: marketingSchema as unknown as Record<string, unknown> },
  { name: "mcp", module: mcpSchema as unknown as Record<string, unknown> },
  { name: "orders", module: ordersSchema as unknown as Record<string, unknown> },
  { name: "payments", module: paymentsSchema as unknown as Record<string, unknown> },
  { name: "sales-engine", module: salesEngineSchema as unknown as Record<string, unknown> },
  { name: "store-import", module: storeImportSchema as unknown as Record<string, unknown> },
  { name: "surveys", module: surveysSchema as unknown as Record<string, unknown> },
  { name: "system", module: systemSchema as unknown as Record<string, unknown> },
  { name: "tenant-billing", module: tenantBillingSchema as unknown as Record<string, unknown> },
  { name: "tracking-test-results", module: trackingTestResultsSchema as unknown as Record<string, unknown> },
];

async function indexExists(name: string): Promise<boolean> {
  const result: unknown = await db.execute(sql`
    SELECT 1 FROM pg_indexes WHERE indexname = ${name}
  `);
  if (Array.isArray(result)) return result.length > 0;
  if (typeof result === "object" && result !== null && "rows" in result) {
    const rows = (result as { rows: unknown }).rows;
    if (Array.isArray(rows)) return rows.length > 0;
  }
  return false;
}

describe("schema-drift: alle uniqueIndex i shared/schema/* finnes i DB", { skip: SKIP }, () => {
  // Sanity: vi forventer at minst én av modulene faktisk har
  // uniqueIndex-er. Hvis ingen finner noen, har enten collectoren regrert
  // eller en hel haug med moduler er fjernet.
  const allSpecs = SCHEMA_MODULES.flatMap(({ name, module }) =>
    collectUniqueIndexesFromModule(module).map((spec) => ({ ...spec, moduleName: name })),
  );

  it("finner minst én uniqueIndex på tvers av alle schema-moduler (sanity)", () => {
    assert.ok(
      allSpecs.length > 0,
      "collectUniqueIndexesFromModule fant ingen uniqueIndex-er i NOEN av shared/schema/-modulene — sjekk at modulene faktisk eksporterer pgTable-er.",
    );
  });

  it("dekker alle .ts-moduler under shared/schema/ (ingen er glemt)", () => {
    // Nye schema-moduler skal tvinges adoptert eksplisitt — ellers risikerer
    // vi at en uniqueIndex i en helt ny modul faller utenfor meta-testen.
    const schemaDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../shared/schema",
    );
    const onDisk = readdirSync(schemaDir)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "index.ts")
      .map((f) => f.replace(/\.ts$/, ""))
      .sort();
    const adopted = SCHEMA_MODULES.map((m) => m.name).sort();
    const missing = onDisk.filter((n) => !adopted.includes(n));
    assert.deepEqual(
      missing,
      [],
      `Schema-moduler under shared/schema/ er ikke adoptert i SCHEMA_MODULES: ${missing.join(", ")}. ` +
        `Legg til en eksplisitt import + entry slik at ny uniqueIndex-deklarasjoner i den modulen blir verifisert.`,
    );
  });

  for (const { name: moduleName, module } of SCHEMA_MODULES) {
    const specs = collectUniqueIndexesFromModule(module);
    if (specs.length === 0) continue;

    describe(`shared/schema/${moduleName}`, () => {
      for (const spec of specs) {
        it(`uniqueIndex ${spec.indexName} (på ${spec.tableName}) finnes i pg_indexes`, async () => {
          const exists = await indexExists(spec.indexName);
          assert.equal(
            exists,
            true,
            `uniqueIndex "${spec.indexName}" deklarert på "${spec.tableName}" i shared/schema/${moduleName} ` +
              `finnes ikke i pg_indexes. Dette betyr at drizzle-kit push stille hoppet over indeksen — ` +
              `legg til en migrasjon eller utvid en self-heal (jf. ensureCriticalConnectorIndexes i ` +
              `server/services/connectors/schema-self-heal.ts).`,
          );
        });
      }
    });
  }
});
