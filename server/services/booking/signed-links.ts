// Task #2875 — Signerte self-service-lenker for booking.
//
// Vi har allerede tilfeldige `confirmToken`/`cancelToken` på `bookings`-
// raden som er nok som primær delt hemmelighet, men ekte signerte URL-
// er gir to ekstra gevinster:
//
//   1. Avbestillings-/endre-lenker kan utløpe (e-poster fra fjoråret
//      skal ikke kunne brukes til å avbestille en ny time).
//   2. Vi kan binde lenken til en spesifikk handling (`cancel` vs
//      `reschedule`) slik at en avbestillings-lenke ikke kan misbrukes
//      til å endre tid og omvendt.
//
// Token-format:  base64url(<payload>).<sig>
//   payload = JSON-string  { b: bookingId, a: action, e: epochMs }
//   sig     = base64url(HMAC-SHA256(secret, payload))

import { createHmac, timingSafeEqual } from "node:crypto";

type Action = "cancel" | "reschedule" | "confirm";

function getSecret(): string {
  // Bruker først en booking-spesifikk secret hvis satt, ellers
  // SESSION_SECRET. Faller til en lokal-dev streng (med advarsel) for
  // å unngå å krasje hele booking-flyten i lokal utvikling.
  return (
    process.env.BOOKING_LINK_SECRET ||
    process.env.SESSION_SECRET ||
    "dev-booking-link-secret-do-not-use-in-prod"
  );
}

function b64urlEncode(buf: Buffer | string): string {
  return Buffer.from(buf).toString("base64url");
}

function b64urlDecode(s: string): Buffer {
  return Buffer.from(s, "base64url");
}

export interface SignedLinkPayload {
  bookingId: string;
  action: Action;
  // ms siden epoch — utgår når Date.now() > expiresAt.
  expiresAt: number;
}

export function signBookingLink(payload: SignedLinkPayload): string {
  const body = JSON.stringify({ b: payload.bookingId, a: payload.action, e: payload.expiresAt });
  const bodyEnc = b64urlEncode(body);
  const sig = createHmac("sha256", getSecret()).update(bodyEnc).digest("base64url");
  return `${bodyEnc}.${sig}`;
}

export type VerifyResult =
  | { ok: true; payload: SignedLinkPayload }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

export function verifyBookingLink(token: string, expectedAction: Action): VerifyResult {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return { ok: false, reason: "malformed" };
  }
  const [bodyEnc, sig] = token.split(".", 2);
  if (!bodyEnc || !sig) return { ok: false, reason: "malformed" };
  const expectedSig = createHmac("sha256", getSecret()).update(bodyEnc).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "bad_signature" };
  }
  let parsed: { b?: string; a?: string; e?: number };
  try {
    parsed = JSON.parse(b64urlDecode(bodyEnc).toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!parsed.b || !parsed.a || typeof parsed.e !== "number") {
    return { ok: false, reason: "malformed" };
  }
  if (parsed.a !== expectedAction) return { ok: false, reason: "bad_signature" };
  if (Date.now() > parsed.e) return { ok: false, reason: "expired" };
  return { ok: true, payload: { bookingId: parsed.b, action: parsed.a as Action, expiresAt: parsed.e } };
}

const DEFAULT_TTL_DAYS = 60;

export function buildSignedActionUrl(
  baseUrl: string,
  bookingId: string,
  action: Action,
  opts: { ttlDays?: number; basePath?: string } = {},
): string {
  const ttlDays = opts.ttlDays ?? DEFAULT_TTL_DAYS;
  const token = signBookingLink({
    bookingId,
    action,
    expiresAt: Date.now() + ttlDays * 24 * 60 * 60 * 1000,
  });
  const path = opts.basePath ?? `/api/v1/bookings/${bookingId}/${action}`;
  const sep = path.includes("?") ? "&" : "?";
  return `${baseUrl.replace(/\/$/, "")}${path}${sep}sig=${encodeURIComponent(token)}`;
}
