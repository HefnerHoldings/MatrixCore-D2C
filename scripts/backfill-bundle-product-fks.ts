// Task #1974 — Backfill: koble bundle-rader til products via SKU.
//
// Idempotent. Trygt å kjøre flere ganger.
//
// 1) For hver `bundle_components`-rad uten `product_id`, slå opp
//    `product_inventory.sku → product_id` og sett FK-en. SKU-er som
//    ikke matcher noen lagret variant logges som orphan (må håndteres
//    manuelt, evt. via produkt-rydding i admin).
//
// 2) For hver `bundles`-rad uten `product_id`, hvis bundlens egen
//    `bundle_sku` finnes i `product_inventory`, kobler vi den. Bundles
//    med egen SKU uten match får ingen FK — det er greit, `product_id`
//    er nullable.
//
// Kjør: npx tsx scripts/backfill-bundle-product-fks.ts

import { db } from "../server/db";
import { sql } from "drizzle-orm";
import { ensureInventoryExtTables } from "../server/services/inventory-ext-ensure";

interface OrphanRow {
  bundleId: string;
  bundleSku: string;
  componentSku: string;
}

async function main(): Promise<void> {
  await ensureInventoryExtTables();

  // -------------------------------------------------------------------------
  // 1) Komponent-FK fra `bundle_components.component_sku`
  // -------------------------------------------------------------------------
  const compUpd = await db.execute<{ id: string }>(sql`
    UPDATE bundle_components bc
    SET product_id = pi.product_id
    FROM product_inventory pi
    WHERE bc.product_id IS NULL
      AND pi.sku = bc.component_sku
      AND pi.product_id IS NOT NULL
    RETURNING bc.id
  `);
  const componentsLinked = compUpd.rows.length;

  // Orphans: komponenter uten match (heller ingen product_inventory-rad
  // eller product_inventory-rad uten product_id).
  const orphans = await db.execute<OrphanRow>(sql`
    SELECT bc.bundle_id AS "bundleId",
           b.bundle_sku AS "bundleSku",
           bc.component_sku AS "componentSku"
    FROM bundle_components bc
    JOIN bundles b ON b.id = bc.bundle_id
    WHERE bc.product_id IS NULL
    ORDER BY b.bundle_sku, bc.component_sku
  `);

  // -------------------------------------------------------------------------
  // 2) Bundle-FK: hvis bundle_sku finnes i product_inventory.sku
  // -------------------------------------------------------------------------
  const bundleUpd = await db.execute<{ id: string }>(sql`
    UPDATE bundles b
    SET product_id = pi.product_id
    FROM product_inventory pi
    WHERE b.product_id IS NULL
      AND pi.sku = b.bundle_sku
      AND pi.product_id IS NOT NULL
    RETURNING b.id
  `);
  const bundlesLinked = bundleUpd.rows.length;

  // eslint-disable-next-line no-console
  console.log(JSON.stringify({
    componentsLinked,
    bundlesLinked,
    orphanComponents: orphans.rows.length,
    orphans: orphans.rows.slice(0, 50), // første 50 for synlighet
  }, null, 2));

  if (orphans.rows.length > 50) {
    // eslint-disable-next-line no-console
    console.warn(`(${orphans.rows.length - 50} flere orphans skjult)`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error("backfill-bundle-product-fks failed", err);
    process.exit(1);
  });
