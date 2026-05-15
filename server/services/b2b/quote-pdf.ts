// Task #2441 (Kategori D) — PDF-rendring av B2B-tilbud.
//
// Gjenbruker Puppeteer-mønsteret fra `server/services/billing/pdf.ts`:
// render HTML → PDF buffer → upload til object storage. Vi laster
// puppeteer dynamisk så modulen ikke trekker browser-binæren ved
// boot for installasjoner som ikke trenger PDF.

import { logger } from "../../logger";
import type { B2bQuote, B2bQuoteLine } from "@shared/schema";

const TAG = "QuotePdf";

export interface QuotePdfInput {
  quote: B2bQuote;
  lines: B2bQuoteLine[];
  businessAccount?: { name: string; orgNumber?: string | null; billingAddress?: unknown } | null;
  publicPortalUrl?: string | null;
}

function formatOre(amountOre: number, currency: string): string {
  const value = (amountOre / 100).toLocaleString("nb-NO", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  return `${value} ${currency}`;
}

function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]!));
}

export function renderQuoteHtml(input: QuotePdfInput): string {
  const { quote, lines, businessAccount, publicPortalUrl } = input;
  const linesHtml = lines.map((l) => `
    <tr>
      <td>${escapeHtml(l.description)}${l.sku ? `<br><small>${escapeHtml(l.sku)}</small>` : ""}</td>
      <td class="num">${l.quantity}</td>
      <td class="num">${formatOre(l.unitPriceOre, quote.currency)}</td>
      <td class="num">${l.discountOre > 0 ? "-" + formatOre(l.discountOre, quote.currency) : "-"}</td>
      <td class="num">${l.vatRate}%</td>
      <td class="num">${formatOre((l.unitPriceOre * l.quantity) - l.discountOre, quote.currency)}</td>
    </tr>
  `).join("");

  const validUntil = quote.validUntil
    ? new Date(quote.validUntil).toLocaleDateString("nb-NO")
    : "Ikke satt";

  return `<!doctype html>
<html lang="nb"><head>
<meta charset="utf-8">
<title>Tilbud ${escapeHtml(quote.quoteNumber)}</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; color: #111; padding: 40px; }
  h1 { margin: 0 0 8px; font-size: 28px; }
  .meta { color: #555; margin-bottom: 32px; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; }
  th, td { padding: 10px 8px; border-bottom: 1px solid #e5e5e5; text-align: left; vertical-align: top; }
  th { background: #f7f5f1; font-weight: 600; font-size: 13px; }
  .num { text-align: right; }
  .totals { margin-top: 24px; width: 320px; margin-left: auto; }
  .totals td { padding: 6px 0; }
  .totals .grand { border-top: 2px solid #111; font-weight: 700; font-size: 18px; }
  .notes { margin-top: 32px; padding: 16px; background: #faf8f3; border-left: 3px solid #d4af37; }
  .footer { margin-top: 48px; color: #666; font-size: 12px; }
  .cta { margin-top: 24px; padding: 12px 16px; background: #d4af37; color: #111; text-decoration: none; display: inline-block; border-radius: 4px; }
</style>
</head><body>
  <h1>Tilbud ${escapeHtml(quote.quoteNumber)}</h1>
  <div class="meta">
    ${businessAccount ? `<div><strong>${escapeHtml(businessAccount.name)}</strong>${businessAccount.orgNumber ? " · org.nr " + escapeHtml(businessAccount.orgNumber) : ""}</div>` : ""}
    <div>Gyldig til: ${validUntil}</div>
    <div>Valuta: ${escapeHtml(quote.currency)}</div>
  </div>
  <table>
    <thead><tr>
      <th>Beskrivelse</th><th class="num">Antall</th><th class="num">Enhetspris</th>
      <th class="num">Rabatt</th><th class="num">MVA</th><th class="num">Sum eks. MVA</th>
    </tr></thead>
    <tbody>${linesHtml}</tbody>
  </table>
  <table class="totals">
    <tr><td>Sum eks. MVA</td><td class="num">${formatOre(quote.subtotalOre, quote.currency)}</td></tr>
    ${quote.discountOre > 0 ? `<tr><td>Rabatt</td><td class="num">-${formatOre(quote.discountOre, quote.currency)}</td></tr>` : ""}
    <tr><td>MVA</td><td class="num">${formatOre(quote.vatOre, quote.currency)}</td></tr>
    <tr class="grand"><td>Totalt</td><td class="num">${formatOre(quote.totalOre, quote.currency)}</td></tr>
  </table>
  ${quote.notesCustomer ? `<div class="notes">${escapeHtml(quote.notesCustomer)}</div>` : ""}
  ${publicPortalUrl ? `<p><a class="cta" href="${escapeHtml(publicPortalUrl)}">Se og aksepter tilbud</a></p>` : ""}
  <div class="footer">Generert ${new Date().toLocaleString("nb-NO")}</div>
</body></html>`;
}

export async function renderQuotePdfBuffer(input: QuotePdfInput): Promise<Buffer | null> {
  try {
    const puppeteer = (await import("puppeteer")).default;
    const browser = await puppeteer.launch({
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      headless: true,
    });
    try {
      const page = await browser.newPage();
      await page.setContent(renderQuoteHtml(input), { waitUntil: "domcontentloaded" });
      const pdf = await page.pdf({ format: "A4", margin: { top: "1cm", bottom: "1cm", left: "1cm", right: "1cm" } });
      return Buffer.from(pdf);
    } finally {
      await browser.close();
    }
  } catch (err) {
    logger.warn(TAG, "PDF-rendering feilet", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

/**
 * Lagrer PDF til object storage og returnerer offentlig URL.
 * Returnerer null på feil — kalleren bør falle tilbake til kun HTML-link.
 */
export async function renderAndStoreQuotePdf(input: QuotePdfInput): Promise<string | null> {
  const buf = await renderQuotePdfBuffer(input);
  if (!buf) return null;
  try {
    const { ObjectStorageService } = await import("../../replit_integrations/object_storage/objectStorage");
    const storage = new ObjectStorageService();
    const objectPath = `quotes/${input.quote.tenantId}/${input.quote.quoteNumber}.pdf`;
    // ObjectStorageService eksponerer ulike helper-metoder; vi prøver flere navn.
    const svc = storage as unknown as Record<string, unknown>;
    const upload = (svc.uploadPublicObject ?? svc.uploadObject ?? svc.putObject) as
      | ((path: string, body: Buffer, contentType?: string) => Promise<string | { url?: string }>)
      | undefined;
    if (!upload) {
      logger.warn(TAG, "ObjectStorageService eksponerer ingen upload-metode");
      return null;
    }
    const result = await upload.call(storage, objectPath, buf, "application/pdf");
    if (typeof result === "string") return result;
    return result?.url ?? `/objects/${objectPath}`;
  } catch (err) {
    logger.warn(TAG, "Klarte ikke laste opp PDF", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}
