// withdrawal-pdf — Task #224 (T3). Genererer Forbrukertilsynets standard
// angreskjema som PDF. Skjemaet inneholder felt for ordrenummer, mottatt-dato,
// kundens navn og signatur. Snapshottes mot en termsVersion av kind='withdrawal'
// så vi alltid vet nøyaktig hvilke vilkår saken hører under.
//
// Se docs/architecture/03b-email-and-withdrawal.md.

import PDFDocument from "pdfkit";
import type { Order, Customer, CompanyProfile, TermsVersion } from "@shared/schema";

export interface WithdrawalPdfInput {
  order: Order;
  customer: Customer | null;
  company: CompanyProfile | null;
  terms: TermsVersion | null;
  brandName: string;
  supportEmail: string;
}

function fmtDate(d: Date | null | undefined): string {
  if (!d) return "____.____.________";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}

export async function generateWithdrawalFormPdf(input: WithdrawalPdfInput): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 50 });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk) => chunks.push(chunk as Buffer));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      // Tittel — fast tekst som er pålagt av Forbrukertilsynet.
      doc.fontSize(16).font("Helvetica-Bold").text("Standardisert skjema for bruk av angreretten", { align: "center" });
      doc.moveDown(0.5);
      doc.fontSize(10).font("Helvetica").text(
        "Dette skjemaet fylles ut og returneres bare hvis angreretten benyttes.",
        { align: "center" },
      );
      doc.moveDown(1.5);

      // Til-blokk: hvem skjemaet sendes til.
      doc.fontSize(11).font("Helvetica-Bold").text("Til:");
      doc.fontSize(11).font("Helvetica");
      const toLines: string[] = [];
      if (input.company?.legalName ?? input.company?.name) {
        toLines.push(input.company?.legalName ?? input.company?.name ?? "");
      }
      if (input.company?.address) toLines.push(input.company.address);
      const cityLine = [input.company?.postalCode, input.company?.city].filter(Boolean).join(" ");
      if (cityLine) toLines.push(cityLine);
      if (input.company?.orgNumber) toLines.push(`Org.nr: ${input.company.orgNumber}`);
      toLines.push(`E-post: ${input.supportEmail}`);
      for (const l of toLines) doc.text(l);
      doc.moveDown(1);

      // Erklæring — standardtekst.
      doc.fontSize(11).font("Helvetica-Bold").text("Erklæring om bruk av angreretten");
      doc.moveDown(0.4);
      doc.fontSize(11).font("Helvetica").text(
        "Jeg/vi underretter herved om at jeg/vi ønsker å gå fra min/vår avtale " +
        "om kjøp av følgende varer / levering av følgende tjenester:",
        { align: "left" },
      );
      doc.moveDown(0.6);

      // Ordre-spesifikk info, ferdig utfylt.
      doc.fontSize(10).font("Helvetica");
      const orderRef = input.order.wooOrderId ?? input.order.id;
      doc.text(`Ordrenummer: ${orderRef}`);
      doc.text(`Bestilt: ${fmtDate(input.order.createdAt)}`);
      if (input.order.withdrawalDeadline) {
        doc.text(`Angrefrist (siste dag): ${fmtDate(input.order.withdrawalDeadline)}`);
      }
      doc.text(`Beløp: kr ${(((input.order.orderValue ?? 0) as number) / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
      doc.moveDown(1);

      // Kunde-felt — forhåndsutfylt der vi kan, ellers tomme linjer.
      const fullName = input.customer
        ? `${input.customer.firstName ?? ""} ${input.customer.lastName ?? ""}`.trim()
        : `${input.order.firstName} ${input.order.lastName}`.trim();
      doc.text(`Forbrukerens navn: ${fullName}`);
      const addressLine = input.order.address ?? "";
      const zipCity = [input.order.zipCode, input.order.city].filter(Boolean).join(" ");
      doc.text(`Adresse: ${addressLine}`);
      if (zipCity) doc.text(`Postnummer / sted: ${zipCity}`);
      doc.text(`E-post: ${input.customer?.email ?? input.order.email}`);
      doc.moveDown(0.5);
      doc.text("Dato: ____________________________");
      doc.moveDown(0.5);
      doc.text("Forbrukerens signatur (kun hvis skjemaet meldes på papir):");
      doc.moveDown(2);
      doc.text("__________________________________________________");
      doc.moveDown(1.5);

      // Hjelpetekst og lovhenvisning.
      doc.fontSize(9).font("Helvetica-Oblique").text(
        "Denne erklæringen er basert på Forbrukertilsynets standardiserte skjema, " +
        "jf. Angrerettloven § 21 første ledd. Du har rett til å gå fra avtalen " +
        "innen 14 dager uten å oppgi grunn. Fristen løper fra den dagen du eller en " +
        "annen tredjeperson enn transportøren får varen i fysisk besittelse.",
        { align: "left" },
      );
      doc.moveDown(0.5);
      if (input.terms) {
        doc.fontSize(9).font("Helvetica-Oblique").text(
          `Vilkår: ${input.terms.title} — versjon ${input.terms.version} ` +
          `(gjelder fra ${fmtDate(input.terms.effectiveAt)}).`,
        );
      }
      doc.moveDown(1);
      doc.fontSize(9).font("Helvetica").text(
        `${input.brandName} bekrefter mottak av angremelding så snart vi har behandlet den, ` +
        "og refunderer kjøpesummen senest 14 dager etter mottatt erklæring, " +
        "forutsatt at varen er returnert eller dokumentert sendt.",
        { align: "left" },
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
