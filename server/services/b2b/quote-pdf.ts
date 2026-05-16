// Task #2441 (Kategori D) — PDF-rendring av B2B-tilbud.
//
// Gjenbruker Puppeteer-mønsteret fra `server/services/billing/pdf.ts`:
// render HTML → PDF buffer → upload til object storage. Vi laster
// puppeteer dynamisk så modulen ikke trekker browser-binæren ved
// boot for installasjoner som ikke trenger PDF.

import { logger } from "../../logger";
import type { B2bQuote, B2bQuoteLine } from "@shared/schema";

const TAG = "QuotePdf";

// Task #2497 — per-tenant branding på tilbuds-PDF.
// `logoUrl` legges inn som <img>-tag, `primaryColor` styrer aksent-farge
// (header-strek og CTA-knapp). `senderName` vises i footer.
export interface QuoteBranding {
  logoUrl?: string | null;
  primaryColor?: string | null;
  senderName?: string | null;
}

export interface QuotePdfInput {
  quote: B2bQuote;
  lines: B2bQuoteLine[];
  businessAccount?: { name: string; orgNumber?: string | null; billingAddress?: unknown } | null;
  publicPortalUrl?: string | null;
  branding?: QuoteBranding | null;
}

const DEFAULT_PRIMARY_COLOR = "#d4af37";

function isSafeColor(value: string | null | undefined): value is string {
  if (!value) return false;
  return /^#[0-9a-fA-F]{3,8}$/.test(value) || /^[a-zA-Z]+$/.test(value);
}

// Task #2497 — kun pre-materialiserte data:image/...-URIer slipper inn i HTML-en
// som faktisk renderes av Puppeteer. Eksterne http(s)-URLer SKAL aldri tas
// direkte inn i <img src=...> i en server-side renderet PDF, fordi det åpner
// for SSRF (intern IP / cloud-metadata). Eksterne URLer hentes via
// `materializeLogoDataUri` som SSRF-guarder + base64-encoder før render.
function isSafeImageDataUri(value: string | null | undefined): value is string {
  if (!value) return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(value);
}

const ALLOWED_LOGO_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"]);

/**
 * SSRF-guarded fetch av tenant-konfigurert logo-URL → returnerer data:-URI
 * som trygt kan inlines i HTML. Returnerer null hvis URL er usikker, ikke et
 * bilde, eller hvis fetch feiler. Maks 2 MB.
 */
