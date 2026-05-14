// Task #2248 — Månedlig generering + utsending av plattform-faktura.
// Task #2250 — Når en NY faktura er laget, sendes PDF-vedlegget automatisk
// til alle aktive mottakere i `site_settings.invoiceRecipients` (type=Faktura)
// via `sendGenericEmail`-pipen (token-basert, front-aware brand). PDF-en
// rendres med Puppeteer fra samme HTML-mal som FakturaPdfMal i admin, så
// vedlegget ser identisk ut med admin-forhåndsvisningen. Sende-status
// skrives til `communication_logs` via samme pipe slik at vi kan se i
// Kommunikasjon-tidslinjen om mottakerne fikk fakturaen.
//
// Kjøres som del av runDailyTasks; idempotent via UNIQUE
// (tenant_id, period_start, period_end).

import { logger } from "../logger";
import {
  createInvoiceForPeriod,
  previousMonthRange,
  ensurePlatformBillingTables,
  markInvoiceNotified,
  recordInvoiceEvent,
  listKnownTenantIds,
  getInvoiceWithLines,
  renderInvoicePdfViaPuppeteer,
  renderInvoicePdf,
} from "../services/platform-billing";
import { resolveFrontBrand } from "../services/front-brand";
import { sendGenericEmail } from "../email";
import { db } from "../db";
import { siteSettings } from "@shared/schema/system";
import { eq } from "drizzle-orm";

const TAG = "PlatformBillingMonthly";

export interface MonthlyInvoiceRunResult {
  ranAt: string;
  skipped?: "out_of_window";
  tenants: Array<{
    tenantId: string;
    invoiceNumber: string;
    totalOre: number;
    created: boolean;
    notified: number;
    error?: string;
  }>;
}

interface InvoiceRecipient {
  name: string;
  email: string;
  type: "Faktura" | "Kvittering";
  enabled: boolean;
}

async function loadInvoiceRecipients(): Promise<InvoiceRecipient[]> {
  try {
    const [row] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, "invoiceRecipients"))
      .limit(1);
    if (!row?.value) return [];
    const raw = typeof row.value === "string" ? row.value : JSON.stringify(row.value);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r: InvoiceRecipient) =>
      r && typeof r.email === "string" && r.email.includes("@") && r.enabled !== false && r.type === "Faktura",
    );
  } catch (err) {
    logger.warn(TAG, "Klarte ikke lese invoiceRecipients", { err: String(err) });
    return [];
  }
}

// Token-basert mal — samme stil som andre system-mailer i pipen.
// Tokens (`{{brandName}}`, `{{invoiceNumber}}`, `{{totalKr}}`, `{{kid}}`,
// `{{brandUrl}}`) interpoleres her i stedet for via DB-malen fordi
// platform-faktura-mailen er en fast system-mail uten admin-redigering.
function renderInvoiceEmailHtml(tokens: Record<string, string>): string {
  return `<p>Hei,</p>
<p>Ny plattform-faktura er klar:</p>
<ul>
  <li><strong>Faktura:</strong> ${tokens.invoiceNumber}</li>
  <li><strong>Beløp:</strong> ${tokens.totalKr}</li>
  <li><strong>KID:</strong> ${tokens.kid}</li>
</ul>
<p>Fakturaen ligger som PDF-vedlegg. Åpne admin → Faktura &amp; abonnement for full historikk.</p>
<p>Mvh<br>${tokens.brandName}<br><a href="${tokens.brandUrl}">${tokens.brandUrl}</a></p>`;
}

function renderInvoiceEmailText(tokens: Record<string, string>): string {
  return `Hei,

Ny plattform-faktura er klar:

  Faktura:  ${tokens.invoiceNumber}
  Beløp:    ${tokens.totalKr}
  KID:      ${tokens.kid}

Fakturaen ligger som PDF-vedlegg. Åpne admin → Faktura & abonnement for full historikk.

Mvh
${tokens.brandName}
${tokens.brandUrl}`;
}

