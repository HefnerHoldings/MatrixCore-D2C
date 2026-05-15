// Sertifikat-utstedelse — Task #2299.
// Når progresjon når content.certificationThresholdPct og innholdet har
// issuesCertificate=true, utsteder vi en sekvensiell sertifikat-rad.
// PDF-rendering er stub'et (returnerer en data-URL med tekstlig snapshot)
// inntil vi kobler til @react-pdf/renderer i en oppfølger-task.

import { randomBytes } from "crypto";
import * as membershipStore from "../../storage/membership";

function nextCertificateNumber(tenantId: string): string {
  // Format: <TENANT-PREFIX>-<YEAR>-<RANDOM6>. Ikke globalt sekvensielt
  // (som faktura) — sertifikater har ikke regnskap-krav.
  const prefix = tenantId.toUpperCase().slice(0, 4);
  const year = new Date().getFullYear();
  const rnd = randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${year}-${rnd}`;
}

function buildCertificatePdfStubUrl(args: {
  recipientName: string;
  contentTitle: string;
  certificateNumber: string;
  issuedAt: Date;
}): string {
  // Stub: returnerer data: URL med ren tekst. Ekte rendering kobles på i
  // oppfølger-task med @react-pdf/renderer + opplasting til DAM/Object
  // Storage. Returnerer en forutsigbar URL slik at frontend kan rendre.
  const txt = `MatrixCORE Sertifikat\n` +
    `Nr: ${args.certificateNumber}\n` +
    `Mottaker: ${args.recipientName}\n` +
    `Innhold: ${args.contentTitle}\n` +
    `Utstedt: ${args.issuedAt.toISOString().slice(0, 10)}\n`;
  return `data:text/plain;charset=utf-8,${encodeURIComponent(txt)}`;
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
  const pdfUrl = buildCertificatePdfStubUrl({
    recipientName: args.recipientName,
    contentTitle: item.title,
    certificateNumber: number,
    issuedAt,
  });
  const cert = await membershipStore.createCertificate({
    tenantId: args.tenantId,
    customerId: args.customerId,
    contentId: args.contentId,
    recipientName: args.recipientName,
    certificateNumber: number,
    pdfUrl,
  });
  return { issued: true, certificateId: cert.id };
}
