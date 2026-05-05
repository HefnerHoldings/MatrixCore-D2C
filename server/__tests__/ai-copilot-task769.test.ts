// Task #1126 — Tester for de tre nye copilot-typene fra Task #769:
//   - send_inkasso_notice
//   - reactivate_cancelled_subscription
//   - flag_articles_for_translation
//
// Vi tester for hver type at:
//   1. Generatoren plukker opp en seedet rad og foreslår handlingen.
//   2. execute respekterer HARD_LIMITS (avviser når batch er for stor)
//      og re-validerer mot live state (avviser når radene ikke lenger
//      er kvalifisert).
//   3. execute utfører side-effekten og revert ruller den tilbake.
//
// Følger HAS_DB-gating-mønsteret fra ai-copilot.test.ts: hopper over
// alt hvis DATABASE_URL ikke er satt, og rydder opp egne rader i after().

import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { and, eq, inArray } from "drizzle-orm";

import { db } from "../db";
import {
  aiActionSuggestions,
  articles,
  auditLogs,
  communicationLogs,
  invoiceReminders,
  subscriptions,
} from "@shared/schema";
import {
  CopilotError,
  HARD_LIMITS,
  executeSuggestion,
  generateSuggestions,
  revertSuggestion,
} from "../ai-copilot";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TEST_ADMIN = "test-admin-1126";
const TAG = `t1126-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const createdSuggestionIds: string[] = [];
const createdInvoiceIds: string[] = [];
const createdSubscriptionIds: string[] = [];
const createdArticleIds: string[] = [];
const createdReminderIds: string[] = [];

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

describe("ai-copilot Task #769 nye typer", { skip: SKIP }, () => {
  after(async () => {
    if (createdSuggestionIds.length > 0) {
      await db
        .delete(aiActionSuggestions)
        .where(inArray(aiActionSuggestions.id, createdSuggestionIds));
    }
    if (createdReminderIds.length > 0) {
      await db
        .delete(invoiceReminders)
        .where(inArray(invoiceReminders.id, createdReminderIds));
    }
    if (createdInvoiceIds.length > 0) {
      // Slett alle reminders for våre fake-fakturaer (også de som ble
      // opprettet av execute-handleren, ikke bare våre seeds).
      await db
        .delete(invoiceReminders)
        .where(inArray(invoiceReminders.invoiceId, createdInvoiceIds));
    }
    if (createdSubscriptionIds.length > 0) {
      // Vask vekk auto-genererte communicationLogs (winback) først.
      await db
        .delete(communicationLogs)
        .where(inArray(communicationLogs.relatedEntityId, createdSubscriptionIds));
      await db
        .delete(subscriptions)
        .where(inArray(subscriptions.id, createdSubscriptionIds));
    }
    if (createdArticleIds.length > 0) {
      await db.delete(articles).where(inArray(articles.id, createdArticleIds));
    }
    await db.delete(auditLogs).where(eq(auditLogs.adminUser, TEST_ADMIN));
  });

  // ------------------------------------------------------------------
  // send_inkasso_notice
  // ------------------------------------------------------------------
  describe("send_inkasso_notice", () => {
    it("generator plukker opp fakturaer der reminder_1 sin lov-frist er passert", async () => {
      // Prefiks med "00-" så vår invoice_id sorterer først i generatorens
      // ORDER BY r1.invoice_id LIMIT batchLimit — unngår å bli filtrert
      // ut av eldre testdata i delte test-DB-er.
      const invoiceId = `00-inv-${TAG}-inkasso`;
      createdInvoiceIds.push(invoiceId);
      const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [r] = await db
        .insert(invoiceReminders)
        .values({ invoiceId, kind: "reminder_1", dueByLawAt: past })
        .returning({ id: invoiceReminders.id });
      createdReminderIds.push(r.id);

      await generateSuggestions();

      const rows = await db
        .select()
        .from(aiActionSuggestions)
        .where(eq(aiActionSuggestions.type, "send_inkasso_notice"));
      const ours = rows.find((row) => {
        const ctx = (row.context ?? {}) as { invoiceIds?: string[] };
        return Array.isArray(ctx.invoiceIds) && ctx.invoiceIds.includes(invoiceId);
      });
      assert.ok(
        ours,
        "generator skal opprette pending-forslag som inneholder vår faktura",
      );
      createdSuggestionIds.push(ours!.id);
    });

    it("execute kaster når antall fakturaer overskrider HARD_LIMITS.MAX_EMAIL_RECIPIENTS", async () => {
      const ids = Array.from(
        { length: HARD_LIMITS.MAX_EMAIL_RECIPIENTS + 1 },
        (_, i) => `inv-${TAG}-too-${i}`,
      );
      const id = await insertSuggestion({
        type: "send_inkasso_notice",
        contextKey: `inkasso-toomany-${TAG}`,
        title: "Too many",
        consequenceText: "n/a",
        context: { invoiceIds: ids },
        score: 1,
        status: "pending",
      });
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
      assert.ok(caught instanceof CopilotError, "skal kaste CopilotError");
      assert.equal((caught as CopilotError).code, "execution_failed");
      assert.match((caught as Error).message, /grensen/);
    });

    it("execute re-validerer mot live state og avviser hvis ingenting er kvalifisert", async () => {
      // Faktura uten reminder_1 → ikke kvalifisert.
      const id = await insertSuggestion({
        type: "send_inkasso_notice",
        contextKey: `inkasso-stale-${TAG}`,
        title: "Stale",
        consequenceText: "n/a",
        context: { invoiceIds: [`inv-${TAG}-stale`] },
        score: 1,
        status: "pending",
      });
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
      assert.ok(caught instanceof CopilotError);
      assert.equal((caught as CopilotError).code, "execution_failed");
      assert.match((caught as Error).message, /kvalifisert/);
    });

    it("execute oppretter inkasso-varsel og revert sletter dem", async () => {
      const invoiceId = `inv-${TAG}-execrevert`;
      createdInvoiceIds.push(invoiceId);
      const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [r] = await db
        .insert(invoiceReminders)
        .values({ invoiceId, kind: "reminder_1", dueByLawAt: past })
        .returning({ id: invoiceReminders.id });
      createdReminderIds.push(r.id);

      const id = await insertSuggestion({
        type: "send_inkasso_notice",
        contextKey: `inkasso-exec-${TAG}`,
        title: "Exec",
        consequenceText: "n/a",
        context: { invoiceIds: [invoiceId] },
        score: 1,
        status: "pending",
      });

      const result = await executeSuggestion({
        id,
        adminUserId: TEST_ADMIN,
        adminRole: "superadmin",
      });
      assert.equal(result.suggestion.status, "executed");

      const after1 = await db
        .select({ id: invoiceReminders.id })
        .from(invoiceReminders)
        .where(
          and(
            eq(invoiceReminders.invoiceId, invoiceId),
            eq(invoiceReminders.kind, "inkasso_notice"),
          ),
        );
      assert.equal(after1.length, 1, "skal ha opprettet en inkasso_notice");

      await revertSuggestion({
        id,
        reversalToken: result.reversalToken,
        adminUserId: TEST_ADMIN,
        adminRole: "superadmin",
      });
      const after2 = await db
        .select({ id: invoiceReminders.id })
        .from(invoiceReminders)
        .where(
          and(
            eq(invoiceReminders.invoiceId, invoiceId),
            eq(invoiceReminders.kind, "inkasso_notice"),
          ),
        );
      assert.equal(after2.length, 0, "revert skal slette inkasso_notice");
    });
  });

  // ------------------------------------------------------------------
  // reactivate_cancelled_subscription
  // ------------------------------------------------------------------
  describe("reactivate_cancelled_subscription", () => {
    async function insertCancelledSub(): Promise<string> {
      // cancelledDate=now så raden havner øverst i ORDER BY desc(cancelledDate)
      // i generatoren, og ikke filtreres bort av LIMIT.
      const [row] = await db
        .insert(subscriptions)
        .values({ status: "cancelled", cancelledDate: new Date() })
        .returning({ id: subscriptions.id });
      createdSubscriptionIds.push(row.id);
      return row.id;
    }

    it("generator plukker opp nylig kansellerte abonnementer", async () => {
      const subId = await insertCancelledSub();
      await generateSuggestions();

      const rows = await db
        .select()
        .from(aiActionSuggestions)
        .where(eq(aiActionSuggestions.type, "reactivate_cancelled_subscription"));
      const ours = rows.find((row) => {
        const ctx = (row.context ?? {}) as { subscriptionIds?: string[] };
        return (
          Array.isArray(ctx.subscriptionIds) && ctx.subscriptionIds.includes(subId)
        );
      });
      assert.ok(
        ours,
        "generator skal foreslå vinn-tilbake for vårt kansellerte abonnement",
      );
      createdSuggestionIds.push(ours!.id);
    });

    it("execute kaster når antall overskrider HARD_LIMITS.MAX_EMAIL_RECIPIENTS", async () => {
      const ids = Array.from(
        { length: HARD_LIMITS.MAX_EMAIL_RECIPIENTS + 1 },
        (_, i) => `sub-${TAG}-too-${i}`,
      );
      const id = await insertSuggestion({
        type: "reactivate_cancelled_subscription",
        contextKey: `winback-toomany-${TAG}`,
        title: "Too many",
        consequenceText: "n/a",
        context: { subscriptionIds: ids },
        score: 1,
        status: "pending",
      });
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
      assert.ok(caught instanceof CopilotError);
      assert.equal((caught as CopilotError).code, "execution_failed");
      assert.match((caught as Error).message, /grensen/);
    });

    it("execute re-validerer mot live state (aktivt abonnement filtreres bort)", async () => {
      const [active] = await db
        .insert(subscriptions)
        .values({ status: "active" })
        .returning({ id: subscriptions.id });
      createdSubscriptionIds.push(active.id);

      const id = await insertSuggestion({
        type: "reactivate_cancelled_subscription",
        contextKey: `winback-stale-${TAG}`,
        title: "Stale",
        consequenceText: "n/a",
        context: { subscriptionIds: [active.id] },
        score: 1,
        status: "pending",
      });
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
      assert.ok(caught instanceof CopilotError);
      assert.equal((caught as CopilotError).code, "execution_failed");
      assert.match((caught as Error).message, /kvalifisert/);
    });

    it("execute køer winback-melding og revert annullerer den", async () => {
      const subId = await insertCancelledSub();
      const id = await insertSuggestion({
        type: "reactivate_cancelled_subscription",
        contextKey: `winback-exec-${TAG}`,
        title: "Exec",
        consequenceText: "n/a",
        context: { subscriptionIds: [subId] },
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
        .select({
          id: communicationLogs.id,
          status: communicationLogs.status,
        })
        .from(communicationLogs)
        .where(
          and(
            eq(communicationLogs.relatedEntityType, "subscription"),
            eq(communicationLogs.relatedEntityId, subId),
            eq(communicationLogs.type, "subscription_winback"),
          ),
        );
      assert.equal(queued.length, 1, "skal ha køet én winback-melding");
      assert.equal(queued[0].status, "queued");

      await revertSuggestion({
        id,
        reversalToken: result.reversalToken,
        adminUserId: TEST_ADMIN,
        adminRole: "superadmin",
      });
      const [afterRevert] = await db
        .select({ status: communicationLogs.status })
        .from(communicationLogs)
        .where(eq(communicationLogs.id, queued[0].id));
      assert.equal(afterRevert.status, "cancelled");
    });
  });

  // ------------------------------------------------------------------
  // flag_articles_for_translation
  // ------------------------------------------------------------------
  describe("flag_articles_for_translation", () => {
    async function insertNeedsTranslationArticle(): Promise<string> {
      const [row] = await db
        .insert(articles)
        .values({
          title: `Test ${TAG}`,
          slug: `test-${TAG}-${Math.random().toString(36).slice(2, 10)}`,
          content: "test",
          status: "published",
          // metaTitle og metaDescription bevisst tomme — utløser
          // generatoren og re-valideringen i flag_articles_for_translation.
        })
        .returning({ id: articles.id });
      createdArticleIds.push(row.id);
      return row.id;
    }

    it("generator plukker opp publiserte artikler uten meta-felt", async () => {
      const articleId = await insertNeedsTranslationArticle();
      await generateSuggestions();

      const rows = await db
        .select()
        .from(aiActionSuggestions)
        .where(eq(aiActionSuggestions.type, "flag_articles_for_translation"));
      const ours = rows.find((row) => {
        const ctx = (row.context ?? {}) as { articleIds?: string[] };
        return Array.isArray(ctx.articleIds) && ctx.articleIds.includes(articleId);
      });
      assert.ok(
        ours,
        "generator skal foreslå oversettelse for vår artikkel uten meta-felt",
      );
      createdSuggestionIds.push(ours!.id);
    });

    it("execute kaster når antall artikler overskrider batchLimit", async () => {
      const ids = Array.from({ length: 200 }, (_, i) => `art-${TAG}-too-${i}`);
      const id = await insertSuggestion({
        type: "flag_articles_for_translation",
        contextKey: `articletranslate-toomany-${TAG}`,
        title: "Too many",
        consequenceText: "n/a",
        context: { articleIds: ids },
        score: 1,
        status: "pending",
      });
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
      assert.ok(caught instanceof CopilotError);
      assert.equal((caught as CopilotError).code, "execution_failed");
      assert.match((caught as Error).message, /grensen/);
    });

    it("execute re-validerer (artikkel som allerede har reviewStatus filtreres bort)", async () => {
      const [row] = await db
        .insert(articles)
        .values({
          title: `Stale ${TAG}`,
          slug: `stale-${TAG}-${Math.random().toString(36).slice(2, 10)}`,
          content: "test",
          status: "published",
          reviewStatus: "approved",
        })
        .returning({ id: articles.id });
      createdArticleIds.push(row.id);

      const id = await insertSuggestion({
        type: "flag_articles_for_translation",
        contextKey: `articletranslate-stale-${TAG}`,
        title: "Stale",
        consequenceText: "n/a",
        context: { articleIds: [row.id] },
        score: 1,
        status: "pending",
      });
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
      assert.ok(caught instanceof CopilotError);
      assert.equal((caught as CopilotError).code, "execution_failed");
      assert.match((caught as Error).message, /kvalifisert/);
    });

    it("execute setter reviewStatus='needs_translation' og revert nullstiller", async () => {
      const articleId = await insertNeedsTranslationArticle();
      const id = await insertSuggestion({
        type: "flag_articles_for_translation",
        contextKey: `articletranslate-exec-${TAG}`,
        title: "Exec",
        consequenceText: "n/a",
        context: { articleIds: [articleId] },
        score: 1,
        status: "pending",
      });

      const result = await executeSuggestion({
        id,
        adminUserId: TEST_ADMIN,
        adminRole: "superadmin",
      });
      assert.equal(result.suggestion.status, "executed");

      const [after1] = await db
        .select({ reviewStatus: articles.reviewStatus })
        .from(articles)
        .where(eq(articles.id, articleId));
      assert.equal(after1.reviewStatus, "needs_translation");

      await revertSuggestion({
        id,
        reversalToken: result.reversalToken,
        adminUserId: TEST_ADMIN,
        adminRole: "superadmin",
      });
      const [after2] = await db
        .select({ reviewStatus: articles.reviewStatus })
        .from(articles)
        .where(eq(articles.id, articleId));
      assert.equal(after2.reviewStatus, null);
    });
  });
});
