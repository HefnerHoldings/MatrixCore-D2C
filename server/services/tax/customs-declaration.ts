// Task #2493 — Tolldeklarasjon CN22/CN23.
// CN22 brukes for forsendelser under 300 € (eller under 2 kg). CN23
// kreves for større/dyrere. Genererer en strukturert PDF (PDF-kit-stil)
// + insert i `customs_declarations`. PostNord/Bring-adapteren leser den
// nyeste raden for ordren og sender med pakke-bestillingen.

import { db } from "../../db";
import { customsDeclarations, type CustomsFormType, type InsertCustomsDeclaration } from "@shared/schema/tax";
import { logger } from "../../logger";

const TAG = "TaxEngine/Customs";

export interface CustomsItem {
  hsCode: string;
  description: string;
  quantity: number;
  unitValueEurCents: number;
  weightGrams: number;
  originCountry?: string;
}

export interface GenerateCustomsInput {
  orderId: string;
  shipmentId?: string | null;
  destinationCountry: string;
  originCountry?: string;
  items: CustomsItem[];
  carrierReference?: string | null;
}

export interface GenerateCustomsResult {
  formType: CustomsFormType;
  declarationId: string;
  pdfPath: string | null;
  totalValueEurCents: number;
  totalWeightGrams: number;
}

const CN22_VALUE_THRESHOLD_EUR_CENTS = 30_000; // 300 €
const CN22_WEIGHT_THRESHOLD_GRAMS = 2_000;

export async function generateCustomsDeclaration(input: GenerateCustomsInput): Promise<GenerateCustomsResult> {
  const totalValueEurCents = input.items.reduce((s, i) => s + i.unitValueEurCents * i.quantity, 0);
  const totalWeightGrams = input.items.reduce((s, i) => s + i.weightGrams * i.quantity, 0);
  const formType: CustomsFormType =
    totalValueEurCents >= CN22_VALUE_THRESHOLD_EUR_CENTS || totalWeightGrams >= CN22_WEIGHT_THRESHOLD_GRAMS
      ? "CN23"
      : "CN22";

  const pdfPath = await renderCustomsPdf({
    formType,
    orderId: input.orderId,
    destinationCountry: input.destinationCountry,
    originCountry: input.originCountry ?? "NO",
    items: input.items,
    totalValueEurCents,
    totalWeightGrams,
  });

  const insert: InsertCustomsDeclaration = {
    orderId: input.orderId,
    shipmentId: input.shipmentId ?? null,
    formType,
    destinationCountry: input.destinationCountry.toUpperCase(),
    originCountry: (input.originCountry ?? "NO").toUpperCase(),
    totalValueEurCents,
    currency: "EUR",
    contents: input.items,
    totalWeightGrams,
    pdfPath,
    status: "generated",
    carrierReference: input.carrierReference ?? null,
  };
  const [row] = await db.insert(customsDeclarations).values(insert).returning();
  logger.info(TAG, "tolldeklarasjon generert", {
    orderId: input.orderId, formType, totalValueEurCents, totalWeightGrams,
  });
  return {
    formType,
    declarationId: row.id,
    pdfPath,
    totalValueEurCents,
    totalWeightGrams,
  };
}

async function renderCustomsPdf(args: {
  formType: CustomsFormType;
  orderId: string;
  destinationCountry: string;
  originCountry: string;
  items: CustomsItem[];
  totalValueEurCents: number;
  totalWeightGrams: number;
}): Promise<string | null> {
  // PDF-render forsøkes lazy — vi bruker pdfkit (allerede installert via
  // billing/pdf.ts). Lagrer i tmp-folder, returnerer path. Hvis pdfkit
  // ikke er tilgjengelig (test-miljø), returnerer vi null og audit-raden
  // bevares uansett.
  try {
    const pdfkitMod = (await import("pdfkit")) as unknown as { default?: new (opts?: unknown) => unknown } | (new (opts?: unknown) => unknown);
    const PDFKit = (typeof pdfkitMod === "function" ? pdfkitMod : (pdfkitMod as { default?: new (opts?: unknown) => unknown }).default) as new (opts?: unknown) => {
      pipe: (s: NodeJS.WritableStream) => unknown;
      fontSize: (n: number) => unknown;
      text: (t: string, opts?: unknown) => unknown;
      moveDown: () => unknown;
      end: () => unknown;
    };
    if (!PDFKit) return null;

    const fs = await import("fs");
    const path = await import("path");
    const dir = path.resolve(process.cwd(), "tmp", "customs");
    await fs.promises.mkdir(dir, { recursive: true });
    const filePath = path.join(dir, `${args.formType.toLowerCase()}-${args.orderId}.pdf`);

    await new Promise<void>((resolve, reject) => {
      const doc = new PDFKit({ size: "A6" });
      const stream = fs.createWriteStream(filePath);
      stream.on("finish", () => resolve());
      stream.on("error", reject);
      doc.pipe(stream);
      doc.fontSize(14).text(args.formType === "CN22" ? "Tolldeklarasjon CN22" : "Tolldeklarasjon CN23");
      doc.moveDown();
      doc.fontSize(9).text(`Ordre: ${args.orderId}`);
      doc.text(`Fra: ${args.originCountry} → Til: ${args.destinationCountry}`);
      doc.text(`Totalvekt: ${args.totalWeightGrams} g`);
      doc.text(`Totalverdi: € ${(args.totalValueEurCents / 100).toFixed(2)}`);
      doc.moveDown();
      doc.text("Innhold:");
      for (const it of args.items) {
        doc.text(`- ${it.description} (${it.hsCode}) × ${it.quantity}, ${it.weightGrams}g, € ${(it.unitValueEurCents / 100).toFixed(2)}/stk`);
      }
      doc.end();
    });
    return filePath;
  } catch (err) {
    logger.warn(TAG, "PDF-render feilet — bevarer audit-rad uten fil", { error: String(err) });
    return null;
  }
}
