// Task #1866 — Migration-test: et abonnement på en gammel plan-versjon
// må beholde gammel pris etter et plan-prisbump (grandfathering), mens
// migrate-flagget flytter alle aktive abo over til den nye versjonen.
//
// Bruker ekte test-DB; gates av scripts/run-tests.sh (DATABASE_URL-navn
// må inneholde "test"/"_test"/"ci"/"vitest"). Kjøres med node:test +
// tsx — samme runner som webhook-handlers.integration.test.ts.

import { test as nodeTest, before as nodeBefore } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { subscriptions, subscriptionPlanPhases } from "@shared/schema";
import { ensureSubscriptionPlanVersionSchema } from "../seed-subscription-plan-versions";
import * as subStorage from "./subscriptions";

const HAS_DB = !!process.env.DATABASE_URL;
const skip = !HAS_DB ? { skip: "DATABASE_URL ikke satt" } : undefined;

nodeBefore(async () => {
  if (!HAS_DB) return;
  await ensureSubscriptionPlanVersionSchema();
});

nodeTest(
  "Task #1866 — gammelt abonnement beholder gammel pris etter prisbump",
  skip,
  async () => {
    const slug = `t1866-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const plan = await subStorage.createSubscriptionPlan({
      name: "Test 1866",
      slug,
      productName: "Test Product",
      basePriceOre: 19900,
      cycleFrequencyUnit: "month",
      cycleFrequencyValue: 1,
      quantityPerDelivery: 1,
    } as any);

    try {
      await subStorage.replacePlanPhases(plan.id, [
        { sequence: 1, kind: "steady_state", cycles: null, priceMode: "fixed", value: 19900, label: "Standard" },
      ] as any);

      // Frys v1 (gammel pris).
      const v1 = await subStorage.createSubscriptionPlanVersionSnapshot(plan.id, { notes: "v1" });
      assert.equal(v1.basePriceOre, 19900);
      assert.equal(v1.phases.length, 1);
      assert.equal(v1.versionNumber, 1);

      // Opprett to abonnement: ett grandfathered (peker på v1), ett som
      // følger live-planen (plan_version_id = null).
      const phone1 = `+471234${(Date.now() % 100000).toString().padStart(5, "0")}`;
      const phone2 = `+471235${(Date.now() % 100000).toString().padStart(5, "0")}`;
      const [grandfathered] = await db.insert(subscriptions).values({
        phone: phone1,
        engine: "internal",
        status: "active",
        planId: plan.id,
        planVersionId: v1.id,
        cycleFrequencyUnit: "month",
        cycleFrequencyValue: 1,
        cycleNumber: 1,
        nextBillingAt: new Date(),
      } as any).returning();
      const [newSub] = await db.insert(subscriptions).values({
        phone: phone2,
        engine: "internal",
        status: "active",
        planId: plan.id,
        planVersionId: null,
        cycleFrequencyUnit: "month",
        cycleFrequencyValue: 1,
        cycleNumber: 1,
        nextBillingAt: new Date(),
      } as any).returning();

      try {
        // Bump live-planen til ny pris OG ny fase-pris.
        await subStorage.updateSubscriptionPlan(plan.id, { basePriceOre: 24900 } as any);
        await subStorage.replacePlanPhases(plan.id, [
          { sequence: 1, kind: "steady_state", cycles: null, priceMode: "fixed", value: 24900, label: "Standard" },
        ] as any);

        // Snapshot for v1 har fortsatt gammel pris.
        const frozen = await subStorage.getSubscriptionPlanVersion(v1.id);
        assert.ok(frozen, "v1 snapshot skal eksistere");
        assert.equal(frozen!.basePriceOre, 19900);
        assert.equal(frozen!.phases[0]?.value, 19900);

        // Live-planen er på ny pris.
        const livePlan = await subStorage.getSubscriptionPlan(plan.id);
        assert.equal(livePlan?.basePriceOre, 24900);
        const livePhases = await subStorage.listPlanPhases(plan.id);
        assert.equal(livePhases[0]?.value, 24900);

        // Grandfathered abonnement peker fortsatt på v1.
        const ggCheck = await subStorage.getSubscription(grandfathered.id);
        assert.equal(ggCheck?.planVersionId, v1.id);

        // Frys v2 og migrer alle aktive abo dit.
        const v2 = await subStorage.createSubscriptionPlanVersionSnapshot(plan.id, { notes: "v2" });
        assert.equal(v2.basePriceOre, 24900);
        assert.equal(v2.versionNumber, 2);

        const migrated = await subStorage.migrateActiveSubscriptionsToVersion(plan.id, v2.id);
        assert.ok(migrated >= 2, `forventet >= 2 migrerte, fikk ${migrated}`);

        const ggAfter = await subStorage.getSubscription(grandfathered.id);
        const newAfter = await subStorage.getSubscription(newSub.id);
        assert.equal(ggAfter?.planVersionId, v2.id);
        assert.equal(newAfter?.planVersionId, v2.id);
      } finally {
        await db.delete(subscriptions).where(sql`id IN (${grandfathered.id}, ${newSub.id})`);
      }
    } finally {
      await db.delete(subscriptionPlanPhases).where(sql`plan_id = ${plan.id}`);
      await subStorage.deleteSubscriptionPlan(plan.id);
    }
  },
);
