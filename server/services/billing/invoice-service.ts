// InvoiceService — hovedinngangen for å utstede, kreditere og avskrive
// fakturaer for `engine='internal'`-ordre. Sentralt designet rundt
// Bokføringsloven §10 (ingen hull i sekvens) og §13 (oppbevaring 10 år).

import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import { createHash } from "crypto";
import {
  invoices, invoiceExtra, invoiceLedger, orders, orderItems, customers,
  customerDocuments,
  fronts, companyProfiles, systemSettings, SYSTEM_SETTING_KEYS,
  type Invoice,
} from "@shared/schema";
import { assignNextInvoiceNumber, assignNextInvoiceNumberTx } from "./sequence";

type Executor = typeof db | PgTransaction<any, any, any>;
import { kidFromInvoiceNumber } from "./kid";
import { generateInvoicePdf, type InvoicePdfInput } from "./pdf";
import { archiveInvoicePdf, signedArchiveUrl } from "./archive";
import { logger } from "../../logger";
import {
  postInvoiceIssued, postInvoiceCredited, postInvoiceWriteoff,
  type VatLine,
} from "../accounting/entries";

const TAG = "InvoiceService";
const DEFAULT_DUE_DAYS = 14;
const DEFAULT_VAT_RATE = 25;

/**
 * Task #451 — bestem MVA-sats for en ordre. Hierarki:
 *   1. order.vatRateOverride (manuell override fra admin)
 *   2. customer.vatExempt → 0%
 *   3. country VAT lookup (countryVatRates)
 *   4. fallback: 25% (Norge)
 */
async function resolveVatContext(opts: {
  countryCode: string | null;
  vatOverride: number | null;
  vatExempt: boolean;
  ossOverride: string | null;
}): Promise<{ rate: number; ossScheme: string | null; vatTreatment: string }> {
  if (opts.vatExempt) {
    return { rate: 0, ossScheme: null, vatTreatment: "exempt" };
  }
  if (typeof opts.vatOverride === "number") {
    return {
      rate: opts.vatOverride,
      ossScheme: opts.ossOverride,
      vatTreatment: opts.ossOverride ? opts.ossOverride : "standard",
    };
  }
  const code = (opts.countryCode ?? "NO").toUpperCase();
  if (code === "NO") {
    return { rate: DEFAULT_VAT_RATE, ossScheme: null, vatTreatment: "standard" };
  }
  // Lazy lookup — unngå sirkulær import (sales-engine importerer
  // billing-modulen indirekte via routes).
  const { db } = await import("../../db");
  const { countryVatRates } = await import("@shared/schema");
  const { eq } = await import("drizzle-orm");
  const [row] = await db.select().from(countryVatRates).where(eq(countryVatRates.countryCode, code));
  if (!row) return { rate: DEFAULT_VAT_RATE, ossScheme: null, vatTreatment: "standard" };
  const oss = opts.ossOverride ?? row.defaultOssScheme;
  return {
    rate: row.standardRate,
    ossScheme: oss,
    vatTreatment: oss ? oss : "standard",
  };
}

export class InvoiceServiceError extends Error {}

interface ResolvedInvoiceContext {
  order: typeof orders.$inferSelect;
  customer: typeof customers.$inferSelect | null;
  company: typeof companyProfiles.$inferSelect;
  freeTextNote: string;
  items: Array<typeof orderItems.$inferSelect>;
}

async function resolveCompany(frontId: string | null, exec: Executor = db): Promise<typeof companyProfiles.$inferSelect> {
  if (frontId) {
    const [front] = await exec.select().from(fronts).where(eq(fronts.id, frontId));
    if (front?.companyProfileId) {
      const [c] = await exec.select().from(companyProfiles).where(eq(companyProfiles.id, front.companyProfileId));
      if (c) return c;
    }
  }
  // fallback: default company
  const [defaultCompany] = await exec.select().from(companyProfiles).where(eq(companyProfiles.isDefault, true));
  if (defaultCompany) return defaultCompany;
  // ultimate fallback: any
  const [any] = await exec.select().from(companyProfiles).limit(1);
  if (any) return any;
  throw new InvoiceServiceError("No company profile configured (run setup wizard)");
}

async function resolveFreeText(exec: Executor = db): Promise<string> {
  const [row] = await exec.select().from(systemSettings)
    .where(eq(systemSettings.key, "default_invoice_note"));
  if (row && typeof (row.value as { text?: string })?.text === "string") {
    return (row.value as { text: string }).text;
  }
  return "Takk for handelen.";
}

