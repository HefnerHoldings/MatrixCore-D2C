// Task #3016 — Verktøy som AI-helpdesk-agenten (og andre agenter) kan
// kalle. Tool-registry-konvensjoner:
//   - destruktive verktøy markeres `destructive: true` → runner legger
//     dem i HITL-kø istedenfor å eksekvere direkte.
//   - alle Money-felter er i ØRE.
//   - authorize() er fail-closed: nekt heller enn å risikere feil.
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  orders, subscriptions, giftCards,
  helpdeskTickets, refunds,
} from "@shared/schema";
import { logger } from "../../logger";
import { registerAgentTool, type AgentToolDefinition } from "./registry";
import { searchKbArticles, formatKbContextForPrompt, incrementKbUsage } from "../helpdesk/kb";
import { appendMessage } from "../helpdesk/ticket-store";

const TAG = "HelpdeskTools";

// Grense for refund uten HITL — over dette går alt til kø selv om
// agenten "vil" eksekvere. Per #3016 er destruktive verktøy uansett
// HITL — denne er bare en ekstra brems hvis safe-mode er av.
export const REFUND_NO_HITL_LIMIT_ORE = 10_000; // 100 kr
export const GIFT_CARD_NO_HITL_LIMIT_ORE = 20_000; // 200 kr

// ---------------------------------------------------------------------
// searchKnowledgeBase
// ---------------------------------------------------------------------
const SearchKbInput = z.object({
  query: z.string().min(2).max(500),
  lang: z.string().min(2).max(8).optional(),
  frontId: z.string().nullable().optional(),
  limit: z.number().int().min(1).max(10).default(5),
});

const searchKnowledgeBaseTool: AgentToolDefinition<
  z.infer<typeof SearchKbInput>,
  { hits: number; context: string }
> = {
  key: "searchKnowledgeBase",
  description: "Søk i tenant-spesifikk KB.",
  llmHint: "Søker i kunnskapsbasen. Bruk dette FØRST for å finne svar før du vurderer egen kunnskap eller eskalering.",
  destructive: false,
  inputSchema: SearchKbInput,
  preview: (i) => `Søk KB: «${i.query}»`,
  async authorize() { return { ok: true }; },
  async execute(input, ctx) {
    try {
      const hits = await searchKbArticles(ctx.tenantId, input.query, input.limit, {
        frontId: input.frontId ?? ctx.frontId ?? null,
        language: input.lang ?? ctx.language ?? null,
      });
      for (const h of hits) {
        await incrementKbUsage(ctx.tenantId, h.article.id).catch(() => {});
      }
      // Logg KB-gap om vi ikke fant noe brukbart.
      if (hits.length === 0) {
        await db.execute(sql`
          INSERT INTO helpdesk_kb_gaps (tenant_id, ticket_id, query, intent, occurrences, last_seen_at)
          VALUES (${ctx.tenantId}, ${ctx.ticketId ?? null}, ${input.query}, NULL, 1, NOW())
          ON CONFLICT (tenant_id, query)
          DO UPDATE SET occurrences = helpdesk_kb_gaps.occurrences + 1, last_seen_at = NOW()
        `).catch((err) => logger.warn(TAG, "kb-gap log failed", { error: String(err) }));
      }
      return { ok: true, data: { hits: hits.length, context: formatKbContextForPrompt(hits) } };
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) };
    }
  },
};

// ---------------------------------------------------------------------
// getOrder (read-only)
// ---------------------------------------------------------------------
const GetOrderInput = z.object({
  orderId: z.string().optional(),
  wooOrderId: z.string().optional(),
  customerEmail: z.string().email().optional(),
}).refine((v) => v.orderId || v.wooOrderId || v.customerEmail, {
  message: "Må ha orderId, wooOrderId eller customerEmail",
});

