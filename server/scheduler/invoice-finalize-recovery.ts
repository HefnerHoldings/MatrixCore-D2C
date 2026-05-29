// Task #2993 — Recovery-jobb for fakturaer som mangler PDF eller
// e-post etter en server-krasj mellom Fase A (commit) og Fase B
// (post-commit) i issueInvoiceTx-flyten.
//
// Webhook-dedupen i processWebhookEventTx hindrer PSP-retry fra å
// re-fyrer finalize-arbeidet, så vi trenger en aktiv bakgrunns-jobb
// som plukker opp sluttede fakturaer med status='issued'/'paid'/
// 'overdue' som mangler pdfUrl eller e-postbekreftelse.
//
// Kjøres som del av hourly-ticker. Idempotent:
//   - regenerateAndArchiveInvoicePdf oppdaterer invoices.pdfUrl + invoice_extra.pdfHash
//   - sendOrderEmail har unik constraint på (relatedOrderId, kind)
//     slik at dobbelsending aldri skjer selv om jobben kjøres igjen

import { and, eq, isNull, lt, inArray, isNotNull } from "drizzle-orm";
import { db } from "../db";
import {
  invoices,
  invoiceExtra,
  emailOutbox,
  companyProfiles,
} from "@shared/schema";
import { orders } from "@shared/schema/orders";
import { regenerateAndArchiveInvoicePdf } from "../services/billing/pdf-regen";
import { sendOrderEmail } from "../services/email/dispatcher";
import { logger } from "../logger";
import { buildSingleAmountVar } from "../email";

const TAG = "InvoiceFinalizeRecovery";

const BATCH = 20;
const MIN_AGE_MS = 10 * 60 * 1000;
const ALERT_THRESHOLD = 3;

let lastRunAt = 0;
const RUN_INTERVAL_MS = 60 * 60 * 1000;

export interface FinalizeRecoveryResult {
  scanned: number;
  pdfRecovered: number;
  emailRecovered: number;
  errors: number;
}

export async function processInvoiceFinalizeRecovery(): Promise<FinalizeRecoveryResult> {
  const now = Date.now();
  if (now - lastRunAt < RUN_INTERVAL_MS) {
    return { scanned: 0, pdfRecovered: 0, emailRecovered: 0, errors: 0 };
  }
  lastRunAt = now;

  const result: FinalizeRecoveryResult = {
    scanned: 0,
    pdfRecovered: 0,
    emailRecovered: 0,
    errors: 0,
  };

  try {
    const cutoff = new Date(now - MIN_AGE_MS);

    const stuck = await db
      .select({ invoice: invoices, extra: invoiceExtra })
      .from(invoices)
      .leftJoin(invoiceExtra, eq(invoiceExtra.invoiceId, invoices.id))
      .where(
        and(
          inArray(invoices.status, ["issued", "paid", "overdue"]),
          isNull(invoices.pdfUrl),
          isNull(invoiceExtra.voidedAt),
          isNotNull(invoices.invoiceNumber),
          lt(invoices.issuedAt, cutoff),
        ),
      )
      .limit(BATCH);

    result.scanned = stuck.length;

    for (const { invoice, extra } of stuck) {
      try {
        const archived = await regenerateAndArchiveInvoicePdf(invoice.id);
        result.pdfRecovered++;
        logger.info(TAG, `PDF gjenopprettet for faktura ${invoice.invoiceNumber}`, {
          invoiceId: invoice.id,
          pdfPath: archived.pdfPath,
        });

        if (invoice.orderId && extra?.deliveryMethod === "email") {
          const [existingEmail] = await db
            .select({ id: emailOutbox.id })
            .from(emailOutbox)
            .where(
              and(
                eq(emailOutbox.relatedOrderId, invoice.orderId),
                eq(emailOutbox.kind, "invoice_issued"),
              ),
            )
            .limit(1);

          if (!existingEmail) {
            try {
              await sendInvoiceIssuedEmail(invoice, archived.pdfPath);
              result.emailRecovered++;
              logger.info(TAG, `E-post re-køet for faktura ${invoice.invoiceNumber}`, {
                invoiceId: invoice.id,
              });
            } catch (emailErr: unknown) {
              logger.warn(TAG, `E-post re-kø feilet for faktura ${invoice.invoiceNumber}`, {
                invoiceId: invoice.id,
                error: String(emailErr),
              });
            }
          }
        }
      } catch (err: unknown) {
        result.errors++;
        logger.error(TAG, `Recovery feilet for faktura ${invoice.invoiceNumber ?? invoice.id}`, {
          invoiceId: invoice.id,
          error: String(err),
        });
      }
    }

    if (result.scanned > 0) {
      logger.info(
        TAG,
        `Recovery-tikk: scanned=${result.scanned} pdfRecovered=${result.pdfRecovered} emailRecovered=${result.emailRecovered} errors=${result.errors}`,
      );
    }

    if (result.scanned >= ALERT_THRESHOLD) {
      try {
        const { createOrbNotification, ensureOrbTables } = await import("../orb-memory");
        await ensureOrbTables();
        const { sql } = await import("drizzle-orm");
        const existing = await db.execute(
          sql`SELECT id FROM orb_notifications WHERE type = 'invoice_finalize_backlog' AND read = false AND created_at > NOW() - INTERVAL '1 hour'`,
        );
        if (!existing.rows.length) {
          await createOrbNotification(
            "invoice_finalize_backlog",
            "Fakturaer mangler PDF/e-post",
            `${result.scanned} faktura(er) manglet PDF/e-post og ble plukket opp av recovery-jobben. Dette kan indikere hyppige server-krasj. Sjekk server-loggen.`,
            "warning",
          );
        }
        try {
          const { createAdminNotification } = await import("../notifications");
          await createAdminNotification(
            "invoice_finalize_backlog",
            "Fakturaer manglet PDF/e-post",
            `${result.scanned} faktura(er) ble gjenopprettet av bakgrunns-recovery-jobben. Kan indikere server-krasj under finalisering.`,
            "/admin/billing",
          );
        } catch { /* non-critical */ }
      } catch (orbErr: unknown) {
        logger.warn(TAG, "Orb-varsling feilet", { error: String(orbErr) });
      }
    }
  } catch (err: unknown) {
    logger.error(TAG, "Recovery-tikk feilet", { error: String(err) });
  }

  return result;
}