function computeVatBreakdown(
  items: Array<typeof orderItems.$inferSelect>,
  vatRate: number = DEFAULT_VAT_RATE,
): {
  lines: VatLine[];
  totalIncVat: number;
  totalExVat: number;
  totalVat: number;
} {
  const byRate = new Map<number, { base: number; vat: number }>();
  for (const it of items) {
    const lineExVat = (it.unitPrice ?? 0) * (it.quantity ?? 1);
    const rate = vatRate;
    const base = lineExVat;
    const vat = Math.round((base * rate) / 100);
    const cur = byRate.get(rate) ?? { base: 0, vat: 0 };
    cur.base += base;
    cur.vat += vat;
    byRate.set(rate, cur);
  }
  if (byRate.size === 0) {
    return { lines: [], totalIncVat: 0, totalExVat: 0, totalVat: 0 };
  }
  const lines: VatLine[] = [];
  let totalExVat = 0;
  let totalVat = 0;
  for (const [rate, agg] of byRate.entries()) {
    lines.push({ rate, base: agg.base, vat: agg.vat });
    totalExVat += agg.base;
    totalVat += agg.vat;
  }
  return { lines, totalIncVat: totalExVat + totalVat, totalExVat, totalVat };
}

async function resolveContext(orderId: string, exec: Executor = db): Promise<ResolvedInvoiceContext> {
  const [order] = await exec.select().from(orders).where(eq(orders.id, orderId));
  if (!order) throw new InvoiceServiceError(`Order ${orderId} not found`);
  const [customer] = order.customerId
    ? await exec.select().from(customers).where(eq(customers.id, order.customerId))
    : [null];
  const company = await resolveCompany(order.frontId, exec);
  const items = await exec.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const freeTextNote = await resolveFreeText(exec);
  return { order, customer, company, freeTextNote, items };
}

export interface IssueInvoiceResult {
  invoice: Invoice;
  invoiceNumber: string;
  kid: string;
  pdfPath: string;
  voided: boolean;
  signedUrl?: string;
}

// Task #2976 — Splittet issueInvoice i to faser:
//
//   Fase A (transaksjonell): nummerering, invoice-rad, invoice_extra-rad,
//     invoice_ledger 'issued'-event. ALT skjer inne i én tx — enten den
//     wrapper-en åpner selv (kompat-wrapper `issueInvoice`), eller en
//     ytre tx fra webhook-handleren (`issueInvoiceTx`). Hvis ordrens
//     status-update, lager-trekk eller dedupe-rad-skriv ruller tilbake
//     samme tx, blir også faktura-raden borte → ingen orphan invoice-
//     nummer.
//
//   Fase B (post-commit): PDF-rendering, arkiv-upload, pdfUrl/pdfHash-
//     skriv, regnskaps-bokføring og connector-vedlegg. Disse holder
//     pool-klienter lenge (PDF) og kaller eksterne HTTP-API-er — de er
//     bevisst FLYTTET UT av tx-en så vi ikke holder en pool-klient
//     gjennom hele PDF-arbeidet. Hvis PDF feiler etter at Fase A er
//     committet, voidses faktura-raden (sekvensen bevares per
//     Bokføringsloven §10).
//
// Webhook-handlerne kaller `issueInvoiceTx(tx, orderId)` inne i sin egen
// `withTenantScope`-tx, og legger `result.finalize` på post-commit-køen.
// Alle andre kall (admin-routes, sales-engine, threepl-shipment) bruker
// `issueInvoice(orderId)` som åpner egen tx + finaliserer i samme call.

export interface IssueInvoiceTxResult {
  invoice: Invoice;
  invoiceNumber: string;
  kid: string;
  /** Indikerer at en eksisterende faktura ble plukket opp (idempotent kall). */
  preexisting: boolean;
  /**
   * Kjøres ETTER at tx-en er committet. Genererer PDF, arkiverer og
   * oppdaterer pdfUrl/pdfHash. Ved feil voides faktura-raden med samme
   * nummer (sekvens-bevaring). Returnerer endelig `IssueInvoiceResult`
   * inkl. `pdfPath`.
   */
  finalize: () => Promise<IssueInvoiceResult>;
}

/**
 * Fase A — DB-only del. Kjøres inne i ytre tx (typisk webhook-handler
 * sin `withTenantScope`-tx).
 *
 * Idempotent: hvis ordren allerede har en utstedt/betalt/overdue faktura
 * returneres eksisterende rad og `finalize` blir en no-op.
 */
