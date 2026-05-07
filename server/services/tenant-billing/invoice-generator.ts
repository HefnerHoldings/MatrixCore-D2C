// Task #486 — månedlig faktura-generator for plattform-fakturering.
// Kjøres som cron (typisk 1. i hver måned). For hver aktiv front:
//   1. Hent abonnement + plan
//   2. Hent forbruk for forrige periode (YYYY-MM)
//   3. Regn ut overstigning per metric (max(0, brukt - kvote) * sats)
//   4. UPSERT tenant_invoices (status=issued), generer PDF, arkiver
//   5. Send Resend-mail til front-eier (alle frontUsers med role=owner)
//   6. Oppdater subscription.nextInvoicePeriod til neste måned
//
// Idempotens: én rad per (frontId, periode). Re-kjøring i samme måned
// for samme periode oppdaterer eksisterende rad så lenge status=draft.

import { db } from "../../db";
import { eq, and, inArray } from "drizzle-orm";
import {
  tenantInvoices,
  tenantSubscriptions,
  fronts,
  frontUsers,
  users,
  companyProfiles,
  type TenantInvoice,
  type TenantInvoiceLineItem,
  type TenantPlanSnapshot,
  type TenantUsageMetric,
  type TenantPlan,
  TENANT_USAGE_METRICS,
  TENANT_USAGE_METRIC_LABELS,
} from "@shared/schema";
import { logger } from "../../logger";
import { ensureDefaultPlans, getOrCreateSubscription, getPlanByCode, currentPeriod, previousPeriod, nextMonthPeriod } from "./plans";
import { getUsageForPeriod } from "./meters";
import { generateTenantInvoicePdf } from "./pdf";
import { archiveInvoicePdf } from "../billing/archive";
import { assignNextInvoiceNumber } from "../billing/sequence";
import { sendGenericEmail } from "../../email";

const TAG = "TenantInvoiceGen";
const DEFAULT_DUE_DAYS = 14;

interface OverageCalc {
  metric: TenantUsageMetric;
  used: number;
  quota: number;
  overage: number;
  unitOre: number;
  amountOre: number;
}

function calcOverages(plan: TenantPlan, usage: Map<string, number>): OverageCalc[] {
  const out: OverageCalc[] = [];
  for (const m of TENANT_USAGE_METRICS) {
    const quota = plan.limits[m] ?? 0;
    const used = usage.get(m) ?? 0;
    if (quota < 0) continue; // ubegrenset
    const overage = Math.max(0, used - quota);
    if (overage <= 0) continue;
    let unitOre = plan.overageRates[m] ?? 0;
    let units = overage;
    // ai_tokens-prisen er per 1000 tokens — konverter
    if (m === "ai_tokens") {
      units = Math.ceil(overage / 1000);
    }
    const amountOre = units * unitOre;
    out.push({ metric: m, used, quota, overage, unitOre, amountOre });
  }
  return out;
}

function buildLineItems(plan: TenantPlan, period: string, overages: OverageCalc[]): TenantInvoiceLineItem[] {
  const items: TenantInvoiceLineItem[] = [
    {
      kind: "base",
      description: `Plan «${plan.name}» — ${period}`,
      quantity: 1,
      unitPriceOre: plan.monthlyPriceOre,
      amountOre: plan.monthlyPriceOre,
    },
  ];
  for (const o of overages) {
    const label = TENANT_USAGE_METRIC_LABELS[o.metric];
    const unitDesc = o.metric === "ai_tokens" ? `per 1 000 tokens` : `per stk`;
    items.push({
      kind: "overage",
      metric: o.metric,
      description: `Overstigning: ${label} (${o.used.toLocaleString("nb-NO")} brukt, kvote ${o.quota.toLocaleString("nb-NO")}, ${unitDesc})`,
      quantity: o.metric === "ai_tokens" ? Math.ceil(o.overage / 1000) : o.overage,
      unitPriceOre: o.unitOre,
      amountOre: o.amountOre,
    });
  }
  return items;
}

async function resolveIssuerCompany() {
  const [def] = await db.select().from(companyProfiles).where(eq(companyProfiles.isDefault, true));
  if (def) return def;
  const [any] = await db.select().from(companyProfiles).limit(1);
  return any ?? null;
}

async function getFrontOwnerEmails(frontId: string): Promise<string[]> {
  const grants = await db.select({ userId: frontUsers.userId, role: frontUsers.role })
    .from(frontUsers).where(eq(frontUsers.frontId, frontId));
  const ownerIds = grants.filter((g) => g.role === "owner").map((g) => g.userId);
  if (ownerIds.length === 0) return [];
  const rows = await db.select({ email: users.email, active: users.active })
    .from(users).where(and(inArray(users.id, ownerIds), eq(users.active, true)));
  return rows.map((r) => r.email).filter((e): e is string => Boolean(e));
}

export interface GenerateInvoicesResult {
  generated: number;
  skipped: number;
  failed: number;
  invoiceIds: string[];
}

