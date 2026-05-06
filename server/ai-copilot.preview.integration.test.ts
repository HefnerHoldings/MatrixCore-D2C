// Task #1189 — Integrasjonstester som verifiserer at preview-grenen i
// `runPreview` returnerer samme antall som `executeSuggestion` faktisk
// ender opp med å påvirke. Hvis en handler endres uten at preview
// oppdateres tilsvarende, vil disse testene fange divergensen før den
// rammer admin-brukere.
//
// Dekning per whitelistet type med ekte side-effekter:
//   - setup_restock_alert
//   - pause_low_ctr_campaign
//   - auto_approve_5star_reviews
//   - pause_subscription_proactive
//   - restock_alert_create
//   - send_drop_off_discount
//   - assign_review_response
//   - flag_failed_subscriptions
//   - send_inkasso_notice
//   - reactivate_cancelled_subscription
//   - flag_articles_for_translation
//
// I tillegg dekkes:
//   - Overrides: at å fjerne SKU-er fra context via overrides reduserer
//     både preview-antallet og det reelle antallet rader påvirket.
//   - Advarsels-tilfelle: at preview returnerer warning når batch-grensen
//     overstiges, og at executeSuggestion kaster i samme situasjon.
//
// Følger HAS_DB-gating-mønsteret: hopper over alt hvis DATABASE_URL ikke
// er satt, og rydder opp egne rader i after().

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray, sql } from "drizzle-orm";

