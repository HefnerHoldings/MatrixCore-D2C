// Task #2441 (Kategori D) — Hooks for B2B-gates i checkout.
//
// `enforceB2bGates` skal kalles fra checkout-pipelinen ELLER fra storefront-
// B2B-routes før vi forsøker å opprette en ordre. Den returnerer en av:
//   - { decision: 'allow' }                 → fortsett som vanlig
//   - { decision: 'requires_approval', approvalId } → opprett purchase_approval
//   - { decision: 'blocked', reason }       → kreditt-grense brutt
//
// Vi gjenbruker `evaluateCreditForOrder` (Task #2377) for kreditt-logikken
// og `business_accounts.approvalThresholdOre` for godkjennings-terskelen.

import { eq, and, or, gte, ne } from "drizzle-orm";
import { db } from "../../db";
import { businessAccounts, businessUsers, purchaseApprovals, adminNotifications, customers } from "@shared/schema";
import { evaluateCreditForOrder } from "./credit";
import { writeRfqAudit } from "./rfq-audit";
import { logger } from "../../logger";

export type B2bGateDecision =
  | { decision: "allow" }
  | { decision: "requires_approval"; approvalId: string; reason: string }
  | { decision: "blocked"; reason: string };

export interface EnforceB2bGatesInput {
  businessAccountId: string;
  /** Customer-ID som faktisk legger inn ordren. */
  requestingCustomerId: string;
  amountOre: number;
  currency?: string;
  cartSnapshot: Record<string, unknown>;
  purchaseOrderRef?: string | null;
  tenantId: string;
}

export async function enforceB2bGates(input: EnforceB2bGatesInput): Promise<B2bGateDecision> {
  const [account] = await db.select().from(businessAccounts)
    .where(and(eq(businessAccounts.id, input.businessAccountId), eq(businessAccounts.tenantId, input.tenantId)))
    .limit(1);
  if (!account) {
    return { decision: "blocked", reason: "Bedriftskonto ikke funnet" };
  }
  if (account.status === "suspended") {
    return { decision: "blocked", reason: "Bedriftskonto er suspendert" };
  }

  // 1) Kreditt-gate (kjøres alltid).
  const credit = await evaluateCreditForOrder({
    businessAccountId: input.businessAccountId,
    amountOre: input.amountOre,
  });
  if (!credit.allowed) {
    await writeRfqAudit({
      tenantId: input.tenantId,
      action: "credit.gate_triggered",
      actorCustomerId: input.requestingCustomerId,
      details: {
        businessAccountId: input.businessAccountId,
        amountOre: input.amountOre,
        reason: credit.reason ?? "credit_limit_exceeded",
      },
    });
    return { decision: "blocked", reason: credit.reason ?? "Kreditt-grensen er overskredet" };
  }

  // 2) Godkjennings-gate (terskel + brukerens egen fullmakt).
  const threshold = account.approvalThresholdOre;
  if (threshold > 0 && input.amountOre >= threshold) {
    // Sjekk om denne brukeren har personlig fullmakt over terskelen.
    const [bu] = await db.select().from(businessUsers)
      .where(and(
        eq(businessUsers.businessAccountId, input.businessAccountId),
        eq(businessUsers.customerId, input.requestingCustomerId),
      )).limit(1);
    const personalLimit = bu?.canApproveAboveOre ?? 0;
    if (personalLimit < input.amountOre) {
      // Opprett pending approval.
      const [approval] = await db.insert(purchaseApprovals).values({
        businessAccountId: input.businessAccountId,
        cartSnapshot: input.cartSnapshot,
        amountOre: input.amountOre,
        currency: input.currency ?? account.creditCurrency,
        purchaseOrderRef: input.purchaseOrderRef ?? null,
        requestedByCustomerId: input.requestingCustomerId,
        status: "pending",
      }).returning({ id: purchaseApprovals.id });
      // Varsle admin via eksisterende notification-feed.
      try {
        await db.insert(adminNotifications).values({
          type: "b2b_approval_requested",
          title: `B2B-godkjenning kreves: ${account.name}`,
          message: `Kjøp på ${(input.amountOre / 100).toFixed(2)} ${input.currency ?? account.creditCurrency} venter på godkjenning (terskel: ${(threshold / 100).toFixed(2)}).`,
          link: `/admin/b2b?tab=godkjenninger&approval=${approval.id}`,
        });
      } catch {
        // Ikke-fatalt — godkjenningen er allerede opprettet.
      }
      // Task #2497 — varsle godkjenneren(e) via e-post. Godkjennere er
      // (a) admins på bedriftskontoen, eller (b) brukere med personlig
      // fullmakt som dekker beløpet. Den som faktisk ba om godkjenningen
      // ekskluderes så vi ikke maser på dem selv.
      void notifyApproversByEmail({
        businessAccountId: input.businessAccountId,
        accountName: account.name,
        amountOre: input.amountOre,
        currency: input.currency ?? account.creditCurrency,
        approvalId: approval.id,
        excludeCustomerId: input.requestingCustomerId,
      }).catch((err) => logger.warn("B2bApproverEmail", "feilet", { err: String(err) }));
      await writeRfqAudit({
        tenantId: input.tenantId,
        approvalId: approval.id,
        action: "approval.requested",
        actorCustomerId: input.requestingCustomerId,
        details: {
          businessAccountId: input.businessAccountId,
          amountOre: input.amountOre,
          thresholdOre: threshold,
        },
      });
      return {
        decision: "requires_approval",
        approvalId: approval.id,
        reason: `Beløp ${input.amountOre} øre overstiger godkjennings-terskel ${threshold} øre`,
      };
    }
  }

  return { decision: "allow" };
}

