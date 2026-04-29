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

/**
 * Normalisér norsk-leveranse-telefon til E.164 (`+47XXXXXXXX`).
 * Aksepterer: `+47 99 88 77 66`, `004799887766`, `99887766`, `99 88 77 66`.
 * Norske mobil-/fast-telefon-numre er 8 sifre. Andre lands-prefiks
 * beholdes som de er etter normalisering (vi støtter SE/DK markeder
 * også, men da må kallende kode oppgi prefiks i input).
 */
export function normalizePhone(input: string | null | undefined): string {
  if (!input) return "";
  let raw = String(input).trim();
  // Fjern alt som ikke er siffer eller +
  raw = raw.replace(/[^\d+]/g, "");
  if (!raw) return "";
  // 00xx → +xx
  if (raw.startsWith("00")) {
    raw = "+" + raw.slice(2);
  }
  if (raw.startsWith("+")) {
    return raw;
  }
  // 8 sifre = norsk uten prefiks
  if (/^\d{8}$/.test(raw)) {
    return NORWAY_DIAL_CODE + raw;
  }
  // 10-11 sifre som starter med 47 = norsk uten +
  if (/^47\d{8}$/.test(raw)) {
    return "+" + raw;
  }
  // Ukjent format — returnér med + foran så det kan blacklistes som-er
  return "+" + raw;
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
