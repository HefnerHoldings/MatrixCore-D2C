// Nummer-oppslag for checkout-auto-fill.
//
// Brukes av POST /api/checkout/phone-lookup på storefronten: kunden taster
// tlf-nummer på side 1 av faktura-checkout, vi slår opp navn/adresse i
// bakgrunnen mens SMS-koden er på vei, og side 2 av skjemaet
// forhåndsutfylles. Resultatet er rådgivende — brukeren skal alltid kunne
// overstyre, og null-felter skal ikke blokkere innsending.
//
// Designet med en tynn adapter-interface slik at vi kan plugge inn flere
// providere etter hvert (1881, Bring Address Service, Bisnode/Experian)
// uten å endre kall-stedene. I dag er rekkefølgen:
//
//   1. Egen kunde-DB (vi har sett denne tlf før)
//   2. Twilio Lookup (E.164-validering + carrier; navn for US/CA)
//   3. Stub (returnerer tom)
//
// Resultatet caches in-memory i 24 timer per normalisert tlf for å holde
// kostnaden nede og unngå å treffe eksterne API-er på hver tastetrykk.

import { db } from "../db";
import { eq } from "drizzle-orm";
import { customers } from "@shared/schema/orders";
import { logger } from "../logger";
import { normalizePhone } from "../checkout/normalize";

export interface PhoneLookupResult {
  // Validert E.164-form (eller null hvis vi ikke kunne normalisere).
  phone: string | null;
  // Best-effort identitets-felt. Null = ikke kjent fra denne kilden.
  fullName: string | null;
  firstName: string | null;
  lastName: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  // Hvilken kilde resultatet kom fra. Brukes til å vise "verifisert hos
  // Posten" e.l. i UI, og til audit/forensics.
  source: "internal" | "twilio_lookup" | "1881" | "bring" | "bisnode" | "stub";
  // Antydning om risiko: null = ingen, "spoofed" = nummeret ser ut som
  // VOIP/anonymt, "blocked" = kjent svindel-blokk-liste.
  riskHint: "spoofed" | "blocked" | null;
  // Når oppslaget ble gjort (ms epoch). Brukes av cache.
  lookedUpAt: number;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, PhoneLookupResult>();

function emptyResult(phone: string | null, source: PhoneLookupResult["source"]): PhoneLookupResult {
  return {
    phone,
    fullName: null,
    firstName: null,
    lastName: null,
    address: null,
    postalCode: null,
    city: null,
    country: null,
    source,
    riskHint: null,
    lookedUpAt: Date.now(),
  };
}

function splitName(full: string | null): { first: string | null; last: string | null } {
  if (!full) return { first: null, last: null };
  const trimmed = full.trim().replace(/\s+/g, " ");
  if (!trimmed) return { first: null, last: null };
  const parts = trimmed.split(" ");
  if (parts.length === 1) return { first: parts[0], last: null };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

// ---- Adapter 1: intern kunde-DB ------------------------------------------
async function lookupInternal(phoneN: string): Promise<PhoneLookupResult | null> {
  try {
    const rows = await db
      .select({
        firstName: customers.firstName,
        lastName: customers.lastName,
        addressLine1: customers.addressLine1,
        postalCode: customers.postalCode,
        city: customers.city,
        country: customers.country,
      })
      .from(customers)
      .where(eq(customers.phone, phoneN))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const first = row.firstName ?? null;
    const last = row.lastName ?? null;
    const full = [first, last].filter(Boolean).join(" ") || null;
    return {
      phone: phoneN,
      fullName: full,
      firstName: first,
      lastName: last,
      address: row.addressLine1 ?? null,
      postalCode: row.postalCode ?? null,
      city: row.city ?? null,
      country: row.country ?? "NO",
      source: "internal",
      riskHint: null,
      lookedUpAt: Date.now(),
    };
  } catch (err) {
    logger.warn("PhoneLookup", "internal lookup failed", { error: String(err) });
    return null;
  }
}

// ---- Adapter 2: Twilio Lookup (E.164-validering + carrier) ---------------
//
// Twilio Lookup v2 returnerer alltid validering + carrier; "caller_name"
// er kun NA-numre. For NO/SE/DK-numre får vi i praksis bare
// linje-type (mobil/landline) + om nummeret er VOIP — som vi bruker som
// risiko-hint. Vi sender ALDRI Twilio-feil tilbake til klient; oppslag
// er rådgivende.
async function lookupTwilio(phoneN: string): Promise<PhoneLookupResult | null> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) return null;
  try {
    const { default: twilio } = await import("twilio");
    const client = twilio(sid, token);
    const fields = ["line_type_intelligence"];
    // caller_name fungerer kun for NA-numre; legg på hvis nummeret starter +1
    if (phoneN.startsWith("+1")) fields.push("caller_name");
    const result = await client.lookups.v2.phoneNumbers(phoneN).fetch({ fields: fields.join(",") });
    const callerName = (result as { callerName?: { caller_name?: string } | null }).callerName?.caller_name ?? null;
    const lineType = (result as { lineTypeIntelligence?: { type?: string } | null }).lineTypeIntelligence?.type ?? null;
    const split = splitName(callerName);
    const risk: PhoneLookupResult["riskHint"] = lineType === "nonFixedVoip" || lineType === "voip" ? "spoofed" : null;
    return {
      phone: phoneN,
      fullName: callerName,
      firstName: split.first,
      lastName: split.last,
      address: null,
      postalCode: null,
      city: null,
      country: result.countryCode ?? null,
      source: "twilio_lookup",
      riskHint: risk,
      lookedUpAt: Date.now(),
    };
  } catch (err) {
    logger.warn("PhoneLookup", "twilio lookup failed", { phone: phoneN, error: String(err) });
    return null;
  }
}

