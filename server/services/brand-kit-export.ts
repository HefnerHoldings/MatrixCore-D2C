// Task #483 — Brand-kit ZIP-eksport for fronter.
//
// Genererer en komplett ZIP med:
//  - colors.json            — fargepalett (primary + branding-extra)
//  - branding.json          — full branding-spec (logo, fonter, tagline)
//  - fonts.json             — font-stack (heading/body) m/ web-font URL
//  - guidelines.pdf         — PDF med visuell oversikt (logo, farger, fonter)
//  - logos/README.txt       — instruks for hvilke logo-varianter som forventes
//  - logos/logo-original.*  — selve logo-binæren (lastet ned hvis URL er satt)
//  - email-templates/*.html — eksempel-maler for ordrebekreftelse + velkomst
//  - README.txt             — tekstlig instruks for designer / leverandør
//
// Logo-binæren hentes fra `front.logoUrl` med kort timeout + maks-størrelse.
// Hvis nedlasting feiler legger vi en placeholder i ZIP-en og loggen viser
// årsaken — vi vil aldri la én fil bryte hele eksporten.

import archiver from "archiver";
import PDFDocument from "pdfkit";
import { PassThrough } from "node:stream";
import type { Front, CompanyProfile } from "@shared/schema";
import { logger } from "../logger";

const LOGO_FETCH_TIMEOUT_MS = 5_000;
const LOGO_FETCH_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export interface BrandKitInput {
  front: Front;
  company?: CompanyProfile | null;
}

export interface BrandKitColors {
  primary: string | null;
  accent: string | null;
  text: string | null;
  background: string | null;
  extra: Record<string, string>;
}

export interface BrandFonts {
  heading: { family: string; weights: number[]; webFontUrl: string | null };
  body:    { family: string; weights: number[]; webFontUrl: string | null };
  mono:    { family: string };
}

export function extractBrandFonts(front: Front): BrandFonts {
  const extra = (front.brandingExtra ?? {}) as Record<string, unknown>;
  const heading = typeof extra.headingFont === "string" ? extra.headingFont : "Inter, sans-serif";
  const body    = typeof extra.bodyFont    === "string" ? extra.bodyFont    : "Inter, sans-serif";
  const mono    = typeof extra.monoFont    === "string" ? extra.monoFont    : "ui-monospace, SFMono-Regular, monospace";
  const webFont = typeof extra.webFontUrl  === "string" ? extra.webFontUrl  : null;
  return {
    heading: { family: heading, weights: [400, 600, 700], webFontUrl: webFont },
    body:    { family: body,    weights: [400, 500, 700], webFontUrl: webFont },
    mono:    { family: mono },
  };
}

interface FetchedLogo { bytes: Buffer; contentType: string; ext: string; sourceUrl: string }

