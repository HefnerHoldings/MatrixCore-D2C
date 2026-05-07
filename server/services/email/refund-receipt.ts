// Task #1619 — felles helper for refusjons-kvitterings-e-post og -PDF.
//
// Etter Task #1595/#1612 ser kundeservice bokført sum i begge valutaer
// både i ordre-detalj-drawer-en og refusjons-modalen. Denne modulen
// produserer det samme «kr 698 ≈ €60,72»-formatet i refusjons-
// kvitterings-e-posten ({{refundBreakdownHtml}}) og en PDF som vedlegges
// e-posten — slik at internasjonale kunder slipper å regne manuelt.
//
// Bruker samme `rateId` (`kursPaaOrdreDato`) som detalj-drawer-en og
// modalen: rate slås opp via `getRateAtDate(orderCurrency,
// displayCurrency, orders.created_at)` så kunden ser kursen som var
// gjeldende den dagen ordren ble bokført — ikke dagens cachede kurs.

import PDFDocument from "pdfkit";

export interface RefundReceiptLineInput {
  /** Synlig produktnavn (samme som i refund_line_items.product_name). */
  productName: string;
  /** Antall enheter refundert. */
  quantity: number;
  /** Linje-sum i øre (minor units), i base-valutaen. */
  lineAmountOre: number;
}

export interface RefundReceiptInput {
  orderNumber: string;
  refundReference: string | null;
  /** Refusjons-linjer. Tom array gir bare en total-rad. */
  lines: RefundReceiptLineInput[];
  /** Total refusjons-beløp i øre (base-valuta). */
  totalAmountOre: number;
  /** Regnskapsvaluta (orders.currency / refunds.currency), feks "NOK". */
  baseCurrency: string;
  /** Visningsvaluta kunden så i kassen (orders.display_currency). Null = ingen konvertering. */
  displayCurrency: string | null;
  /**
   * Kurs base→display som var aktiv på orders.created_at. Null når
   * `displayCurrency` mangler eller paret aldri har hatt en registrert
   * kurs — da skjules «≈»-kolonnen i e-posten/PDF-en.
   */
  rateAtOrderDate: number | null;
  /** Locale for tall-formatering (`nb-NO` default). */
  locale?: string;
}

function formatBase(amountMinor: number, currency: string, locale: string): string {
  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${major.toFixed(2)} ${currency}`;
  }
}

function formatConverted(
  baseAmountMinor: number,
  displayCurrency: string,
  rate: number,
  locale: string,
): string | null {
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const converted = (baseAmountMinor / 100) * rate;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: displayCurrency,
      maximumFractionDigits: 2,
    }).format(converted);
  } catch {
    return `${converted.toFixed(2)} ${displayCurrency}`;
  }
}

/**
 * Skal e-post/PDF rendre «kr X ≈ €Y»-kolonnen? Sann kun når kunden
 * faktisk valgte en annen valuta i kassen og vi har en kurs å konvertere
 * med. Holder rendringen ren i 99 %-tilfellet (NOK→NOK).
 */
export function shouldShowDualCurrency(input: RefundReceiptInput): boolean {
  return (
    !!input.displayCurrency &&
    input.displayCurrency.toUpperCase() !== input.baseCurrency.toUpperCase() &&
    input.rateAtOrderDate !== null &&
    Number.isFinite(input.rateAtOrderDate) &&
    (input.rateAtOrderDate ?? 0) > 0
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Bygger HTML-blokken som settes inn på `{{refundBreakdownHtml}}` i
 * refund_receipt-malen. Returnerer tom streng når valutaene er like —
 * da vises bare det enkle Beløp-feltet i malen som før.
 */
export function buildRefundBreakdownHtml(input: RefundReceiptInput): string {
  if (!shouldShowDualCurrency(input)) return "";
  const locale = input.locale ?? "nb-NO";
  const rate = input.rateAtOrderDate as number;
  const dc = input.displayCurrency as string;

  const rows: string[] = [];
  for (const line of input.lines) {
    const baseStr = formatBase(line.lineAmountOre, input.baseCurrency, locale);
    const convStr = formatConverted(line.lineAmountOre, dc, rate, locale);
    const right = convStr
      ? `${escapeHtml(baseStr)} <span style="color:#888">≈ ${escapeHtml(convStr)}</span>`
      : escapeHtml(baseStr);
    const qtyLabel = line.quantity > 1 ? ` × ${line.quantity}` : "";
    rows.push(
      `<tr>` +
        `<td style="padding:4px 0;color:#1C1C1C">${escapeHtml(line.productName)}${escapeHtml(qtyLabel)}</td>` +
        `<td style="padding:4px 0;text-align:right;color:#1C1C1C">${right}</td>` +
      `</tr>`,
    );
  }
  const totalBase = formatBase(input.totalAmountOre, input.baseCurrency, locale);
  const totalConv = formatConverted(input.totalAmountOre, dc, rate, locale);
  const totalRight = totalConv
    ? `<strong>${escapeHtml(totalBase)}</strong> <span style="color:#888">≈ <strong>${escapeHtml(totalConv)}</strong></span>`
    : `<strong>${escapeHtml(totalBase)}</strong>`;

  return (
    `<div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:16px 20px;margin:0 0 14px">` +
      `<table width="100%" cellpadding="0" cellspacing="0" style="font-size:13px">` +
        rows.join("") +
        `<tr><td colspan="2" style="border-top:1px solid #e8e4de;padding:0;height:6px"></td></tr>` +
        `<tr>` +
          `<td style="padding:6px 0;color:#888">Totalt refundert</td>` +
          `<td style="padding:6px 0;text-align:right">${totalRight}</td>` +
        `</tr>` +
      `</table>` +
    `</div>`
  );
}

