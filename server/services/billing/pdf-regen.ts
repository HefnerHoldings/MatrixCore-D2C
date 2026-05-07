// Task #1145 — Re-render manglende faktura-PDF on demand.
//
// Inkasso-flushen (`server/jobs/invoice-reminders.ts`) trenger å attache
// den faktiske regningen som vedlegg på inkasso-varselet. Hvis arkiv-raden
// (`invoice_archive`) mangler OG `invoice.pdfUrl` er null (f.eks. fakturaer
// utstedt før Task #455 wiret arkivering, eller hvor PDF-genereringen
// feilet men fakturaen ble beholdt), vil vi her samle invoice + order +
// items + company og rendre PDF-en på nytt via `generateInvoicePdf`,
// arkivere via `archiveInvoicePdf`, og returnere arkiv-resultatet så
// kalleren kan attache som vedlegg.
//
// Skiller seg fra `issueInvoice` ved at vi IKKE tildeler nytt nummer eller
// rører `invoiceLedger`/regnskapsbokføring — det er en ren
// gjenproduksjon av et allerede utstedt dokument. Best-effort: hvis
// kontekst-oppslag feiler (mangler order/items, mangler company),
// kaster vi og kalleren faller tilbake til å sende uten vedlegg.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import {
  invoices,
  invoiceExtra,
  companyProfiles,
  fronts,
  type Invoice,
  type CompanyProfile,
} from "@shared/schema";
import { orders, orderItems, customers } from "@shared/schema/orders";
import { generateInvoicePdf } from "./pdf";
import { archiveInvoicePdf, type ArchiveResult } from "./archive";
import { kidFromInvoiceNumber } from "./kid";

const DEFAULT_VAT_RATE = 25;

async function resolveCompany(
  invoice: Invoice,
): Promise<CompanyProfile> {
  if (invoice.companyProfileId) {
    const [c] = await db
      .select()
      .from(companyProfiles)
      .where(eq(companyProfiles.id, invoice.companyProfileId));
    if (c) return c;
  }
  if (invoice.frontId) {
    const [front] = await db.select().from(fronts).where(eq(fronts.id, invoice.frontId));
    if (front?.companyProfileId) {
      const [c] = await db
        .select()
        .from(companyProfiles)
        .where(eq(companyProfiles.id, front.companyProfileId));
      if (c) return c;
    }
  }
  const [defaultCompany] = await db
    .select()
    .from(companyProfiles)
    .where(eq(companyProfiles.isDefault, true));
  if (defaultCompany) return defaultCompany;
  const [any] = await db.select().from(companyProfiles).limit(1);
  if (any) return any;
  throw new Error("No company profile available for invoice PDF re-render");
}

/**
 * Rendrer faktura-PDF på nytt fra eksisterende invoice + tilhørende ordre/
 * items/kunde/firma og arkiverer resultatet. Returnerer arkiv-data
 * (pdfPath/pdfHash) som kan brukes direkte som vedlegg.
 */