/** Generer fakturaer for én periode (default: forrige måned). Idempotent. */
export async function generateMonthlyInvoices(opts?: {
  period?: string;
  frontId?: string;
  sendMail?: boolean;
}): Promise<GenerateInvoicesResult> {
  await ensureDefaultPlans();
  const period = opts?.period ?? previousPeriod();
  const sendMail = opts?.sendMail ?? true;
  const result: GenerateInvoicesResult = { generated: 0, skipped: 0, failed: 0, invoiceIds: [] };

  // Finn aktive fronter
  const frontRows = opts?.frontId
    ? await db.select().from(fronts).where(eq(fronts.id, opts.frontId))
    : await db.select().from(fronts).where(eq(fronts.isActive, true));

  if (frontRows.length === 0) {
    logger.info(TAG, `No active fronts to invoice for period ${period}`);
    return result;
  }

  const issuer = await resolveIssuerCompany();
  if (!issuer) {
    logger.warn(TAG, "No issuer company profile configured — skipping invoice generation");
    return result;
  }

  for (const front of frontRows) {
    try {
      const sub = await getOrCreateSubscription(front.id);
      const plan = await getPlanByCode(sub.planCode);
      if (!plan) { result.skipped++; continue; }

      const usageRows = await getUsageForPeriod(front.id, period);
      const usageMap = new Map<string, number>(usageRows.map((r) => [r.metric, Number(r.value)]));
      const overages = calcOverages(plan, usageMap);
      const lineItems = buildLineItems(plan, period, overages);
      const baseAmountOre = plan.monthlyPriceOre;
      const overageAmountOre = overages.reduce((s, o) => s + o.amountOre, 0);
      const totalAmountOre = baseAmountOre + overageAmountOre;

      // Idempotent UPSERT — én faktura per (front, periode)
      const [existing] = await db.select().from(tenantInvoices)
        .where(and(eq(tenantInvoices.frontId, front.id), eq(tenantInvoices.period, period)));

      let invoiceRow: TenantInvoice;
      if (existing && existing.status !== "draft") {
        // Allerede utstedt — ikke regenerer.
        result.skipped++;
        continue;
      }

      const issuedAt = new Date();
      const dueAt = new Date(issuedAt.getTime() + DEFAULT_DUE_DAYS * 86400000);

      // Tildel nummer fra felles invoice_sequence
      const seq = await assignNextInvoiceNumber();

      // Snapshot plan-grenser for historisk korrekt kvote-vurdering
      // (Task #964). Lagres på fakturaen så grafen i admin kan markere
      // "over kvote" mot den planen som faktisk gjaldt i perioden.
      const planSnapshot: TenantPlanSnapshot = {
        planCode: plan.code,
        planName: plan.name,
        monthlyPriceOre: plan.monthlyPriceOre,
        limits: plan.limits,
        overageRates: plan.overageRates,
      };

      if (existing) {
        const [updated] = await db.update(tenantInvoices).set({
          planCode: plan.code,
          invoiceNumber: seq.number,
          baseAmountOre,
          overageAmountOre,
          totalAmountOre,
          lineItems,
          planSnapshot,
          status: "issued",
          issuedAt,
          updatedAt: new Date(),
        }).where(eq(tenantInvoices.id, existing.id)).returning();
        invoiceRow = updated;
      } else {
        const [created] = await db.insert(tenantInvoices).values({
          frontId: front.id,
          period,
          planCode: plan.code,
          invoiceNumber: seq.number,
          baseAmountOre,
          overageAmountOre,
          totalAmountOre,
          status: "issued",
          lineItems,
          planSnapshot,
          issuedAt,
        }).returning();
        invoiceRow = created;
      }

      // Hent mottaker-info (bruker default firma som fallback hvis fronten ikke har eget)
      let recipientCompany = issuer;
      if (front.companyProfileId) {
        const [c] = await db.select().from(companyProfiles).where(eq(companyProfiles.id, front.companyProfileId));
        if (c) recipientCompany = c;
      }
      const ownerEmails = await getFrontOwnerEmails(front.id);
      const primaryRecipientEmail = ownerEmails[0] ?? recipientCompany.email ?? null;

      // Generer PDF og arkiver
      let pdfPath = "";
      try {
        const pdf = await generateTenantInvoicePdf({
          invoice: invoiceRow,
          invoiceNumber: seq.number,
          issuer,
          recipient: {
            name: recipientCompany.legalName ?? recipientCompany.name,
            address: recipientCompany.address ?? null,
            zipCode: recipientCompany.postalCode ?? null,
            city: recipientCompany.city ?? null,
            country: recipientCompany.country ?? null,
            email: primaryRecipientEmail,
            orgNumber: recipientCompany.orgNumber ?? null,
          },
          front: { id: front.id, slug: front.slug, name: front.name },
          planLabel: plan.name,
          period,
          lineItems,
          baseAmountOre,
          overageAmountOre,
          totalAmountOre,
          issuedAt,
          dueAt,
        });
        const archived = await archiveInvoicePdf({
          invoiceId: invoiceRow.id,
          invoiceNumber: seq.number,
          year: seq.year,
          pdf,
        });
        pdfPath = archived.pdfPath;
        await db.update(tenantInvoices).set({ pdfUrl: pdfPath, updatedAt: new Date() })
          .where(eq(tenantInvoices.id, invoiceRow.id));
      } catch (pdfErr) {
        logger.error(TAG, "PDF generation/archive failed (invoice issued anyway)", {
          frontId: front.id, period, error: String(pdfErr),
        });
      }

      // Send mail til alle owners
      let sentEmails: string[] = [];
      if (sendMail && ownerEmails.length > 0) {
        const subject = `Plattform-faktura ${seq.number} — ${plan.name} (${period})`;
        const html = renderInvoiceEmailHtml({
          frontName: front.name,
          planLabel: plan.name,
          period,
          invoiceNumber: seq.number,
          baseAmountOre,
          overageAmountOre,
          totalAmountOre,
          dueAt,
        });
        for (const email of ownerEmails) {
          try {
            const { ok, error } = await sendGenericEmail({
              to: email,
              subject,
              html,
              type: "tenant_invoice",
              relatedEntityType: "tenant_invoice",
              relatedEntityId: invoiceRow.id,
            });
            if (ok) sentEmails.push(email);
            else logger.warn(TAG, "Owner mail failed", { frontId: front.id, email, error });
          } catch (mailErr) {
            logger.warn(TAG, "Owner mail failed", { frontId: front.id, email, error: String(mailErr) });
          }
        }
        if (sentEmails.length > 0) {
          await db.update(tenantInvoices).set({
            sentToEmails: sentEmails,
            sentAt: new Date(),
            updatedAt: new Date(),
          }).where(eq(tenantInvoices.id, invoiceRow.id));
        }
      }

      // Bump abonnement.nextInvoicePeriod
      await db.update(tenantSubscriptions).set({
        nextInvoicePeriod: nextMonthPeriod(issuedAt),
        updatedAt: new Date(),
      }).where(eq(tenantSubscriptions.frontId, front.id));

      result.generated++;
      result.invoiceIds.push(invoiceRow.id);
    } catch (err) {
      logger.error(TAG, "Front invoice failed", { frontId: front.id, period, error: String(err) });
      result.failed++;
    }
  }

  logger.info(TAG, `Tenant-invoices for ${period}: ${result.generated} generated, ${result.skipped} skipped, ${result.failed} failed`);
  return result;
}

