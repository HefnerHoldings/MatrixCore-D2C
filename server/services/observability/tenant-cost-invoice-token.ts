// Task #2866 — Signerte tokens for faktura-CSV-nedlasting.
//
// CSV-en kan inneholde sensitive forretningsdata (kost pr. modul, antall
// transaksjoner). I stedet for å returnere fila bak en cookie-basert
// admin-sesjon (som vanskeliggjør deling/forwarding av lenken og kan
// lekke via referer), gir vi superadmin / tenant-admin et signert,
// tidsbegrenset token. CSV-endepunktet aksepterer kun forespørsler med
// gyldig token.
//
// Token-format: `<base64url(payload)>.<base64url(hmac-sha256)>`
// Payload: `{ t: tenantId, m: yearMonth, e: expiresAt }` (JSON, UTF-8).
import { createHmac, timingSafeEqual } from "crypto";

const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutter — nok for én nedlasting.

// Fail-closed: i prod KREVES en dedikert `TENANT_COST_INVOICE_SECRET`.
// Vi tillater fallback til SESSION_SECRET (alltid satt i prod) for å
// unngå at en glemt env-var bryter sign-/verify-flyten — men ingen
// hardkodet default. I dev/test får man bruke en deterministisk dev-
// secret slik at lokale lenker virker uten ekstra oppsett.
function getSecret(): string {
  const explicit = process.env.TENANT_COST_INVOICE_SECRET;
  if (explicit && explicit.length >= 16) return explicit;
  const sessionSecret = process.env.SESSION_SECRET;
  if (sessionSecret && sessionSecret.length >= 16) return sessionSecret;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "TENANT_COST_INVOICE_SECRET (eller SESSION_SECRET) MÅ være satt i prod " +
      "for å signere faktura-tokens (Task #2866).",
    );
  }
  return "tenant-cost-invoice-dev-secret-DO-NOT-USE-IN-PROD";
}

function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

export interface InvoiceTokenPayload {
  tenantId: string;
  yearMonth: string;
  expiresAt: number;
}

export function signInvoiceToken(p: { tenantId: string; yearMonth: string; ttlMs?: number }): {
  token: string;
  expiresAt: number;
} {
  const expiresAt = Date.now() + (p.ttlMs ?? DEFAULT_TTL_MS);
  const payload = JSON.stringify({ t: p.tenantId, m: p.yearMonth, e: expiresAt });
  const payloadB64 = b64url(Buffer.from(payload, "utf8"));
  const sig = createHmac("sha256", getSecret()).update(payloadB64).digest();
  return { token: `${payloadB64}.${b64url(sig)}`, expiresAt };
}

export function verifyInvoiceToken(token: string): InvoiceTokenPayload | null {
  try {
    const [payloadB64, sigB64] = token.split(".");
    if (!payloadB64 || !sigB64) return null;
    const expected = createHmac("sha256", getSecret()).update(payloadB64).digest();
    const given = b64urlDecode(sigB64);
    if (expected.length !== given.length) return null;
    if (!timingSafeEqual(expected, given)) return null;
    const parsed = JSON.parse(b64urlDecode(payloadB64).toString("utf8")) as {
      t: string; m: string; e: number;
    };
    if (typeof parsed.t !== "string" || typeof parsed.m !== "string" || typeof parsed.e !== "number") {
      return null;
    }
    if (parsed.e < Date.now()) return null;
    if (!/^\d{4}-\d{2}$/.test(parsed.m)) return null;
    return { tenantId: parsed.t, yearMonth: parsed.m, expiresAt: parsed.e };
  } catch {
    return null;
  }
}
