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

import { eq, and, or, gte, ne, sql } from "drizzle-orm";
import { randomBytes, createHash } from "node:crypto";
import { db } from "../../db";
import { businessAccounts, businessUsers, purchaseApprovals, adminNotifications, customers, orders } from "@shared/schema";
import { evaluateCreditForOrder } from "./credit";
import { writeRfqAudit } from "./rfq-audit";
import { logger } from "../../logger";

// Task #2752 — Levetid for ett-klikks-godkjennings-token i e-post.
// Hold kort så et eldre lekket e-postvedlegg ikke kan brukes til å
// godkjenne en uventet faktura.
const ONE_CLICK_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/**
 * Task #2752 — Summerer B2B-ordrer for én innkjøper mot én bedriftskonto
 * innenfor en periode. Brukes til å avgjøre om en ny ordre vil sprenge
 * personens daglige/månedlige kjøps-grense. Best-effort: returnerer 0
 * hvis metadata-felt mangler i denne DB-en.
 */
async function sumOrdersForBuyerInPeriod(input: {
  tenantId: string;
  businessAccountId: string;
  customerId: string;
  sinceIso: string;
}): Promise<number> {
  try {
    const res = await db.execute<{ total: string | number | null }>(sql`
      SELECT COALESCE(SUM(order_value), 0)::bigint AS total
        FROM orders
       WHERE tenant_id = ${input.tenantId}
         AND customer_id = ${input.customerId}
         AND kind = 'b2b'
         AND status NOT IN ('cancelled', 'rejected')
         AND created_at >= ${input.sinceIso}::timestamp
         AND COALESCE(metadata->>'business_account_id', '') = ${input.businessAccountId}
    `);
    return Number(res.rows?.[0]?.total ?? 0);
  } catch {
    return 0;
  }
}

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

  // 2) Godkjennings-gate (terskel + brukerens egen fullmakt + daglig/månedlig grense).
  const threshold = account.approvalThresholdOre;
  const [bu] = await db.select().from(businessUsers)
    .where(and(
      eq(businessUsers.businessAccountId, input.businessAccountId),
      eq(businessUsers.customerId, input.requestingCustomerId),
    )).limit(1);
  const personalLimit = bu?.canApproveAboveOre ?? 0;
  const dailyLimit = bu?.dailyLimitOre ?? 0;
  const monthlyLimit = bu?.monthlyLimitOre ?? 0;

  // Task #2752 — Personlig periode-grense (dag/måned). Admins er unntatt
  // (de er per definisjon godkjennere selv).
  let periodReason: string | null = null;
  if (bu && bu.role !== "admin" && (dailyLimit > 0 || monthlyLimit > 0)) {
    const now = new Date();
    if (dailyLimit > 0) {
      const since = new Date(now); since.setHours(0, 0, 0, 0);
      const spent = await sumOrdersForBuyerInPeriod({
        tenantId: input.tenantId,
        businessAccountId: input.businessAccountId,
        customerId: input.requestingCustomerId,
        sinceIso: since.toISOString(),
      });
      if (spent + input.amountOre > dailyLimit) {
        periodReason = `Daglig kjøps-grense overskredet (${(dailyLimit / 100).toFixed(0)} ${input.currency ?? account.creditCurrency}, brukt ${(spent / 100).toFixed(0)})`;
      }
    }
    if (!periodReason && monthlyLimit > 0) {
      const since = new Date(now.getFullYear(), now.getMonth(), 1);
      const spent = await sumOrdersForBuyerInPeriod({
        tenantId: input.tenantId,
        businessAccountId: input.businessAccountId,
        customerId: input.requestingCustomerId,
        sinceIso: since.toISOString(),
      });
      if (spent + input.amountOre > monthlyLimit) {
        periodReason = `Månedlig kjøps-grense overskredet (${(monthlyLimit / 100).toFixed(0)} ${input.currency ?? account.creditCurrency}, brukt ${(spent / 100).toFixed(0)})`;
      }
    }
  }

  const overThreshold = threshold > 0 && input.amountOre >= threshold && personalLimit < input.amountOre;
  if (overThreshold || periodReason) {
    // Task #2752 — Generer ett-klikks-godkjennings-token. Vi lagrer kun
    // sha256-hash; rå-tokenet sendes i e-post via signert lenke.
    const rawToken = randomBytes(24).toString("base64url");
    const tokenHash = sha256(rawToken);
    const tokenExpiresAt = new Date(Date.now() + ONE_CLICK_TOKEN_TTL_MS);

    const reason = periodReason
      ?? `Beløp ${input.amountOre} øre overstiger godkjennings-terskel ${threshold} øre`;

    const [approval] = await db.insert(purchaseApprovals).values({
      businessAccountId: input.businessAccountId,
      cartSnapshot: input.cartSnapshot,
      amountOre: input.amountOre,
      currency: input.currency ?? account.creditCurrency,
      purchaseOrderRef: input.purchaseOrderRef ?? null,
      requestedByCustomerId: input.requestingCustomerId,
      status: "pending",
      decisionTokenHash: tokenHash,
      decisionTokenExpiresAt: tokenExpiresAt,
    }).returning({ id: purchaseApprovals.id });

    // Varsle admin via eksisterende notification-feed.
    try {
      await db.insert(adminNotifications).values({
        type: "b2b_approval_requested",
        title: `B2B-godkjenning kreves: ${account.name}`,
        message: `Kjøp på ${(input.amountOre / 100).toFixed(2)} ${input.currency ?? account.creditCurrency} venter på godkjenning. ${reason}`,
        link: `/admin/b2b?tab=godkjenninger&approval=${approval.id}`,
      });
    } catch {
      // Ikke-fatalt — godkjenningen er allerede opprettet.
    }
    // Task #2497 + #2752 — varsle godkjennere via e-post med ett-klikks-lenker.
    void notifyApproversByEmail({
      businessAccountId: input.businessAccountId,
      accountName: account.name,
      amountOre: input.amountOre,
      currency: input.currency ?? account.creditCurrency,
      approvalId: approval.id,
      excludeCustomerId: input.requestingCustomerId,
      oneClickToken: rawToken,
      reason,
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
        periodReason,
        dailyLimitOre: dailyLimit,
        monthlyLimitOre: monthlyLimit,
      },
    });
    return {
      decision: "requires_approval",
      approvalId: approval.id,
      reason,
    };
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
  /** Task #2752 — Rå-token til ett-klikks-godkjenning fra e-post. */
  oneClickToken?: string;
  reason?: string;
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
  // Task #2752 — Ett-klikks lenker (godkjenn/avvis) som validerer
  // engangs-tokenet på serveren. Bruker STOREFRONT_PUBLIC_URL hvis satt,
  // ellers admin-baseurl. Tokenet utløper etter 7 dager.
  const publicBase = process.env.STOREFRONT_PUBLIC_URL
    ?? process.env.STOREFRONT_ADMIN_BASE_URL
    ?? "";
  const approveUrl = input.oneClickToken
    ? `${publicBase}/api/storefront/b2b/approvals/${input.approvalId}/one-click?token=${encodeURIComponent(input.oneClickToken)}&action=approve`
    : null;
  const rejectUrl = input.oneClickToken
    ? `${publicBase}/api/storefront/b2b/approvals/${input.approvalId}/one-click?token=${encodeURIComponent(input.oneClickToken)}&action=reject`
    : null;
  const reasonLine = input.reason ? `\nÅrsak: ${input.reason}\n` : "";
  const oneClickLines = approveUrl && rejectUrl
    ? `\nEtt-klikks-godkjenning:\nGodkjenn: ${approveUrl}\nAvvis: ${rejectUrl}\n`
    : "";
  const text = `Hei,\n\nEn innkjøper på bedriftskontoen ${input.accountName} har sendt et kjøp på ${beløp} til godkjenning.${reasonLine}${oneClickLines}\nBehandle i admin-panelet:\n${adminUrl}\n\nMatrixCORE`;
  const escape = (s: string): string => s.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]!));
  const html = approveUrl && rejectUrl
    ? `<p>Hei,</p><p>En innkjøper på bedriftskontoen <strong>${escape(input.accountName)}</strong> har sendt et kjøp på <strong>${escape(beløp)}</strong> til godkjenning.</p>${input.reason ? `<p>Årsak: ${escape(input.reason)}</p>` : ""}<p><a href="${escape(approveUrl)}" style="display:inline-block;padding:10px 16px;background:#16a34a;color:#fff;text-decoration:none;border-radius:4px;margin-right:8px">Godkjenn</a><a href="${escape(rejectUrl)}" style="display:inline-block;padding:10px 16px;background:#dc2626;color:#fff;text-decoration:none;border-radius:4px">Avvis</a></p><p style="color:#666;font-size:12px">Eller åpne i admin: <a href="${escape(adminUrl)}">${escape(adminUrl)}</a></p>`
    : undefined;

  for (const r of recipients) {
    try {
      await resend.emails.send({
        from: fromAddress,
        to: r.firstName && r.email ? `${r.firstName} <${r.email}>` : r.email!,
        subject,
        text,
        ...(html ? { html } : {}),
      });
    } catch (err) {
      logger.warn("B2bApproverEmail", "send feilet", { customerId: r.customerId, err: String(err) });
    }
  }
}