function renderInvoiceEmailHtml(args: {
  frontName: string;
  planLabel: string;
  period: string;
  invoiceNumber: string;
  baseAmountOre: number;
  overageAmountOre: number;
  totalAmountOre: number;
  dueAt: Date;
}): string {
  const fmt = (ore: number) => new Intl.NumberFormat("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(ore / 100);
  const due = new Intl.DateTimeFormat("nb-NO", { dateStyle: "long" }).format(args.dueAt);
  return `<!doctype html><html lang="nb"><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;padding:32px;color:#0f172a">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;border:1px solid #e2e8f0;padding:32px">
<tr><td>
  <h1 style="margin:0 0 8px;font-size:20px">Plattform-faktura ${args.invoiceNumber}</h1>
  <p style="margin:0 0 16px;color:#475569;line-height:1.5">For perioden <strong>${args.period}</strong> — front <strong>${args.frontName}</strong> — plan <strong>${args.planLabel}</strong>.</p>
  <table style="border-collapse:collapse;width:100%;margin:16px 0">
    <tr><td style="padding:6px 0">Plan-grunnpris</td><td style="text-align:right;padding:6px 0">kr ${fmt(args.baseAmountOre)}</td></tr>
    <tr><td style="padding:6px 0">Overstigning</td><td style="text-align:right;padding:6px 0">kr ${fmt(args.overageAmountOre)}</td></tr>
    <tr style="border-top:1px solid #e2e8f0"><td style="padding:8px 0;font-weight:bold">Å betale</td><td style="text-align:right;padding:8px 0;font-weight:bold">kr ${fmt(args.totalAmountOre)}</td></tr>
  </table>
  <p style="margin:0 0 8px;color:#475569">Forfall: <strong>${due}</strong></p>
  <p style="margin:16px 0 0;color:#94a3b8;font-size:12px;line-height:1.5">Detaljert PDF er arkivert og kan lastes ned fra «Plattform-fakturering» i admin.</p>
</td></tr>
</table>
</body></html>`;
}

/** Hjelper for "Generer nå"-knappen i admin-UI. */
export async function generateInvoiceForFrontNow(frontId: string, period?: string): Promise<GenerateInvoicesResult> {
  return generateMonthlyInvoices({ frontId, period: period ?? previousPeriod(), sendMail: true });
}
