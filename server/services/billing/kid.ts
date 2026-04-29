// KID-generator (mod-10 Luhn for KID-bruk). Stabilt for samme input.
// Se docs/architecture/04-invoice-lifecycle.md.

/**
 * Beregn mod-10-kontrollsiffer (Luhn-variant). Vekter siffer fra høyre med
 * 2,1,2,1,... og summerer enkelt-sifrene.
 */
function mod10Check(digits: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    const product = parseInt(digits[i], 10) * weight;
    sum += Math.floor(product / 10) + (product % 10);
    weight = weight === 2 ? 1 : 2;
  }
  const check = (10 - (sum % 10)) % 10;
  return check;
}

/**
 * Lag KID fra fakturanummer (uten år/prefix). Resultat: input + kontroll-
 * siffer. Stabilt — samme input gir alltid samme KID.
 *
 * Eksempel: kidFromInvoiceNumber("2026-01-00042") → "20260100042X" hvor X
 * er mod-10-kontroll.
 */
export function kidFromInvoiceNumber(invoiceNumber: string): string {
  const digits = invoiceNumber.replace(/\D/g, "");
  if (!digits) throw new Error("Invoice number must contain digits for KID");
  const check = mod10Check(digits);
  return `${digits}${check}`;
}

/**
 * Validerer en KID — sjekker at siste siffer matcher mod-10 av resten.
 */
export function validateKid(kid: string): boolean {
  const cleaned = kid.replace(/\s+/g, "");
  if (!/^\d{2,25}$/.test(cleaned)) return false;
  const body = cleaned.slice(0, -1);
  const check = parseInt(cleaned.slice(-1), 10);
  return mod10Check(body) === check;
}
