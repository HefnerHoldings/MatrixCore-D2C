// Task #2763 — Modul M: bank-sjekk for vendor-onboarding.
// IBAN-validering med ISO-13616 mod-97-sjekk. Brukt på createVendor /
// updateVendor for å hindre skrivefeil før KYC-godkjenning. Validerer
// også at lengden matcher landets IBAN-spek (vanligste land). BIC-format
// (8/11 alfanumeriske tegn) sjekkes med enkel regex.

const IBAN_LENGTHS: Record<string, number> = {
  NO: 15, SE: 24, DK: 18, FI: 18, IS: 26,
  DE: 22, FR: 27, GB: 22, NL: 18, BE: 16,
  AT: 20, CH: 21, ES: 24, IT: 27, PL: 28,
  PT: 25, IE: 22, LU: 20, EE: 20, LV: 21, LT: 20,
};

function mod97(numeric: string): number {
  let r = 0;
  for (const ch of numeric) {
    r = (r * 10 + (ch.charCodeAt(0) - 48)) % 97;
  }
  return r;
}

export function normalizeIban(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

export interface IbanCheckResult {
  ok: boolean;
  reason?: string;
  normalized?: string;
  countryCode?: string;
}

export function validateIban(rawInput: string | null | undefined): IbanCheckResult {
  if (!rawInput) return { ok: false, reason: "IBAN mangler" };
  const iban = normalizeIban(rawInput);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) {
    return { ok: false, reason: "Ugyldig IBAN-format" };
  }
  const country = iban.slice(0, 2);
  const expectedLen = IBAN_LENGTHS[country];
  if (expectedLen && iban.length !== expectedLen) {
    return { ok: false, reason: `Forventet ${expectedLen} tegn for ${country}-IBAN, fikk ${iban.length}` };
  }
  // Mod-97-sjekk: flytt 4 første tegn bak, konverter bokstaver til 10–35, mod 97 == 1.
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let numeric = "";
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) numeric += ch;
    else if (code >= 65 && code <= 90) numeric += String(code - 55);
    else return { ok: false, reason: "Ugyldig tegn i IBAN" };
  }
  if (mod97(numeric) !== 1) {
    return { ok: false, reason: "IBAN bestod ikke kontroll-siffer-sjekk" };
  }
  return { ok: true, normalized: iban, countryCode: country };
}

export function validateBic(rawInput: string | null | undefined): IbanCheckResult {
  if (!rawInput) return { ok: true }; // BIC valgfri
  const bic = rawInput.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic)) {
    return { ok: false, reason: "Ugyldig BIC/SWIFT-format" };
  }
  return { ok: true, normalized: bic };
}
