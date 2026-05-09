import { randomBytes } from "crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "./db";
import { logger } from "./logger";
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
  type AiActionSuggestion,
} from "@shared/schema";
import { getSiteSetting, upsertSiteSetting } from "./storage/system";
import type { UserRole } from "@shared/permissions";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const ALL_ADMIN_ROLES: UserRole[] = ["superadmin", "admin"];
const SUPERADMIN_ONLY: UserRole[] = ["superadmin"];

export const REVERT_WINDOW_MS = 24 * 60 * 60 * 1000;

// Hardkodede sperrer som IKKE kan overstyres — heller ikke av siteSettings.
export const HARD_LIMITS = {
  MAX_EMAIL_RECIPIENTS: 100,
  PRICE_CHANGES_FORBIDDEN: true,
  PAYMENT_CONFIG_FORBIDDEN: true,
  RAW_DB_FORBIDDEN: true,
} as const;

export class CopilotError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
  }
}

export function assertRoleAllowed(allowed: UserRole[], actual: UserRole | null | undefined): void {
  if (!actual || !allowed.includes(actual)) {
    throw new CopilotError(
      `Rollen '${actual ?? "ukjent"}' har ikke lov til å kjøre denne handlingen ` +
        `(krever ${allowed.join(" eller ")}).`,
      "forbidden_role",
    );
  }
}

interface ExecutionContext {
  tx: Tx;
  suggestion: AiActionSuggestion;
  adminUserId: string;
  thresholds: Record<string, number>;
}

interface ExecutionResult {
  message: string;
  revertPayload?: Record<string, unknown>;
}

interface RevertContext {
  tx: Tx;
  suggestion: AiActionSuggestion;
  revertPayload: Record<string, unknown>;
  adminUserId: string;
}

interface WhitelistEntry {
  type: string;
  label: string;
  description: string;
  defaultRoles: UserRole[];
  modifiableFields?: string[];
  defaultThresholds?: Record<string, number>;
  execute: (ctx: ExecutionContext) => Promise<ExecutionResult>;
  revert: (ctx: RevertContext) => Promise<{ message: string }>;
}