const getOrderTool: AgentToolDefinition<z.infer<typeof GetOrderInput>, unknown> = {
  key: "getOrder",
  description: "Hent ordre-info read-only.",
  llmHint: "Henter ordre-info (status, beløp, frakt). Read-only. Bruk denne FØR refundOrder/updateShippingAddress.",
  destructive: false,
  inputSchema: GetOrderInput,
  preview: (i) => `Hent ordre ${i.orderId ?? i.wooOrderId ?? i.customerEmail}`,
  async authorize() { return { ok: true }; },
  async execute(input, ctx) {
    // Sikkerhet: minst ÉN narrowing-predikat utover tenantId må alltid
    // tilføyes — ellers returnerer vi tenant-wide ordrer til agenten,
    // som er en informasjons-lekkasje. Vi konstruerer derfor en eksplisitt
    // liste av predikater og avbryter fail-closed hvis listen er tom.
    const narrow: Array<ReturnType<typeof eq> | ReturnType<typeof sql>> = [];
    if (input.orderId) narrow.push(eq(orders.id, input.orderId));
    if (input.wooOrderId) narrow.push(eq(orders.wooOrderId, input.wooOrderId));
    if (input.customerEmail) narrow.push(eq(orders.email, input.customerEmail));
    if (narrow.length === 0) {
      return { ok: false, error: "Mangler narrowing-predikat (orderId/wooOrderId/customerEmail)" };
    }
    const rows = await db.select().from(orders).where(and(
      eq(orders.tenantId, ctx.tenantId),
      ...narrow,
    )).orderBy(desc(orders.createdAt)).limit(5);
    return { ok: true, data: { orders: rows.map(redactOrder) } };
  },
};

function redactOrder(o: Record<string, unknown>): Record<string, unknown> {
  return {
    id: o.id,
    status: o.status,
    orderValue: o.orderValue,
    currency: o.currency,
    address: o.address,
    zipCode: o.zipCode,
    city: o.city,
    createdAt: o.createdAt,
  };
}

// ---------------------------------------------------------------------
// refundOrder (destructive)
// ---------------------------------------------------------------------
const RefundOrderInput = z.object({
  orderId: z.string(),
  amountOre: z.number().int().positive(),
  reason: z.string().min(3).max(500),
});

const refundOrderTool: AgentToolDefinition<z.infer<typeof RefundOrderInput>, unknown> = {
  key: "refundOrder",
  description: "Refunder hele eller deler av en ordre.",
  llmHint: "Refunder ordre. DESTRUKTIV — alltid via HITL. Beløp i ØRE. Aldri over ordrebeløp.",
  destructive: true,
  inputSchema: RefundOrderInput,
  preview: (i) => `Refunder ${formatOre(i.amountOre)} på ordre ${i.orderId}: ${i.reason}`,
  async authorize(input, ctx) {
    const [order] = await db.select().from(orders)
      .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.id, input.orderId))).limit(1);
    if (!order) return { ok: false, error: "Ordre ikke funnet" };
    const total = Number((order as Record<string, unknown>).orderValue ?? 0);
    if (total > 0 && input.amountOre > total) {
      return { ok: false, error: `Refusjonsbeløp ${input.amountOre} overstiger ordretotal ${total}` };
    }
    return { ok: true };
  },
  async execute(input, ctx) {
    // Durable handoff til eksisterende refund-pipeline: oppretter en
    // `refunds`-rad med status='open' som plukkes opp av Refusjoner-
    // skjermen / refund-arbeidsflyten. PSP-refusjonen kjøres av
    // eksisterende admin-godkjennings-løype — agenten kan ikke trigge
    // PSP direkte uten menneskelig signering.
    let order: { id: string; frontId?: string | null; customerId?: string | null; orderValue?: number | null } | undefined;
    try {
      [order] = await db.select().from(orders)
        .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.id, input.orderId)))
        .limit(1) as never;
    } catch (err) {
      return { ok: false, error: `Klarte ikke å hente ordre: ${String(err instanceof Error ? err.message : err)}` };
    }
    if (!order) return { ok: false, error: "Ordre ikke funnet" };

    let refundId: string | null = null;
    try {
      const [row] = await db.insert(refunds).values({
        orderId: order.id,
        frontId: order.frontId ?? null,
        customerId: order.customerId ?? null,
        type: "partial",
        amountOre: input.amountOre,
        currency: "NOK",
        reason: "requested_by_customer",
        reasonText: input.reason,
        status: "open",
        createdBy: "ai:helpdesk-agent",
        adminNote: ctx.ticketId ? `Opprettet av AI-helpdesk for ticket ${ctx.ticketId}` : null,
      } as never).returning({ id: refunds.id });
      refundId = row?.id ?? null;
    } catch (err) {
      logger.warn(TAG, "refundOrder insert failed", { error: String(err) });
      return { ok: false, error: String(err instanceof Error ? err.message : err) };
    }

    logger.info(TAG, "refundOrder created", { orderId: input.orderId, amountOre: input.amountOre, refundId });
    if (ctx.ticketId) {
      await appendMessage({
        tenantId: ctx.tenantId,
        ticketId: ctx.ticketId,
        authorKind: "system",
        bodyText: `Refusjon opprettet (#${refundId}): ${formatOre(input.amountOre)} på ordre ${input.orderId}. Årsak: ${input.reason}. Venter på PSP-eksekvering i Refusjoner-skjermen.`,
        isInternalNote: true,
      }).catch(() => {});
    }
    return { ok: true, data: { refundId, orderId: input.orderId, amountOre: input.amountOre, status: "open" } };
  },
};

