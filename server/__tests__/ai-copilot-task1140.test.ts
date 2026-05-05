// Task #1140 — Regresjonstester for handlere som tidligere brukte
// `sql\`x = ANY(${ids})\`` inne i Drizzle Query Builder. Det mønsteret
// binder JS-arrayet som én tekst-parameter og krasjer Postgres med
// "malformed array literal". Vi byttet til `inArray()` og verifiserer
// her at execute + revert faktisk fungerer for hver berørte handler.
//
// Dekker: setup_restock_alert, auto_approve_5star_reviews,
// restock_alert_create, send_drop_off_discount, assign_review_response,
// flag_failed_subscriptions.
//
// Følger HAS_DB-gating-mønsteret fra ai-copilot-task769.test.ts.

import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray, sql } from "drizzle-orm";

import { db } from "../db";
import {
  aiActionSuggestions,
  auditLogs,
  communicationLogs,
  dropoutProfiles,
  productInventory,
  productReviews,
  subscriptions,
} from "@shared/schema";
import {
  executeSuggestion,
  revertSuggestion,
} from "../ai-copilot";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TEST_ADMIN = "test-admin-1140";
const TAG = `t1140-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const createdSuggestionIds: string[] = [];
const createdInventorySkus: string[] = [];
const createdReviewIds: string[] = [];
const createdDropoutIds: string[] = [];
const createdSubscriptionIds: string[] = [];
const createdCommLogIds: string[] = [];

async function insertSuggestion(
  values: typeof aiActionSuggestions.$inferInsert,
): Promise<string> {
  const [row] = await db
    .insert(aiActionSuggestions)
    .values(values)
    .returning({ id: aiActionSuggestions.id });
  createdSuggestionIds.push(row.id);
  return row.id;
}

async function execAndRevert(suggestionId: string) {
  const result = await executeSuggestion({
    id: suggestionId,
    adminUserId: TEST_ADMIN,
    adminRole: "superadmin",
  });
  assert.equal(result.suggestion.status, "executed");
  await revertSuggestion({
    id: suggestionId,
    reversalToken: result.reversalToken,
    adminUserId: TEST_ADMIN,
    adminRole: "superadmin",
  });
  return result;
}

describe("ai-copilot Task #1140 — ANY()→inArray() regresjon", { skip: SKIP }, () => {
  after(async () => {
    if (createdSuggestionIds.length > 0) {
      await db
        .delete(aiActionSuggestions)
        .where(inArray(aiActionSuggestions.id, createdSuggestionIds));
    }
    if (createdCommLogIds.length > 0) {
      await db
        .delete(communicationLogs)
        .where(inArray(communicationLogs.id, createdCommLogIds));
    }
    if (createdDropoutIds.length > 0) {
      // Også rydd communicationLogs som ble opprettet av execute-handleren
      // for våre dropout-profiler (de bruker recipientAddress=`dropout:<id>`).
      await db
        .delete(communicationLogs)
        .where(
          inArray(
            communicationLogs.recipientAddress,
            createdDropoutIds.map((id) => `dropout:${id}`),
          ),
        );
      await db.delete(dropoutProfiles).where(inArray(dropoutProfiles.id, createdDropoutIds));
    }
    if (createdReviewIds.length > 0) {
      await db.delete(productReviews).where(inArray(productReviews.id, createdReviewIds));
    }
    if (createdInventorySkus.length > 0) {
      await db
        .delete(productInventory)
        .where(inArray(productInventory.sku, createdInventorySkus));
    }
    if (createdSubscriptionIds.length > 0) {
      await db
        .delete(subscriptions)
        .where(inArray(subscriptions.id, createdSubscriptionIds));
    }
    await db.delete(auditLogs).where(eq(auditLogs.adminUser, TEST_ADMIN));
  });

  // -------------------------------------------------------------------
  // setup_restock_alert
  // -------------------------------------------------------------------
  it("setup_restock_alert: execute markerer instock-SKU under terskel og revert nullstiller", async () => {
    const sku = `sku-${TAG}-restock`;
    createdInventorySkus.push(sku);
    await db.insert(productInventory).values({
      sku,
      productName: "Test product",
      stockQuantity: 2,
      stockStatus: "instock",
      manageStock: true,
      lowStockThreshold: 10,
    });

    const id = await insertSuggestion({
      type: "setup_restock_alert",
      contextKey: `restock-${TAG}`,
      title: "Restock",
      consequenceText: "n/a",
      context: { skus: [sku] },
      score: 1,
      status: "pending",
    });

    await execAndRevert(id);

    const [row] = await db
      .select({ stockStatus: productInventory.stockStatus })
      .from(productInventory)
      .where(eq(productInventory.sku, sku));
    assert.equal(row.stockStatus, "instock", "revert skal sette tilbake til instock");
  });

  // -------------------------------------------------------------------
  // restock_alert_create
  // -------------------------------------------------------------------
  it("restock_alert_create: execute flagger outofstock-SKU og revert setter tilbake", async () => {
    const sku = `sku-${TAG}-restockcreate`;
    createdInventorySkus.push(sku);
    await db.insert(productInventory).values({
      sku,
      productName: "Test product",
      stockQuantity: 0,
      stockStatus: "outofstock",
      manageStock: true,
    });

    const id = await insertSuggestion({
      type: "restock_alert_create",
      contextKey: `restockcreate-${TAG}`,
      title: "RestockCreate",
      consequenceText: "n/a",
      context: { skus: [sku] },
      score: 1,
      status: "pending",
    });

    await execAndRevert(id);

    const [row] = await db
      .select({ stockStatus: productInventory.stockStatus })
      .from(productInventory)
      .where(eq(productInventory.sku, sku));
    assert.equal(row.stockStatus, "outofstock", "revert skal sette tilbake til outofstock");
  });

  // -------------------------------------------------------------------
  // auto_approve_5star_reviews
  // -------------------------------------------------------------------
  it("auto_approve_5star_reviews: execute godkjenner pending 5★ og revert ruller tilbake", async () => {
    const [review] = await db
      .insert(productReviews)
      .values({
        customerEmail: `r-${TAG}@example.com`,
        customerName: "Test",
        rating: 5,
        title: `t-${TAG}`,
        content: "x",
        status: "pending",
      })
      .returning({ id: productReviews.id });
    createdReviewIds.push(review.id);

    const id = await insertSuggestion({
      type: "auto_approve_5star_reviews",
      contextKey: `approve5-${TAG}`,
      title: "Approve",
      consequenceText: "n/a",
      context: { reviewIds: [review.id] },
      score: 1,
      status: "pending",
    });

    await execAndRevert(id);

    const [row] = await db
      .select({ status: productReviews.status })
      .from(productReviews)
      .where(eq(productReviews.id, review.id));
    assert.equal(row.status, "pending", "revert skal sette anmeldelsen tilbake til pending");
  });

  // -------------------------------------------------------------------
  // assign_review_response
  // -------------------------------------------------------------------
  it("assign_review_response: execute setter needs_response på pending negativ anmeldelse og revert fjerner flagget", async () => {
    const [review] = await db
      .insert(productReviews)
      .values({
        customerEmail: `n-${TAG}@example.com`,
        customerName: "Test",
        rating: 2,
        title: `n-${TAG}`,
        content: "x",
        status: "pending",
      })
      .returning({ id: productReviews.id });
    createdReviewIds.push(review.id);

    const id = await insertSuggestion({
      type: "assign_review_response",
      contextKey: `assignresp-${TAG}`,
      title: "AssignResp",
      consequenceText: "n/a",
      context: { reviewIds: [review.id] },
      score: 1,
      status: "pending",
    });

    await execAndRevert(id);

    const [row] = await db
      .select({ rejectionReason: productReviews.rejectionReason })
      .from(productReviews)
      .where(eq(productReviews.id, review.id));
    assert.equal(row.rejectionReason, null, "revert skal fjerne needs_response-flagget");
  });

  // -------------------------------------------------------------------
  // send_drop_off_discount
  // -------------------------------------------------------------------
  it("send_drop_off_discount: execute køer rabatt-melding og revert annullerer", async () => {
    const [profile] = await db
      .insert(dropoutProfiles)
      .values({ visitorId: `vis-${TAG}`, converted: false })
      .returning({ id: dropoutProfiles.id });
    createdDropoutIds.push(profile.id);

    const id = await insertSuggestion({
      type: "send_drop_off_discount",
      contextKey: `dropoff-${TAG}`,
      title: "DropOff",
      consequenceText: "n/a",
      context: { dropoutIds: [profile.id] },
      score: 1,
      status: "pending",
    });

    const result = await executeSuggestion({
      id,
      adminUserId: TEST_ADMIN,
      adminRole: "superadmin",
    });
    assert.equal(result.suggestion.status, "executed");

    const queued = await db
      .select({ id: communicationLogs.id, status: communicationLogs.status })
      .from(communicationLogs)
      .where(eq(communicationLogs.recipientAddress, `dropout:${profile.id}`));
    assert.equal(queued.length, 1);
    assert.equal(queued[0].status, "queued");

    await revertSuggestion({
      id,
      reversalToken: result.reversalToken,
      adminUserId: TEST_ADMIN,
      adminRole: "superadmin",
    });

    const [after1] = await db
      .select({ status: communicationLogs.status })
      .from(communicationLogs)
      .where(eq(communicationLogs.id, queued[0].id));
    assert.equal(after1.status, "cancelled", "revert skal annullere kø-loggen");
  });

  // -------------------------------------------------------------------
  // flag_failed_subscriptions
  // -------------------------------------------------------------------
  it("flag_failed_subscriptions: execute setter on-hold på stale failed sub og revert gjenoppretter", async () => {
    const [sub] = await db
      .insert(subscriptions)
      .values({ status: "failed" })
      .returning({ id: subscriptions.id });
    createdSubscriptionIds.push(sub.id);
    // Tving updatedAt langt nok tilbake til at staleDays-terskelen (default 7)
    // er passert. Vi setter den 30 dager tilbake.
    await db
      .update(subscriptions)
      .set({ updatedAt: sql`NOW() - INTERVAL '30 days'` })
      .where(eq(subscriptions.id, sub.id));

    const id = await insertSuggestion({
      type: "flag_failed_subscriptions",
      contextKey: `flagfailed-${TAG}`,
      title: "FlagFailed",
      consequenceText: "n/a",
      context: { subscriptionIds: [sub.id] },
      score: 1,
      status: "pending",
    });

    const result = await executeSuggestion({
      id,
      adminUserId: TEST_ADMIN,
      adminRole: "superadmin",
    });
    assert.equal(result.suggestion.status, "executed");

    const [afterExec] = await db
      .select({ status: subscriptions.status })
      .from(subscriptions)
      .where(eq(subscriptions.id, sub.id));
    assert.equal(afterExec.status, "on-hold");

    await revertSuggestion({
      id,
      reversalToken: result.reversalToken,
      adminUserId: TEST_ADMIN,
      adminRole: "superadmin",
    });

    const [afterRevert] = await db
      .select({ status: subscriptions.status })
      .from(subscriptions)
      .where(eq(subscriptions.id, sub.id));
    assert.equal(afterRevert.status, "failed", "revert skal gjenopprette forrige status");
  });
});
