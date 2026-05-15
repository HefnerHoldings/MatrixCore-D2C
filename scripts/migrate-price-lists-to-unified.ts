// Task #2375 — Migrer eksisterende prislister fra `price_lists` (Sales
// Engine) og `b2b_price_lists` (B2B) inn i den nye `unified_price_lists`-
// modellen. Idempotent: rader gjenkjennes på (legacySource, legacySourceId)
// og oppdateres on-conflict. Kjør med `--dry-run` for å bare logge hva som
// ville blitt skrevet.
//
// Bruk:
//   npx tsx scripts/migrate-price-lists-to-unified.ts          # apply
//   npx tsx scripts/migrate-price-lists-to-unified.ts --dry-run
//   npx tsx scripts/migrate-price-lists-to-unified.ts --verify
//
// `--verify` (etter apply) sammenligner radtall pr. liste mellom legacy
// og unified, og skriver ut diff-er som krever manuell sjekk.

import { db } from "../server/db";
import { sql, and, eq } from "drizzle-orm";
import {
  priceLists, priceListItems, priceListAssignments,
  b2bPriceLists, b2bPriceListItems, customerPriceListAssignments,
  unifiedPriceLists, unifiedPriceListItems, unifiedPriceListAssignments,
} from "@shared/schema";

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const VERIFY_ONLY = args.includes("--verify");

interface Stats {
  salesListsScanned: number;
  salesListsCreated: number;
  salesListsUpdated: number;
  salesItemsCreated: number;
  salesAssignmentsCreated: number;
  b2bListsScanned: number;
  b2bListsCreated: number;
  b2bListsUpdated: number;
  b2bItemsCreated: number;
  b2bAssignmentsCreated: number;
}

function emptyStats(): Stats {
  return {
    salesListsScanned: 0, salesListsCreated: 0, salesListsUpdated: 0,
    salesItemsCreated: 0, salesAssignmentsCreated: 0,
    b2bListsScanned: 0, b2bListsCreated: 0, b2bListsUpdated: 0,
    b2bItemsCreated: 0, b2bAssignmentsCreated: 0,
  };
}

async function findUnifiedByLegacy(source: string, sourceId: string) {
  const [row] = await db.select().from(unifiedPriceLists)
    .where(and(eq(unifiedPriceLists.legacySource, source), eq(unifiedPriceLists.legacySourceId, sourceId)))
    .limit(1);
  return row ?? null;
}