export async function issueInvoiceTx(
  tx: Executor,
  orderId: string,
): Promise<IssueInvoiceTxResult> {
  // Idempotency: finnes utstedt faktura allerede?
  const existing = await tx.select().from(invoices).where(eq(invoices.orderId, orderId));
  const issued = existing.find((i) => i.status === "issued" || i.status === "paid" || i.status === "overdue");
  if (issued) {
    const [extra] = await tx.select().from(invoiceExtra).where(eq(invoiceExtra.invoiceId, issued.id));
    const invoiceNumber = issued.invoiceNumber ?? "";
    const kid = extra?.kid ?? "";
    const pdfPath = issued.pdfUrl ?? "";
    return {
      invoice: issued,
      invoiceNumber,
      kid,
      preexisting: true,
      finalize: async () => ({
        invoice: issued,
        invoiceNumber,
        kid,
        pdfPath,
        voided: false,
      }),
    };
  }

  const ctx = await resolveContext(orderId, tx);

  // Task #451: bestem MVA-sats per land + OSS/IOSS-merking + snapshot
  // av kundens betalingsfrist (B2B 14/30/60).
  const vatCtx = await resolveVatContext({
    countryCode: ctx.order.countryCode ?? ctx.customer?.countryCode ?? "NO",
    vatOverride: ctx.order.vatRateOverride ?? null,
    vatExempt: ctx.customer?.vatExempt ?? false,
    ossOverride: ctx.order.ossScheme ?? null,
  });
  const dueDays = ctx.customer?.defaultDueDays ?? DEFAULT_DUE_DAYS;
  const customerType = ctx.customer?.customerType ?? "b2c";
  const customerOrgNumber = ctx.order.orgNumber ?? ctx.customer?.orgNumber ?? null;
  const invoiceKind = ctx.order.kind === "manual" || ctx.order.kind === "b2b" || ctx.order.kind === "draft"
    ? "manual"
    : "standard";

  const { lines, totalIncVat, totalExVat, totalVat } = computeVatBreakdown(ctx.items, vatCtx.rate);

  // Tildel nummer (atomisk i SAMME tx — advisory-lock holdes til commit).
  const seq = await assignNextInvoiceNumberTx(tx);
  const kid = kidFromInvoiceNumber(`${seq.year}${seq.prefix}${String(seq.rawNumber).padStart(5, "0")}`);
  const issuedAt = new Date();
  const dueAt = new Date(issuedAt.getTime() + dueDays * 86400000);

  // Opprett invoice-rad.
  let invoiceRow: Invoice;
  const reuse = existing.find((i) => i.status === "draft");
  if (reuse) {
    const [updated] = await tx.update(invoices).set({
      invoiceNumber: seq.number,
      status: "issued",
      amount: totalIncVat,
      vatAmount: totalVat,
      currency: "NOK",
      issuedAt,
      dueAt,
      companyProfileId: ctx.company.id,
      customerId: ctx.customer?.id ?? null,
      frontId: ctx.order.frontId ?? null,
      countryCode: vatCtx.rate === 25 ? (ctx.order.countryCode ?? "NO") : (ctx.order.countryCode ?? "NO"),
      vatRate: vatCtx.rate,
      ossScheme: vatCtx.ossScheme ?? null,
      vatTreatment: vatCtx.vatTreatment,
      customerOrgNumber,
      customerType,
      dueDays,
      kind: invoiceKind,
      updatedAt: new Date(),
    }).where(eq(invoices.id, reuse.id)).returning();
    invoiceRow = updated;
  } else {
    const [created] = await db.insert(invoices).values({
      invoiceNumber: seq.number,
      orderId,
      customerId: ctx.customer?.id ?? null,
      frontId: ctx.order.frontId ?? null,
      companyProfileId: ctx.company.id,
      status: "issued",
      amount: totalIncVat,
      vatAmount: totalVat,
      currency: "NOK",
      issuedAt,
      dueAt,
      countryCode: ctx.order.countryCode ?? "NO",
      vatRate: vatCtx.rate,
      ossScheme: vatCtx.ossScheme ?? null,
      vatTreatment: vatCtx.vatTreatment,
      customerOrgNumber,
      customerType,
      dueDays,
      kind: invoiceKind,
    }).returning();
    invoiceRow = created;
  }

  // Sidekick-rad (T2-felt)
  await tx.insert(invoiceExtra).values({
    invoiceId: invoiceRow.id,
    deliveryMethod: ctx.order.deliveryMethod ?? "portal_only",
    kid,
    vatBreakdown: lines,
    freeTextNote: ctx.freeTextNote,
  }).onConflictDoUpdate({
    target: invoiceExtra.invoiceId,
    set: {
      deliveryMethod: ctx.order.deliveryMethod ?? "portal_only",
      kid,
      vatBreakdown: lines,
      freeTextNote: ctx.freeTextNote,
      updatedAt: new Date(),
    },
  });

  // Ledger-event for utstedelse — i SAMME tx som invoice-rad og
  // nummerering. Hvis ytre tx rulles tilbake forsvinner også ledger-raden.
  await tx.insert(invoiceLedger).values({
    invoiceId: invoiceRow.id,
    eventType: "issued",
    amount: totalIncVat,
    reference: seq.number,
    description: `Utstedt faktura ${seq.number}`,
  });

  // Snapshot av PDF-render-input — alle felt vi trenger i Fase B må
  // fanges her, fordi `ctx`-referansene kan forsvinne mellom tx-commit
  // og finalize-kallet.
  const pdfInput: InvoicePdfInput = {
    invoice: invoiceRow,
    invoiceNumber: seq.number,
    kid,
    vatBreakdown: lines,
    totalIncVat,
    freeTextNote: ctx.freeTextNote,
    dueAt,
    issuedAt,
    company: ctx.company,
    customer: {
      name: `${ctx.order.firstName} ${ctx.order.lastName}`.trim(),
      address: ctx.order.address,
      zipCode: ctx.order.zipCode,
      city: ctx.order.city,
      country: ctx.order.currency === "NOK" ? "NO" : null,
      email: ctx.order.email,
    },
    lines: ctx.items.map((it) => ({
      description: it.productName,
      qty: it.quantity ?? 1,
      unitPrice: it.unitPrice,
      vatRate: vatCtx.rate,
      sum: (it.unitPrice ?? 0) * (it.quantity ?? 1) + Math.round(((it.unitPrice ?? 0) * (it.quantity ?? 1) * vatCtx.rate) / 100),
    })),
    order: { id: ctx.order.id, wooOrderId: ctx.order.wooOrderId },
    customerOrgNumber,
    customerCompanyName: ctx.customer?.companyName ?? null,
    ossScheme: vatCtx.ossScheme,
    vatTreatment: vatCtx.vatTreatment,
    dueDays,
    displayCurrency: ctx.order.displayCurrency ?? null,
  };
  const orderCreatedAtForRate = ctx.order.createdAt ?? issuedAt;

  const finalize = async (): Promise<IssueInvoiceResult> => {
    // Fase B — PDF + arkiv + regnskaps-bokføring. Kjøres etter at ytre tx
    // er committet. Hvis dette feiler voides faktura-raden via db (ny tx).
    let pdfPath = "";
    let voided = false;
    let signedUrl: string | undefined;
    try {
    // Task #895 — last valuta-kurser så PDF-en kan vise kundens
    // visningsvaluta som referanse ved siden av NOK-summen. Best-effort:
    // ved feil renderes PDF-en kun med NOK (regnskapsvaluta).
      let displayRates: import("@shared/lib/money").RatesTable | undefined;
      const orderDisplayCurrency = pdfInput.displayCurrency ?? null;
      let displayRateRow: Awaited<ReturnType<typeof import("../../storage/i18n").getRateAtDate>> | null = null;
      const baseCurrencyForInvoice = (invoiceRow.currency || "NOK").toUpperCase();
      if (orderDisplayCurrency && orderDisplayCurrency.toUpperCase() !== baseCurrencyForInvoice) {
        try {
          const { getCachedRatesTable } = await import("../currency/rates-cache");
          displayRates = await getCachedRatesTable();
        } catch (rateErr) {
          logger.warn(TAG, "Failed to load currency rates for invoice PDF — falling back to NOK only", { error: String(rateErr) });
        }
        try {
          const { getRateAtDate } = await import("../../storage/i18n");
          const orderDateForRate = orderCreatedAtForRate.toISOString().slice(0, 10);
          displayRateRow = await getRateAtDate(
            baseCurrencyForInvoice,
            orderDisplayCurrency.toUpperCase(),
            orderDateForRate,
          );
        } catch (rateErr) {
          logger.warn(TAG, "Failed to look up exact rate row for invoice PDF", { error: String(rateErr) });
        }
      }

      const pdf = await generateInvoicePdf({
        ...pdfInput,
        rates: displayRates,
        displayRate: displayRateRow ? {
          base: displayRateRow.baseCurrency,
          quote: displayRateRow.quoteCurrency,
          rate: displayRateRow.rate,
          effectiveDate: displayRateRow.effectiveDate,
          source: displayRateRow.source,
          orderDate: orderCreatedAtForRate.toISOString().slice(0, 10),
          isExactDate: displayRateRow.effectiveDate
            === orderCreatedAtForRate.toISOString().slice(0, 10),
        } : null,
      });
      const archived = await archiveInvoicePdf({
        invoiceId: invoiceRow.id,
        invoiceNumber: seq.number,
        year: seq.year,
        pdf,
      });
      pdfPath = archived.pdfPath;
      await db.update(invoices).set({ pdfUrl: pdfPath, updatedAt: new Date() })
        .where(eq(invoices.id, invoiceRow.id));
      await db.update(invoiceExtra).set({
        pdfHash: archived.pdfHash,
        archivedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(invoiceExtra.invoiceId, invoiceRow.id));

      // Best-effort: last opp PDF som vedlegg på ekstern voucher i regnskaps-
      // systemet hvis admin har skrudd på autoAttachInvoicePdf på konnektoren.
      // Aldri kast — feil her skal ikke stoppe faktura-utstedelse. Task #455.
      try {
        const { attachInvoicePdfToActiveConnectors } = await import("../accounting/connector-attach");
        void attachInvoicePdfToActiveConnectors({
          invoiceId: invoiceRow.id,
          invoiceNumber: seq.number,
          pdf,
        }).catch((e) => logger.warn(TAG, `Connector PDF attach failed: ${String(e)}`));
      } catch (e: unknown) {
        logger.warn(TAG, `Connector attach module load failed: ${String(e)}`);
      }
    } catch (err: unknown) {
      logger.error(TAG, "PDF/archive failed — voiding invoice (sequence preserved)", {
        orderId, invoiceNumber: seq.number, error: String(err),
      });
      voided = true;
      // Void via `db` (ny tx) — den opprinnelige Fase A-tx-en er
      // allerede committet på dette tidspunktet.
      await db.update(invoices).set({ status: "cancelled", notes: "void: pdf_generation_failed", updatedAt: new Date() })
        .where(eq(invoices.id, invoiceRow.id));
      await db.update(invoiceExtra).set({
        voidedAt: new Date(),
        voidReason: "pdf_generation_failed",
        updatedAt: new Date(),
      }).where(eq(invoiceExtra.invoiceId, invoiceRow.id));
      await db.insert(invoiceLedger).values({
        invoiceId: invoiceRow.id,
        eventType: "void",
        amount: 0,
        reference: seq.number,
        description: "void: pdf_generation_failed",
      });
      return { invoice: invoiceRow, invoiceNumber: seq.number, kid, pdfPath: "", voided: true };
    }

    // Regnskaps-bokføring (post-commit — connector-kall holder ikke pool-klient)
    try {
      await postInvoiceIssued({
        invoice: invoiceRow,
        vatBreakdown: lines,
        totalIncVat,
        occurredAt: issuedAt,
      });
    } catch (err: unknown) {
      logger.error(TAG, "Accounting posting failed (faktura beholdes som utstedt)", {
        invoiceNumber: seq.number, error: String(err),
      });
    }

    try { signedUrl = await signedArchiveUrl(pdfPath, 900); } catch { /* ignore */ }

    return { invoice: invoiceRow, invoiceNumber: seq.number, kid, pdfPath, voided, signedUrl };
  };

  return {
    invoice: invoiceRow,
    invoiceNumber: seq.number,
    kid,
    preexisting: false,
    finalize,
  };
}

/**
 * Kompat-wrapper. Åpner egen tx for Fase A og kjører Fase B etter
 * commit. Brukes av admin-routes, sales-engine og threepl-shipment som
 * ikke har en ytre webhook-tx.
 */
export async function issueInvoice(orderId: string): Promise<IssueInvoiceResult> {
  const handle = await db.transaction(async (tx) => issueInvoiceTx(tx, orderId));
  return await handle.finalize();
}

/** Marker faktura som betalt (manuell/admin). T6 vil koble dette til bank-import. */
export async function markInvoicePaid(invoiceId: string, amount?: number, reference?: string): Promise<Invoice> {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv) throw new InvoiceServiceError(`Invoice ${invoiceId} not found`);
  if (inv.status === "paid") return inv;
  const amt = amount ?? inv.amount;
  const [updated] = await db.update(invoices).set({
    status: "paid",
    paidAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(invoices.id, invoiceId)).returning();
  await db.insert(invoiceLedger).values({
    invoiceId, eventType: "payment", amount: -amt,
    reference: reference ?? "manual",
    description: "Betaling registrert",
  });

  // Task #3034 — Faktura-betaling frigjør hold-back på purchase-eventer
  // som ventet på betaling (paymentMethod='invoice'). Relayen sender da
  // purchase til Meta/TikTok/Google/Klaviyo med ORIGINAL event_id, mens
  // lead-fallbacken som ble sendt ved checkout står som engasjement-spor.
  if (updated.orderId) {
    try {
      const { releaseInvoicePendingForOrder } = await import("../cdp/conversion-holdback");
      await releaseInvoicePendingForOrder(updated.orderId);
    } catch (err) {
      // Fail-safe: invoice-betaling skal ALDRI rulles tilbake på grunn av
      // en feil i ad-relay. Logg og fortsett.
      const { logger: lg } = await import("../../logger");
      lg.warn("InvoiceService", "release ved invoice paid feilet", {
        invoiceId, orderId: updated.orderId, error: String(err),
      });
    }
  }
  return updated;
}

/** Kreditnota — markerer original som credited, oppretter peke-tilbake-rad. */
export async function creditInvoice(invoiceId: string, reason?: string): Promise<Invoice> {
  const [orig] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!orig) throw new InvoiceServiceError(`Invoice ${invoiceId} not found`);
  if (orig.status === "credited") return orig;

  const seq = await assignNextInvoiceNumber();
  const kid = kidFromInvoiceNumber(`${seq.year}${seq.prefix}${String(seq.rawNumber).padStart(5, "0")}`);
  const [credit] = await db.insert(invoices).values({
    invoiceNumber: seq.number,
    orderId: orig.orderId,
    customerId: orig.customerId,
    frontId: orig.frontId,
    companyProfileId: orig.companyProfileId,
    status: "issued",
    amount: -(orig.amount ?? 0),
    vatAmount: -(orig.vatAmount ?? 0),
    currency: orig.currency ?? "NOK",
    issuedAt: new Date(),
    dueAt: new Date(),
    notes: reason ?? "Kreditnota",
  }).returning();

  await db.insert(invoiceExtra).values({
    invoiceId: credit.id,
    deliveryMethod: "portal_only",
    kid,
    creditNoteOf: orig.id,
    freeTextNote: reason ?? "Kreditnota",
  });

  // Marker original
  await db.update(invoices).set({ status: "credited", updatedAt: new Date() })
    .where(eq(invoices.id, invoiceId));

  await db.insert(invoiceLedger).values([
    { invoiceId: orig.id, eventType: "credit", amount: -(orig.amount ?? 0), reference: seq.number, description: reason ?? "Kreditnota utstedt" },
    { invoiceId: credit.id, eventType: "issued", amount: -(orig.amount ?? 0), reference: seq.number, description: "Kreditnota" },
  ]);

  // Regnskap revers
  try {
    const [extra] = await db.select().from(invoiceExtra).where(eq(invoiceExtra.invoiceId, orig.id));
    const vatBreakdown = (extra?.vatBreakdown as VatLine[] | null) ?? [];
    await postInvoiceCredited({ invoice: orig, vatBreakdown, totalIncVat: orig.amount ?? 0 });
  } catch (err: unknown) {
    logger.error(TAG, "Accounting credit failed", { invoiceId, error: String(err) });
  }

  return credit;
}

