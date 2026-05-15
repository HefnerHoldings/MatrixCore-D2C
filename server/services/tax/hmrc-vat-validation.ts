// Task #2493 — UK VAT-registreringsnummer-validering mot HMRC sin
// public REST API. Cache-TTL 24t i `vat_number_validations`. EU VAT-nr
// rutes til samme funksjon men slår opp via VIES-endepunktet.

import { db } from "../../db";
import { and, eq, gt } from "drizzle-orm";
import { vatNumberValidations } from "@shared/schema/tax";
import { logger } from "../../logger";

const TAG = "TaxEngine/VatValidation";

export interface VatValidationResult {
  isValid: boolean;
  countryCode: string;
  vatNumber: string;
  registeredName?: string | null;
  registeredAddress?: string | null;
  providerId: string;
  cached: boolean;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export async function validateVatNumber(args: {
  countryCode: string;
  vatNumber: string;
}): Promise<VatValidationResult> {
  const country = args.countryCode.toUpperCase();
  const vatNumber = args.vatNumber.replace(/\s+/g, "").toUpperCase();

  // Cache-oppslag.
  const now = new Date();
  const cached = await db
    .select()
    .from(vatNumberValidations)
    .where(and(
      eq(vatNumberValidations.countryCode, country),
      eq(vatNumberValidations.vatNumber, vatNumber),
      gt(vatNumberValidations.expiresAt, now),
    ))
    .limit(1);
  if (cached[0]) {
    return {
      isValid: cached[0].isValid,
      countryCode: country,
      vatNumber,
      registeredName: cached[0].registeredName,
      registeredAddress: cached[0].registeredAddress,
      providerId: cached[0].providerId,
      cached: true,
    };
  }

  let result: Omit<VatValidationResult, "cached">;
  if (country === "GB") {
    result = await callHmrc(vatNumber);
  } else {
    result = await callVies(country, vatNumber);
  }

  try {
    await db.insert(vatNumberValidations).values({
      countryCode: country,
      vatNumber,
      isValid: result.isValid,
      registeredName: result.registeredName ?? null,
      registeredAddress: result.registeredAddress ?? null,
      providerId: result.providerId,
      rawResponse: null,
      expiresAt: new Date(Date.now() + CACHE_TTL_MS),
    }).onConflictDoUpdate({
      target: [vatNumberValidations.countryCode, vatNumberValidations.vatNumber],
      set: {
        isValid: result.isValid,
        registeredName: result.registeredName ?? null,
        registeredAddress: result.registeredAddress ?? null,
        providerId: result.providerId,
        validatedAt: new Date(),
        expiresAt: new Date(Date.now() + CACHE_TTL_MS),
      },
    });
  } catch (err) {
    logger.warn(TAG, "kunne ikke cache VAT-validering", { error: String(err) });
  }

  return { ...result, cached: false };
}

async function callHmrc(vatNumber: string): Promise<Omit<VatValidationResult, "cached">> {
  const baseUrl = process.env.HMRC_VAT_API_BASE_URL ?? "https://api.service.hmrc.gov.uk";
  const stripped = vatNumber.replace(/^GB/, "");
  try {
    const res = await fetch(`${baseUrl}/organisations/vat/check-vat-number/lookup/${encodeURIComponent(stripped)}`, {
      method: "GET",
      headers: { Accept: "application/vnd.hmrc.2.0+json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) {
      return { isValid: false, countryCode: "GB", vatNumber, providerId: "hmrc" };
    }
    if (!res.ok) {
      logger.warn(TAG, "HMRC API feilet", { status: res.status });
      return { isValid: false, countryCode: "GB", vatNumber, providerId: "hmrc" };
    }
    const data = await res.json() as { target?: { name?: string; address?: { line1?: string; postcode?: string; countryCode?: string } } };
    const addr = data.target?.address;
    return {
      isValid: true,
      countryCode: "GB",
      vatNumber,
      registeredName: data.target?.name ?? null,
      registeredAddress: addr ? [addr.line1, addr.postcode, addr.countryCode].filter(Boolean).join(", ") : null,
      providerId: "hmrc",
    };
  } catch (err) {
    logger.error(TAG, "HMRC uventet feil", { error: String(err) });
    return { isValid: false, countryCode: "GB", vatNumber, providerId: "hmrc" };
  }
}

async function callVies(country: string, vatNumber: string): Promise<Omit<VatValidationResult, "cached">> {
  const baseUrl = process.env.VIES_API_BASE_URL ?? "https://ec.europa.eu/taxation_customs/vies/rest-api";
  const stripped = vatNumber.replace(new RegExp(`^${country}`), "");
  try {
    const res = await fetch(`${baseUrl}/check-vat-number`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ countryCode: country, vatNumber: stripped }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      logger.warn(TAG, "VIES API feilet", { status: res.status });
      return { isValid: false, countryCode: country, vatNumber, providerId: "vies" };
    }
    const data = await res.json() as { valid?: boolean; name?: string; address?: string };
    return {
      isValid: !!data.valid,
      countryCode: country,
      vatNumber,
      registeredName: data.name ?? null,
      registeredAddress: data.address ?? null,
      providerId: "vies",
    };
  } catch (err) {
    logger.error(TAG, "VIES uventet feil", { error: String(err) });
    return { isValid: false, countryCode: country, vatNumber, providerId: "vies" };
  }
}