async function migrateSalesEngine(stats: Stats) {
  const lists = await db.select().from(priceLists);
  stats.salesListsScanned = lists.length;
  for (const l of lists) {
    const channel = l.customerType === "b2b" ? "b2b"
      : l.customerType === "wholesale" ? "wholesale_cross_org"
      : "b2c";
    const existing = await findUnifiedByLegacy("sales_engine", l.id);
    let unifiedId: string;
    if (existing) {
      stats.salesListsUpdated++;
      unifiedId = existing.id;
      if (!DRY_RUN) {
        await db.update(unifiedPriceLists).set({
          name: l.name,
          description: l.description,
          currency: l.currency,
          channel,
          defaultDiscountPct: l.defaultDiscountPct ?? 0,
          active: l.isActive,
          updatedAt: new Date(),
        }).where(eq(unifiedPriceLists.id, unifiedId));
      }
    } else {
      stats.salesListsCreated++;
      if (DRY_RUN) {
        unifiedId = "(dry-run)";
      } else {
        const [created] = await db.insert(unifiedPriceLists).values({
          name: l.name,
          description: l.description,
          currency: l.currency,
          channel,
          priority: 100,
          defaultDiscountPct: l.defaultDiscountPct ?? 0,
          active: l.isActive,
          legacySource: "sales_engine",
          legacySourceId: l.id,
        }).returning();
        unifiedId = created.id;
      }
    }

    if (DRY_RUN) continue;

    // Items: dedup på (productSlug | sku | name) PLUSS minQty for å bevare
    // volum-trapper (flere rader for samme produkt med ulik minQty utgjør
    // trappen — å kollapse på produkt-nøkkel alene ville mistet trappen).
    const items = await db.select().from(priceListItems).where(eq(priceListItems.priceListId, l.id));
    const existingItems = await db.select().from(unifiedPriceListItems).where(eq(unifiedPriceListItems.priceListId, unifiedId));
    const seen = new Set<string>();
    const itemKey = (sku: string | null | undefined, slug: string | null | undefined, name: string | null | undefined, minQty: number) => {
      const base = sku ? `sku:${sku}` : slug ? `slug:${slug}` : `name:${name ?? ""}`;
      return `${base}|min:${minQty}`;
    };
    for (const ei of existingItems) {
      seen.add(itemKey(ei.sku, ei.productSlug, ei.productName, ei.minQuantity));
    }
    for (const it of items) {
      const key = itemKey(it.sku, it.productSlug, it.productName, it.minQty);
      if (seen.has(key)) continue;
      seen.add(key);
      await db.insert(unifiedPriceListItems).values({
        priceListId: unifiedId,
        productSlug: it.productSlug,
        sku: it.sku,
        productName: it.productName,
        priceOre: it.unitPriceExVat,
        minQuantity: it.minQty,
        fulfillmentMethod: "all",
      });
      stats.salesItemsCreated++;
    }

    // Assignments: dedup på (customerId | orgNumber).
    const assigns = await db.select().from(priceListAssignments).where(eq(priceListAssignments.priceListId, l.id));
    const existingAssigns = await db.select().from(unifiedPriceListAssignments).where(eq(unifiedPriceListAssignments.priceListId, unifiedId));
    const seenA = new Set<string>();
    for (const ea of existingAssigns) {
      if (ea.customerId) seenA.add(`cust:${ea.customerId}`);
      if (ea.orgNumber) seenA.add(`org:${ea.orgNumber}`);
    }
    for (const a of assigns) {
      const key = a.customerId ? `cust:${a.customerId}` : a.orgNumber ? `org:${a.orgNumber}` : null;
      if (!key || seenA.has(key)) continue;
      seenA.add(key);
      await db.insert(unifiedPriceListAssignments).values({
        priceListId: unifiedId,
        customerId: a.customerId,
        orgNumber: a.orgNumber,
        notes: a.notes,
      });
      stats.salesAssignmentsCreated++;
    }
  }
}

