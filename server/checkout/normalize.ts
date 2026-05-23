// Task #225 — normaliserings-utility for checkout-pipelinen og identitets-grafen.
//
// All sammenligning av telefon, e-post, adresse og navn må gå gjennom
// disse funksjonene før det treffer DB. Reglene må være deterministiske
// og idempotente (normalize(normalize(x)) === normalize(x)).
//
// NB: Brukes også av `server/fraud-engine.ts` (gjennom dens egne
// hjelpere) — vi gjenbruker e-post-normalisering der den allerede finnes
// for å unngå drift.

const NORWAY_DIAL_CODE = "+47";

// Task #3100 — E.164-normalisering med marked-default.
//
// Mapping fra ISO-3166 alpha-2 marked-kode → dial-code + forventet
// nasjonalt sifferantall (uten lands-prefiks). Brukes når input kommer
// uten "+" og uten "00"-prefiks, så vi kan oppgradere et lokalt nummer
// til E.164 basert på marketCode-en kunden bestilte fra.
// Holdes liten med vilje — kun nordiske markeder + de vi ser i checkout.
const DIAL_BY_COUNTRY: Record<string, { code: string; national: number[] }> = {
  NO: { code: "47", national: [8] },
  SE: { code: "46", national: [9] },
  DK: { code: "45", national: [8] },
  FI: { code: "358", national: [9, 10] },
  IS: { code: "354", national: [7] },
  DE: { code: "49", national: [10, 11] },
  GB: { code: "44", national: [10] },
  NL: { code: "31", national: [9] },
  FR: { code: "33", national: [9] },
  US: { code: "1", national: [10] },
};

const E164_RE = /^\+[1-9]\d{6,14}$/;

/**
 * Normalisér telefon til E.164 (`+47XXXXXXXX`).
 * Aksepterer: `+47 99 88 77 66`, `004799887766`, `99887766`, `99 88 77 66`.
 * `country` brukes som default-marked når input kommer uten "+"/"00".
 * Returnerer tom streng hvis input ikke kan gjenkjennes som E.164.
 */
export function normalizePhone(input: string | null | undefined, country?: string | null): string {
  if (!input) return "";
  let raw = String(input).trim();
  // Fjern alt som ikke er siffer eller +
  raw = raw.replace(/[^\d+]/g, "");
  if (!raw) return "";
  // 00xx → +xx (men ikke for nummer som faktisk starter med +)
  if (raw.startsWith("00")) {
    raw = "+" + raw.slice(2);
  }
  if (raw.startsWith("+")) {
    return E164_RE.test(raw) ? raw : "";
  }
  // Marked-spesifikk default (Task #3100 — støtter SE/DK/… ikke bare NO).
  const cc = (country ?? "NO").toUpperCase();
  const dial = DIAL_BY_COUNTRY[cc];
  if (dial) {
    // Allerede med lands-prefiks som tall (uten +): 47XXXXXXXX
    for (const n of dial.national) {
      const re = new RegExp(`^${dial.code}\\d{${n}}$`);
      if (re.test(raw)) return "+" + raw;
    }
    // Lokalt format uten prefiks: legg til dial-code.
    for (const n of dial.national) {
      if (new RegExp(`^\\d{${n}}$`).test(raw)) {
        const out = "+" + dial.code + raw;
        return E164_RE.test(out) ? out : "";
      }
    }
  }
  // NO-fallback for bakoverkompatibilitet når marked ikke er kjent.
  if (/^\d{8}$/.test(raw)) {
    return NORWAY_DIAL_CODE + raw;
  }
  if (/^47\d{8}$/.test(raw)) {
    return "+" + raw;
  }
  // Ukjent format — kan ikke trygt konverteres til E.164.
  return "";
}

/** True hvis `phone` er gyldig E.164 (`+` + 7–15 sifre, første ≠ 0). */
export function isValidE164(phone: string | null | undefined): boolean {
  if (!phone) return false;
  return E164_RE.test(String(phone).trim());
}

/**
 * Normalisér e-post for graf-sammenligning.
 *  - Lowercase
 *  - Trim
 *  - Gmail (+ googlemail): strip "+tag" og strip prikker i lokal-del
 *  - Andre domener: strip "+tag", behold prikker
 */
export function normalizeEmail(input: string | null | undefined): string {
  if (!input) return "";
  const raw = String(input).trim().toLowerCase();
  const at = raw.lastIndexOf("@");
  if (at < 1 || at === raw.length - 1) return raw;
  let local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus > 0) local = local.slice(0, plus);
  if (domain === "gmail.com" || domain === "googlemail.com") {
    local = local.replace(/\./g, "");
    return `${local}@gmail.com`;
  }
  return `${local}@${domain}`;
}

/**
 * Normalisér adresse til Postnord-kompatibelt format:
 *  - Trim/collapse whitespace
 *  - Lowercase
 *  - Standardiser vanlige forkortelser (gt → gate, vn → veien)
 *  - Fjern komma/punktum
 *  - Splitt husnummer fra gatenavn med ett mellomrom
 */
export function normalizeAddress(input: {
  address?: string | null;
  zipCode?: string | null;
  city?: string | null;
}): { street: string; zipCode: string; city: string; combined: string } {
  const street = normalizeStreet(input.address ?? "");
  const zipCode = (input.zipCode ?? "").replace(/\D/g, "").slice(0, 4);
  const city = normalizeCityToken(input.city ?? "");
  const combined = [street, zipCode, city].filter(Boolean).join(" ");
  return { street, zipCode, city, combined };
}

function normalizeStreet(s: string): string {
  if (!s) return "";
  let v = s.toLowerCase().trim();
  v = v.replace(/[,.;]/g, " ");
  v = v.replace(/\s+/g, " ");
  // Vanlige forkortelser → fullt ord
  v = v.replace(/\bgt\b/g, "gate");
  v = v.replace(/\bvn\b/g, "veien");
  v = v.replace(/\bv\.\s/g, "veien ");
  // Splitt husnummer hvis det henger sammen med gatenavn ("storgata12" → "storgata 12")
  v = v.replace(/([a-zæøå])(\d)/g, "$1 $2");
  return v.trim();
}

function normalizeCityToken(c: string): string {
  return c.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Normalisér navn for graf-sammenligning. Kollapser whitespace,
 * lowercase, fjerner punktum og ekstra mellomrom.
 */
export function normalizeName(input: string | null | undefined): string {
  if (!input) return "";
  return String(input)
    .toLowerCase()
    .replace(/[.,]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normalisér fult navn ved å sammenkoble for- og etternavn.
 */
export function normalizeFullName(first: string | null | undefined, last: string | null | undefined): string {
  const f = normalizeName(first);
  const l = normalizeName(last);
  return [f, l].filter(Boolean).join(" ");
}

export const __test = {
  normalizeStreet,
  normalizeCityToken,
};