/**
 * Genererer en kvitterings-PDF for refusjonen. PDF-en speiler
 * `buildRefundBreakdownHtml`: linjer + total i begge valutaer ved
 * displayCurrency ≠ baseCurrency, ellers kun base. Vi bruker «ca.» (i
 * stedet for «≈») fordi pdfkit sin innebygde Helvetica ikke støtter
 * U+2248 — samme valg som faktura-PDF-en (Task #991).
 */
export async function generateRefundReceiptPdf(
  input: RefundReceiptInput & { customerName?: string | null; orderDate?: Date | null },
): Promise<Buffer> {
  const locale = input.locale ?? "nb-NO";
  const dual = shouldShowDualCurrency(input);
  const rate = input.rateAtOrderDate ?? 0;
  const dc = input.displayCurrency ?? input.baseCurrency;

  return await new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 50 });
      const chunks: Buffer[] = [];
      doc.on("data", (c) => chunks.push(c as Buffer));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      doc.fontSize(18).font("Helvetica-Bold").text("Refusjons-kvittering", { align: "left" });
      doc.moveDown(0.4);
      doc.fontSize(10).font("Helvetica").fillColor("#555");
      doc.text(`Ordre: ${input.orderNumber}`);
      if (input.refundReference) doc.text(`Referanse: ${input.refundReference}`);
      if (input.customerName) doc.text(`Kunde: ${input.customerName}`);
      if (input.orderDate) {
        const d = input.orderDate;
        doc.text(
          `Ordredato: ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`,
        );
      }
      if (dual) {
        doc.text(
          `Valutakurs på ordredato: 1 ${input.baseCurrency.toUpperCase()} = ${rate.toFixed(6)} ${dc.toUpperCase()}`,
        );
      }
      doc.moveDown(1);

      // Tabell-header.
      doc.fillColor("#000").fontSize(11).font("Helvetica-Bold");
      const left = 50;
      const rightCol = doc.page.width - 50;
      const startY = doc.y;
      doc.text("Beskrivelse", left, startY);
      doc.text("Beløp", left, startY, { width: rightCol - left, align: "right" });
      doc.moveTo(left, doc.y + 4).lineTo(rightCol, doc.y + 4).strokeColor("#cccccc").stroke();
      doc.moveDown(0.7);

      doc.font("Helvetica").fontSize(10).fillColor("#000");

      const linesToRender = input.lines.length > 0
        ? input.lines
        : [{
            productName: "Refusjon",
            quantity: 1,
            lineAmountOre: input.totalAmountOre,
          }];

      for (const line of linesToRender) {
        const yLine = doc.y;
        const baseStr = formatBase(line.lineAmountOre, input.baseCurrency, locale);
        const convStr = dual ? formatConverted(line.lineAmountOre, dc, rate, locale) : null;
        const qtyLabel = line.quantity > 1 ? ` × ${line.quantity}` : "";
        doc.text(`${line.productName}${qtyLabel}`, left, yLine, { width: rightCol - left - 200 });
        const rightText = convStr ? `${baseStr}    ca. ${convStr}` : baseStr;
        doc.text(rightText, left, yLine, { width: rightCol - left, align: "right" });
        doc.moveDown(0.4);
      }

      doc.moveDown(0.4);
      doc.moveTo(left, doc.y).lineTo(rightCol, doc.y).strokeColor("#cccccc").stroke();
      doc.moveDown(0.4);

      const totalBase = formatBase(input.totalAmountOre, input.baseCurrency, locale);
      const totalConv = dual ? formatConverted(input.totalAmountOre, dc, rate, locale) : null;
      const yTotal = doc.y;
      doc.font("Helvetica-Bold").fontSize(11);
      doc.text("Totalt refundert", left, yTotal);
      const totalRight = totalConv ? `${totalBase}    ca. ${totalConv}` : totalBase;
      doc.text(totalRight, left, yTotal, { width: rightCol - left, align: "right" });

      doc.moveDown(2);
      doc.fontSize(9).font("Helvetica-Oblique").fillColor("#555").text(
        dual
          ? "Konverterte beløp er beregnet med valutakursen som var aktiv på ordredatoen, jf. samme kursoppslag som ordre-detalj-visningen."
          : "Beløpene er bokført i ordrens valuta.",
      );
      if (dual) {
        doc.moveDown(0.4);
        doc.text(
          "Den autoritative bokførte summen er den i regnskapsvalutaen til venstre. " +
          "Konverteringen er kun til orientering for kunden.",
        );
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