export async function materializeLogoDataUri(rawUrl: string | null | undefined): Promise<string | null> {
  if (!rawUrl) return null;
  if (rawUrl.startsWith("data:")) return isSafeImageDataUri(rawUrl) ? rawUrl : null;
  try {
    const { safeFetchBuffer } = await import("../safe-url-fetch");
    const r = await safeFetchBuffer(rawUrl, { maxBytes: 2 * 1024 * 1024, timeoutMs: 10_000 });
    const ct = (r.contentType || "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_LOGO_MIME.has(ct)) return null;
    return `data:${ct};base64,${r.buffer.toString("base64")}`;
  } catch (err) {
    logger.warn(TAG, "Klarte ikke hente logo trygt", { error: String(err) });
    return null;
  }
}

/**
 * Henter branding for en tenant — først front-default, så brand-default,
 * fallback til hardkodet gull-farge. Best-effort: returnerer tomt objekt
 * hvis tabellene mangler i denne dev-DB-en.
 */
export async function loadQuoteBrandingForTenant(tenantId: string): Promise<QuoteBranding> {
  try {
    const { db } = await import("../../db");
    const { sql } = await import("drizzle-orm");
    // Først: default-front (best-effort — `tenant_id` legges på fronts av
    // multi-tenant-bootstrap, men kan mangle i noen dev-DB-er).
    const frontRes = await db.execute<{ logo_url: string | null; primary_color: string | null; name: string | null }>(sql`
      SELECT logo_url, primary_color, name
        FROM fronts
       WHERE is_default = true
         AND (
           tenant_id = ${tenantId}
           OR tenant_id IS NULL
         )
       ORDER BY (tenant_id = ${tenantId}) DESC NULLS LAST
       LIMIT 1
    `).catch(() => ({ rows: [] as Array<{ logo_url: string | null; primary_color: string | null; name: string | null }> }));
    const front = frontRes.rows?.[0];
    if (front?.logo_url || front?.primary_color) {
      return {
        logoUrl: front.logo_url ?? null,
        primaryColor: front.primary_color ?? null,
        senderName: front.name ?? null,
      };
    }
    // Fallback: tenant.logoUrl / tenant.name.
    const tenantRes = await db.execute<{ name: string | null; settings: Record<string, unknown> | null }>(sql`
      SELECT name, settings FROM tenants WHERE id = ${tenantId} LIMIT 1
    `).catch(() => ({ rows: [] as Array<{ name: string | null; settings: Record<string, unknown> | null }> }));
    const tenant = tenantRes.rows?.[0];
    const settings = (tenant?.settings ?? {}) as { logoUrl?: string; primaryColor?: string };
    return {
      logoUrl: settings.logoUrl ?? null,
      primaryColor: settings.primaryColor ?? null,
      senderName: tenant?.name ?? null,
    };
  } catch (err) {
    logger.warn(TAG, "loadQuoteBrandingForTenant feilet", { error: String(err) });
    return {};
  }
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
  const { quote, lines, businessAccount, publicPortalUrl, branding } = input;
  const accent = isSafeColor(branding?.primaryColor) ? branding!.primaryColor! : DEFAULT_PRIMARY_COLOR;
  // SSRF-vern: bare pre-materialisert data:image-URI er trygt å inline her.
  // `renderQuotePdfBuffer` kaller `materializeLogoDataUri` før render.
  const logo = isSafeImageDataUri(branding?.logoUrl) ? branding!.logoUrl! : null;
  const sender = branding?.senderName ? escapeHtml(branding.senderName) : null;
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
  .brand-header { display: flex; align-items: center; gap: 16px; padding-bottom: 16px; border-bottom: 3px solid ${accent}; margin-bottom: 24px; }
  .brand-header img { max-height: 48px; max-width: 200px; }
  h1 { margin: 0 0 8px; font-size: 28px; }
  .meta { color: #555; margin-bottom: 32px; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; }
  th, td { padding: 10px 8px; border-bottom: 1px solid #e5e5e5; text-align: left; vertical-align: top; }
  th { background: #f7f5f1; font-weight: 600; font-size: 13px; }
  .num { text-align: right; }
  .totals { margin-top: 24px; width: 320px; margin-left: auto; }
  .totals td { padding: 6px 0; }
  .totals .grand { border-top: 2px solid #111; font-weight: 700; font-size: 18px; }
  .notes { margin-top: 32px; padding: 16px; background: #faf8f3; border-left: 3px solid ${accent}; }
  .footer { margin-top: 48px; color: #666; font-size: 12px; }
  .cta { margin-top: 24px; padding: 12px 16px; background: ${accent}; color: #111; text-decoration: none; display: inline-block; border-radius: 4px; }
</style>
</head><body>
  ${logo || sender ? `<div class="brand-header">${logo ? `<img src="${escapeHtml(logo)}" alt="">` : ""}${sender ? `<strong>${sender}</strong>` : ""}</div>` : ""}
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
    // SSRF-vern: materialiser logo-URL til data:-URI FØR Puppeteer ser HTML.
    let safeInput = input;
    const rawLogo = input.branding?.logoUrl;
    if (rawLogo && !isSafeImageDataUri(rawLogo)) {
      const dataUri = await materializeLogoDataUri(rawLogo);
      safeInput = { ...input, branding: { ...input.branding, logoUrl: dataUri } };
    }
    const puppeteer = (await import("puppeteer")).default;
    const browser = await puppeteer.launch({
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      headless: true,
    });
    try {
      const page = await browser.newPage();
      // Blokker alle eksterne nettverkskall under render — selv om HTML
      // skulle inneholde en stale ekstern URL, slipper den ikke ut.
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        const url = req.url();
        if (url.startsWith("data:") || url === "about:blank") {
          req.continue().catch(() => undefined);
        } else {
          req.abort().catch(() => undefined);
        }
      });
      await page.setContent(renderQuoteHtml(safeInput), { waitUntil: "domcontentloaded" });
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