async function notifyRecipients(
  invoiceNumber: string,
  totalOre: number,
  kid: string | null,
  invoiceId: string,
): Promise<number> {
  const recipients = await loadInvoiceRecipients();
  if (recipients.length === 0) {
    await recordInvoiceEvent(invoiceId, "notify_skipped", "Ingen aktive faktura-mottakere konfigurert");
    return 0;
  }

  const brand = await resolveFrontBrand();
  const totalKr = (totalOre / 100).toLocaleString("nb-NO", { style: "currency", currency: "NOK" });
  const tokens: Record<string, string> = {
    brandName: brand.brandName,
    brandUrl: brand.brandUrl,
    invoiceNumber,
    totalKr,
    kid: kid ?? "—",
  };
  const subject = `${brand.brandName} — Plattform-faktura ${invoiceNumber}`;
  const html = renderInvoiceEmailHtml(tokens);
  const text = renderInvoiceEmailText(tokens);

  // Hent linjer + render PDF én gang for hele mottaker-batchen. Bruker
  // Puppeteer mot FakturaPdfMal-HTML-en, med jsPDF-fallback hvis
  // headless-Chrome ikke kan starte (f.eks. test-env uten Chromium).
  let pdf: Buffer;
  let renderedVia: "puppeteer" | "jspdf" = "puppeteer";
  try {
    const detail = await getInvoiceWithLines(invoiceId);
    if (!detail) {
      logger.warn(TAG, `Faktura ${invoiceId} forsvant før PDF-rendering`);
      await recordInvoiceEvent(invoiceId, "notify_failed", "Faktura forsvant før PDF-rendering");
      return 0;
    }
    try {
      pdf = await renderInvoicePdfViaPuppeteer(detail.invoice, detail.lines, brand.brandName, brand.brandUrl);
    } catch (puppeteerErr) {
      logger.warn(TAG, "Puppeteer-rendering feilet, fallback til jsPDF", { err: String(puppeteerErr) });
      renderedVia = "jspdf";
      pdf = await renderInvoicePdf(detail.invoice, detail.lines, brand.brandName, brand.brandUrl);
    }
  } catch (err) {
    logger.error(TAG, "Klarte ikke generere PDF for plattform-faktura", { err: String(err), invoiceId });
    await recordInvoiceEvent(invoiceId, "notify_failed", `PDF-rendering feilet: ${String(err)}`);
    return 0;
  }
  const pdfFilename = `${invoiceNumber}.pdf`;
  const sentEmails: string[] = [];

  for (const r of recipients) {
    const result = await sendGenericEmail({
      to: r.email,
      recipientName: r.name,
      subject,
      html,
      text,
      type: "platform_invoice",
      relatedEntityType: "platform_invoice",
      relatedEntityId: invoiceId,
      metadata: {
        invoiceNumber,
        invoiceId,
        kid: kid ?? null,
        totalOre,
        renderedVia,
      },
      attachments: [{ filename: pdfFilename, content: pdf }],
    });
    if (result.ok) {
      sentEmails.push(r.email);
    } else {
      logger.warn(TAG, `Sending feilet for ${r.email}`, { error: result.error });
    }
  }

  if (sentEmails.length > 0) {
    await markInvoiceNotified(invoiceId, sentEmails);
  } else {
    await recordInvoiceEvent(invoiceId, "notify_failed", "Ingen mottakere fikk fakturaen");
  }
  return sentEmails.length;
}

export async function processPlatformBillingMonthly(now: Date = new Date()): Promise<MonthlyInvoiceRunResult> {
  await ensurePlatformBillingTables();
  const dayOfMonth = now.getUTCDate();
  if (dayOfMonth > 3) {
    return { ranAt: now.toISOString(), skipped: "out_of_window", tenants: [] };
  }
  const { start, end } = previousMonthRange(now);
  const tenantIds = await listKnownTenantIds();
  const tenants: MonthlyInvoiceRunResult["tenants"] = [];
  for (const tenantId of tenantIds) {
    try {
      const result = await createInvoiceForPeriod(start, end, { now, tenantId });
      let notified = 0;
      if (result.created) {
        notified = await notifyRecipients(
          result.invoice.invoiceNumber,
          Number(result.invoice.totalOre),
          result.invoice.kid,
          result.invoice.id,
        );
      } else {
        logger.info(TAG, `Faktura ${result.invoice.invoiceNumber} (tenant=${tenantId}) allerede laget — hopper over.`);
      }
      tenants.push({
        tenantId,
        invoiceNumber: result.invoice.invoiceNumber,
        totalOre: Number(result.invoice.totalOre),
        created: result.created,
        notified,
      });
    } catch (err) {
      logger.error(TAG, `Klarte ikke generere månedlig plattform-faktura for tenant=${tenantId}`, { err: String(err) });
      tenants.push({
        tenantId,
        invoiceNumber: "",
        totalOre: 0,
        created: false,
        notified: 0,
        error: String(err),
      });
    }
  }
  return { ranAt: now.toISOString(), tenants };
}