/** Avskrivning av tap (Dr 7830). */
export async function writeoffInvoice(invoiceId: string, amount?: number): Promise<void> {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv) throw new InvoiceServiceError(`Invoice ${invoiceId} not found`);
  const amt = amount ?? inv.amount ?? 0;
  await db.insert(invoiceLedger).values({
    invoiceId, eventType: "writeoff", amount: -amt, reference: "writeoff",
    description: "Avskrivning",
  });
  try { await postInvoiceWriteoff({ invoice: inv, amount: amt }); }
  catch (err: unknown) { logger.error(TAG, "Writeoff posting failed", { invoiceId, error: String(err) }); }
}

/** Dagslig overdue-cron — flagger forfalte fakturaer. */
export async function flagOverdueInvoices(): Promise<number> {
  const result = await db.execute(sql`
    UPDATE invoices
    SET status = 'overdue', updated_at = NOW()
    WHERE status = 'issued'
      AND paid_at IS NULL
      AND due_at IS NOT NULL
      AND due_at < NOW()
    RETURNING id
  `);
  const count = (result.rows ?? []).length;
  if (count > 0) logger.info(TAG, `Flagged ${count} invoice(s) as overdue`);
  return count;
}

/** Restkontroll — åpne fordringer per faktura via ledger-sum. */
export interface RestkontrollRow {
  invoiceId: string;
  invoiceNumber: string | null;
  customerId: string | null;
  frontId: string | null;
  issuedAt: Date | null;
  dueAt: Date | null;
  outstanding: number;
  ageDays: number;
  bucket: string; // <30 | 30-60 | 60-90 | >90
}

