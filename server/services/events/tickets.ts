// Task #2298 — Event-billett-utstedelse + skanning.

import { db } from "../../db";
import { and, eq, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  events,
  ticketTypes,
  tickets,
  type Ticket,
  type TicketType,
} from "@shared/schema";
import { logger } from "../../logger";
import { verifyPaymentIntent } from "../booking/payments";

const TAG = "EventTickets";

function qrToken(): string {
  return randomBytes(32).toString("base64url");
}

export interface IssueTicketInput {
  ticketTypeId: string;
  holderName: string;
  holderEmail: string;
  customerId?: string | null;
  seasonPassId?: string | null;
  // Required when ticket-type pris > 0 (med mindre bypassPaymentRequirement).
  // Brukes som replay-vakt: ingen ny billett kan utstedes på en intent
  // som allerede er konsumert (sjekkes i issueTicketsForIntent).
  stripePaymentIntentId?: string | null;
  // Tenant-scope-vakt: ticket må tilhøre dette tenantet.
  enforceTenantId?: string;
  // Admin/comp-billett — hopper over Stripe-prepayment-krav.
  // Settes av issueTicketsForIntent etter at intent + total-pris er
  // verifisert ÉN gang (purchase-level, ikke per-billett).
  bypassPaymentRequirement?: boolean;
}

// Felles purchase-level utstedelse: verifiserer intent ÉN gang for
// hele kjøpet (amount >= priceOre * quantity), sjekker at intent ikke
// allerede er konsumert (anti-replay), og utsteder så `quantity`
// billetter med `bypassPaymentRequirement` slik at hver enkelt
// utstedelse ikke re-verifiserer.
export async function issueTicketsForIntent(opts: {
  ticketTypeId: string;
  holderName: string;
  holderEmail: string;
  quantity: number;
  customerId?: string | null;
  enforceTenantId?: string;
  stripePaymentIntentId?: string | null;
  bypassPaymentRequirement?: boolean;
}): Promise<Ticket[]> {
  if (opts.quantity < 1) throw new Error("quantity_must_be_positive");
  const [tt] = await db.select().from(ticketTypes).where(eq(ticketTypes.id, opts.ticketTypeId)).limit(1);
  if (!tt) throw new Error("ticket_type_not_found");
  const requiresPayment = !opts.bypassPaymentRequirement && tt.priceOre > 0;
  if (requiresPayment) {
    if (!opts.stripePaymentIntentId) throw new Error("payment_required");
    // Anti-replay: intent kan ikke gjenbrukes for å lage flere billetter
    // utover dette kjøpet.
    const existing = await db
      .select({ id: tickets.id })
      .from(tickets)
      .where(eq(tickets.stripePaymentIntentId, opts.stripePaymentIntentId))
      .limit(1);
    if (existing.length > 0) throw new Error("payment_intent_already_consumed");
    await verifyPaymentIntent({
      intentId: opts.stripePaymentIntentId,
      expectedMetadata: {
        kind: "ticket_purchase",
        ticketTypeId: tt.id,
        quantity: String(opts.quantity),
      },
      minAmountOre: tt.priceOre * opts.quantity,
    });
  }
  const issued: Ticket[] = [];
  for (let i = 0; i < opts.quantity; i++) {
    const t = await issueTicket({
      ticketTypeId: opts.ticketTypeId,
      holderName: opts.holderName,
      holderEmail: opts.holderEmail,
      customerId: opts.customerId ?? null,
      enforceTenantId: opts.enforceTenantId,
      stripePaymentIntentId: opts.stripePaymentIntentId ?? null,
      bypassPaymentRequirement: true, // verifisert allerede over
    });
    issued.push(t);
  }
  return issued;
}

