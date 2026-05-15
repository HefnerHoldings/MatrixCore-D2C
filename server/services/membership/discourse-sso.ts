// Discourse SSO — Task #2498.
//
// Discourse SSO-protokoll: vi er "SSO-provider", forumet er klient.
// Flyt:
//   1. Forumet sender brukeren til admin-konfigurert sso_url med
//      ?sso=<base64-payload>&sig=<hmac-sha256-hex>.
//   2. Vi verifiserer signaturen med per-tenant ssoSecret fra
//      community_bridges.config.
//   3. Etter at brukeren er logget inn (og evt. linket via OAuth),
//      bygger vi return-payload med (nonce, external_id, email, name,
//      groups), signerer den med samme secret og rediger til
//      <baseUrl>/session/sso_login?sso=...&sig=...
//
// Spec: https://meta.discourse.org/t/sso-discourse-as-the-sso-provider/32974

import { createHmac, timingSafeEqual } from "crypto";

export type DiscourseSsoPayload = {
  nonce: string;
  returnSsoUrl?: string;
  // Resterende felter kommer som ekstra k=v par i payload (vi
  // serialiserer alt vi får tilbake) — vi trenger bare nonce + return.
  raw: Record<string, string>;
};

// Parser inn-kommende ?sso=...&sig=... og verifiserer signatur.
// Kaster ved manglende felter eller ugyldig signatur.
export function verifyIncomingSso(args: {
  sso: string;
  sig: string;
  ssoSecret: string;
}): DiscourseSsoPayload {
  const expectedSig = createHmac("sha256", args.ssoSecret).update(args.sso).digest("hex");
  // timingSafeEqual krever like-lengde buffere — sjekk først.
  const sigBuf = Buffer.from(args.sig, "hex");
  const expBuf = Buffer.from(expectedSig, "hex");
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    throw new Error("invalid_signature");
  }
  const decoded = Buffer.from(args.sso, "base64").toString("utf8");
  const params = new URLSearchParams(decoded);
  const raw: Record<string, string> = {};
  for (const [k, v] of params) raw[k] = v;
  const nonce = raw.nonce;
  if (!nonce) throw new Error("missing_nonce");
  return {
    nonce,
    returnSsoUrl: raw.return_sso_url,
    raw,
  };
}

// Bygger return-URL etter vellykket SSO-login. Diskurs forventer
// base64-encoded x-www-form-urlencoded payload + hex hmac signatur.
export function buildSsoReturn(args: {
  ssoSecret: string;
  returnSsoUrl: string;
  nonce: string;
  externalId: string;        // Stabil intern bruker-id i MatrixCORE.
  email: string;
  username?: string | null;  // Foretrukket Discourse-username.
  name?: string | null;
  // Discourse-grupper kunden skal få. Vi bruker tier-slug + "member".
  addGroups?: string[];
  removeGroups?: string[];
  // Sett admin/moderator hvis tier-features krever det.
  admin?: boolean;
  moderator?: boolean;
  avatarUrl?: string | null;
  suppressWelcomeMessage?: boolean;
}): { url: string } {
  const params = new URLSearchParams();
  params.set("nonce", args.nonce);
  params.set("external_id", args.externalId);
  params.set("email", args.email);
  if (args.username) params.set("username", args.username);
  if (args.name) params.set("name", args.name);
  if (args.addGroups && args.addGroups.length > 0) {
    params.set("add_groups", args.addGroups.join(","));
  }
  if (args.removeGroups && args.removeGroups.length > 0) {
    params.set("remove_groups", args.removeGroups.join(","));
  }
  if (typeof args.admin === "boolean") params.set("admin", args.admin ? "true" : "false");
  if (typeof args.moderator === "boolean") params.set("moderator", args.moderator ? "true" : "false");
  if (args.avatarUrl) params.set("avatar_url", args.avatarUrl);
  if (args.suppressWelcomeMessage) params.set("suppress_welcome_message", "true");

  const payload = Buffer.from(params.toString(), "utf8").toString("base64");
  const sig = createHmac("sha256", args.ssoSecret).update(payload).digest("hex");

  // returnSsoUrl er allerede komplett URL fra Discourse — vi appender
  // sso/sig som querystring (eller smelter med eksisterende ?).
  const url = new URL(args.returnSsoUrl);
  url.searchParams.set("sso", payload);
  url.searchParams.set("sig", sig);
  return { url: url.toString() };
}
