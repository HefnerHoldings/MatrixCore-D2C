// Task #1969 — Backfill for multi-warehouse / 3PL / supplier-fundament.
//
// Idempotent. Trygt å kjøre flere ganger.
//
// 1) Migrerer `system_settings.threepl_partners` (legacy JSON-blob) til
//    `threepl_partners`-tabellen. Hver partner kobles til en default-
//    warehouse (eksisterende `is_default=true`-lager hvis det finnes,
//    ellers første aktive). Eksisterende rader (samme `code`) oppdateres
//    ikke for å bevare manuelle endringer.
//
// 2) Bygger en default-supplier per unik (supplierName, supplierEmail)
//    på eksisterende `purchase_orders` og setter `supplier_id` på PO-ene.
//
// Kjør: npx tsx scripts/backfill-inventory-fundament.ts

import { db } from "../server/db";
import { sql } from "drizzle-orm";
import { ensureInventoryExtTables } from "../server/services/inventory-ext-ensure";

async function main(): Promise<void> {
  await ensureInventoryExtTables();

  // -------------------------------------------------------------------------
  // 1) Migrer threepl_partners fra system_settings → ny tabell
  // -------------------------------------------------------------------------
  const settingRows = await db.execute<{ value: unknown }>(sql`
    SELECT value FROM system_settings WHERE key = 'threepl_partners' LIMIT 1
  `);
  const settingValue = settingRows.rows[0]?.value as
    | { partners?: Array<Record<string, unknown>> }
    | Array<Record<string, unknown>>
    | null
    | undefined;
  const legacyPartners: Array<Record<string, unknown>> = Array.isArray(settingValue)
    ? settingValue
    : settingValue?.partners ?? [];

  // Velg default warehouse (kan være null hvis ingen warehouses finnes ennå).
  const whRows = await db.execute<{ id: string }>(sql`
    SELECT id FROM warehouses
    WHERE is_active = TRUE
    ORDER BY is_default DESC, created_at ASC
    LIMIT 1
  `);
  const defaultWarehouseId = whRows.rows[0]?.id ?? null;

  let partnersInserted = 0;
  for (const p of legacyPartners) {
    const code = String(p.id ?? p.code ?? "").trim();
    const name = String(p.name ?? code).trim();
    if (!code || !name) continue;
    const apiKeyHash = (p.apiKeyHash as string | undefined) ?? null;
    const hmacSecret = (p.hmacSecret as string | undefined) ?? null;
    const allowedFronts = Array.isArray(p.allowedFronts) ? (p.allowedFronts as string[]) : null;
    const rateLimit = typeof p.rateLimitPerMin === "number" ? p.rateLimitPerMin : 120;
    const contactEmail = (p.contactEmail as string | undefined) ?? null;

    const inserted = await db.execute<{ id: string }>(sql`
      INSERT INTO threepl_partners (code, name, api_key_hash, hmac_secret, allowed_fronts, rate_limit_per_min, contact_email, default_warehouse_id, is_active)
      VALUES (${code}, ${name}, ${apiKeyHash}, ${hmacSecret}, ${allowedFronts as unknown as string[]}, ${rateLimit}, ${contactEmail}, ${defaultWarehouseId}, TRUE)
      ON CONFLICT (code) DO NOTHING
      RETURNING id
    `);
    if (inserted.rows[0]) partnersInserted++;
  }

  // -------------------------------------------------------------------------
  // 2) Default-supplier pr. unik supplierName på PO-ene
  // -------------------------------------------------------------------------
  const distinct = await db.execute<{
    supplierName: string;
    supplierEmail: string | null;
  }>(sql`
    SELECT DISTINCT supplier_name AS "supplierName",
                    MAX(supplier_email) AS "supplierEmail"
    FROM purchase_orders
    WHERE supplier_id IS NULL
      AND supplier_name IS NOT NULL
      AND supplier_name <> ''
    GROUP BY supplier_name
  `);

  let suppliersInserted = 0;
  let poUpdated = 0;
  for (const row of distinct.rows) {
    const name = row.supplierName.trim();
    if (!name) continue;
    const email = row.supplierEmail?.trim() || null;

    // ON CONFLICT DO NOTHING returnerer ingen rad ved konflikt — slå
    // opp eksisterende supplier separat så telleren forblir nøyaktig.
    const ins = await db.execute<{ id: string }>(sql`
      INSERT INTO suppliers (name, contact_email, currency, is_active)
      VALUES (${name}, ${email}, 'NOK', TRUE)
      ON CONFLICT (name) DO NOTHING
      RETURNING id
    `);
    let supplierId = ins.rows[0]?.id;
    if (supplierId) {
      suppliersInserted++;
    } else {
      const existing = await db.execute<{ id: string }>(sql`
        SELECT id FROM suppliers WHERE name = ${name} LIMIT 1
      `);
      supplierId = existing.rows[0]?.id;
    }
    if (!supplierId) continue;

    const upd = await db.execute<{ id: string }>(sql`
      UPDATE purchase_orders
      SET supplier_id = ${supplierId}
      WHERE supplier_id IS NULL
        AND supplier_name = ${name}
      RETURNING id
    `);
    poUpdated += upd.rows.length;
  }

  // eslint-disable-next-line no-console
  console.log(JSON.stringify({
    ok: true,
    legacyPartnersFound: legacyPartners.length,
    partnersInserted,
    defaultWarehouseId,
    distinctSupplierNames: distinct.rows.length,
    suppliersInserted,
    poUpdated,
  }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error("backfill failed:", err);
    process.exit(1);
  });