import { db } from "./db";
import {
  adCampaigns,
  aiActionSuggestions,
  articles,
  auditLogs,
  communicationLogs,
  dropoutProfiles,
  invoiceReminders,
  productInventory,
  productReviews,
  subscriptions,
} from "@shared/schema";
import {
  CopilotError,
  executeSuggestion,
  previewSuggestion,
  updatePolicy,
} from "./ai-copilot";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const RUN = `t1189-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_ADMIN = `${RUN}-admin`;

// Sentral cleanup-bok. Hver test pusher inn id-er den oppretter, slik at
// after() kan rydde i riktig FK-rekkefølge.
const cleanup = {
  suggestionIds: new Set<string>(),
  reviewIds: new Set<string>(),
  inventorySkus: new Set<string>(),
  campaignIds: new Set<string>(),
  subscriptionIds: new Set<string>(),
  dropoutIds: new Set<string>(),
  invoiceIds: new Set<string>(),
  articleIds: new Set<string>(),
  commLogIds: new Set<string>(),
  reminderIds: new Set<string>(),
};

async function createSuggestion(values: {
  type: string;
  contextKey: string;
  context: Record<string, unknown>;
  title?: string;
}): Promise<string> {
  const [row] = await db
    .insert(aiActionSuggestions)
    .values({
      type: values.type,
      contextKey: values.contextKey,
      title: values.title ?? `${RUN} ${values.type}`,
      consequenceText: "test",
      context: values.context,
      score: 1,
      status: "pending",
    })
    .returning({ id: aiActionSuggestions.id });
  cleanup.suggestionIds.add(row.id);
  return row.id;
}

// Trekker ut "antall faktisk påvirket" fra revertPayload-en som
// executeSuggestion lagrer på den utførte raden. Dette er sannhetskilden
// for hva handleren endte opp med å oppdatere/sette inn.
function affectedFromRevert(type: string, payload: unknown): number {
  const p = (payload ?? {}) as Record<string, unknown>;
  const arrLen = (key: string) => (Array.isArray(p[key]) ? (p[key] as unknown[]).length : 0);
  switch (type) {
    case "setup_restock_alert":
    case "restock_alert_create":
      return arrLen("skus");
    case "pause_low_ctr_campaign":
      return typeof p.campaignId === "string" ? 1 : 0;
    case "auto_approve_5star_reviews":
    case "assign_review_response":
      return arrLen("reviewIds");
    case "pause_subscription_proactive":
      return typeof p.subscriptionId === "string" ? 1 : 0;
    case "send_drop_off_discount":
    case "reactivate_cancelled_subscription":
      return arrLen("logIds");
    case "flag_failed_subscriptions":
      return Array.isArray(p.snapshot) ? (p.snapshot as unknown[]).length : 0;
    case "send_inkasso_notice":
      return arrLen("reminderIds");
    case "flag_articles_for_translation":
      return arrLen("articleIds");
    default:
      return 0;
  }
}

async function runPreviewAndExecute(
  suggestionId: string,
  overrides?: Record<string, unknown>,
): Promise<{ previewCount: number; previewWarning?: string; affected: number; type: string }> {
  const preview = await previewSuggestion({
    id: suggestionId,
    adminRole: "superadmin",
    overrides,
  });
  const result = await executeSuggestion({
    id: suggestionId,
    adminUserId: TEST_ADMIN,
    adminRole: "superadmin",
    overrides,
  });
  const type = result.suggestion.type;
  const affected = affectedFromRevert(type, result.suggestion.revertPayload);
  return { previewCount: preview.count, previewWarning: preview.warning, affected, type };
}

// Hjelpere som seeder minimums-data per handler-type. Hver returnerer
// id-ene/kontekst-feltene som skal stoppes inn i suggestion.context.

let inventorySeedSeq = 0;
async function seedInventory(
  count: number,
  opts: { stockStatus: "instock" | "outofstock"; qty: number },
): Promise<string[]> {
  const seq = ++inventorySeedSeq;
  const skus: string[] = [];
  for (let i = 0; i < count; i++) {
    const sku = `${RUN}-SKU-${opts.stockStatus}-${seq}-${i}`;
    await db.insert(productInventory).values({
      sku,
      productName: `Test Product ${i}`,
      stockQuantity: opts.qty,
      stockStatus: opts.stockStatus,
      manageStock: true,
    });
    cleanup.inventorySkus.add(sku);
    skus.push(sku);
  }
  return skus;
}

async function seedReviews(opts: {
  count: number;
  rating: number;
}): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < opts.count; i++) {
    const [row] = await db
      .insert(productReviews)
      .values({
        customerEmail: `${RUN}-rev-${i}@test.local`,
        customerName: `${RUN}-rev-${i}`,
        rating: opts.rating,
        title: "T",
        content: "T",
        status: "pending",
      })
      .returning({ id: productReviews.id });
    cleanup.reviewIds.add(row.id);
    ids.push(row.id);
  }
  return ids;
}

async function seedActiveCampaign(): Promise<string> {
  const [row] = await db
    .insert(adCampaigns)
    .values({
      name: `${RUN}-camp`,
      objective: "conversions",
      status: "active",
      totalSpend: 1_000_000, // godt over default minSpendOere=50000
      totalConversions: 0,
    })
    .returning({ id: adCampaigns.id });
  cleanup.campaignIds.add(row.id);
  return row.id;
}

async function seedActiveSubscription(): Promise<string> {
  const [row] = await db
    .insert(subscriptions)
    .values({
      status: "active",
      engine: "internal",
    })
    .returning({ id: subscriptions.id });
  cleanup.subscriptionIds.add(row.id);
  return row.id;
}

async function seedFailedSubscriptions(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const [row] = await db
      .insert(subscriptions)
      .values({ status: "failed", engine: "internal" })
      .returning({ id: subscriptions.id });
    cleanup.subscriptionIds.add(row.id);
    ids.push(row.id);
  }
  // Sett updatedAt langt utenfor staleDays=7 så filteret matcher.
  await db.execute(
    sql`UPDATE ${subscriptions} SET updated_at = NOW() - INTERVAL '30 days' WHERE id IN (${sql.join(
      ids.map((i) => sql`${i}`),
      sql`, `,
    )})`,
  );
  return ids;
}

async function seedCancelledSubscriptions(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const [row] = await db
      .insert(subscriptions)
      .values({
        status: "cancelled",
        engine: "internal",
        cancelledDate: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      })
      .returning({ id: subscriptions.id });
    cleanup.subscriptionIds.add(row.id);
    ids.push(row.id);
  }
  return ids;
}

async function seedDropouts(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const [row] = await db
      .insert(dropoutProfiles)
      .values({
        visitorId: `${RUN}-vis-${i}`,
        converted: false,
      })
      .returning({ id: dropoutProfiles.id });
    cleanup.dropoutIds.add(row.id);
    ids.push(row.id);
  }
  return ids;
}

async function seedInvoiceRemindersForInkasso(count: number): Promise<string[]> {
  const invoiceIds: string[] = [];
  for (let i = 0; i < count; i++) {
    const invoiceId = `${RUN}-inv-${i}`;
    cleanup.invoiceIds.add(invoiceId);
    const [row] = await db
      .insert(invoiceReminders)
      .values({
        invoiceId,
        kind: "reminder_1",
        dueByLawAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        channel: "email",
      })
      .returning({ id: invoiceReminders.id });
    cleanup.reminderIds.add(row.id);
    invoiceIds.push(invoiceId);
  }
  return invoiceIds;
}

async function seedArticlesNeedingTranslation(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const [row] = await db
      .insert(articles)
      .values({
        title: `${RUN}-art-${i}`,
        slug: `${RUN}-art-${i}`,
        content: "x",
        status: "published",
      })
      .returning({ id: articles.id });
    cleanup.articleIds.add(row.id);
    ids.push(row.id);
  }
  return ids;
}

describe("ai-copilot preview matcher executeSuggestion", { skip: SKIP }, () => {
  before(async () => {
    // Nullstill ev. policy fra tidligere kjøring så defaultThresholds gjelder.
    await updatePolicy({});
  });

  after(async () => {
    // Rydd opp egne forslag og audit-rader.
    if (cleanup.suggestionIds.size > 0) {
      await db
        .delete(aiActionSuggestions)
        .where(inArray(aiActionSuggestions.id, [...cleanup.suggestionIds]));
    }
    await db.delete(auditLogs).where(eq(auditLogs.adminUser, TEST_ADMIN));
    // Handler-skapte communicationLogs (drop-off + winback): logIds samlet
    // underveis, men også bredt fjern alt med våre seeded recipientAddresses.
    if (cleanup.commLogIds.size > 0) {
      await db
        .delete(communicationLogs)
        .where(inArray(communicationLogs.id, [...cleanup.commLogIds]));
    }
    if (cleanup.dropoutIds.size > 0) {
      await db
        .delete(communicationLogs)
        .where(
          inArray(
            communicationLogs.recipientAddress,
            [...cleanup.dropoutIds].map((id) => `dropout:${id}`),
          ),
        );
    }
    if (cleanup.subscriptionIds.size > 0) {
      await db
        .delete(communicationLogs)
        .where(
          inArray(
            communicationLogs.recipientAddress,
            [...cleanup.subscriptionIds].map((id) => `subscription:${id}`),
          ),
        );
    }
    // Inkasso-varsler skapt av handleren peker på våre seeded invoiceIds.
    if (cleanup.invoiceIds.size > 0) {
      await db
        .delete(invoiceReminders)
        .where(inArray(invoiceReminders.invoiceId, [...cleanup.invoiceIds]));
    }
    if (cleanup.reminderIds.size > 0) {
      await db
        .delete(invoiceReminders)
        .where(inArray(invoiceReminders.id, [...cleanup.reminderIds]));
    }
    if (cleanup.dropoutIds.size > 0) {
      await db.delete(dropoutProfiles).where(inArray(dropoutProfiles.id, [...cleanup.dropoutIds]));
    }
    if (cleanup.subscriptionIds.size > 0) {
      await db.delete(subscriptions).where(inArray(subscriptions.id, [...cleanup.subscriptionIds]));
    }
    if (cleanup.reviewIds.size > 0) {
      await db.delete(productReviews).where(inArray(productReviews.id, [...cleanup.reviewIds]));
    }
    if (cleanup.campaignIds.size > 0) {
      await db.delete(adCampaigns).where(inArray(adCampaigns.id, [...cleanup.campaignIds]));
    }
    if (cleanup.inventorySkus.size > 0) {
      await db
        .delete(productInventory)
        .where(inArray(productInventory.sku, [...cleanup.inventorySkus]));
    }
    if (cleanup.articleIds.size > 0) {
      await db.delete(articles).where(inArray(articles.id, [...cleanup.articleIds]));
    }
    // Rens policy igjen.
    await updatePolicy({});
  });

  it("setup_restock_alert: preview = faktisk påvirket", async () => {
    const skus = await seedInventory(3, { stockStatus: "instock", qty: 2 });
    const id = await createSuggestion({
      type: "setup_restock_alert",
      contextKey: `${RUN}-restock`,
      context: { skus },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 3, "preview skal vise 3 rader");
    assert.equal(r.affected, r.previewCount, "preview = faktisk");
  });

  it("setup_restock_alert med overrides: fjerne SKU-er gir matchende reduksjon", async () => {
    const skus = await seedInventory(3, { stockStatus: "instock", qty: 2 });
    const id = await createSuggestion({
      type: "setup_restock_alert",
      contextKey: `${RUN}-restock-ovr`,
      context: { skus },
    });
    // Override: ta bare med 2 av 3 SKU-er.
    const reduced = skus.slice(0, 2);
    const r = await runPreviewAndExecute(id, { skus: reduced });
    assert.equal(r.previewCount, 2, "override skal speiles i preview");
    assert.equal(r.affected, 2, "override skal speiles i execute");
    assert.equal(r.affected, r.previewCount);
  });

  it("pause_low_ctr_campaign: preview = faktisk påvirket", async () => {
    const campaignId = await seedActiveCampaign();
    const id = await createSuggestion({
      type: "pause_low_ctr_campaign",
      contextKey: `${RUN}-camp`,
      context: { campaignId },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 1);
    assert.equal(r.affected, r.previewCount);
  });

  it("auto_approve_5star_reviews: preview = faktisk påvirket", async () => {
    const reviewIds = await seedReviews({ count: 4, rating: 5 });
    const id = await createSuggestion({
      type: "auto_approve_5star_reviews",
      contextKey: `${RUN}-5star`,
      context: { reviewIds },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 4);
    assert.equal(r.affected, r.previewCount);
  });

  it("pause_subscription_proactive: preview = faktisk påvirket", async () => {
    const subscriptionId = await seedActiveSubscription();
    const id = await createSuggestion({
      type: "pause_subscription_proactive",
      contextKey: `${RUN}-pause-sub`,
      context: { subscriptionId },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 1);
    assert.equal(r.affected, r.previewCount);
  });

  it("restock_alert_create: preview = faktisk påvirket", async () => {
    const skus = await seedInventory(2, { stockStatus: "outofstock", qty: 0 });
    const id = await createSuggestion({
      type: "restock_alert_create",
      contextKey: `${RUN}-restock-create`,
      context: { skus },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 2);
    assert.equal(r.affected, r.previewCount);
  });

  it("send_drop_off_discount: preview = faktisk påvirket", async () => {
    const dropoutIds = await seedDropouts(3);
    const id = await createSuggestion({
      type: "send_drop_off_discount",
      contextKey: `${RUN}-dropoff`,
      context: { dropoutIds, discountPct: 10 },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 3);
    assert.equal(r.affected, r.previewCount);
  });

  it("assign_review_response: preview = faktisk påvirket", async () => {
    const reviewIds = await seedReviews({ count: 2, rating: 2 });
    const id = await createSuggestion({
      type: "assign_review_response",
      contextKey: `${RUN}-assign-rev`,
      context: { reviewIds },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 2);
    assert.equal(r.affected, r.previewCount);
  });

  it("flag_failed_subscriptions: preview = faktisk påvirket", async () => {
    const subscriptionIds = await seedFailedSubscriptions(2);
    const id = await createSuggestion({
      type: "flag_failed_subscriptions",
      contextKey: `${RUN}-failedsubs`,
      context: { subscriptionIds },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 2);
    assert.equal(r.affected, r.previewCount);
  });

  it("send_inkasso_notice: preview = faktisk påvirket", async () => {
    const invoiceIds = await seedInvoiceRemindersForInkasso(2);
    const id = await createSuggestion({
      type: "send_inkasso_notice",
      contextKey: `${RUN}-inkasso`,
      context: { invoiceIds },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 2);
    assert.equal(r.affected, r.previewCount);
  });

  it("reactivate_cancelled_subscription: preview = faktisk påvirket", async () => {
    const subscriptionIds = await seedCancelledSubscriptions(2);
    const id = await createSuggestion({
      type: "reactivate_cancelled_subscription",
      contextKey: `${RUN}-winback`,
      context: { subscriptionIds },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 2);
    assert.equal(r.affected, r.previewCount);
  });

  it("flag_articles_for_translation: preview = faktisk påvirket", async () => {
    const articleIds = await seedArticlesNeedingTranslation(2);
    const id = await createSuggestion({
      type: "flag_articles_for_translation",
      contextKey: `${RUN}-translate`,
      context: { articleIds },
    });
    const r = await runPreviewAndExecute(id);
    assert.equal(r.previewCount, 2);
    assert.equal(r.affected, r.previewCount);
  });

  it("advarsels-tilfelle: preview returnerer warning når batchLimit er overskredet, og execute kaster", async () => {
    // Senk batchLimit til 2 via policy, slik at 3 dropouts overstiger grensen.
    await updatePolicy({
      send_drop_off_discount: { thresholds: { defaultDiscountPct: 10, batchLimit: 2 } },
    });
    try {
      const dropoutIds = await seedDropouts(3);
      const id = await createSuggestion({
        type: "send_drop_off_discount",
        contextKey: `${RUN}-dropoff-warn`,
        context: { dropoutIds, discountPct: 10 },
      });
      const preview = await previewSuggestion({
        id,
        adminRole: "superadmin",
      });
      assert.ok(preview.warning, "preview skal sette warning når batchLimit overskrides");
      assert.match(preview.warning!, /grensen/i);

      let caught: unknown = null;
      try {
        await executeSuggestion({
          id,
          adminUserId: TEST_ADMIN,
          adminRole: "superadmin",
        });
      } catch (e) {
        caught = e;
      }
      assert.ok(caught instanceof CopilotError, "execute skal kaste CopilotError");
      assert.equal((caught as CopilotError).code, "execution_failed");
    } finally {
      await updatePolicy({});
    }
  });
});