interface NotifyApproversInput {
  businessAccountId: string;
  accountName: string;
  amountOre: number;
  currency: string;
  approvalId: string;
  excludeCustomerId: string;
}

async function notifyApproversByEmail(input: NotifyApproversInput): Promise<void> {
  // Hent godkjennere: admin-rolle ELLER personlig fullmakt som dekker beløpet.
  const approverRows = await db.select({
    customerId: businessUsers.customerId,
    role: businessUsers.role,
    canApproveAboveOre: businessUsers.canApproveAboveOre,
    email: customers.email,
    firstName: customers.firstName,
  })
    .from(businessUsers)
    .innerJoin(customers, eq(customers.id, businessUsers.customerId))
    .where(and(
      eq(businessUsers.businessAccountId, input.businessAccountId),
      eq(businessUsers.isActive, true),
      ne(businessUsers.customerId, input.excludeCustomerId),
      or(eq(businessUsers.role, "admin"), gte(businessUsers.canApproveAboveOre, input.amountOre)),
    ));

  const recipients = approverRows.filter((r) => !!r.email);
  if (recipients.length === 0) return;

  let resend: { emails: { send: (args: Record<string, unknown>) => Promise<{ error?: unknown; data?: { id?: string } }> } } | null = null;
  let fromAddress = "MatrixCORE <noreply@matrixcore.local>";
  try {
    const { requireConnectorSettings } = await import("../../lib/replit-connector");
    const settings = await requireConnectorSettings("resend");
    if (settings.api_key) {
      const { Resend } = await import("resend");
      resend = new Resend(settings.api_key) as unknown as typeof resend;
      if (settings.from_email) fromAddress = settings.from_email;
    }
  } catch {
    if (process.env.RESEND_API_KEY) {
      const { Resend } = await import("resend");
      resend = new Resend(process.env.RESEND_API_KEY) as unknown as typeof resend;
      fromAddress = process.env.RESEND_FROM_EMAIL ?? fromAddress;
    }
  }
  if (!resend) return;

  const beløp = `${(input.amountOre / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${input.currency}`;
  const adminUrl = `${process.env.STOREFRONT_ADMIN_BASE_URL ?? ""}/admin/b2b?tab=godkjenninger&approval=${input.approvalId}`;
  const subject = `Godkjenning kreves: ${input.accountName} (${beløp})`;
  const text = `Hei,\n\nEn innkjøper på bedriftskontoen ${input.accountName} har sendt et kjøp på ${beløp} til godkjenning.\n\nBehandle godkjenningen her:\n${adminUrl}\n\nMatrixCORE`;

  for (const r of recipients) {
    try {
      await resend.emails.send({
        from: fromAddress,
        to: r.firstName && r.email ? `${r.firstName} <${r.email}>` : r.email!,
        subject,
        text,
      });
    } catch (err) {
      logger.warn("B2bApproverEmail", "send feilet", { customerId: r.customerId, err: String(err) });
    }
  }
}