export async function getRestkontroll(): Promise<RestkontrollRow[]> {
  const rows = await db.execute(sql`
    SELECT i.id AS "invoiceId",
           i.invoice_number AS "invoiceNumber",
           i.customer_id AS "customerId",
           i.front_id AS "frontId",
           i.issued_at AS "issuedAt",
           i.due_at AS "dueAt",
           COALESCE(SUM(l.amount), 0)::bigint AS "outstanding",
           GREATEST(0, EXTRACT(DAY FROM NOW() - COALESCE(i.due_at, i.issued_at, NOW())))::int AS "ageDays"
    FROM invoices i
    LEFT JOIN invoice_ledger l ON l.invoice_id = i.id
    WHERE i.status IN ('issued', 'overdue', 'reminder_sent')
    GROUP BY i.id
    HAVING COALESCE(SUM(l.amount), 0) > 0
    ORDER BY i.due_at ASC NULLS LAST
  `);
  const arr = (rows.rows as unknown as Array<{
    invoiceId: string; invoiceNumber: string | null; customerId: string | null;
    frontId: string | null; issuedAt: Date | null; dueAt: Date | null;
    outstanding: string | number; ageDays: number;
  }>);
  return arr.map((r) => {
    const age = Number(r.ageDays);
    let bucket = "<30";
    if (age >= 90) bucket = ">90";
    else if (age >= 60) bucket = "60-90";
    else if (age >= 30) bucket = "30-60";
    return {
      invoiceId: r.invoiceId,
      invoiceNumber: r.invoiceNumber,
      customerId: r.customerId,
      frontId: r.frontId,
      issuedAt: r.issuedAt,
      dueAt: r.dueAt,
      outstanding: Number(r.outstanding),
      ageDays: age,
      bucket,
    };
  });
}

