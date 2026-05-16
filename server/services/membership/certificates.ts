// Sertifikat-utstedelse — Task #2299.
// Når progresjon når content.certificationThresholdPct og innholdet har
// issuesCertificate=true, utsteder vi en sekvensiell sertifikat-rad.
// PDF-rendering er stub'et (returnerer en data-URL med tekstlig snapshot)
// inntil vi kobler til @react-pdf/renderer i en oppfølger-task.

import { randomBytes, createHmac, timingSafeEqual } from "crypto";
import * as membershipStore from "../../storage/membership";

// Task #2498 — signed verification-URL.
// Vi signerer (certificateId) med HMAC-SHA256 og en server-secret slik at
// PDF-en kan inneholde en delbar lenke som hvem som helst kan validere
// uten å være innlogget. Fail-closed i prod: dersom verken
// MEMBERSHIP_CERT_SECRET eller SESSION_SECRET er satt, kaster vi i
// stedet for å falle tilbake til en hardkodet dev-streng (ellers kunne
// noen forfalsket verifikasjons-tokens). I dev tillater vi en
// stabil dev-fallback så lokal kjøring fungerer uten oppsett.
function getVerificationSecret(): string {
  const explicit = process.env.MEMBERSHIP_CERT_SECRET || process.env.SESSION_SECRET;
  if (explicit && explicit.length >= 16) return explicit;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "membership_cert_secret_missing: MEMBERSHIP_CERT_SECRET eller SESSION_SECRET må være satt i prod (≥16 tegn)",
    );
  }
  return "matrixcore-cert-dev-secret-only-for-local";
}

export function signCertificateToken(certificateId: string): string {
  return createHmac("sha256", getVerificationSecret())
    .update(`cert:${certificateId}`)
    .digest("hex")
    .slice(0, 32); // 128-bit nok til å motstå guessing.
}

export function verifyCertificateToken(certificateId: string, token: string): boolean {
  const expected = signCertificateToken(certificateId);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(token, "hex");
  if (a.length !== b.length) return false;
  try { return timingSafeEqual(a, b); } catch { return false; }
}

export function buildVerificationUrl(args: {
  publicBaseUrl: string;
  certificateId: string;
}): string {
  const token = signCertificateToken(args.certificateId);
  // Public base brukes uten trailing slash; verifikasjons-endpoint
  // ligger på storefront-API-et (åpent, krever ikke session).
  const base = args.publicBaseUrl.replace(/\/$/, "");
  return `${base}/api/storefront/v1/membership/certificates/verify/${args.certificateId}?token=${token}`;
}

function nextCertificateNumber(tenantId: string): string {
  // Format: <TENANT-PREFIX>-<YEAR>-<RANDOM6>. Ikke globalt sekvensielt
  // (som faktura) — sertifikater har ikke regnskap-krav.
  const prefix = tenantId.toUpperCase().slice(0, 4);
  const year = new Date().getFullYear();
  const rnd = randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${year}-${rnd}`;
}

function publicBaseUrl(): string {
  return (process.env.STOREFRONT_PUBLIC_URL || "https://matrixcore.app").replace(/\/$/, "");
}

// Render et ekte PDF via PDFKit (allerede i deps). Bygger A4-portrett
// med tittel, mottaker, kursnavn, sertifikat-nr og en linje med
// verifikasjons-URL. Returnerer en `data:application/pdf;base64,...`-URL
// så vi slipper å håndtere DAM-opplasting i denne tasken — frontend
// kan vise eller laste ned. Object-storage opplasting er notert som
// oppfølger.
async function renderCertificatePdfDataUrl(args: {
  recipientName: string;
  contentTitle: string;
  certificateNumber: string;
  issuedAt: Date;
  verifyUrl: string;
}): Promise<string> {
  // Dynamic import — pdfkit er CJS og lazy-loaded for å unngå
  // server-startup-kostnad når sertifikater ikke utstedes.
  const PDFDocumentMod = await import("pdfkit");
  const PDFDocument: typeof import("pdfkit") = (PDFDocumentMod as { default?: typeof import("pdfkit") }).default ?? PDFDocumentMod;

  const doc: import("pdfkit") = new (PDFDocument as unknown as new (opts?: object) => import("pdfkit"))({
    size: "A4", margin: 60,
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const finished: Promise<void> = new Promise((resolve, reject) => {
    doc.on("end", () => resolve());
    doc.on("error", (err: Error) => reject(err));
  });

  doc.fontSize(28).text("Sertifikat", { align: "center" });
  doc.moveDown(1);
  doc.fontSize(14).text("Dette bekrefter at", { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(22).text(args.recipientName, { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(14).text("har fullført", { align: "center" });
  doc.moveDown(0.3);
  doc.fontSize(18).text(args.contentTitle, { align: "center" });
  doc.moveDown(2);
  doc.fontSize(11).text(`Sertifikat-nummer: ${args.certificateNumber}`, { align: "center" });
  doc.text(`Utstedt: ${args.issuedAt.toISOString().slice(0, 10)}`, { align: "center" });
  doc.moveDown(1);
  doc.fontSize(9).fillColor("#666").text(
    `Verifiser dette sertifikatet på: ${args.verifyUrl}`,
    { align: "center" },
  );
  doc.end();

  await finished;
  const buf = Buffer.concat(chunks);
  return `data:application/pdf;base64,${buf.toString("base64")}`;
}

export async function maybeIssueCertificate(args: {
  tenantId: string;
  customerId: string;
  contentId: string;
  recipientName: string;
}): Promise<{ issued: boolean; certificateId: string | null; reason?: string }> {
  const item = await membershipStore.getContentItem(args.tenantId, args.contentId);
  if (!item) return { issued: false, certificateId: null, reason: "no_content" };
  if (!item.issuesCertificate) return { issued: false, certificateId: null, reason: "not_certifying" };

  const progress = await membershipStore.getProgress(args.customerId, args.contentId);
  if (!progress) return { issued: false, certificateId: null, reason: "no_progress" };
  if (progress.progressPct < item.certificationThresholdPct) {
    return { issued: false, certificateId: null, reason: "below_threshold" };
  }

  // Idempotent — én sertifikat pr (kunde, content). Unique-index i DB
  // gir oss garantien hvis to renewals racer.
  const existing = await membershipStore.getCertificate(args.customerId, args.contentId);
  if (existing) return { issued: false, certificateId: existing.id, reason: "already_issued" };

  const number = nextCertificateNumber(args.tenantId);
  const issuedAt = new Date();

  // Vi må kjenne id-en før vi bygger verifyUrl, men vi vil ikke
  // endre PDF-en etter create. Reserverer derfor en id ved å først
  // create med en placeholder-URL, så oppdatere med signert URL.
  const cert = await membershipStore.createCertificate({
    tenantId: args.tenantId,
    customerId: args.customerId,
    contentId: args.contentId,
    recipientName: args.recipientName,
    certificateNumber: number,
    pdfUrl: "",
  });
  const verifyUrl = buildVerificationUrl({
    publicBaseUrl: publicBaseUrl(),
    certificateId: cert.id,
  });
  const pdfUrl = await renderCertificatePdfDataUrl({
    recipientName: args.recipientName,
    contentTitle: item.title,
    certificateNumber: number,
    issuedAt,
    verifyUrl,
  });
  await membershipStore.updateCertificatePdfUrl(cert.id, pdfUrl);
  return { issued: true, certificateId: cert.id };
}