export async function regenerateAndArchiveInvoicePdf(
  invoiceId: string,
): Promise<ArchiveResult> {
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!invoice) throw new Error(`Invoice ${invoiceId} not found`);
  if (!invoice.invoiceNumber) {
    throw new Error(`Invoice ${invoiceId} has no invoice_number — cannot re-render`);
  }

  const [extra] = await db
    .select()
    .from(invoiceExtra)
    .where(eq(invoiceExtra.invoiceId, invoiceId));

  const company = await resolveCompany(invoice);

  const [order] = invoice.orderId
    ? await db.select().from(orders).where(eq(orders.id, invoice.orderId))
    : [undefined];

  const items = invoice.orderId
    ? await db.select().from(orderItems).where(eq(orderItems.orderId, invoice.orderId))
    : [];

  const [customer] = invoice.customerId
    ? await db.select().from(customers).where(eq(customers.id, invoice.customerId))
    : [undefined];

  const issuedAt = invoice.issuedAt ?? invoice.createdAt ?? new Date();
  const dueAt = invoice.dueAt ?? issuedAt;
  const vatRate = invoice.vatRate ?? DEFAULT_VAT_RATE;

  // Foretrekk lagret KID/breakdown/free-text fra invoice_extra.
  // Faller tilbake til beregning når raden mangler (eldre fakturaer).
  const kid =
    extra?.kid ?? kidFromInvoiceNumber(invoice.invoiceNumber);

  const storedBreakdown = Array.isArray(extra?.vatBreakdown)
    ? (extra!.vatBreakdown as Array<{ rate: number; base: number; vat: number }>)
    : [];

  let lines: Array<{ description: string; qty: number; unitPrice: number; vatRate: number; sum: number }>;
  let vatBreakdown: Array<{ rate: number; base: number; vat: number }>;
  let totalIncVat: number;

  if (items.length > 0) {
    lines = items.map((it) => {
      const base = (it.unitPrice ?? 0) * (it.quantity ?? 1);
      const vat = Math.round((base * vatRate) / 100);
      return {
        description: it.productName,
        qty: it.quantity ?? 1,
        unitPrice: it.unitPrice ?? 0,
        vatRate,
        sum: base + vat,
      };
    });
    if (storedBreakdown.length > 0) {
      vatBreakdown = storedBreakdown;
    } else {
      const totalBase = items.reduce(
        (s, it) => s + (it.unitPrice ?? 0) * (it.quantity ?? 1),
        0,
      );
      const totalVat = Math.round((totalBase * vatRate) / 100);
      vatBreakdown = [{ rate: vatRate, base: totalBase, vat: totalVat }];
    }
    totalIncVat = invoice.amount ?? lines.reduce((s, l) => s + l.sum, 0);
  } else {
    // Ingen ordrelinjer — rekonstruer en samlerad fra invoice.amount så
    // PDF-en likevel inneholder beløpet kunden skylder.
    const total = invoice.amount ?? 0;
    const vatAmount = invoice.vatAmount ?? Math.round((total * vatRate) / (100 + vatRate));
    const base = total - vatAmount;
    lines = [
      {
        description: `Faktura ${invoice.invoiceNumber}`,
        qty: 1,
        unitPrice: base,
        vatRate,
        sum: total,
      },
    ];
    vatBreakdown = storedBreakdown.length > 0
      ? storedBreakdown
      : [{ rate: vatRate, base, vat: vatAmount }];
    totalIncVat = total;
  }

  const customerName = order
    ? `${order.firstName ?? ""} ${order.lastName ?? ""}`.trim()
    : [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim()
      || customer?.companyName
      || "Kunde";

  // Task #1601 — slå opp valutakursen som var aktiv på ordrens
  // createdAt så re-renderet PDF bærer effective_date + kilde + faktor
  // (samme oppslag som issueInvoice). Best-effort.
  let regenDisplayRateRow: Awaited<ReturnType<typeof import("../../storage/i18n").getRateAtDate>> | null = null;
  const regenBaseCurrency = (invoice.currency || "NOK").toUpperCase();
  const regenDisplayCurrency = order?.displayCurrency ?? null;
  const regenOrderDate = (order?.createdAt ?? issuedAt).toISOString().slice(0, 10);
  if (regenDisplayCurrency && regenDisplayCurrency.toUpperCase() !== regenBaseCurrency) {
    try {
      const { getRateAtDate } = await import("../../storage/i18n");
      regenDisplayRateRow = await getRateAtDate(
        regenBaseCurrency,
        regenDisplayCurrency.toUpperCase(),
        regenOrderDate,
      );
    } catch { /* best-effort */ }
  }

  const pdf = await generateInvoicePdf({
    invoice,
    invoiceNumber: invoice.invoiceNumber,
    kid,
    vatBreakdown,
    totalIncVat,
    freeTextNote: extra?.freeTextNote ?? "Takk for handelen.",
    dueAt,
    issuedAt,
    company,
    customer: {
      name: customerName,
      address: order?.address ?? null,
      zipCode: order?.zipCode ?? null,
      city: order?.city ?? null,
      country: invoice.countryCode ?? "NO",
      email: order?.email ?? customer?.email ?? null,
    },
    lines,
    order: order ? { id: order.id, wooOrderId: order.wooOrderId } : undefined,
    customerOrgNumber: invoice.customerOrgNumber ?? null,
    customerCompanyName: customer?.companyName ?? null,
    ossScheme: invoice.ossScheme ?? null,
    vatTreatment: invoice.vatTreatment ?? null,
    dueDays: invoice.dueDays ?? null,
    displayCurrency: regenDisplayCurrency,
    displayRate: regenDisplayRateRow ? {
      base: regenDisplayRateRow.baseCurrency,
      quote: regenDisplayRateRow.quoteCurrency,
      rate: regenDisplayRateRow.rate,
      effectiveDate: regenDisplayRateRow.effectiveDate,
      source: regenDisplayRateRow.source,
      orderDate: regenOrderDate,
      isExactDate: regenDisplayRateRow.effectiveDate === regenOrderDate,
    } : null,
  });

  const archived = await archiveInvoicePdf({
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    year: issuedAt.getFullYear(),
    pdf,
  });

  // Speile arkivet inn i invoices.pdfUrl + invoice_extra slik at neste
  // varsel finner PDF-en uten å re-rendre.
  await db
    .update(invoices)
    .set({ pdfUrl: archived.pdfPath, updatedAt: new Date() })
    .where(eq(invoices.id, invoice.id));
  await db
    .insert(invoiceExtra)
    .values({
      invoiceId: invoice.id,
      deliveryMethod: extra?.deliveryMethod ?? "portal_only",
      kid,
      vatBreakdown,
      freeTextNote: extra?.freeTextNote ?? null,
      pdfHash: archived.pdfHash,
      archivedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: invoiceExtra.invoiceId,
      set: {
        pdfHash: archived.pdfHash,
        archivedAt: new Date(),
        kid,
        vatBreakdown,
        updatedAt: new Date(),
      },
    });

  return archived;
}