// =====================================================================
// Task #1132 — Re-generer faktura-PDF etter at kunden la til en ordre-
// linje via Takk-sidens "Vil du ha mer?"-blokk.
//
// - Original PDF + invoice_archive-rad røres ALDRI (Bokføringsloven §10
//   krever uendret arkivert dokument). Vi laster i stedet opp en ny
//   versjonert fil ved siden av: `…/invoices/{år}/{nummer}-amend-{n}.pdf`.
// - invoices.pdfUrl + invoice_extra.pdfHash bumpes så signedArchiveUrl,
//   admin-detaljvisningen og 3PL-/portal-PDF-henter serverer den nye
//   versjonen, samtidig som integritets-sjekken (hash-match) fortsatt
//   går igjennom.
// - En ny customer_documents-rad (kind='invoice') skrives slik at
//   "Min side"-listen og /api/customer-portal/documents/:id-endepunktet
//   plukker opp den oppdaterte PDF-en (DISTINCT ON … ORDER BY
//   created_at DESC).
// - Fakturanummer beholdes (sekvens-bevaring); versjonering uttrykkes
//   i fritekst-noten ("— Endring vN: Lagt til <dato>: …") og i objekt-
//   stien (suffix `-amend-N`).
// =====================================================================
export interface RegenerateAmendmentResult {
  pdfPath: string;
  pdfHash: string;
  documentId: string;
  amendmentSeq: number;
}