/**
 * Gjenopprett PDF + e-post for én faktura direkte (brukes fra admin-rute).
 * Returnerer hva som ble gjort.
 */
export async function finalizeInvoiceRecovery(invoiceId: string): Promise<{
  pdfRecovered: boolean;
  emailRecovered: boolean;
  pdfPath: string;
  alreadyHadPdf: boolean;
}> {
  const [invoice] = await db
    .select()
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
  if (!invoice) throw new Error(`Invoice ${invoiceId} not found`);
  if (!invoice.invoiceNumber) throw new Error(`Invoice ${invoiceId} has no invoice number`);

  const [extra] = await db
    .select()
    .from(invoiceExtra)
    .where(eq(invoiceExtra.invoiceId, invoiceId));

  let pdfPath = invoice.pdfUrl ?? "";
  let pdfRecovered = false;
  const alreadyHadPdf = !!invoice.pdfUrl;

  if (!alreadyHadPdf) {
    const archived = await regenerateAndArchiveInvoicePdf(invoiceId);
    pdfPath = archived.pdfPath;
    pdfRecovered = true;
  }

  let emailRecovered = false;
  if (invoice.orderId && extra?.deliveryMethod === "email" && pdfPath) {
    const [existingEmail] = await db
      .select({ id: emailOutbox.id })
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.relatedOrderId, invoice.orderId),
          eq(emailOutbox.kind, "invoice_issued"),
        ),
      )
      .limit(1);

    if (!existingEmail) {
      await sendInvoiceIssuedEmail(invoice, pdfPath);
      emailRecovered = true;
    }
  }

  return { pdfRecovered, emailRecovered, pdfPath, alreadyHadPdf };
}

async function sendInvoiceIssuedEmail(
  invoice: typeof invoices.$inferSelect,
  pdfPath: string,
): Promise<void> {
  if (!invoice.orderId) return;

  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, invoice.orderId));
  if (!order?.email) return;

  const [company] = invoice.companyProfileId
    ? await db
        .select()
        .from(companyProfiles)
        .where(eq(companyProfiles.id, invoice.companyProfileId))
    : [undefined];

  const [extra] = await db
    .select()
    .from(invoiceExtra)
    .where(eq(invoiceExtra.invoiceId, invoice.id));

  const invoiceCurrency = invoice.currency ?? "NOK";
  const displayCcy = order.displayCurrency ?? null;
  const displayLocale = order.displayLocale ?? "nb-NO";
  const amountMinor = invoice.amount ?? 0;

  let invoiceTotalFormatted = "";
  let invoiceTotalLegacy = "";
  try {
    invoiceTotalFormatted = await buildSingleAmountVar({
      amountMinor,
      orderCurrency: invoiceCurrency,
      displayCurrency: displayCcy,
      locale: displayLocale,
    });
    invoiceTotalLegacy = (amountMinor / 100).toLocaleString("nb-NO", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  } catch {
    invoiceTotalLegacy = (amountMinor / 100).toLocaleString("nb-NO", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    invoiceTotalFormatted = `kr ${invoiceTotalLegacy}`;
  }

  const kid = extra?.kid ?? "";
  const dueDateLabel = invoice.dueAt
    ? new Date(invoice.dueAt).toLocaleDateString("nb-NO", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

  await sendOrderEmail({
    kind: "invoice_issued",
    orderId: invoice.orderId,
    attachments: [
      {
        kind: "invoice",
        pdfPath,
        filename: `faktura-${invoice.invoiceNumber ?? invoice.id}.pdf`,
      },
    ],
    variables: {
      invoiceNumber: invoice.invoiceNumber ?? "",
      invoiceTotal: invoiceTotalLegacy,
      invoiceTotalFormatted,
      dueDate: dueDateLabel,
      kid,
      accountNumber: company?.bankAccount ?? "",
    },
  });
}