/**
 * Task #2752 — Slå opp godkjenning på id og validér ett-klikks-token.
 * Returnerer null hvis token ikke matcher, er utløpt, eller godkjenningen
 * ikke lenger er pending. Brukes av storefront-ruten for ett-klikks-
 * godkjenning fra e-post.
 */
export async function validateOneClickToken(input: {
  approvalId: string;
  token: string;
}): Promise<{ ok: true; tenantId: string; businessAccountId: string } | { ok: false; reason: string }> {
  if (!input.token) return { ok: false, reason: "Mangler token" };
  const [row] = await db.select({
    id: purchaseApprovals.id,
    status: purchaseApprovals.status,
    tokenHash: purchaseApprovals.decisionTokenHash,
    tokenExpiresAt: purchaseApprovals.decisionTokenExpiresAt,
    businessAccountId: purchaseApprovals.businessAccountId,
    tenantId: businessAccounts.tenantId,
  })
    .from(purchaseApprovals)
    .innerJoin(businessAccounts, eq(businessAccounts.id, purchaseApprovals.businessAccountId))
    .where(eq(purchaseApprovals.id, input.approvalId))
    .limit(1);
  if (!row) return { ok: false, reason: "Godkjenning ikke funnet" };
  if (!row.tokenHash) return { ok: false, reason: "Ett-klikks-token er ikke aktivert for denne godkjenningen" };
  if (sha256(input.token) !== row.tokenHash) return { ok: false, reason: "Ugyldig token" };
  if (row.tokenExpiresAt && row.tokenExpiresAt.getTime() < Date.now()) return { ok: false, reason: "Token er utløpt" };
  if (row.status !== "pending") return { ok: false, reason: `Godkjenning er allerede ${row.status}` };
  return { ok: true, tenantId: row.tenantId, businessAccountId: row.businessAccountId };
}