export async function regenerateInvoicePdfForAmendment(args: {
  invoiceId: string;
  amendmentNote: string;
}): Promise<RegenerateAmendmentResult | null> {
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, args.invoiceId));
  if (!invoice || !invoice.orderId) return null;
  if (invoice.status === "cancelled" || invoice.status === "credited") return null;

  const ctx = await resolveContext(invoice.orderId);
  const [extra] = await db.select().from(invoiceExtra).where(eq(invoiceExtra.invoiceId, invoice.id));
  const vatRate = invoice.vatRate ?? DEFAULT_VAT_RATE;
  const { lines, totalIncVat } = computeVatBreakdown(ctx.items, vatRate);

  // Tell tidligere amendments — bestemmer både fritekst-versjonen
  // ("v2", "v3", …) og objekt-stien-suffixet.
  const ledgerRows = await db
    .select({ id: invoiceLedger.id })
    .from(invoiceLedger)
    .where(and(eq(invoiceLedger.invoiceId, invoice.id), eq(invoiceLedger.eventType, "amended")));
  const amendmentSeq = ledgerRows.length === 0 ? 1 : ledgerRows.length;

  const invoiceNumber = invoice.invoiceNumber ?? `INV-${invoice.id.slice(0, 8)}`;
  const issuedAt = invoice.issuedAt ?? new Date();
  const dueAt = invoice.dueAt ?? new Date(issuedAt.getTime() + (invoice.dueDays ?? DEFAULT_DUE_DAYS) * 86400000);

  const composedFreeText = `${ctx.freeTextNote ?? ""}\n\n— Endring v${amendmentSeq}: ${args.amendmentNote}`.trim();

  let displayRates: import("@shared/lib/money").RatesTable | undefined;
  const orderDisplayCurrency = ctx.order.displayCurrency ?? null;
  let amendDisplayRateRow: Awaited<ReturnType<typeof import("../../storage/i18n").getRateAtDate>> | null = null;
  const amendBaseCurrency = (invoice.currency || "NOK").toUpperCase();
  if (orderDisplayCurrency && orderDisplayCurrency.toUpperCase() !== amendBaseCurrency) {
    try {
      const { getCachedRatesTable } = await import("../currency/rates-cache");
      displayRates = await getCachedRatesTable();
    } catch (rateErr) {
      logger.warn(TAG, "Failed to load currency rates for amended invoice PDF — falling back to NOK only", { error: String(rateErr) });
    }
    // Task #1601 — bevar opprinnelig kurs (på ordrens createdAt) i
    // amendment-PDF-en så reviser ser samme kursrad som original-fakturaen.
    try {
      const { getRateAtDate } = await import("../../storage/i18n");
      const orderDateForRate = (ctx.order.createdAt ?? issuedAt)
        .toISOString().slice(0, 10);
      amendDisplayRateRow = await getRateAtDate(
        amendBaseCurrency,
        orderDisplayCurrency.toUpperCase(),
        orderDateForRate,
      );
    } catch (rateErr) {
      logger.warn(TAG, "Failed to look up exact rate row for amended invoice PDF", { error: String(rateErr) });
    }
  }

  const pdf = await generateInvoicePdf({
    invoice,
    invoiceNumber,
    kid: extra?.kid ?? "",
    vatBreakdown: lines,
    totalIncVat,
    freeTextNote: composedFreeText,
    dueAt,
    issuedAt,
    company: ctx.company,
    customer: {
      name: `${ctx.order.firstName ?? ""} ${ctx.order.lastName ?? ""}`.trim(),
      address: ctx.order.address,
      zipCode: ctx.order.zipCode,
      city: ctx.order.city,
      country: ctx.order.currency === "NOK" ? "NO" : null,
      email: ctx.order.email,
    },
    lines: ctx.items.map((it) => ({
      description: it.productName,
      qty: it.quantity ?? 1,
      unitPrice: it.unitPrice,
      vatRate,
      sum: (it.unitPrice ?? 0) * (it.quantity ?? 1)
        + Math.round(((it.unitPrice ?? 0) * (it.quantity ?? 1) * vatRate) / 100),
    })),
    order: { id: ctx.order.id, wooOrderId: ctx.order.wooOrderId },
    customerOrgNumber: invoice.customerOrgNumber ?? null,
    customerCompanyName: ctx.customer?.companyName ?? null,
    ossScheme: invoice.ossScheme ?? null,
    vatTreatment: invoice.vatTreatment ?? null,
    dueDays: invoice.dueDays ?? null,
    displayCurrency: orderDisplayCurrency,
    rates: displayRates,
    displayRate: amendDisplayRateRow ? {
      base: amendDisplayRateRow.baseCurrency,
      quote: amendDisplayRateRow.quoteCurrency,
      rate: amendDisplayRateRow.rate,
      effectiveDate: amendDisplayRateRow.effectiveDate,
      source: amendDisplayRateRow.source,
      orderDate: (ctx.order.createdAt ?? issuedAt).toISOString().slice(0, 10),
      isExactDate: amendDisplayRateRow.effectiveDate
        === (ctx.order.createdAt ?? issuedAt).toISOString().slice(0, 10),
    } : null,
  });

  const privateDir = (process.env.PRIVATE_OBJECT_DIR ?? "").replace(/\/+$/, "");
  if (!privateDir) throw new InvoiceServiceError("PRIVATE_OBJECT_DIR not configured");
  const year = (issuedAt instanceof Date ? issuedAt : new Date(issuedAt)).getUTCFullYear();
  const objectPath = `${privateDir}/invoices/${year}/${invoiceNumber}-amend-${amendmentSeq}.pdf`;
  const normalized = objectPath.startsWith("/") ? objectPath : `/${objectPath}`;
  const parts = normalized.split("/").filter((p) => p.length > 0);
  const [bucketName, ...rest] = parts;
  const objectName = rest.join("/");
  const { objectStorageClient } = await import("../../replit_integrations/object_storage");
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(pdf, {
    contentType: "application/pdf",
    resumable: false,
    metadata: {
      contentType: "application/pdf",
      metadata: {
        invoiceId: invoice.id,
        invoiceNumber,
        amendmentSeq: String(amendmentSeq),
        regeneratedAt: new Date().toISOString(),
      },
    },
  });
  const pdfHash = createHash("sha256").update(pdf).digest("hex");

  await db.update(invoices).set({ pdfUrl: objectPath, updatedAt: new Date() })
    .where(eq(invoices.id, invoice.id));
  await db.update(invoiceExtra).set({
    pdfHash,
    updatedAt: new Date(),
  }).where(eq(invoiceExtra.invoiceId, invoice.id));

  const [doc] = await db.insert(customerDocuments).values({
    frontId: invoice.frontId ?? null,
    customerId: invoice.customerId ?? null,
    relatedOrderId: invoice.orderId,
    kind: "invoice",
    pdfPath: objectPath,
    pdfHash,
    byteLength: pdf.byteLength,
    metadata: {
      invoiceId: invoice.id,
      invoiceNumber,
      amendmentSeq,
      amendmentNote: args.amendmentNote,
      regeneratedAt: new Date().toISOString(),
    },
  }).returning();

  return { pdfPath: objectPath, pdfHash, documentId: doc.id, amendmentSeq };
}