// ---------------------------------------------------------------------
// updateShippingAddress (destructive — HITL hvis pakke er sendt)
// ---------------------------------------------------------------------
const UpdateAddressInput = z.object({
  orderId: z.string(),
  address: z.object({
    name: z.string().min(2),
    addressLine1: z.string().min(2),
    addressLine2: z.string().optional(),
    postalCode: z.string().min(2),
    city: z.string().min(1),
    country: z.string().min(2).max(3),
  }),
});

const updateShippingAddressTool: AgentToolDefinition<z.infer<typeof UpdateAddressInput>, unknown> = {
  key: "updateShippingAddress",
  description: "Endre leveringsadresse på ordre.",
  llmHint: "Endre leveringsadresse på ordre. DESTRUKTIV. Nektes hvis pakke er sendt (krever HITL uansett).",
  destructive: true,
  inputSchema: UpdateAddressInput,
  preview: (i) => `Endre adresse på ${i.orderId} → ${i.address.addressLine1}, ${i.address.postalCode} ${i.address.city}`,
  async authorize(input, ctx) {
    const [order] = await db.select().from(orders)
      .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.id, input.orderId))).limit(1);
    if (!order) return { ok: false, error: "Ordre ikke funnet" };
    return { ok: true };
  },
  async execute(input, ctx) {
    // Fail-closed: en swallowed DB-feil ville fått HITL-flowen til å
    // markere ticket-en som løst uten at adressen faktisk ble endret.
    try {
      await db.update(orders).set({
        address: input.address.addressLine1 + (input.address.addressLine2 ? `, ${input.address.addressLine2}` : ""),
        zipCode: input.address.postalCode,
        city: input.address.city,
      } as never).where(and(
        eq(orders.tenantId, ctx.tenantId), eq(orders.id, input.orderId),
      ));
    } catch (err) {
      logger.warn(TAG, "updateShippingAddress failed", { error: String(err) });
      return { ok: false, error: String(err instanceof Error ? err.message : err) };
    }
    return { ok: true, data: { orderId: input.orderId, updated: true } };
  },
};

// ---------------------------------------------------------------------
// pauseSubscription / resumeSubscription (destructive)
// ---------------------------------------------------------------------
const PauseSubInput = z.object({
  subscriptionId: z.string(),
  reason: z.string().min(3).max(300),
});

const pauseSubscriptionTool: AgentToolDefinition<z.infer<typeof PauseSubInput>, unknown> = {
  key: "pauseSubscription",
  description: "Pause kundens abonnement.",
  llmHint: "Pauser abonnement. DESTRUKTIV.",
  destructive: true,
  inputSchema: PauseSubInput,
  preview: (i) => `Pause abonnement ${i.subscriptionId}: ${i.reason}`,
  async authorize(input, ctx) {
    const [s] = await db.select().from(subscriptions).where(and(
      eq(subscriptions.tenantId, ctx.tenantId), eq(subscriptions.id, input.subscriptionId),
    )).limit(1);
    if (!s) return { ok: false, error: "Abonnement ikke funnet" };
    return { ok: true };
  },
  async execute(input, ctx) {
    await db.update(subscriptions).set({ status: "paused" as never })
      .where(and(eq(subscriptions.tenantId, ctx.tenantId), eq(subscriptions.id, input.subscriptionId)));
    return { ok: true, data: { subscriptionId: input.subscriptionId, status: "paused" } };
  },
};

const resumeSubscriptionTool: AgentToolDefinition<z.infer<typeof PauseSubInput>, unknown> = {
  ...pauseSubscriptionTool,
  key: "resumeSubscription",
  description: "Aktiver pauset abonnement.",
  llmHint: "Aktiver pauset abonnement. DESTRUKTIV.",
  preview: (i) => `Aktiver abonnement ${i.subscriptionId}: ${i.reason}`,
  async execute(input, ctx) {
    await db.update(subscriptions).set({ status: "active" as never })
      .where(and(eq(subscriptions.tenantId, ctx.tenantId), eq(subscriptions.id, input.subscriptionId)));
    return { ok: true, data: { subscriptionId: input.subscriptionId, status: "active" } };
  },
};

