// Task #2792 — Kortlivede scope-tokens for app-marketplace-extensions.
//
// Hvert sandbox-kall får et token som binder installasjons-ID + et sett
// med scopes + utløps-tidspunkt sammen via HMAC. Mønster lik
// `survey-token.ts`. Token-en leveres KUN til sandboksen i runtime og
// utstedes på nytt for hver invokasjon. Default TTL er 15 min jf.
// trussel-katalog T-N2 (`docs/architecture/22-app-marketplace-policy.md`).

import crypto from "crypto";

const DEFAULT_TTL_MS = 15 * 60 * 1000;

export interface ScopeTokenPayload {
  installationId: string;
  tenantId: string;
  scopes: string[];
  expiresAt: number;
}

function getSecret(): string {
  const explicit =
    process.env.APP_MARKETPLACE_TOKEN_SECRET ?? process.env.SESSION_SECRET;
  if (explicit && explicit.length >= 16) return explicit;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "APP_MARKETPLACE_TOKEN_SECRET (eller SESSION_SECRET) må være satt i produksjon",
    );
  }
  return `dev-app-marketplace-${process.pid}-${process.platform}`;
}

function sign(body: string): string {
  return crypto.createHmac("sha256", getSecret()).update(body).digest("base64url");
}

export function issueScopeToken(args: {
  installationId: string;
  tenantId: string;
  scopes: string[];
  ttlMs?: number;
  now?: number;
}): { token: string; expiresAt: number } {
  const now = args.now ?? Date.now();
  const expiresAt = now + (args.ttlMs ?? DEFAULT_TTL_MS);
  const payload: ScopeTokenPayload = {
    installationId: args.installationId,
    tenantId: args.tenantId,
    scopes: [...args.scopes].sort(),
    expiresAt,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return { token: `${body}.${sign(body)}`, expiresAt };
}

export function verifyScopeToken(
  token: string | null | undefined,
  now: number = Date.now(),
): ScopeTokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = sign(body);
  if (expected.length !== sig.length) return null;
  try {
    const ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
    if (!ok) return null;
  } catch {
    return null;
  }
  let payload: ScopeTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (
    !payload ||
    typeof payload.installationId !== "string" ||
    typeof payload.tenantId !== "string" ||
    !Array.isArray(payload.scopes) ||
    typeof payload.expiresAt !== "number"
  ) {
    return null;
  }
  if (payload.expiresAt <= now) return null;
  return payload;
}