export async function issueTicket(input: IssueTicketInput): Promise<Ticket> {
  // Hent + verifiser ticket-type + event UTENFOR transaksjon, så vi
  // kan kalle Stripe (nettverk) før vi åpner DB-tx.
  const [tt] = await db.select().from(ticketTypes).where(eq(ticketTypes.id, input.ticketTypeId)).limit(1);
  if (!tt) throw new Error("ticket_type_not_found");
  if (!tt.isActive) throw new Error("ticket_type_inactive");
  const now = new Date();
  if (tt.salesOpenAt && tt.salesOpenAt > now) throw new Error("sales_not_open");
  if (tt.salesCloseAt && tt.salesCloseAt < now) throw new Error("sales_closed");
  if (tt.maxQuantity > 0 && tt.soldQuantity >= tt.maxQuantity) throw new Error("sold_out");

  const [ev] = await db.select().from(events).where(eq(events.id, tt.eventId)).limit(1);
  if (!ev) throw new Error("event_not_found");
  if (ev.status !== "published") throw new Error("event_not_published");
  if (input.enforceTenantId && ev.tenantId !== input.enforceTenantId) {
    throw new Error("event_not_found");
  }

  // Stripe-prepayment-vakt: krev intent for betalte billetter MED MINDRE
  // kalleren har bekreftet purchase-level (issueTicketsForIntent).
  const requiresPayment = !input.bypassPaymentRequirement && tt.priceOre > 0;
  if (requiresPayment) {
    if (!input.stripePaymentIntentId) throw new Error("payment_required");
    await verifyPaymentIntent({
      intentId: input.stripePaymentIntentId,
      expectedMetadata: { kind: "ticket_purchase", ticketTypeId: tt.id },
      minAmountOre: tt.priceOre,
    });
  }

  return db.transaction(async (tx) => {

    // Reserver kapasitet (atomic increment).
    const [bumped] = await tx
      .update(ticketTypes)
      .set({ soldQuantity: sql`${ticketTypes.soldQuantity} + 1` })
      .where(
        and(
          eq(ticketTypes.id, tt.id),
          tt.maxQuantity > 0
            ? sql`${ticketTypes.soldQuantity} < ${ticketTypes.maxQuantity}`
            : sql`true`,
        ),
      )
      .returning();
    if (!bumped) throw new Error("sold_out");

    const [created] = await tx
      .insert(tickets)
      .values({
        ticketTypeId: tt.id,
        eventId: tt.eventId,
        customerId: input.customerId ?? null,
        seasonPassId: input.seasonPassId ?? null,
        holderName: input.holderName,
        holderEmail: input.holderEmail,
        qrToken: qrToken(),
        status: "valid",
        pricePaidOre: tt.priceOre,
        stripePaymentIntentId: input.stripePaymentIntentId ?? null,
      })
      .returning();
    logger.info(TAG, `Billett utstedt: ${created.id}`, { eventId: ev.id, type: tt.name });
    return created;
  });
}

export interface ScanResult {
  ok: boolean;
  status: "ok" | "already_scanned" | "invalid" | "cancelled" | "wrong_event";
  ticket?: Ticket;
  scannedAt?: Date;
}

export async function scanTicket(qr: string, opts: { eventId?: string; userId?: string | null } = {}): Promise<ScanResult> {
  const [t] = await db.select().from(tickets).where(eq(tickets.qrToken, qr)).limit(1);
  if (!t) return { ok: false, status: "invalid" };
  if (opts.eventId && t.eventId !== opts.eventId) return { ok: false, status: "wrong_event", ticket: t };
  if (t.status === "cancelled" || t.status === "refunded") return { ok: false, status: "cancelled", ticket: t };
  if (t.status === "scanned") return { ok: false, status: "already_scanned", ticket: t, scannedAt: t.scannedAt ?? undefined };

  const now = new Date();
  const [updated] = await db
    .update(tickets)
    .set({ status: "scanned", scannedAt: now, scannedByUserId: opts.userId ?? null })
    .where(and(eq(tickets.id, t.id), eq(tickets.status, "valid")))
    .returning();
  if (!updated) {
    // Race — noen scannet samtidig.
    const [reread] = await db.select().from(tickets).where(eq(tickets.id, t.id)).limit(1);
    return { ok: false, status: "already_scanned", ticket: reread, scannedAt: reread?.scannedAt ?? undefined };
  }
  return { ok: true, status: "ok", ticket: updated, scannedAt: now };
}