async function migrateB2b(stats: Stats) {
  const lists = await db.select().from(b2bPriceLists);
  stats.b2bListsScanned = lists.length;
  for (const l of lists) {
    const existing = await findUnifiedByLegacy("b2b", l.id);
    let unifiedId: string;
    if (existing) {
      stats.b2bListsUpdated++;
      unifiedId = existing.id;
      if (!DRY_RUN) {
        await db.update(unifiedPriceLists).set({
          tenantId: l.tenantId,
          name: l.name,
          description: l.description,
          currency: l.currency,
          channel: "b2b",
          priority: l.priority,
          effectiveFrom: l.validFrom,
          effectiveTo: l.validTo,
          active: l.isActive,
          updatedAt: new Date(),
        }).where(eq(unifiedPriceLists.id, unifiedId));
      }
    } else {
      stats.b2bListsCreated++;
      if (DRY_RUN) {
        unifiedId = "(dry-run)";
      } else {
        const [created] = await db.insert(unifiedPriceLists).values({
          tenantId: l.tenantId,
          name: l.name,
          description: l.description,
          currency: l.currency,
          channel: "b2b",
          priority: l.priority,
          defaultDiscountPct: 0,
          effectiveFrom: l.validFrom,
          effectiveTo: l.validTo,
          active: l.isActive,
          legacySource: "b2b",
          legacySourceId: l.id,
        }).returning();
        unifiedId = created.id;
      }
    }

    if (DRY_RUN) continue;

    const items = await db.select().from(b2bPriceListItems).where(eq(b2bPriceListItems.priceListId, l.id));
    const existingItems = await db.select().from(unifiedPriceListItems).where(eq(unifiedPriceListItems.priceListId, unifiedId));
    const seen = new Set<string>();
    for (const ei of existingItems) {
      seen.add(`pid:${ei.productId ?? ""}:var:${ei.variantId ?? ""}:min:${ei.minQuantity}`);
    }
    for (const it of items) {
      const key = `pid:${it.productId}:var:${it.variantId ?? ""}:min:${it.minQuantity}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await db.insert(unifiedPriceListItems).values({
        priceListId: unifiedId,
        productId: it.productId,
        variantId: it.variantId,
        priceOre: it.priceOre,
        minQuantity: it.minQuantity,
        fulfillmentMethod: "all",
      });
      stats.b2bItemsCreated++;
    }

    const assigns = await db.select().from(customerPriceListAssignments).where(eq(customerPriceListAssignments.priceListId, l.id));
    const existingAssigns = await db.select().from(unifiedPriceListAssignments).where(eq(unifiedPriceListAssignments.priceListId, unifiedId));
    const seenA = new Set<string>();
    for (const ea of existingAssigns) {
      seenA.add(`cust:${ea.customerId ?? ""}:acct:${ea.businessAccountId ?? ""}:seg:${ea.segmentKey ?? ""}`);
    }
    for (const a of assigns) {
      const key = `cust:${a.customerId ?? ""}:acct:${a.businessAccountId ?? ""}:seg:${a.segmentKey ?? ""}`;
      if (seenA.has(key)) continue;
      seenA.add(key);
      await db.insert(unifiedPriceListAssignments).values({
        priceListId: unifiedId,
        customerId: a.customerId,
        businessAccountId: a.businessAccountId,
        segmentKey: a.segmentKey,
        priority: a.priority,
      });
      stats.b2bAssignmentsCreated++;
    }
  }
}

async function verify(): Promise<{ ok: boolean; diffs: string[] }> {
  const r1 = await db.execute(sql`
    SELECT pl.id, pl.name,
      (SELECT COUNT(*)::int FROM price_list_items WHERE price_list_id = pl.id) AS legacy_items,
      (SELECT COUNT(*)::int FROM unified_price_list_items u
        JOIN unified_price_lists ul ON ul.id = u.price_list_id
        WHERE ul.legacy_source = 'sales_engine' AND ul.legacy_source_id = pl.id) AS unified_items
    FROM price_lists pl
  `);
  const r2 = await db.execute(sql`
    SELECT pl.id, pl.name,
      (SELECT COUNT(*)::int FROM b2b_price_list_items WHERE price_list_id = pl.id) AS legacy_items,
      (SELECT COUNT(*)::int FROM unified_price_list_items u
        JOIN unified_price_lists ul ON ul.id = u.price_list_id
        WHERE ul.legacy_source = 'b2b' AND ul.legacy_source_id = pl.id) AS unified_items
    FROM b2b_price_lists pl
  `);
  type Row = { id: string; name: string; legacy_items: number | string; unified_items: number | string };
  const rows1: Row[] = (r1 as { rows?: Row[] }).rows ?? (r1 as unknown as Row[]);
  const rows2: Row[] = (r2 as { rows?: Row[] }).rows ?? (r2 as unknown as Row[]);
  const diffs: string[] = [];
  console.log("Sales-Engine prislister:");
  for (const r of rows1) {
    const ok = Number(r.legacy_items) === Number(r.unified_items);
    const line = `${ok ? "OK" : "DIFF"} ${r.name} (legacy=${r.legacy_items}, unified=${r.unified_items})`;
    console.log(`  ${line}`);
    if (!ok) diffs.push(`sales_engine:${r.id} ${line}`);
  }
  console.log("B2B prislister:");
  for (const r of rows2) {
    const ok = Number(r.legacy_items) === Number(r.unified_items);
    const line = `${ok ? "OK" : "DIFF"} ${r.name} (legacy=${r.legacy_items}, unified=${r.unified_items})`;
    console.log(`  ${line}`);
    if (!ok) diffs.push(`b2b:${r.id} ${line}`);
  }
  return { ok: diffs.length === 0, diffs };
}

async function main() {
  if (VERIFY_ONLY) {
    const v = await verify();
    if (!v.ok) {
      console.error(`\nFEILSLÅTT: ${v.diffs.length} liste(r) har avvik mellom legacy og unified.`);
      process.exit(2);
    }
    process.exit(0);
  }
  console.log(`[migrate-price-lists] ${DRY_RUN ? "DRY-RUN" : "APPLY"} starter...`);
  const stats = emptyStats();
  await migrateSalesEngine(stats);
  await migrateB2b(stats);
  console.log("Statistikk:", stats);
  if (!DRY_RUN) {
    console.log("\nVerifiserer rad-tall...");
    const v = await verify();
    if (!v.ok) {
      console.error(`\nFEILSLÅTT: migrasjon kjørte men verifisering avdekket ${v.diffs.length} avvik. Manuell sjekk kreves.`);
      process.exit(2);
    }
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("Migrasjon feilet:", err);
  process.exit(1);
});
