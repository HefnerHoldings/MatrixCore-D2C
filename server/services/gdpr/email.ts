// Task #2488 — DSR e-post-utsending med per-front branding via Resend.
//
// Sender bekreftelse (mottak innen 72 t etter request) og ferdig-varsel
// (med signed download-link for eksport) per-front. Bruker frontens
// avsender-profil (`resolveFrontBrand`) for fra-adresse og brand-navn.

import { logger } from "../../logger";
import type { DsarRequest } from "@shared/schema";

const TAG = "DsrEmail";

interface BrandView {
  name: string;
  fromEmail: string;
}

async function getBrand(frontId: string | null): Promise<BrandView> {
  try {
    const { resolveFrontBrand } = await import("../front-brand");
    const brand = await resolveFrontBrand(frontId ?? null);
    return {
      name: brand.brandName ?? "MatrixCORE",
      fromEmail: brand.brandFromEmail ?? "no-reply@matrixcore.app",
    };
  } catch (err) {
    logger.warn(TAG, "resolveFrontBrand failed", { frontId, error: String(err) });
    return { name: "MatrixCORE", fromEmail: "no-reply@matrixcore.app" };
  }
}

function ackHtml(brand: BrandView, dsr: DsarRequest): string {
  const slaDate = dsr.slaDeadline ? new Date(dsr.slaDeadline).toLocaleDateString("nb-NO") : "30 dager";
  const intro = dsr.kind === "export"
    ? `<p>Vi har mottatt din forespørsel om eksport av personopplysninger.</p>
       <p>Du får eksport-pakken klar innen 30 dager (${slaDate}) i henhold til GDPR artikkel 12 — normalt mye raskere.</p>`
    : `<p>Vi har mottatt din forespørsel om sletting av kontoen din.</p>
       <p>Etter 30 dager (${slaDate}) anonymiserer vi alle dine personopplysninger.
       Du kan trekke tilbake forespørselen når som helst i denne perioden ved å logge inn på Min side.</p>
       <p>Finansielle records (ordrer, fakturaer) anonymiseres og beholdes i 5 år som påkrevd av regnskapsloven.</p>`;
  return `<p>Hei!</p>${intro}<p>Hilsen ${brand.name}</p>`;
}

function doneExportHtml(brand: BrandView, dsr: DsarRequest, downloadUrl: string): string {
  const expires = dsr.exportExpiresAt ? new Date(dsr.exportExpiresAt).toLocaleDateString("nb-NO") : "30 dager";
  return `<p>Hei!</p>
    <p>Din data-eksport er klar. Last ned ZIP-pakken via lenken under
    (gyldig til ${expires}):</p>
    <p><a href="${downloadUrl}">Last ned eksport</a></p>
    <p>Pakken inneholder profil-data, ordrer, kommunikasjon, samtykker og tracking-events i JSON-format.</p>
    <p>Hilsen ${brand.name}</p>`;
}

function doneDeleteHtml(brand: BrandView): string {
  return `<p>Hei!</p>
    <p>Personopplysningene dine er nå anonymisert. Vi har beholdt finansielle records anonymisert som påkrevd av regnskapsloven.</p>
    <p>Hilsen ${brand.name}</p>`;
}

async function sendRaw(to: string, subject: string, html: string, brand: BrandView): Promise<boolean> {
  try {
    const { getResendClient } = await import("../../email");
    const { client, fromEmail } = await getResendClient();
    // Front-resolved brandFromEmail er på formen "Brand <addr>". Hvis Resend-
    // creds har en egen fromEmail prefererer vi den, ellers brand.fromEmail.
    const from = fromEmail || brand.fromEmail;
    await client.emails.send({ from, to, subject, html });
    return true;
  } catch (err) {
    logger.error(TAG, "send failed", { to, subject, error: String(err) });
    return false;
  }
}

export async function sendDsrAck(dsr: DsarRequest): Promise<boolean> {
  if (!dsr.email) return false;
  const brand = await getBrand(dsr.frontId);
  const subject = dsr.kind === "export"
    ? `Vi har mottatt din forespørsel om data-eksport — ${brand.name}`
    : `Vi har mottatt din forespørsel om sletting — ${brand.name}`;
  return sendRaw(dsr.email, subject, ackHtml(brand, dsr), brand);
}

export async function sendDsrCompletion(dsr: DsarRequest, downloadUrl?: string): Promise<boolean> {
  if (!dsr.email) return false;
  const brand = await getBrand(dsr.frontId);
  const subject = dsr.kind === "export"
    ? `Din data-eksport er klar — ${brand.name}`
    : `Din konto er slettet — ${brand.name}`;
  const html = dsr.kind === "export"
    ? doneExportHtml(brand, dsr, downloadUrl ?? "")
    : doneDeleteHtml(brand);
  return sendRaw(dsr.email, subject, html, brand);
}