async function fetchLogoBinary(url: string): Promise<FetchedLogo | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LOGO_FETCH_TIMEOUT_MS);
    const res = await fetch(url, { signal: ctrl.signal, redirect: "follow" });
    clearTimeout(timer);
    if (!res.ok) {
      logger.warn("BrandKit", "Logo fetch returned non-OK", { url, status: res.status });
      return null;
    }
    const lenHeader = res.headers.get("content-length");
    if (lenHeader && Number(lenHeader) > LOGO_FETCH_MAX_BYTES) {
      logger.warn("BrandKit", "Logo too large", { url, size: lenHeader });
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > LOGO_FETCH_MAX_BYTES) {
      logger.warn("BrandKit", "Logo body too large", { url, size: buf.byteLength });
      return null;
    }
    const contentType = res.headers.get("content-type")?.split(";")[0]?.trim() || "application/octet-stream";
    const ext = extFromContentTypeOrUrl(contentType, url);
    return { bytes: buf, contentType, ext, sourceUrl: url };
  } catch (err) {
    logger.warn("BrandKit", "Logo fetch failed", { url, error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

function extFromContentTypeOrUrl(contentType: string, url: string): string {
  const map: Record<string, string> = {
    "image/svg+xml": "svg",
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
  };
  if (map[contentType]) return map[contentType];
  const m = url.toLowerCase().match(/\.(svg|png|jpe?g|webp|gif)(?:[?#]|$)/);
  return m ? (m[1] === "jpeg" ? "jpg" : m[1]) : "bin";
}

function exampleEmailTemplate(kind: "welcome" | "order-confirmation", front: Front, primary: string): string {
  const heading = kind === "welcome"
    ? `Velkommen til ${front.name}`
    : `Takk for bestillingen din hos ${front.name}`;
  const body = kind === "welcome"
    ? "Vi er glade for å ha deg ombord. Logg deg inn for å komme i gang."
    : "Vi har mottatt bestillingen din og sender deg en oppdatering så snart den er på vei.";
  return `<!doctype html>
<html lang="no">
  <head>
    <meta charset="utf-8" />
    <title>${heading}</title>
  </head>
  <body style="margin:0;padding:0;background:#f6f7f9;font-family:Inter,Arial,sans-serif;color:#111;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="560" cellspacing="0" cellpadding="0" border="0" style="background:#fff;border-radius:8px;overflow:hidden;">
            <tr>
              <td style="padding:24px 32px;border-bottom:4px solid ${primary};">
                ${front.logoUrl ? `<img src="${front.logoUrl}" alt="${front.name}" height="32" style="display:block;border:0;" />` : `<strong style="font-size:18px;">${front.name}</strong>`}
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 16px 0;font-size:22px;color:${primary};">${heading}</h1>
                <p style="margin:0 0 16px 0;line-height:1.5;">Hei {{customer.firstName}},</p>
                <p style="margin:0 0 16px 0;line-height:1.5;">${body}</p>
                <p style="margin:24px 0 0 0;color:#666;font-size:13px;">— Hilsen ${front.name}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
}

export function extractBrandColors(front: Front): BrandKitColors {
  const extra = (front.brandingExtra ?? {}) as Record<string, unknown>;
  const stringExtra: Record<string, string> = {};
  for (const [k, v] of Object.entries(extra)) {
    if (typeof v === "string") stringExtra[k] = v;
  }
  return {
    primary: front.primaryColor ?? null,
    accent: typeof extra.accentColor === "string" ? extra.accentColor : null,
    text: typeof extra.textColor === "string" ? extra.textColor : null,
    background: typeof extra.backgroundColor === "string" ? extra.backgroundColor : null,
    extra: stringExtra,
  };
}

// Generer guidelines.pdf og returner som Buffer (skal ligge i ZIP).
async function renderGuidelinesPdf(input: BrandKitInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `${input.front.name} — Brand-kit` } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const colors = extractBrandColors(input.front);

    doc.fontSize(28).fillColor(colors.primary ?? "#000000").text(input.front.name, { align: "left" });
    doc.moveDown(0.3);
    doc.fontSize(11).fillColor("#666666").text("Brand-kit (auto-generert fra MatrixCore)");
    doc.moveDown(1.5);

    doc.fontSize(16).fillColor("#111111").text("Farger");
    doc.moveDown(0.5);
    const palette: Array<{ label: string; hex: string | null }> = [
      { label: "Primær", hex: colors.primary },
      { label: "Aksent", hex: colors.accent },
      { label: "Tekst", hex: colors.text },
      { label: "Bakgrunn", hex: colors.background },
    ];
    let y = doc.y;
    for (const { label, hex } of palette) {
      const swatch = hex ?? "#cccccc";
      doc.rect(50, y, 40, 25).fillAndStroke(swatch, "#000000");
      doc.fillColor("#111111").fontSize(11).text(`${label}: ${hex ?? "(ikke satt)"}`, 100, y + 8);
      y += 35;
      doc.y = y;
    }
    doc.moveDown(1);

    if (input.front.logoUrl) {
      doc.fontSize(16).fillColor("#111111").text("Logo");
      doc.moveDown(0.3);
      doc.fontSize(10).fillColor("#444444").text(`URL: ${input.front.logoUrl}`);
      doc.moveDown(1);
    }

    const f = extractBrandFonts(input.front);
    doc.fontSize(16).fillColor("#111111").text("Fonter");
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor("#444444").text(`Heading: ${f.heading.family}`);
    doc.text(`Body:    ${f.body.family}`);
    doc.text(`Mono:    ${f.mono.family}`);
    if (f.heading.webFontUrl) doc.text(`Webfont: ${f.heading.webFontUrl}`);
    doc.moveDown(1);

    doc.fontSize(16).fillColor("#111111").text("Domene");
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor("#444444").text(`Front-domene: ${input.front.domain ?? "(ikke konfigurert)"}`);
    if (input.front.customAdminDomain) {
      doc.text(`Admin-domene:  ${input.front.customAdminDomain}`);
    }
    doc.moveDown(1);

    if (input.company) {
      doc.fontSize(16).fillColor("#111111").text("Firma");
      doc.moveDown(0.3);
      doc.fontSize(10).fillColor("#444444").text(`Navn:  ${input.company.name}`);
      if (input.company.orgNumber) doc.text(`Org-nr: ${input.company.orgNumber}`);
      if (input.company.email) doc.text(`E-post: ${input.company.email}`);
      doc.moveDown(1);
    }

    doc.fontSize(8).fillColor("#999999").text(
      `Generert ${new Date().toISOString()} — denne filen er en del av brand-kit ZIP for ${input.front.slug}.`,
      50, 800, { align: "center" },
    );

    doc.end();
  });
}

// Hovedfunksjon: returner en lesbar stream som er ZIP-en. Kalleren kan pipe
// til res.
export async function buildBrandKitStream(input: BrandKitInput): Promise<{ stream: PassThrough; filename: string }> {
  const archive = archiver("zip", { zlib: { level: 9 } });
  const out = new PassThrough();
  archive.pipe(out);

  const colors = extractBrandColors(input.front);
  const fonts = extractBrandFonts(input.front);
  const branding = {
    front: {
      slug: input.front.slug,
      name: input.front.name,
      domain: input.front.domain,
      customAdminDomain: input.front.customAdminDomain ?? null,
    },
    colors,
    fonts,
    logo: { url: input.front.logoUrl ?? null },
    company: input.company
      ? {
          name: input.company.name,
          legalName: input.company.legalName ?? null,
          orgNumber: input.company.orgNumber ?? null,
          vatNumber: input.company.vatNumber ?? null,
          email: input.company.email ?? null,
          phone: input.company.phone ?? null,
          address: {
            street: input.company.address ?? null,
            postalCode: input.company.postalCode ?? null,
            city: input.company.city ?? null,
            country: input.company.country ?? null,
          },
        }
      : null,
    generatedAt: new Date().toISOString(),
  };

  archive.append(JSON.stringify(colors, null, 2), { name: "colors.json" });
  archive.append(JSON.stringify(branding, null, 2), { name: "branding.json" });
  archive.append(JSON.stringify(fonts, null, 2),    { name: "fonts.json" });

  // Logo-binæren: prøv å hente; legg ved en placeholder-instruks også slik at
  // designer alltid vet hvilke varianter som skal leveres.
  const logosReadme = [
    `# Logo-varianter for ${input.front.name}`,
    ``,
    `Vi inkluderer "logo-original" hvis vi klarte å laste den ned fra logoUrl.`,
    `For en komplett brand-kit forventer vi at følgende varianter leveres tilbake`,
    `og lastes opp i admin (Branding → Logo):`,
    ``,
    `  - logo-original.svg/png  (kildefil i full oppløsning)`,
    `  - logo-256.png           (kvadrat, 256x256, transparent)`,
    `  - logo-512.png           (kvadrat, 512x512, transparent)`,
    `  - logo-horisontal.svg    (logo + ordmerke, transparent bakgrunn)`,
    `  - favicon.ico            (32x32, multi-resolution)`,
    `  - logo-mono-dark.svg     (én farge, mørk versjon)`,
    `  - logo-mono-light.svg    (én farge, lys versjon for mørk bakgrunn)`,
    ``,
    `Original-URL: ${input.front.logoUrl ?? "(ikke satt)"}`,
  ].join("\n");
  archive.append(logosReadme, { name: "logos/README.txt" });

  let logoIncluded = false;
  if (input.front.logoUrl) {
    const fetched = await fetchLogoBinary(input.front.logoUrl);
    if (fetched) {
      archive.append(fetched.bytes, { name: `logos/logo-original.${fetched.ext}` });
      logoIncluded = true;
    }
  }

  // Eksempel-e-postmaler så designer/utvikler ser hvordan branding brukes.
  const primaryForEmail = colors.primary ?? "#0891B2";
  archive.append(exampleEmailTemplate("welcome", input.front, primaryForEmail), {
    name: "email-templates/welcome.html",
  });
  archive.append(exampleEmailTemplate("order-confirmation", input.front, primaryForEmail), {
    name: "email-templates/order-confirmation.html",
  });
  archive.append(
    [
      `# Eksempel-maler`,
      ``,
      `Disse HTML-filene er strippet ned for å vise hvor branding (logo, primærfarge,`,
      `firmanavn) plasseres. De er IKKE produksjonsklare maler — de er ment som`,
      `referanse for designer som skal levere ferdige Resend / Mailchimp-maler.`,
      ``,
      `Variabler i bruk: {{customer.firstName}}, {{front.name}}, primærfarge ${primaryForEmail}`,
    ].join("\n"),
    { name: "email-templates/README.txt" },
  );

  const readme = [
    `# Brand-kit for ${input.front.name}`,
    ``,
    `Denne pakken inneholder visuelle ressurser for fronten "${input.front.slug}".`,
    ``,
    `Innhold:`,
    `  - branding.json            — full branding-spec (farger, fonter, logo-URL, firma)`,
    `  - colors.json              — fargepalett (kort form)`,
    `  - fonts.json               — font-stack (heading/body/mono)`,
    `  - guidelines.pdf           — visuell oversikt for designer/trykk`,
    `  - logos/                   — ${logoIncluded ? "logo-original + " : ""}README med forventede varianter`,
    `  - email-templates/         — eksempel-maler (welcome, order-confirmation)`,
    ``,
    `Generert: ${new Date().toISOString()}`,
  ].join("\n");
  archive.append(readme, { name: "README.txt" });

  const pdf = await renderGuidelinesPdf(input);
  archive.append(pdf, { name: "guidelines.pdf" });

  await archive.finalize();
  const filename = `brand-kit-${input.front.slug}-${new Date().toISOString().slice(0, 10)}.zip`;
  return { stream: out, filename };
}