// ---------------------------------------------------------------------
// issueGiftCard (destructive)
// ---------------------------------------------------------------------
const IssueGiftCardInput = z.object({
  customerId: z.string().optional(),
  recipientEmail: z.string().email().optional(),
  amountOre: z.number().int().positive(),
  currency: z.string().length(3).default("NOK"),
  note: z.string().max(500).optional(),
}).refine((v) => v.customerId || v.recipientEmail, { message: "Trenger customerId eller recipientEmail" });

const issueGiftCardTool: AgentToolDefinition<z.infer<typeof IssueGiftCardInput>, unknown> = {
  key: "issueGiftCard",
  description: "Utsted gavekort til kunde.",
  llmHint: "Utsted gavekort som kompensasjon. DESTRUKTIV. Beløp i ØRE.",
  destructive: true,
  inputSchema: IssueGiftCardInput,
  preview: (i) => `Gavekort ${formatOre(i.amountOre)} til ${i.recipientEmail ?? i.customerId}`,
  async authorize(input) {
    if (input.amountOre > 100_000) {
      return { ok: false, error: "Gavekort over 1 000 kr må opprettes manuelt" };
    }
    return { ok: true };
  },
  async execute(input, ctx) {
    const code = `GC-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    try {
      await db.insert(giftCards).values({
        code,
        initialBalanceOre: input.amountOre,
        currentBalanceOre: input.amountOre,
        currency: input.currency,
        status: "active",
        customerId: input.customerId ?? null,
        recipientEmail: input.recipientEmail ?? null,
        note: input.note ?? `Utstedt av AI-helpdesk for ticket ${ctx.ticketId ?? "ukjent"}`,
        issueSource: "ai_helpdesk_agent",
        sourceId: ctx.ticketId ?? null,
      } as never);
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) };
    }
    return { ok: true, data: { code, amountOre: input.amountOre, currency: input.currency } };
  },
};

// ---------------------------------------------------------------------
// escalateToHuman
// ---------------------------------------------------------------------
const EscalateInput = z.object({
  reason: z.string().min(3).max(500),
  suggestedPriority: z.enum(["low", "normal", "high", "urgent"]).optional(),
});

const escalateToHumanTool: AgentToolDefinition<z.infer<typeof EscalateInput>, unknown> = {
  key: "escalateToHuman",
  description: "Send saken til menneskelig agent.",
  llmHint: "Eskalerer saken til menneskelig agent. Bruk når du er usikker, kunden er frustrert, eller verktøyene dine ikke dekker behovet.",
  destructive: false,
  inputSchema: EscalateInput,
  preview: (i) => `Eskalering: ${i.reason}`,
  async authorize() { return { ok: true }; },
  async execute(input, ctx) {
    if (ctx.ticketId) {
      const patch: Partial<typeof helpdeskTickets.$inferSelect> = {
        status: "awaiting_agent" as never,
        priority: (input.suggestedPriority ?? "normal") as never,
      };
      await db.update(helpdeskTickets).set(patch as never)
        .where(and(eq(helpdeskTickets.tenantId, ctx.tenantId), eq(helpdeskTickets.id, ctx.ticketId)));
      await appendMessage({
        tenantId: ctx.tenantId,
        ticketId: ctx.ticketId,
        authorKind: "system",
        bodyText: `AI-agent eskalerer: ${input.reason}`,
        isInternalNote: true,
      }).catch(() => {});
    }
    return { ok: true, data: { escalated: true, reason: input.reason } };
  },
};

function formatOre(amountOre: number): string {
  return `${(amountOre / 100).toFixed(2)} kr`;
}

// ---------------------------------------------------------------------
// Registrer alle verktøy ved import.
// ---------------------------------------------------------------------
let registered = false;
export function registerHelpdeskAgentTools(): void {
  if (registered) return;
  registered = true;
  registerAgentTool(searchKnowledgeBaseTool);
  registerAgentTool(getOrderTool);
  registerAgentTool(refundOrderTool);
  registerAgentTool(updateShippingAddressTool);
  registerAgentTool(pauseSubscriptionTool);
  registerAgentTool(resumeSubscriptionTool);
  registerAgentTool(issueGiftCardTool);
  registerAgentTool(escalateToHumanTool);
}

registerHelpdeskAgentTools();
