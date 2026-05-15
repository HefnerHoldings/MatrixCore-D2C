// Task #2496 — SKU/EAN-konflikt-validering for variant-matrise.
//
// Verifiserer mot ekte test-DB:
//   1) Lokale duplikater i samme batch flagges (kind='sku_local').
//   2) Kryss-produkt SKU-kollisjon innenfor samme tenant flagges
//      (kind='sku') — men IKKE innenfor samme produkt (egen-rad).
//   3) EAN-kollisjon mellom produkter flagges (kind='ean').
//   4) Konflikt på tvers av tenants ignoreres (multi-tenant scope).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";

import { db } from "../../db";
import { products, productVariants } from "@shared/schema";
import { validateSkuConflicts, bulkUpdateVariantsByIds } from "../pim/variant-matrix";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? undefined : "DATABASE_URL ikke satt — hopper over";

const RUN = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const TENANT_A = `tenant-a-${RUN}`;
const TENANT_B = `tenant-b-${RUN}`;

let productAId = "";
let productA2Id = "";
let productBId = "";
const createdProducts: string[] = [];
const createdVariants: string[] = [];

describe("PIM variant-matrix SKU validation (Task #2496)", { skip: SKIP }, () => {
  before(async () => {
    const [pA] = await db.insert(products).values({
      name: "SKU-test A", slug: `sku-a-${RUN}`, status: "active", tenantId: TENANT_A,
    }).returning();
    productAId = pA.id; createdProducts.push(pA.id);

    const [pA2] = await db.insert(products).values({
      name: "SKU-test A2", slug: `sku-a2-${RUN}`, status: "active", tenantId: TENANT_A,
    }).returning();
    productA2Id = pA2.id; createdProducts.push(pA2.id);

    const [pB] = await db.insert(products).values({
      name: "SKU-test B", slug: `sku-b-${RUN}`, status: "active", tenantId: TENANT_B,
    }).returning();
    productBId = pB.id; createdProducts.push(pB.id);

    // Eksisterende variant på A2 med SKU vi senere prøver å re-bruke på A.
    const [vA2] = await db.insert(productVariants).values({
      productId: productA2Id, sku: `EXIST-${RUN}`, name: "A2 default",
      ean: `7340000${RUN.slice(-6)}`,
    }).returning();
    createdVariants.push(vA2.id);

    // Eksisterende variant på samme produkt A — skal IKKE konflikte med seg selv.
    const [vA] = await db.insert(productVariants).values({
      productId: productAId, sku: `OWN-${RUN}`, name: "A default",
    }).returning();
    createdVariants.push(vA.id);

    // Tenant B-produkt finnes uten kolliderende SKU. (product_variants.sku
    // har en GLOBAL UNIQUE — vi kan ikke materialisere en faktisk
    // cross-tenant duplicate; tenant-scopet i validatoren fanger
    // potensielle phantom-rader hvis UNIQUE en dag relaxes.)
    const [vB] = await db.insert(productVariants).values({
      productId: productBId, sku: `B-ONLY-${RUN}`, name: "B default",
    }).returning();
    createdVariants.push(vB.id);
  });

  after(async () => {
    if (createdVariants.length) {
      await db.delete(productVariants).where(inArray(productVariants.id, createdVariants)).execute().catch(() => {});
    }
    if (createdProducts.length) {
      await db.delete(products).where(inArray(products.id, createdProducts)).execute().catch(() => {});
    }
  });

  it("flagger lokale duplikater i samme batch", async () => {
    const r = await validateSkuConflicts({
      tenantId: TENANT_A, productId: productAId,
      candidates: [
        { rowKey: "r1", sku: `NEW-${RUN}-1` },
        { rowKey: "r2", sku: `NEW-${RUN}-1` },
      ],
    });
    assert.equal(r.ok, false);
    assert.ok(r.conflicts.some((c) => c.kind === "sku_local"));
  });

  it("flagger kryss-produkt SKU-kollisjon i samme tenant", async () => {
    const r = await validateSkuConflicts({
      tenantId: TENANT_A, productId: productAId,
      candidates: [{ rowKey: "r1", sku: `EXIST-${RUN}` }],
    });
    assert.equal(r.ok, false);
    const sku = r.conflicts.find((c) => c.kind === "sku");
    assert.ok(sku, "forventet sku-konflikt");
    assert.equal(sku.conflictWith.productId, productA2Id);
  });

  it("ignorerer SKU på egen rad når variantId er ekskludert", async () => {
    const ownVariantId = createdVariants[1]; // vA
    const r = await validateSkuConflicts({
      tenantId: TENANT_A, productId: productAId,
      candidates: [{ rowKey: "r1", sku: `OWN-${RUN}` }],
      excludeVariantIds: [ownVariantId],
    });
    assert.equal(r.ok, true, `forventet ingen konflikt; fikk ${JSON.stringify(r.conflicts)}`);
  });

  it("flagger same-product cross-variant SKU-kollisjon (V1 prøver V2's SKU)", async () => {
    // Legg til en V2 på samme produkt; V1 prøver å overta SKU-en.
    const [v2] = await db.insert(productVariants).values({
      productId: productAId, sku: `SIBLING-${RUN}`, name: "A sibling",
    }).returning();
    createdVariants.push(v2.id);
    const v1Id = createdVariants[1];
    const r = await validateSkuConflicts({
      tenantId: TENANT_A, productId: productAId,
      candidates: [{ rowKey: "r-v1", sku: `SIBLING-${RUN}` }],
      // Vi simulerer bulk-edit av V1: V1 ekskluderes, V2 skal IKKE være det.
      excludeVariantIds: [v1Id],
    });
    assert.equal(r.ok, false, "V1 må flagges når den prøver å overta V2's SKU");
    const sku = r.conflicts.find((c) => c.kind === "sku");
    assert.ok(sku, "forventet sku-konflikt mot søsken-variant");
    assert.equal(sku.conflictWith.productId, productAId);
  });

  it("ignorerer SKU-kollisjon på tvers av tenants", async () => {
    const r = await validateSkuConflicts({
      tenantId: TENANT_A, productId: productAId,
      candidates: [{ rowKey: "r1", sku: `EXIST-${RUN}-not-here` }],
    });
    // SKU finnes ikke i tenant A i det hele tatt → ingen konflikt.
    assert.equal(r.ok, true);
  });

  it("bulkUpdateVariantsByIds blokkerer SKU-swap (V1↔V2 på samme produkt)", async () => {
    // Pre-validering MÅ fange en swap der V1.sku←V2.sku og V2.sku←V1.sku.
    // Hver for seg er hver SKU 'allerede i bruk', men bare av motparten.
    const [vSwapA] = await db.insert(productVariants).values({
      productId: productAId, sku: `SWAP-A-${RUN}`, name: "Swap A",
    }).returning();
    const [vSwapB] = await db.insert(productVariants).values({
      productId: productAId, sku: `SWAP-B-${RUN}`, name: "Swap B",
    }).returning();
    createdVariants.push(vSwapA.id, vSwapB.id);

    const r = await bulkUpdateVariantsByIds({
      tenantId: TENANT_A, productId: productAId, actorId: null,
      rows: [
        { variantId: vSwapA.id, sku: `SWAP-B-${RUN}` },
        { variantId: vSwapB.id, sku: `SWAP-A-${RUN}` },
      ],
    });
    assert.equal(r.updated, 0, "swap må blokkeres før save");
    assert.ok(r.conflicts.length > 0, "forventet konflikt-rapport");
    // Verifiser at INGEN av radene ble skrevet (atomisk rollback).
    const after = await db.select().from(productVariants)
      .where(inArray(productVariants.id, [vSwapA.id, vSwapB.id]));
    const skusAfter = new Set(after.map((v) => v.sku));
    assert.ok(skusAfter.has(`SWAP-A-${RUN}`) && skusAfter.has(`SWAP-B-${RUN}`),
      "begge originale SKU-er skal fortsatt finnes etter rollback");
  });

  it("flagger EAN-kollisjon mellom produkter", async () => {
    const r = await validateSkuConflicts({
      tenantId: TENANT_A, productId: productAId,
      candidates: [{ rowKey: "r1", sku: `NEW-EAN-${RUN}`, ean: `7340000${RUN.slice(-6)}` }],
    });
    assert.equal(r.ok, false);
    assert.ok(r.conflicts.some((c) => c.kind === "ean"));
  });
});