// ---- Adapter 3 (placeholder): 1881 / Bring / Bisnode --------------------
//
// 1881.no har et betalt API som returnerer fullt navn + adresse for
// norske personnumre (ikke skjult/hemmelig). Bring Address har gateadresse-
// validering. Bisnode/Experian gir KYC-grad. Disse kobles inn ved å
// implementere lookupExternal og legge på env-koder + en bryter:
//
//   PHONE_LOOKUP_PROVIDER = 'twilio' | '1881' | 'bring' | 'bisnode'
//
// Inntil noen av disse kontoene faktisk er etablert returnerer vi null
// her — Twilio Lookup-adapteren over dekker validering + risiko-hint.
async function lookupExternal(_phoneN: string): Promise<PhoneLookupResult | null> {
  return null;
}

/**
 * Maskerer en intern PII-rad så ikke-verifiserte oppringere ikke kan
 * scrape kunde-DB-en via tlf-numre. Beholder fornavn (lavt-risiko, brukes
 * til personalisering "Hei Kari!") men fjerner etternavn, adresse og
 * postnummer/by. Brukes når lookup-en skjer FØR SMS-koden er bekreftet.
 */
export function redactInternalPii(result: PhoneLookupResult): PhoneLookupResult {
  if (result.source !== "internal") return result;
  return {
    ...result,
    fullName: result.firstName,
    lastName: null,
    address: null,
    postalCode: null,
    city: null,
  };
}

/**
 * Slår opp et tlf-nummer mot interne og eksterne kilder. Returnerer det
 * "rikeste" treffet (intern DB > Twilio > stub). Cacher pr nummer i 24t.
 */
export async function lookupPhone(rawPhone: string): Promise<PhoneLookupResult> {
  const phoneN = normalizePhone(rawPhone);
  if (!phoneN) return emptyResult(null, "stub");

  const cached = cache.get(phoneN);
  if (cached && Date.now() - cached.lookedUpAt < CACHE_TTL_MS) return cached;

  // Intern DB vinner — den er gratis, ferskest, og bygd på sann historikk.
  const internal = await lookupInternal(phoneN);
  if (internal && (internal.fullName || internal.address)) {
    cache.set(phoneN, internal);
    return internal;
  }

  // Eksterne providere (1881/Bring/Bisnode) – placeholder.
  const external = await lookupExternal(phoneN);
  if (external && (external.fullName || external.address)) {
    cache.set(phoneN, external);
    return external;
  }

  // Twilio Lookup brukes alltid som siste utvei for å få validering + carrier-risk.
  const twilio = await lookupTwilio(phoneN);
  if (twilio) {
    // Hvis vi har et delvis intern-treff kan vi merge inn risk-hint fra Twilio.
    if (internal) {
      const merged: PhoneLookupResult = { ...internal, riskHint: twilio.riskHint };
      cache.set(phoneN, merged);
      return merged;
    }
    cache.set(phoneN, twilio);
    return twilio;
  }

  const fallback = internal ?? emptyResult(phoneN, "stub");
  cache.set(phoneN, fallback);
  return fallback;
}

/** Tøm cache (test/admin). */
export function clearPhoneLookupCache(): void {
  cache.clear();
}