const WHITELIST: Record<string, WhitelistEntry> = {
  setup_restock_alert: {
    type: "setup_restock_alert",
    label: "Sett opp restock-varsel",
    description:
      "Markerer lav-lager-produkter med påminnelse på driftskøen. " +
      "Reverserer ved å fjerne påminnelsene igjen.",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["skus"],
    defaultThresholds: { lowStockBelow: 10 },
    async execute({ tx, suggestion, thresholds }) {
      const ctx = (suggestion.context ?? {}) as { skus?: string[] };
      const skus = Array.isArray(ctx.skus) ? ctx.skus.filter((s) => typeof s === "string") : [];
      if (skus.length === 0) return { message: "Ingen SKU-er å varsle om." };
      const limit = thresholds.lowStockBelow ?? 10;
      // Re-validér mot live state: bare SKU-er som FORTSATT er instock,
      // har manageStock=true og er under terskelen blir markert.
      // Task #1887 — bumper version + logger til inventory_event så
      // status-flagg også er sporbart og samtidig oppdaterer
      // optimistic-locking-versjonen.
      const updated = await tx
        .update(productInventory)
        .set({
          stockStatus: "lowstock_alerted",
          version: sql`${productInventory.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            inArray(productInventory.sku, skus),
            eq(productInventory.stockStatus, "instock"),
            eq(productInventory.manageStock, true),
            sql`${productInventory.stockQuantity} < ${limit}`,
          ),
        )
        .returning({
          sku: productInventory.sku,
          stockQuantity: productInventory.stockQuantity,
          version: productInventory.version,
        });
      for (const u of updated) {
        await tx.execute(sql`
          INSERT INTO inventory_event
            (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
          VALUES
            (${"copilot:restock_alert"}, ${u.sku}, NULL, 0,
             ${u.stockQuantity}, ${u.stockQuantity},
             ${u.version - 1}, ${u.version},
             ${"copilot_restock_alert_set"}, ${suggestion.id}, NULL)
        `);
      }
      if (updated.length === 0) {
        throw new Error("Ingen av de oppgitte SKU-ene er fortsatt kvalifisert for restock-varsel.");
      }
      return {
        message: `Markerte ${updated.length} produkter med restock-varsel.`,
        revertPayload: { skus: updated.map((u) => u.sku) },
      };
    },
    async revert({ tx, revertPayload }) {
      const skus = (revertPayload.skus as string[] | undefined) ?? [];
      if (skus.length === 0) return { message: "Ingenting å rulle tilbake." };
      // Task #1887 — bump version + logg revert i inventory_event.
      const reverted = await tx
        .update(productInventory)
        .set({
          stockStatus: "instock",
          version: sql`${productInventory.version} + 1`,
          updatedAt: new Date(),
        })
        .where(inArray(productInventory.sku, skus))
        .returning({
          sku: productInventory.sku,
          stockQuantity: productInventory.stockQuantity,
          version: productInventory.version,
        });
      for (const u of reverted) {
        await tx.execute(sql`
          INSERT INTO inventory_event
            (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
          VALUES
            (${"copilot:restock_alert_revert"}, ${u.sku}, NULL, 0,
             ${u.stockQuantity}, ${u.stockQuantity},
             ${u.version - 1}, ${u.version},
             ${"copilot_restock_alert_revert"}, NULL, NULL)
        `);
      }
      return { message: `Fjernet restock-varsel fra ${skus.length} produkter.` };
    },
  },

  pause_low_ctr_campaign: {
    type: "pause_low_ctr_campaign",
    label: "Pause kampanje med lav CTR",
    description:
      "Setter kampanje-status til 'paused'. Reverseres ved å gjenopprette " +
      "forrige status (typisk 'active').",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["campaignId"],
    defaultThresholds: { minSpendOere: 50000 },
    async execute({ tx, suggestion, thresholds }) {
      const ctx = (suggestion.context ?? {}) as { campaignId?: string };
      if (!ctx.campaignId || typeof ctx.campaignId !== "string") {
        throw new Error("Mangler campaignId i forslaget.");
      }
      const minSpend = thresholds.minSpendOere ?? 50000;
      // Re-validér mot live state: kampanjen må fortsatt være aktiv OG
      // overstige spend-terskelen med 0 konverteringer for at vi pauser.
      const [current] = await tx
        .select({
          status: adCampaigns.status,
          name: adCampaigns.name,
          spend: adCampaigns.totalSpend,
          conv: adCampaigns.totalConversions,
        })
        .from(adCampaigns)
        .where(eq(adCampaigns.id, ctx.campaignId))
        .limit(1);
      if (!current) throw new Error("Kampanjen finnes ikke lenger.");
      if (current.status !== "active") {
        throw new Error(`Kampanje '${current.name}' har status '${current.status}', ikke 'active'.`);
      }
      if ((current.spend ?? 0) <= minSpend || (current.conv ?? 0) > 0) {
        throw new Error(
          `Kampanje '${current.name}' oppfyller ikke lenger pause-kriteriene (spend > ${minSpend} og 0 konverteringer).`,
        );
      }
      await tx
        .update(adCampaigns)
        .set({ status: "paused", updatedAt: new Date() })
        .where(and(eq(adCampaigns.id, ctx.campaignId), eq(adCampaigns.status, "active")));
      return {
        message: `Pauset kampanje '${current.name}'.`,
        revertPayload: { campaignId: ctx.campaignId, prevStatus: current.status },
      };
    },
    async revert({ tx, revertPayload }) {
      const campaignId = revertPayload.campaignId as string | undefined;
      const prevStatus = (revertPayload.prevStatus as string | undefined) ?? "active";
      if (!campaignId) return { message: "Ingen kampanje å rulle tilbake." };
      await tx
        .update(adCampaigns)
        .set({ status: prevStatus, updatedAt: new Date() })
        .where(eq(adCampaigns.id, campaignId));
      return { message: `Gjenopprettet kampanje-status til '${prevStatus}'.` };
    },
  },

  auto_approve_5star_reviews: {
    type: "auto_approve_5star_reviews",
    label: "Auto-godkjenn 5-stjerners anmeldelser uten flagg",
    description:
      "Godkjenner alle ventende anmeldelser med rating=5, uten avvisnings-grunn " +
      "og uten flagg. Reverseres ved å sette dem tilbake til 'pending'.",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["reviewIds"],
    defaultThresholds: { minBatch: 3 },
    async execute({ tx, suggestion }) {
      const ctx = (suggestion.context ?? {}) as { reviewIds?: string[] };
      const ids = Array.isArray(ctx.reviewIds) ? ctx.reviewIds.filter((s) => typeof s === "string") : [];
      if (ids.length === 0) return { message: "Ingen anmeldelser å godkjenne." };
      // Re-validér mot live state: kun pending + rating=5 + uten flagg/avvisning
      // blir godkjent. Overrides kan derfor ikke smugle inn 1-stjerners anmeldelser.
      const updated = await tx
        .update(productReviews)
        .set({ status: "approved", approvedAt: new Date() })
        .where(
          and(
            inArray(productReviews.id, ids),
            eq(productReviews.status, "pending"),
            eq(productReviews.rating, 5),
            isNull(productReviews.rejectionReason),
          ),
        )
        .returning({ id: productReviews.id });
      if (updated.length === 0) {
        throw new Error("Ingen av de oppgitte anmeldelsene er fortsatt kvalifisert for auto-godkjenning.");
      }
      return {
        message: `Auto-godkjente ${updated.length} 5-stjerners anmeldelser.`,
        revertPayload: { reviewIds: updated.map((u) => u.id) },
      };
    },
    async revert({ tx, revertPayload }) {
      const ids = (revertPayload.reviewIds as string[] | undefined) ?? [];
      if (ids.length === 0) return { message: "Ingenting å rulle tilbake." };
      await tx
        .update(productReviews)
        .set({ status: "pending", approvedAt: null })
        .where(inArray(productReviews.id, ids));
      return { message: `Rullet tilbake ${ids.length} anmeldelser til 'pending'.` };
    },
  },

  // -------------------------------------------------------------------
  // Task #784 — Smart inbox-AI handlers
  // -------------------------------------------------------------------
  pause_subscription_proactive: {
    type: "pause_subscription_proactive",
    label: "Pause abonnement proaktivt",
    description:
      "Setter `pausedUntil` til 30 dager frem og `cancelAtPeriodEnd=false` på et " +
      "abonnement som har høy risiko for å si opp. Reverserer ved å fjerne pausen.",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["subscriptionId", "pauseDays"],
    defaultThresholds: { defaultPauseDays: 30 },
    async execute({ tx, suggestion, thresholds }) {
      const ctx = (suggestion.context ?? {}) as { subscriptionId?: string; pauseDays?: number };
      if (!ctx.subscriptionId || typeof ctx.subscriptionId !== "string") {
        throw new Error("Mangler subscriptionId i forslaget.");
      }
      const days = Math.max(
        1,
        Math.min(180, Math.floor(ctx.pauseDays ?? thresholds.defaultPauseDays ?? 30)),
      );
      const [current] = await tx
        .select({ id: subscriptions.id, status: subscriptions.status, pausedUntil: subscriptions.pausedUntil })
        .from(subscriptions)
        .where(eq(subscriptions.id, ctx.subscriptionId))
        .limit(1);
      if (!current) throw new Error("Abonnementet finnes ikke lenger.");
      if (current.status !== "active") {
        throw new Error(`Abonnementet har status '${current.status}', kun 'active' kan pauses proaktivt.`);
      }
      const newPausedUntil = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      await tx
        .update(subscriptions)
        .set({ pausedUntil: newPausedUntil, cancelAtPeriodEnd: false, updatedAt: new Date() })
        .where(eq(subscriptions.id, ctx.subscriptionId));
      return {
        message: `Pauset abonnement i ${days} dager (til ${newPausedUntil.toISOString().slice(0, 10)}).`,
        revertPayload: {
          subscriptionId: ctx.subscriptionId,
          prevPausedUntil: current.pausedUntil ? current.pausedUntil.toISOString() : null,
        },
      };
    },
    async revert({ tx, revertPayload }) {
      const id = revertPayload.subscriptionId as string | undefined;
      const prev = revertPayload.prevPausedUntil as string | null | undefined;
      if (!id) return { message: "Ingen abonnement å rulle tilbake." };
      await tx
        .update(subscriptions)
        .set({ pausedUntil: prev ? new Date(prev) : null, updatedAt: new Date() })
        .where(eq(subscriptions.id, id));
      return { message: "Gjenopprettet pause-status på abonnementet." };
    },
  },

  restock_alert_create: {
    type: "restock_alert_create",
    label: "Lag restock-varsel for ute-av-lager produkter",
    description:
      "Markerer SKU-er som er ute av lager med `stockStatus='restock_needed'` slik " +
      "at innkjøp ser dem øverst på lager-fanen. Reverserer ved å sette tilbake til 'outofstock'.",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["skus"],
    defaultThresholds: {},
    async execute({ tx, suggestion }) {
      const ctx = (suggestion.context ?? {}) as { skus?: string[] };
      const skus = Array.isArray(ctx.skus) ? ctx.skus.filter((s) => typeof s === "string") : [];
      if (skus.length === 0) return { message: "Ingen SKU-er å varsle om." };
      // Task #1887 — bump version + logg til inventory_event.
      const updated = await tx
        .update(productInventory)
        .set({
          stockStatus: "restock_needed",
          version: sql`${productInventory.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            inArray(productInventory.sku, skus),
            eq(productInventory.stockStatus, "outofstock"),
            eq(productInventory.manageStock, true),
          ),
        )
        .returning({
          sku: productInventory.sku,
          stockQuantity: productInventory.stockQuantity,
          version: productInventory.version,
        });
      for (const u of updated) {
        await tx.execute(sql`
          INSERT INTO inventory_event
            (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
          VALUES
            (${"copilot:restock_needed"}, ${u.sku}, NULL, 0,
             ${u.stockQuantity}, ${u.stockQuantity},
             ${u.version - 1}, ${u.version},
             ${"copilot_restock_needed_set"}, ${suggestion.id}, NULL)
        `);
      }
      if (updated.length === 0) {
        throw new Error("Ingen av SKU-ene er fortsatt ute av lager.");
      }
      return {
        message: `Markerte ${updated.length} SKU-er for hastebestilling.`,
        revertPayload: { skus: updated.map((u) => u.sku) },
      };
    },
    async revert({ tx, revertPayload }) {
      const skus = (revertPayload.skus as string[] | undefined) ?? [];
      if (skus.length === 0) return { message: "Ingenting å rulle tilbake." };
      // Task #1887 — bump version + logg revert i inventory_event.
      const reverted = await tx
        .update(productInventory)
        .set({
          stockStatus: "outofstock",
          version: sql`${productInventory.version} + 1`,
          updatedAt: new Date(),
        })
        .where(inArray(productInventory.sku, skus))
        .returning({
          sku: productInventory.sku,
          stockQuantity: productInventory.stockQuantity,
          version: productInventory.version,
        });
      for (const u of reverted) {
        await tx.execute(sql`
          INSERT INTO inventory_event
            (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
          VALUES
            (${"copilot:restock_needed_revert"}, ${u.sku}, NULL, 0,
             ${u.stockQuantity}, ${u.stockQuantity},
             ${u.version - 1}, ${u.version},
             ${"copilot_restock_needed_revert"}, NULL, NULL)
        `);
      }
      return { message: `Fjernet hastebestilling-flagg på ${skus.length} SKU-er.` };
    },
  },

  send_drop_off_discount: {
    type: "send_drop_off_discount",
    label: "Send drop-off-rabatt til besøkende som forlot kassen",
    description:
      "Logger en `discount_sent`-rad i communicationLogs for hvert profil-segment " +
      "(stub for ekte sending; reell e-post/SMS plukkes opp av outbox-flushen). " +
      "Reverseres ved å markere loggen som annullert.",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["dropoutIds", "discountPct"],
    defaultThresholds: { defaultDiscountPct: 10, batchLimit: 50 },
    async execute({ tx, suggestion, thresholds }) {
      const ctx = (suggestion.context ?? {}) as {
        dropoutIds?: string[];
        discountPct?: number;
      };
      const ids = Array.isArray(ctx.dropoutIds)
        ? ctx.dropoutIds.filter((s) => typeof s === "string")
        : [];
      if (ids.length === 0) return { message: "Ingen drop-off-profiler å sende rabatt til." };
      const batchLimit = Math.min(
        HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
        Math.max(1, Math.floor(thresholds.batchLimit ?? 50)),
      );
      if (ids.length > batchLimit) {
        throw new Error(`Forslaget overstiger grensen (${batchLimit}).`);
      }
      const pct = Math.max(
        1,
        Math.min(50, Math.floor(ctx.discountPct ?? thresholds.defaultDiscountPct ?? 10)),
      );
      const eligible = await tx
        .select({ id: dropoutProfiles.id })
        .from(dropoutProfiles)
        .where(
          and(
            inArray(dropoutProfiles.id, ids),
            eq(dropoutProfiles.converted, false),
          ),
        );
      if (eligible.length === 0) {
        throw new Error("Ingen av profilene er fortsatt kvalifisert (allerede konvertert).");
      }
      const inserted: string[] = [];
      for (const row of eligible) {
        const [logRow] = await tx
          .insert(communicationLogs)
          .values({
            channel: "email",
            type: "drop_off_discount",
            status: "queued",
            recipientAddress: `dropout:${row.id}`,
            metadata: { dropoutId: row.id, discountPct: pct, suggestionId: suggestion.id },
          })
          .returning({ id: communicationLogs.id });
        if (logRow) inserted.push(logRow.id);
      }
      return {
        message: `Køet ${inserted.length} drop-off-rabatter (${pct}%).`,
        revertPayload: { logIds: inserted },
      };
    },
    async revert({ tx, revertPayload }) {
      const logIds = (revertPayload.logIds as string[] | undefined) ?? [];
      if (logIds.length === 0) return { message: "Ingenting å rulle tilbake." };
      await tx
        .update(communicationLogs)
        .set({ status: "cancelled" })
        .where(inArray(communicationLogs.id, logIds));
      return { message: `Annullerte ${logIds.length} kø-varsler.` };
    },
  },

  assign_review_response: {
    type: "assign_review_response",
    label: "Tildel svar-oppgave for negative anmeldelser",
    description:
      "Setter `rejectionReason='needs_response'` på pending negative anmeldelser " +
      "(rating ≤ 3) slik at de havner i kø for personlig oppfølging. " +
      "Reverserer ved å fjerne flagget.",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["reviewIds"],
    defaultThresholds: { maxRating: 3 },
    async execute({ tx, suggestion, thresholds }) {
      const ctx = (suggestion.context ?? {}) as { reviewIds?: string[] };
      const ids = Array.isArray(ctx.reviewIds)
        ? ctx.reviewIds.filter((s) => typeof s === "string")
        : [];
      if (ids.length === 0) return { message: "Ingen anmeldelser å tildele." };
      const maxRating = Math.max(1, Math.min(5, Math.floor(thresholds.maxRating ?? 3)));
      const updated = await tx
        .update(productReviews)
        .set({ rejectionReason: "needs_response" })
        .where(
          and(
            inArray(productReviews.id, ids),
            eq(productReviews.status, "pending"),
            sql`${productReviews.rating} <= ${maxRating}`,
            isNull(productReviews.rejectionReason),
          ),
        )
        .returning({ id: productReviews.id });
      if (updated.length === 0) {
        throw new Error("Ingen av anmeldelsene er fortsatt kvalifisert (rating eller status endret).");
      }
      return {
        message: `Tildelte ${updated.length} anmeldelser for personlig svar.`,
        revertPayload: { reviewIds: updated.map((u) => u.id) },
      };
    },
    async revert({ tx, revertPayload }) {
      const ids = (revertPayload.reviewIds as string[] | undefined) ?? [];
      if (ids.length === 0) return { message: "Ingenting å rulle tilbake." };
      await tx
        .update(productReviews)
        .set({ rejectionReason: null })
        .where(and(inArray(productReviews.id, ids), eq(productReviews.rejectionReason, "needs_response")));
      return { message: `Fjernet svar-flagg på ${ids.length} anmeldelser.` };
    },
  },

  flag_failed_subscriptions: {
    type: "flag_failed_subscriptions",
    label: "Flagg gjentatte feilede abonnementsbetalinger for vinn-tilbake",
    description:
      "Setter status='on-hold' på abonnementer med feilet betaling i 7+ dager " +
      "og logger dem for vinn-tilbake-flow. Reverseres ved å gjenopprette " +
      "forrige status.",
    defaultRoles: SUPERADMIN_ONLY,
    modifiableFields: ["subscriptionIds"],
    defaultThresholds: { staleDays: 7, batchLimit: 25 },
    async execute({ tx, suggestion, thresholds }) {
      const ctx = (suggestion.context ?? {}) as { subscriptionIds?: string[] };
      const ids = Array.isArray(ctx.subscriptionIds)
        ? ctx.subscriptionIds.filter((s) => typeof s === "string")
        : [];
      if (ids.length === 0) return { message: "Ingen abonnementer å flagge." };
      if (ids.length > HARD_LIMITS.MAX_EMAIL_RECIPIENTS) {
        throw new Error(
          `Forslaget overstiger hard grense på ${HARD_LIMITS.MAX_EMAIL_RECIPIENTS} kunder.`,
        );
      }
      const staleDays = Math.max(1, Math.floor(thresholds.staleDays ?? 7));
      // Re-validér mot live state: kun abonnementer som FORTSATT har feilet
      // betaling og har vært stale i >= terskel-antall dager blir flagget.
      const previous = await tx
        .select({ id: subscriptions.id, status: subscriptions.status })
        .from(subscriptions)
        .where(
          and(
            inArray(subscriptions.id, ids),
            sql`${subscriptions.status} IN ('failed', 'payment-failed')`,
            sql`${subscriptions.updatedAt} < NOW() - INTERVAL '1 day' * ${staleDays}`,
          ),
        );
      if (previous.length === 0) {
        throw new Error("Ingen av de oppgitte abonnementene er fortsatt kvalifisert for vinn-tilbake.");
      }
      const eligibleIds = previous.map((p) => p.id);
      await tx
        .update(subscriptions)
        .set({ status: "on-hold", updatedAt: new Date() })
        .where(inArray(subscriptions.id, eligibleIds));
      return {
        message: `Flagget ${previous.length} abonnementer for vinn-tilbake.`,
        revertPayload: { snapshot: previous },
      };
    },
    async revert({ tx, revertPayload }) {
      const snapshot =
        (revertPayload.snapshot as Array<{ id: string; status: string }> | undefined) ?? [];
      if (snapshot.length === 0) return { message: "Ingenting å rulle tilbake." };
      for (const row of snapshot) {
        await tx
          .update(subscriptions)
          .set({ status: row.status, updatedAt: new Date() })
          .where(eq(subscriptions.id, row.id));
      }
      return { message: `Gjenopprettet status på ${snapshot.length} abonnementer.` };
    },
  },

  // -------------------------------------------------------------------
  // Task #769 — Flere datakilder for AI-copilot
  // -------------------------------------------------------------------
  send_inkasso_notice: {
    type: "send_inkasso_notice",
    label: "Send inkasso-varsel for forfalte fakturaer",
    description:
      "Oppretter en `inkasso_notice`-rad i invoice_reminders for fakturaer der " +
      "vennlig påminnelse (`reminder_1`) ble sendt for ≥14 dager siden og " +
      "lovens ventetid er ute. Reverseres ved å slette varslene igjen (kø-tilstand).",
    defaultRoles: SUPERADMIN_ONLY,
    modifiableFields: ["invoiceIds"],
    defaultThresholds: { batchLimit: 25 },
    async execute({ tx, suggestion, adminUserId, thresholds }) {
      const ctx = (suggestion.context ?? {}) as { invoiceIds?: string[] };
      const ids = Array.isArray(ctx.invoiceIds)
        ? ctx.invoiceIds.filter((s) => typeof s === "string")
        : [];
      if (ids.length === 0) return { message: "Ingen fakturaer å varsle." };
      const batchLimit = Math.min(
        HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
        Math.max(1, Math.floor(thresholds.batchLimit ?? 25)),
      );
      if (ids.length > batchLimit) {
        throw new Error(`Forslaget overstiger grensen (${batchLimit}).`);
      }
      // Re-validér mot live state: bare fakturaer der reminder_1.dueByLawAt
      // er passert OG som ikke allerede har inkasso_notice/handoff blir
      // varslet. Forhindrer dobbel-utsending uansett overrides.
      // Bygg en (param,param,...)-liste i stedet for ANY(${ids}) — drizzles
      // sql-tag binder JS-arrays slik at PG ikke tolker dem som array-literal,
      // så vi bruker IN (...) med sql.join for trygg parameterbinding.
      const idsList = sql.join(
        ids.map((i) => sql`${i}`),
        sql`, `,
      );
      const eligible = await tx.execute<{ invoice_id: string }>(sql`
        SELECT DISTINCT r1.invoice_id FROM ${invoiceReminders} r1
        WHERE r1.invoice_id IN (${idsList})
          AND r1.kind = 'reminder_1'
          AND r1.due_by_law_at IS NOT NULL
          AND r1.due_by_law_at < NOW()
          AND NOT EXISTS (
            SELECT 1 FROM ${invoiceReminders} r2
            WHERE r2.invoice_id = r1.invoice_id
              AND r2.kind IN ('inkasso_notice', 'handoff')
          )
      `);
      const eligibleIds = eligible.rows.map((r) => r.invoice_id);
      if (eligibleIds.length === 0) {
        throw new Error("Ingen av fakturaene er fortsatt kvalifisert for inkasso-varsel.");
      }
      const inserted: string[] = [];
      const dueByLawAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      // Bruk onConflictDoNothing() for å håndtere idempotens på (invoiceId,
      // kind)-unike indeksen. Andre DB-feil bobler opp og ruller hele
      // transaksjonen tilbake — vi vil ikke skjule reelle problemer.
      const rows = await tx
        .insert(invoiceReminders)
        .values(
          eligibleIds.map((invoiceId) => ({
            invoiceId,
            kind: "inkasso_notice",
            dueByLawAt,
            channel: "email",
            templateType: "inkasso_notice",
            snapshot: { aiSuggested: true, suggestionId: suggestion.id },
            createdBy: `ai_copilot:${adminUserId}`,
          })),
        )
        .onConflictDoNothing({
          target: [invoiceReminders.invoiceId, invoiceReminders.kind],
        })
        .returning({ id: invoiceReminders.id });
      for (const r of rows) inserted.push(r.id);
      if (inserted.length === 0) {
        throw new Error("Ingen nye inkasso-varsler ble opprettet.");
      }
      return {
        message: `Opprettet ${inserted.length} inkasso-varsler (kø).`,
        revertPayload: { reminderIds: inserted },
      };
    },
    async revert({ tx, revertPayload }) {
      const ids = (revertPayload.reminderIds as string[] | undefined) ?? [];
      if (ids.length === 0) return { message: "Ingenting å rulle tilbake." };
      await tx
        .delete(invoiceReminders)
        .where(and(inArray(invoiceReminders.id, ids), eq(invoiceReminders.kind, "inkasso_notice")));
      return { message: `Slettet ${ids.length} inkasso-varsler.` };
    },
  },

  reactivate_cancelled_subscription: {
    type: "reactivate_cancelled_subscription",
    label: "Send vinn-tilbake til nylig kansellerte abonnenter",
    description:
      "Køer en `subscription_winback`-melding i communicationLogs til kunder " +
      "som kansellerte sitt abonnement i nylig tidsrom. Reverseres ved å " +
      "annullere kø-radene (status='cancelled').",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["subscriptionIds", "discountPct"],
    defaultThresholds: { lookbackDays: 30, defaultDiscountPct: 15, batchLimit: 50 },
    async execute({ tx, suggestion, thresholds }) {
      const ctx = (suggestion.context ?? {}) as {
        subscriptionIds?: string[];
        discountPct?: number;
      };
      const ids = Array.isArray(ctx.subscriptionIds)
        ? ctx.subscriptionIds.filter((s) => typeof s === "string")
        : [];
      if (ids.length === 0) return { message: "Ingen abonnementer å reaktivere." };
      const batchLimit = Math.min(
        HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
        Math.max(1, Math.floor(thresholds.batchLimit ?? 50)),
      );
      if (ids.length > batchLimit) {
        throw new Error(`Forslaget overstiger grensen (${batchLimit}).`);
      }
      const lookback = Math.max(1, Math.floor(thresholds.lookbackDays ?? 30));
      const pct = Math.max(
        1,
        Math.min(50, Math.floor(ctx.discountPct ?? thresholds.defaultDiscountPct ?? 15)),
      );
      // Re-validér mot live state: bare abonnementer som FORTSATT er
      // kansellert nylig OG som IKKE allerede har en aktiv winback-melding
      // (queued/sent/bouncing/failed) blir kontaktet. Forhindrer duplikat-
      // utsending uansett overrides eller gjentatte forslag.
      const eligible = await tx
        .select({ id: subscriptions.id, customerId: subscriptions.customerId })
        .from(subscriptions)
        .where(
          and(
            inArray(subscriptions.id, ids),
            sql`${subscriptions.status} IN ('cancelled', 'canceled')`,
            sql`${subscriptions.cancelledDate} > NOW() - INTERVAL '1 day' * ${lookback}`,
            sql`NOT EXISTS (
              SELECT 1 FROM ${communicationLogs} cl
              WHERE cl.related_entity_type = 'subscription'
                AND cl.related_entity_id = ${subscriptions.id}
                AND cl.type = 'subscription_winback'
                AND cl.status IN ('queued', 'sent', 'bouncing', 'failed')
            )`,
          ),
        );
      if (eligible.length === 0) {
        throw new Error("Ingen av abonnementene er fortsatt kvalifisert for vinn-tilbake.");
      }
      const inserted: string[] = [];
      for (const row of eligible) {
        const [logRow] = await tx
          .insert(communicationLogs)
          .values({
            channel: "email",
            type: "subscription_winback",
            status: "queued",
            recipientAddress: `subscription:${row.id}`,
            relatedEntityType: "subscription",
            relatedEntityId: row.id,
            metadata: {
              subscriptionId: row.id,
              customerId: row.customerId,
              discountPct: pct,
              suggestionId: suggestion.id,
            },
          })
          .returning({ id: communicationLogs.id });
        if (logRow) inserted.push(logRow.id);
      }
      return {
        message: `Køet ${inserted.length} vinn-tilbake-meldinger (${pct}% rabatt).`,
        revertPayload: { logIds: inserted },
      };
    },
    async revert({ tx, revertPayload }) {
      const logIds = (revertPayload.logIds as string[] | undefined) ?? [];
      if (logIds.length === 0) return { message: "Ingenting å rulle tilbake." };
      await tx
        .update(communicationLogs)
        .set({ status: "cancelled" })
        .where(and(inArray(communicationLogs.id, logIds), eq(communicationLogs.status, "queued")));
      return { message: `Annullerte ${logIds.length} vinn-tilbake-meldinger.` };
    },
  },

  auto_assign_review: {
    type: "auto_assign_review",
    label: "Auto-tildel review-artikler",
    description:
      "System-handling: round-robin-tildeler artikler i in_review (>1t " +
      "uten editor) til aktive editor/admin-brukere. Kjøres av scheduleren " +
      "og logges som AI-aktivitet. Reverseres ved å fjerne editedBy igjen " +
      "på de tildelte artiklene.",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: [],
    async execute() {
      // Auto-handlingen utføres av `processAutoAssignReview()` i scheduleren.
      // Forslagsraden settes direkte til status='executed' av jobben, så
      // denne execute-funksjonen er kun et trygt no-op for rammeverket.
      throw new Error(
        "auto_assign_review utføres av scheduler — kan ikke kjøres manuelt fra co-piloten.",
      );
    },
    async revert({ tx, revertPayload }) {
      const assignments = Array.isArray(revertPayload.assignments)
        ? (revertPayload.assignments as Array<{ articleId?: unknown; editorId?: unknown }>)
        : [];
      const articleIds = assignments
        .map((a) => (typeof a.articleId === "string" ? a.articleId : null))
        .filter((id): id is string => Boolean(id));
      if (articleIds.length === 0) return { message: "Ingen tildelinger å rulle tilbake." };
      // Re-validér: bare nullstill editedBy hvis brukeren fortsatt er den
      // som ble auto-tildelt (forhindrer at vi overskriver senere endringer).
      let cleared = 0;
      for (const a of assignments) {
        const id = typeof a.articleId === "string" ? a.articleId : null;
        const editorId = typeof a.editorId === "string" ? a.editorId : null;
        if (!id || !editorId) continue;
        const res = await tx
          .update(articles)
          .set({ editedBy: null, updatedAt: new Date() })
          .where(and(eq(articles.id, id), eq(articles.editedBy, editorId)))
          .returning({ id: articles.id });
        if (res.length > 0) cleared += 1;
      }
      return { message: `Fjernet auto-tildeling fra ${cleared} av ${articleIds.length} artikler.` };
    },
  },

  flag_articles_for_translation: {
    type: "flag_articles_for_translation",
    label: "Flagg mangelfulle artikler for oversettelse",
    description:
      "Setter `reviewStatus='needs_translation'` på publiserte artikler som " +
      "mangler meta-tittel eller meta-beskrivelse, slik at redaksjonen kan " +
      "oversette/komplettere dem. Reverseres ved å gjenopprette forrige status.",
    defaultRoles: ALL_ADMIN_ROLES,
    modifiableFields: ["articleIds"],
    defaultThresholds: { batchLimit: 50 },
    async execute({ tx, suggestion, thresholds }) {
      const ctx = (suggestion.context ?? {}) as { articleIds?: string[] };
      const ids = Array.isArray(ctx.articleIds)
        ? ctx.articleIds.filter((s) => typeof s === "string")
        : [];
      if (ids.length === 0) return { message: "Ingen artikler å flagge." };
      const batchLimit = Math.max(1, Math.floor(thresholds.batchLimit ?? 50));
      if (ids.length > batchLimit) {
        throw new Error(`Forslaget overstiger grensen (${batchLimit}).`);
      }
      // Re-validér mot live state: bare publiserte artikler som FORTSATT
      // mangler meta-felt og ikke allerede har en review_status blir flagget.
      const previous = await tx
        .select({ id: articles.id, reviewStatus: articles.reviewStatus })
        .from(articles)
        .where(
          and(
            inArray(articles.id, ids),
            eq(articles.status, "published"),
            isNull(articles.deletedAt),
            sql`(${articles.metaTitle} IS NULL OR ${articles.metaTitle} = ''
                 OR ${articles.metaDescription} IS NULL OR ${articles.metaDescription} = '')`,
            isNull(articles.reviewStatus),
          ),
        );
      if (previous.length === 0) {
        throw new Error("Ingen av artiklene er fortsatt kvalifisert (meta-felt eller status endret).");
      }
      const eligibleIds = previous.map((p) => p.id);
      await tx
        .update(articles)
        .set({ reviewStatus: "needs_translation", updatedAt: new Date() })
        .where(inArray(articles.id, eligibleIds));
      return {
        message: `Flagget ${eligibleIds.length} artikler for oversettelse.`,
        revertPayload: { articleIds: eligibleIds },
      };
    },
    async revert({ tx, revertPayload }) {
      const ids = (revertPayload.articleIds as string[] | undefined) ?? [];
      if (ids.length === 0) return { message: "Ingenting å rulle tilbake." };
      await tx
        .update(articles)
        .set({ reviewStatus: null, updatedAt: new Date() })
        .where(and(inArray(articles.id, ids), eq(articles.reviewStatus, "needs_translation")));
      return { message: `Fjernet oversettelses-flagg på ${ids.length} artikler.` };
    },
  },
};

// =====================================================================
// KONFIGURERBAR POLITIKK
// =====================================================================
// Lagres i `site_settings` under nøkkelen `ai_copilot.policy` som JSON:
//   { "<type>": { "allowedRoles": ["superadmin"], "thresholds": {...} } }
// Felter som ikke er satt faller tilbake til defaultRoles / defaultThresholds.
// HARD_LIMITS overstyrer alltid.

const POLICY_KEY = "ai_copilot.policy";

interface PolicyEntry {
  allowedRoles?: UserRole[];
  thresholds?: Record<string, number>;
}
type Policy = Record<string, PolicyEntry>;

let policyCache: { value: Policy; loadedAt: number } | null = null;
const POLICY_TTL_MS = 30_000;

async function loadPolicy(): Promise<Policy> {
  if (policyCache && Date.now() - policyCache.loadedAt < POLICY_TTL_MS) {
    return policyCache.value;
  }
  let parsed: Policy = {};
  try {
    const raw = await getSiteSetting(POLICY_KEY);
    if (raw) {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object") parsed = obj as Policy;
    }
  } catch (e) {
    logger.warn("ai-copilot", `policy parse failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  policyCache = { value: parsed, loadedAt: Date.now() };
  return parsed;
}

function sanitizeRoles(roles: unknown, fallback: UserRole[]): UserRole[] {
  if (!Array.isArray(roles)) return fallback;
  const valid: UserRole[] = ["superadmin", "admin"];
  const out = roles.filter((r): r is UserRole => typeof r === "string" && (valid as string[]).includes(r));
  return out.length > 0 ? out : fallback;
}

function sanitizeThresholds(t: unknown, fallback: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = { ...fallback };
  if (t && typeof t === "object") {
    for (const [k, v] of Object.entries(t as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && Object.prototype.hasOwnProperty.call(fallback, k)) {
        out[k] = v;
      }
    }
  }
  return out;
}

export async function getEffectivePolicyFor(type: string): Promise<{
  allowedRoles: UserRole[];
  thresholds: Record<string, number>;
}> {
  const entry = WHITELIST[type];
  const fallbackRoles = entry?.defaultRoles ?? ALL_ADMIN_ROLES;
  const fallbackThresholds = entry?.defaultThresholds ?? {};
  const policy = await loadPolicy();
  const e = policy[type] ?? {};
  return {
    allowedRoles: sanitizeRoles(e.allowedRoles, fallbackRoles),
    thresholds: sanitizeThresholds(e.thresholds, fallbackThresholds),
  };
}

export async function listEffectivePolicy(): Promise<
  Array<{ type: string; allowedRoles: UserRole[]; thresholds: Record<string, number> }>
> {
  const out = [];
  for (const t of Object.keys(WHITELIST)) {
    out.push({ type: t, ...(await getEffectivePolicyFor(t)) });
  }
  return out;
}

export async function updatePolicy(input: Policy): Promise<Policy> {
  const cleaned: Policy = {};
  for (const [type, entry] of Object.entries(input ?? {})) {
    if (!WHITELIST[type] || !entry || typeof entry !== "object") continue;
    const w = WHITELIST[type];
    const next: PolicyEntry = {};
    if (entry.allowedRoles !== undefined) {
      next.allowedRoles = sanitizeRoles(entry.allowedRoles, w.defaultRoles);
    }
    if (entry.thresholds !== undefined) {
      next.thresholds = sanitizeThresholds(entry.thresholds, w.defaultThresholds ?? {});
    }
    cleaned[type] = next;
  }
  await upsertSiteSetting(POLICY_KEY, JSON.stringify(cleaned));
  policyCache = { value: cleaned, loadedAt: Date.now() };
  return cleaned;
}

export function listWhitelist(): Array<{
  type: string;
  label: string;
  description: string;
  defaultRoles: UserRole[];
  modifiableFields: string[];
  defaultThresholds: Record<string, number>;
}> {
  return Object.values(WHITELIST).map((w) => ({
    type: w.type,
    label: w.label,
    description: w.description,
    defaultRoles: w.defaultRoles,
    modifiableFields: w.modifiableFields ?? [],
    defaultThresholds: w.defaultThresholds ?? {},
  }));
}

export function getWhitelistEntry(type: string): WhitelistEntry | undefined {
  return WHITELIST[type];
}

// =====================================================================
// FORSLAGS-GENERATORER
// =====================================================================

interface SuggestionCandidate {
  type: string;
  contextKey: string | null;
  title: string;
  consequenceText: string;
  context: Record<string, unknown>;
  score: number;
}

async function generateLowStockSuggestions(): Promise<SuggestionCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("setup_restock_alert");
  const limit = thresholds.lowStockBelow ?? 10;
  const rows = await db
    .select({
      sku: productInventory.sku,
      name: productInventory.productName,
      qty: productInventory.stockQuantity,
    })
    .from(productInventory)
    .where(
      and(
        eq(productInventory.stockStatus, "instock"),
        sql`${productInventory.stockQuantity} < ${limit}`,
        eq(productInventory.manageStock, true),
      ),
    )
    .limit(25);
  if (rows.length === 0) return [];
  const skus = rows.map((r) => r.sku);
  const exampleNames = rows
    .slice(0, 3)
    .map((r) => `${r.name} (${r.qty} stk)`)
    .join(", ");
  return [
    {
      type: "setup_restock_alert",
      contextKey: `lowstock:${skus.sort().join(",")}`,
      title: `${rows.length} produkter har under ${limit} stk på lager`,
      consequenceText: `Markerer SKU-ene som "lavt lager" i Lager-fanen så de vises øverst. Eksempler: ${exampleNames}. Reverseres ved å fjerne markeringen.`,
      context: { skus },
      score: 60 + Math.min(40, rows.length),
    },
  ];
}

async function generateLowCtrCampaignSuggestions(): Promise<SuggestionCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("pause_low_ctr_campaign");
  const minSpend = thresholds.minSpendOere ?? 50000;
  const rows = await db
    .select({
      id: adCampaigns.id,
      name: adCampaigns.name,
      spend: adCampaigns.totalSpend,
      conv: adCampaigns.totalConversions,
    })
    .from(adCampaigns)
    .where(and(eq(adCampaigns.status, "active"), sql`${adCampaigns.totalSpend} > 0`))
    .limit(50);
  const candidates = rows.filter((r) => (r.spend ?? 0) > minSpend && (r.conv ?? 0) === 0);
  return candidates.slice(0, 5).map((r) => ({
    type: "pause_low_ctr_campaign",
    contextKey: `campaign:${r.id}`,
    title: `Kampanje '${r.name}' bruker penger uten konverteringer`,
    consequenceText: `Setter kampanje-status til 'paused'. Du kan starte den igjen ved å rulle tilbake innen 24 timer eller manuelt aktivere den.`,
    context: { campaignId: r.id, campaignName: r.name },
    score: 80,
  }));
}

async function generate5StarReviewSuggestions(): Promise<SuggestionCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("auto_approve_5star_reviews");
  const minBatch = thresholds.minBatch ?? 3;
  const rows = await db
    .select({ id: productReviews.id })
    .from(productReviews)
    .where(
      and(
        eq(productReviews.status, "pending"),
        eq(productReviews.rating, 5),
        isNull(productReviews.rejectionReason),
      ),
    )
    .limit(50);
  if (rows.length < minBatch) return [];
  const ids = rows.map((r) => r.id);
  return [
    {
      type: "auto_approve_5star_reviews",
      contextKey: `reviews:${ids.sort().join(",")}`,
      title: `${rows.length} ventende 5-stjerners anmeldelser uten flagg`,
      consequenceText: `Setter status='approved' på ${rows.length} anmeldelser. Reverseres ved å sette dem tilbake til 'pending' (synlighet på storefront fjernes).`,
      context: { reviewIds: ids },
      score: 50,
    },
  ];
}

async function generateFailedSubscriptionSuggestions(): Promise<SuggestionCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("flag_failed_subscriptions");
  const staleDays = Math.max(1, Math.floor(thresholds.staleDays ?? 7));
  const batchLimit = Math.min(
    HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
    Math.max(1, Math.floor(thresholds.batchLimit ?? 25)),
  );
  const rows = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(
      and(
        sql`${subscriptions.status} IN ('failed', 'payment-failed')`,
        sql`${subscriptions.updatedAt} < NOW() - INTERVAL '1 day' * ${staleDays}`,
      ),
    )
    .limit(batchLimit);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  return [
    {
      type: "flag_failed_subscriptions",
      contextKey: `failedsubs:${ids.sort().join(",")}`,
      title: `${rows.length} abonnementer med feilet betaling i ${staleDays}+ dager`,
      consequenceText: `Setter status='on-hold' på ${rows.length} abonnementer slik at vinn-tilbake-flow plukker dem opp. Reverseres ved å gjenopprette forrige status. Sender ikke e-post selv.`,
      context: { subscriptionIds: ids },
      score: 70,
    },
  ];
}

async function generateInkassoQueueSuggestions(): Promise<SuggestionCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("send_inkasso_notice");
  const batchLimit = Math.min(
    HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
    Math.max(1, Math.floor(thresholds.batchLimit ?? 25)),
  );
  // Hent fakturaer der reminder_1 er sendt og lov-fristen er passert,
  // men ingen inkasso_notice/handoff er sendt enda. Inkassoloven §9.
  const result = await db.execute<{ invoice_id: string }>(sql`
    SELECT DISTINCT r1.invoice_id FROM ${invoiceReminders} r1
    WHERE r1.kind = 'reminder_1'
      AND r1.due_by_law_at IS NOT NULL
      AND r1.due_by_law_at < NOW()
      AND NOT EXISTS (
        SELECT 1 FROM ${invoiceReminders} r2
        WHERE r2.invoice_id = r1.invoice_id
          AND r2.kind IN ('inkasso_notice', 'handoff')
      )
    ORDER BY r1.invoice_id
    LIMIT ${batchLimit}
  `);
  const ids = result.rows.map((r) => r.invoice_id);
  if (ids.length === 0) return [];
  return [
    {
      type: "send_inkasso_notice",
      contextKey: `inkasso:${ids.sort().join(",")}`,
      title: `${ids.length} fakturaer venter på inkasso-varsel (§9)`,
      consequenceText:
        `Oppretter inkasso-varsel (kø) på ${ids.length} fakturaer der lovens 14-dagers ` +
        `frist er ute. Ingen e-post sendes selv — outbox-flushen plukker opp varslene. ` +
        `Reverseres ved å slette kø-radene.`,
      context: { invoiceIds: ids },
      score: 75,
    },
  ];
}

async function generateReactivateSubscriptionSuggestions(): Promise<SuggestionCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("reactivate_cancelled_subscription");
  const lookback = Math.max(1, Math.floor(thresholds.lookbackDays ?? 30));
  const batchLimit = Math.min(
    HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
    Math.max(1, Math.floor(thresholds.batchLimit ?? 50)),
  );
  const rows = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(
      and(
        sql`${subscriptions.status} IN ('cancelled', 'canceled')`,
        sql`${subscriptions.cancelledDate} > NOW() - INTERVAL '1 day' * ${lookback}`,
        // Hopp over abonnementer som allerede har en aktiv winback-melding,
        // så samme abonnement ikke foreslås gang på gang.
        sql`NOT EXISTS (
          SELECT 1 FROM ${communicationLogs} cl
          WHERE cl.related_entity_type = 'subscription'
            AND cl.related_entity_id = ${subscriptions.id}
            AND cl.type = 'subscription_winback'
            AND cl.status IN ('queued', 'sent', 'bouncing', 'failed')
        )`,
      ),
    )
    .orderBy(desc(subscriptions.cancelledDate))
    .limit(batchLimit);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  return [
    {
      type: "reactivate_cancelled_subscription",
      contextKey: `winback:${ids.sort().join(",")}`,
      title: `${ids.length} kansellerte abonnementer kan vinnes tilbake`,
      consequenceText:
        `Køer en personlig vinn-tilbake-melding (med rabatt-tilbud) til ${ids.length} ` +
        `kunder som kansellerte de siste ${lookback} dagene. Ingen e-post sendes selv — ` +
        `outbox-flushen står for utsending. Reverseres ved å annullere kø-radene.`,
      context: { subscriptionIds: ids },
      score: 65,
    },
  ];
}

async function generateArticlesNeedingTranslationSuggestions(): Promise<SuggestionCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("flag_articles_for_translation");
  const batchLimit = Math.max(1, Math.floor(thresholds.batchLimit ?? 50));
  const rows = await db
    .select({ id: articles.id, title: articles.title })
    .from(articles)
    .where(
      and(
        eq(articles.status, "published"),
        isNull(articles.deletedAt),
        isNull(articles.reviewStatus),
        sql`(${articles.metaTitle} IS NULL OR ${articles.metaTitle} = ''
             OR ${articles.metaDescription} IS NULL OR ${articles.metaDescription} = '')`,
      ),
    )
    .limit(batchLimit);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const examples = rows.slice(0, 3).map((r) => `"${r.title}"`).join(", ");
  return [
    {
      type: "flag_articles_for_translation",
      contextKey: `articletranslate:${ids.sort().join(",")}`,
      title: `${rows.length} publiserte artikler mangler meta-felt for oversettelse`,
      consequenceText:
        `Setter reviewStatus='needs_translation' på ${rows.length} artikler så ` +
        `redaksjonen kan oversette/komplettere dem. Eksempler: ${examples}. ` +
        `Reverseres ved å fjerne flagget.`,
      context: { articleIds: ids },
      score: 45,
    },
  ];
}

const GENERATORS: Array<() => Promise<SuggestionCandidate[]>> = [
  generateLowStockSuggestions,
  generateLowCtrCampaignSuggestions,
  generate5StarReviewSuggestions,
  generateFailedSubscriptionSuggestions,
  generateInkassoQueueSuggestions,
  generateReactivateSubscriptionSuggestions,
  generateArticlesNeedingTranslationSuggestions,
];

export async function generateSuggestions(): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0;
  let skipped = 0;
  for (const gen of GENERATORS) {
    let candidates: SuggestionCandidate[] = [];
    try {
      candidates = await gen();
    } catch (e) {
      logger.warn("ai-copilot", `generator failed: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    for (const c of candidates) {
      try {
        const result = await db
          .insert(aiActionSuggestions)
          .values({
            type: c.type,
            contextKey: c.contextKey,
            title: c.title,
            consequenceText: c.consequenceText,
            context: c.context,
            score: c.score,
            status: "pending",
          })
          .onConflictDoNothing()
          .returning({ id: aiActionSuggestions.id });
        if (result.length > 0) inserted++;
        else skipped++;
      } catch (e) {
        logger.warn(
          "ai-copilot",
          `insert candidate failed: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  }
  return { inserted, skipped };
}

export async function getPendingSuggestions(limit = 5): Promise<AiActionSuggestion[]> {
  return db
    .select()
    .from(aiActionSuggestions)
    .where(eq(aiActionSuggestions.status, "pending"))
    .orderBy(desc(aiActionSuggestions.score), desc(aiActionSuggestions.createdAt))
    .limit(limit);
}

// =====================================================================
// UTFØR / AVVIS / REVERSER
// =====================================================================
// Hele løpet kjører i én transaksjon: claim av raden, side-effekt
// (handler bruker `tx`), audit-rad og status-oppdatering. Hvis noe i
// kjeden feiler ruller alt tilbake — vi får aldri en utført handling
// uten en audit-rad eller motsatt.

export async function executeSuggestion(opts: {
  id: string;
  adminUserId: string;
  adminRole: UserRole | null;
  ipAddress?: string | null;
  overrides?: Record<string, unknown>;
}): Promise<{ suggestion: AiActionSuggestion; reversalToken: string; message: string }> {
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(aiActionSuggestions)
      .set({ status: "executing", executedBy: opts.adminUserId, executedAt: new Date() })
      .where(
        and(eq(aiActionSuggestions.id, opts.id), eq(aiActionSuggestions.status, "pending")),
      )
      .returning();
    if (!claimed) {
      const [exists] = await tx
        .select({ status: aiActionSuggestions.status })
        .from(aiActionSuggestions)
        .where(eq(aiActionSuggestions.id, opts.id))
        .limit(1);
      if (!exists) throw new CopilotError("Forslaget finnes ikke", "not_found");
      throw new CopilotError(`Forslaget er allerede '${exists.status}'`, "wrong_status");
    }
    const entry = WHITELIST[claimed.type];
    if (!entry) {
      throw new CopilotError(
        `Handlings-typen '${claimed.type}' er ikke på copilot-whitelisten`,
        "not_whitelisted",
      );
    }
    const { allowedRoles, thresholds } = await getEffectivePolicyFor(claimed.type);
    assertRoleAllowed(allowedRoles, opts.adminRole);

    const filteredOverrides: Record<string, unknown> = {};
    if (opts.overrides && entry.modifiableFields) {
      for (const k of entry.modifiableFields) {
        if (Object.prototype.hasOwnProperty.call(opts.overrides, k)) {
          filteredOverrides[k] = opts.overrides[k];
        }
      }
    }
    const effectiveContext = {
      ...((claimed.context as Record<string, unknown>) ?? {}),
      ...filteredOverrides,
    };
    const suggestionForExec: AiActionSuggestion = { ...claimed, context: effectiveContext };

    let executionResult: ExecutionResult;
    try {
      executionResult = await entry.execute({
        tx,
        suggestion: suggestionForExec,
        adminUserId: opts.adminUserId,
        thresholds,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `execute failed for ${claimed.id}: ${msg}`);
      throw new CopilotError(msg, "execution_failed");
    }

    const reversalToken = randomBytes(16).toString("hex");
    const revertableUntil = new Date(Date.now() + REVERT_WINDOW_MS);

    const [auditRow] = await tx
      .insert(auditLogs)
      .values({
        adminUser: opts.adminUserId,
        action: `ai_copilot.${claimed.type}`,
        entityType: "ai_action_suggestion",
        entityId: claimed.id,
        ipAddress: opts.ipAddress ?? null,
        details: {
          aiSuggested: true,
          suggestionTitle: claimed.title,
          executionMessage: executionResult.message,
          reversalToken,
          revertableUntil: revertableUntil.toISOString(),
          whitelistType: claimed.type,
          adminRole: opts.adminRole,
          overrides: Object.keys(filteredOverrides).length > 0 ? filteredOverrides : undefined,
        },
      })
      .returning({ id: auditLogs.id });

    const [updated] = await tx
      .update(aiActionSuggestions)
      .set({
        status: "executed",
        reversalToken,
        revertPayload: executionResult.revertPayload ?? {},
        auditLogId: auditRow?.id ?? null,
        context: effectiveContext,
      })
      .where(eq(aiActionSuggestions.id, claimed.id))
      .returning();

    return { suggestion: updated, reversalToken, message: executionResult.message };
  });
}

export async function dismissSuggestion(opts: {
  id: string;
  adminUserId: string;
  adminRole: UserRole | null;
  ipAddress?: string | null;
}): Promise<AiActionSuggestion> {
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(aiActionSuggestions)
      .set({ status: "dismissed", dismissedAt: new Date(), executedBy: opts.adminUserId })
      .where(
        and(eq(aiActionSuggestions.id, opts.id), eq(aiActionSuggestions.status, "pending")),
      )
      .returning();
    if (!claimed) {
      const [exists] = await tx
        .select({ status: aiActionSuggestions.status })
        .from(aiActionSuggestions)
        .where(eq(aiActionSuggestions.id, opts.id))
        .limit(1);
      if (!exists) throw new CopilotError("Forslaget finnes ikke", "not_found");
      throw new CopilotError(`Forslaget er allerede '${exists.status}'`, "wrong_status");
    }
    await tx.insert(auditLogs).values({
      adminUser: opts.adminUserId,
      action: `ai_copilot.dismiss`,
      entityType: "ai_action_suggestion",
      entityId: claimed.id,
      ipAddress: opts.ipAddress ?? null,
      details: {
        aiSuggested: true,
        suggestionTitle: claimed.title,
        whitelistType: claimed.type,
        adminRole: opts.adminRole,
      },
    });
    return claimed;
  });
}

export async function revertSuggestion(opts: {
  id: string;
  reversalToken: string;
  adminUserId: string;
  adminRole: UserRole | null;
  ipAddress?: string | null;
}): Promise<{ suggestion: AiActionSuggestion; message: string }> {
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(aiActionSuggestions)
      .set({ status: "reverting" })
      .where(
        and(
          eq(aiActionSuggestions.id, opts.id),
          eq(aiActionSuggestions.status, "executed"),
          eq(aiActionSuggestions.reversalToken, opts.reversalToken),
        ),
      )
      .returning();
    if (!claimed) {
      const [exists] = await tx
        .select()
        .from(aiActionSuggestions)
        .where(eq(aiActionSuggestions.id, opts.id))
        .limit(1);
      if (!exists) throw new CopilotError("Forslaget finnes ikke", "not_found");
      if (exists.status !== "executed") {
        throw new CopilotError(
          `Bare utførte forslag kan reverseres (status='${exists.status}')`,
          "wrong_status",
        );
      }
      throw new CopilotError("Ugyldig reverserings-token", "bad_token");
    }
    if (!claimed.executedAt) {
      throw new CopilotError("Mangler tidspunkt for utføring", "missing_timestamp");
    }
    const ageMs = Date.now() - claimed.executedAt.getTime();
    if (ageMs > REVERT_WINDOW_MS) {
      throw new CopilotError("Reverserings-vinduet (24 timer) er utløpt", "window_expired");
    }
    const entry = WHITELIST[claimed.type];
    if (!entry) throw new CopilotError("Handlings-typen er ikke lenger støttet", "not_whitelisted");
    const { allowedRoles } = await getEffectivePolicyFor(claimed.type);
    assertRoleAllowed(allowedRoles, opts.adminRole);

    let revertResult: { message: string };
    try {
      revertResult = await entry.revert({
        tx,
        suggestion: claimed,
        revertPayload: (claimed.revertPayload as Record<string, unknown> | null) ?? {},
        adminUserId: opts.adminUserId,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `revert failed for ${claimed.id}: ${msg}`);
      throw new CopilotError(msg, "revert_failed");
    }

    const [updated] = await tx
      .update(aiActionSuggestions)
      .set({ status: "reverted", revertedAt: new Date() })
      .where(eq(aiActionSuggestions.id, claimed.id))
      .returning();

    await tx.insert(auditLogs).values({
      adminUser: opts.adminUserId,
      action: `ai_copilot.revert`,
      entityType: "ai_action_suggestion",
      entityId: claimed.id,
      ipAddress: opts.ipAddress ?? null,
      details: {
        aiSuggested: true,
        suggestionTitle: claimed.title,
        revertMessage: revertResult.message,
        whitelistType: claimed.type,
        originalAuditLogId: claimed.auditLogId,
        adminRole: opts.adminRole,
      },
    });

    return { suggestion: updated, message: revertResult.message };
  });
}

export function getHardLimits() {
  return HARD_LIMITS;
}

// =====================================================================
// FORHÅNDSVISNING (DRY-RUN)
// =====================================================================
// Kjører validerings-spørringene fra hver handler uten å skrive, slik at
// admin kan se hvor mange rader en justert handling vil påvirke før de
// trykker "Utfør med endringer". All overrides filtreres på samme måte
// som i executeSuggestion, så preview ser nøyaktig det samme settet som
// utføringen ville gjort.

export interface PreviewResult {
  count: number;
  examples: string[];
  warning?: string;
}

export async function previewSuggestion(opts: {
  id: string;
  adminRole: UserRole | null;
  overrides?: Record<string, unknown>;
}): Promise<PreviewResult> {
  const [row] = await db
    .select()
    .from(aiActionSuggestions)
    .where(eq(aiActionSuggestions.id, opts.id))
    .limit(1);
  if (!row) throw new CopilotError("Forslaget finnes ikke", "not_found");
  if (row.status !== "pending") {
    throw new CopilotError(
      `Forslaget er '${row.status}', kan ikke forhåndsvises`,
      "wrong_status",
    );
  }
  const entry = WHITELIST[row.type];
  if (!entry) {
    throw new CopilotError(
      `Handlings-typen '${row.type}' er ikke på copilot-whitelisten`,
      "not_whitelisted",
    );
  }
  const { allowedRoles, thresholds } = await getEffectivePolicyFor(row.type);
  assertRoleAllowed(allowedRoles, opts.adminRole);

  const filtered: Record<string, unknown> = {};
  if (opts.overrides && entry.modifiableFields) {
    for (const k of entry.modifiableFields) {
      if (Object.prototype.hasOwnProperty.call(opts.overrides, k)) {
        filtered[k] = opts.overrides[k];
      }
    }
  }
  const effectiveContext: Record<string, unknown> = {
    ...((row.context as Record<string, unknown>) ?? {}),
    ...filtered,
  };
  return runPreview(row.type, effectiveContext, thresholds);
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

async function runPreview(
  type: string,
  ctx: Record<string, unknown>,
  thresholds: Record<string, number>,
): Promise<PreviewResult> {
  switch (type) {
    case "setup_restock_alert": {
      const skus = asStringArray(ctx.skus);
      if (skus.length === 0) return { count: 0, examples: [], warning: "Ingen SKU-er oppgitt." };
      const limit = thresholds.lowStockBelow ?? 10;
      const rows = await db
        .select({
          sku: productInventory.sku,
          name: productInventory.productName,
          qty: productInventory.stockQuantity,
        })
        .from(productInventory)
        .where(
          and(
            inArray(productInventory.sku, skus),
            eq(productInventory.stockStatus, "instock"),
            eq(productInventory.manageStock, true),
            sql`${productInventory.stockQuantity} < ${limit}`,
          ),
        );
      return {
        count: rows.length,
        examples: rows.slice(0, 3).map((r) => `${r.name} (${r.qty} stk)`),
      };
    }
    case "pause_low_ctr_campaign": {
      const campaignId = typeof ctx.campaignId === "string" ? ctx.campaignId : null;
      if (!campaignId) return { count: 0, examples: [], warning: "Mangler campaignId." };
      const minSpend = thresholds.minSpendOere ?? 50000;
      const [c] = await db
        .select({
          name: adCampaigns.name,
          status: adCampaigns.status,
          spend: adCampaigns.totalSpend,
          conv: adCampaigns.totalConversions,
        })
        .from(adCampaigns)
        .where(eq(adCampaigns.id, campaignId))
        .limit(1);
      if (!c) return { count: 0, examples: [], warning: "Kampanjen finnes ikke lenger." };
      if (c.status !== "active") {
        return { count: 0, examples: [], warning: `Kampanje '${c.name}' har status '${c.status}'.` };
      }
      if ((c.spend ?? 0) <= minSpend || (c.conv ?? 0) > 0) {
        return {
          count: 0,
          examples: [],
          warning: `Kampanje '${c.name}' oppfyller ikke lenger pause-kriteriene.`,
        };
      }
      return { count: 1, examples: [c.name] };
    }
    case "auto_approve_5star_reviews": {
      const ids = asStringArray(ctx.reviewIds);
      if (ids.length === 0) return { count: 0, examples: [], warning: "Ingen anmeldelser oppgitt." };
      const rows = await db
        .select({ id: productReviews.id })
        .from(productReviews)
        .where(
          and(
            inArray(productReviews.id, ids),
            eq(productReviews.status, "pending"),
            eq(productReviews.rating, 5),
            isNull(productReviews.rejectionReason),
          ),
        );
      return { count: rows.length, examples: rows.slice(0, 3).map((r) => r.id) };
    }
    case "pause_subscription_proactive": {
      const id = typeof ctx.subscriptionId === "string" ? ctx.subscriptionId : null;
      if (!id) return { count: 0, examples: [], warning: "Mangler subscriptionId." };
      const [s] = await db
        .select({ id: subscriptions.id, status: subscriptions.status })
        .from(subscriptions)
        .where(eq(subscriptions.id, id))
        .limit(1);
      if (!s) return { count: 0, examples: [], warning: "Abonnementet finnes ikke." };
      if (s.status !== "active") {
        return { count: 0, examples: [], warning: `Abonnementet har status '${s.status}'.` };
      }
      return { count: 1, examples: [s.id] };
    }
    case "restock_alert_create": {
      const skus = asStringArray(ctx.skus);
      if (skus.length === 0) return { count: 0, examples: [], warning: "Ingen SKU-er oppgitt." };
      const rows = await db
        .select({ sku: productInventory.sku, name: productInventory.productName })
        .from(productInventory)
        .where(
          and(
            inArray(productInventory.sku, skus),
            eq(productInventory.stockStatus, "outofstock"),
            eq(productInventory.manageStock, true),
          ),
        );
      return { count: rows.length, examples: rows.slice(0, 3).map((r) => r.name) };
    }
    case "send_drop_off_discount": {
      const ids = asStringArray(ctx.dropoutIds);
      if (ids.length === 0) return { count: 0, examples: [], warning: "Ingen drop-off-profiler oppgitt." };
      const batchLimit = Math.min(
        HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
        Math.max(1, Math.floor(thresholds.batchLimit ?? 50)),
      );
      let warning: string | undefined;
      if (ids.length > batchLimit) warning = `Forslaget overstiger grensen (${batchLimit}).`;
      const rows = await db
        .select({ id: dropoutProfiles.id })
        .from(dropoutProfiles)
        .where(and(inArray(dropoutProfiles.id, ids), eq(dropoutProfiles.converted, false)));
      return { count: rows.length, examples: rows.slice(0, 3).map((r) => r.id), warning };
    }
    case "assign_review_response": {
      const ids = asStringArray(ctx.reviewIds);
      if (ids.length === 0) return { count: 0, examples: [], warning: "Ingen anmeldelser oppgitt." };
      const maxRating = Math.max(1, Math.min(5, Math.floor(thresholds.maxRating ?? 3)));
      const rows = await db
        .select({ id: productReviews.id })
        .from(productReviews)
        .where(
          and(
            inArray(productReviews.id, ids),
            eq(productReviews.status, "pending"),
            sql`${productReviews.rating} <= ${maxRating}`,
            isNull(productReviews.rejectionReason),
          ),
        );
      return { count: rows.length, examples: rows.slice(0, 3).map((r) => r.id) };
    }
    case "flag_failed_subscriptions": {
      const ids = asStringArray(ctx.subscriptionIds);
      if (ids.length === 0) return { count: 0, examples: [], warning: "Ingen abonnementer oppgitt." };
      const staleDays = Math.max(1, Math.floor(thresholds.staleDays ?? 7));
      let warning: string | undefined;
      if (ids.length > HARD_LIMITS.MAX_EMAIL_RECIPIENTS) {
        warning = `Forslaget overstiger hard grense på ${HARD_LIMITS.MAX_EMAIL_RECIPIENTS} kunder.`;
      }
      const rows = await db
        .select({ id: subscriptions.id })
        .from(subscriptions)
        .where(
          and(
            inArray(subscriptions.id, ids),
            sql`${subscriptions.status} IN ('failed', 'payment-failed')`,
            sql`${subscriptions.updatedAt} < NOW() - INTERVAL '1 day' * ${staleDays}`,
          ),
        );
      return { count: rows.length, examples: rows.slice(0, 3).map((r) => r.id), warning };
    }
    case "send_inkasso_notice": {
      const ids = asStringArray(ctx.invoiceIds);
      if (ids.length === 0) return { count: 0, examples: [], warning: "Ingen fakturaer oppgitt." };
      const batchLimit = Math.min(
        HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
        Math.max(1, Math.floor(thresholds.batchLimit ?? 25)),
      );
      let warning: string | undefined;
      if (ids.length > batchLimit) warning = `Forslaget overstiger grensen (${batchLimit}).`;
      const idsList = sql.join(ids.map((i) => sql`${i}`), sql`, `);
      const result = await db.execute<{ invoice_id: string }>(sql`
        SELECT DISTINCT r1.invoice_id FROM ${invoiceReminders} r1
        WHERE r1.invoice_id IN (${idsList})
          AND r1.kind = 'reminder_1'
          AND r1.due_by_law_at IS NOT NULL
          AND r1.due_by_law_at < NOW()
          AND NOT EXISTS (
            SELECT 1 FROM ${invoiceReminders} r2
            WHERE r2.invoice_id = r1.invoice_id
              AND r2.kind IN ('inkasso_notice', 'handoff')
          )
      `);
      return {
        count: result.rows.length,
        examples: result.rows.slice(0, 3).map((r) => r.invoice_id),
        warning,
      };
    }
    case "reactivate_cancelled_subscription": {
      const ids = asStringArray(ctx.subscriptionIds);
      if (ids.length === 0) return { count: 0, examples: [], warning: "Ingen abonnementer oppgitt." };
      const batchLimit = Math.min(
        HARD_LIMITS.MAX_EMAIL_RECIPIENTS,
        Math.max(1, Math.floor(thresholds.batchLimit ?? 50)),
      );
      let warning: string | undefined;
      if (ids.length > batchLimit) warning = `Forslaget overstiger grensen (${batchLimit}).`;
      const lookback = Math.max(1, Math.floor(thresholds.lookbackDays ?? 30));
      const rows = await db
        .select({ id: subscriptions.id })
        .from(subscriptions)
        .where(
          and(
            inArray(subscriptions.id, ids),
            sql`${subscriptions.status} IN ('cancelled', 'canceled')`,
            sql`${subscriptions.cancelledDate} > NOW() - INTERVAL '1 day' * ${lookback}`,
            sql`NOT EXISTS (
              SELECT 1 FROM ${communicationLogs} cl
              WHERE cl.related_entity_type = 'subscription'
                AND cl.related_entity_id = ${subscriptions.id}
                AND cl.type = 'subscription_winback'
                AND cl.status IN ('queued', 'sent', 'bouncing', 'failed')
            )`,
          ),
        );
      return { count: rows.length, examples: rows.slice(0, 3).map((r) => r.id), warning };
    }
    case "auto_assign_review": {
      return {
        count: 0,
        examples: [],
        warning: "Auto-tildeling utføres av scheduleren og kan ikke forhåndsvises manuelt.",
      };
    }
    case "flag_articles_for_translation": {
      const ids = asStringArray(ctx.articleIds);
      if (ids.length === 0) return { count: 0, examples: [], warning: "Ingen artikler oppgitt." };
      const batchLimit = Math.max(1, Math.floor(thresholds.batchLimit ?? 50));
      let warning: string | undefined;
      if (ids.length > batchLimit) warning = `Forslaget overstiger grensen (${batchLimit}).`;
      const rows = await db
        .select({ id: articles.id, title: articles.title })
        .from(articles)
        .where(
          and(
            inArray(articles.id, ids),
            eq(articles.status, "published"),
            isNull(articles.deletedAt),
            sql`(${articles.metaTitle} IS NULL OR ${articles.metaTitle} = ''
                 OR ${articles.metaDescription} IS NULL OR ${articles.metaDescription} = '')`,
            isNull(articles.reviewStatus),
          ),
        );
      return {
        count: rows.length,
        examples: rows.slice(0, 3).map((r) => `"${r.title}"`),
        warning,
      };
    }
    default:
      return {
        count: 0,
        examples: [],
        warning: "Forhåndsvisning er ikke støttet for denne handlings-typen.",
      };
  }
}
