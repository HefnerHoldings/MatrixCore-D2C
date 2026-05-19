// Task #2304 — OAuth 2.0 endpoints for /api/v1/oauth/*.
//
// Implementerer:
//   GET  /api/v1/oauth/authorize  — viser consent-skjerm (HTML), krever
//                                   admin-session.
//   POST /api/v1/oauth/authorize  — bekreftet consent → redirect med code
//   POST /api/v1/oauth/token      — authorization_code + PKCE,
//                                   refresh_token (rotation), client_credentials
//   POST /api/v1/oauth/introspect — token-introspection (RFC 7662)
//   POST /api/v1/oauth/revoke     — revoker access/refresh
//
// Auth-modeller:
//   - Public clients (PKCE-only) → ingen client_secret
//   - Confidential clients → Basic-auth eller body (client_id+client_secret)
import type { Express, Request, Response } from "express";
import express from "express";
import { sql, and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db";
import { baasOauthClients, baasOauthAuthorizations, baasOauthTokens } from "@shared/schema";
import {
  ACCESS_TOKEN_TTL_S, REFRESH_TOKEN_TTL_S, AUTH_CODE_TTL_S,
  generateAccessToken, generateRefreshToken, generateAuthorizationCode,
  sha256Hex, verifyPkce, timingSafeEqualHex,
} from "./tokens";
import { sendProblem } from "../middleware/problem-details";
import { logAuditSystem } from "../../audit";

// Task #2860 — Audit-logg for OAuth-grants. Hvert grant/refresh/revoke
// skrives til `audit_logs` så tenant-admin kan spore hvem som ga hvilken
// app tilgang og når. Aktør-strengen er enten "user:<id>" (når grantet er
// utstedt på vegne av en innlogget bruker via authorization_code) eller
// "client:<clientId>" (client_credentials).
async function logOauthAudit(args: {
  action: "oauth_grant_code" | "oauth_token_issued" | "oauth_refresh_rotated"
        | "oauth_refresh_replay" | "oauth_token_revoked";
  tenantId: string;
  clientDbId: string;
  clientPublicId: string;
  userId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}) {
  const actor = args.userId ? `user:${args.userId}` : `client:${args.clientPublicId}`;
  await logAuditSystem({
    actor,
    action: args.action,
    entityType: "baas_oauth_client",
    entityId: args.clientDbId,
    details: { tenantId: args.tenantId, clientId: args.clientPublicId, ...(args.details ?? {}) },
    ipAddress: args.ipAddress ?? null,
  });
}

function getClientIp(req: Request): string | null {
  const xf = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim();
  return xf || req.socket?.remoteAddress || null;
}

// OAuth-feil følger RFC 6749 sin egen JSON-form ({error, error_description}).
function tokenError(res: Response, status: number, error: string, description?: string) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  return res.status(status).json({ error, ...(description ? { error_description: description } : {}) });
}

function getAdminUserId(req: Request): string | null {
  // Vi har ikke importert auth-typene her; les direkte fra session.
  const sess = (req as unknown as { session?: { userId?: string; user?: { id?: string } } }).session;
  return sess?.userId ?? sess?.user?.id ?? null;
}

async function authenticateClient(req: Request): Promise<
  | { client: typeof baasOauthClients.$inferSelect; secretOk: boolean }
  | null
> {
  // 1) Basic auth
  let clientId: string | null = null;
  let clientSecret: string | null = null;
  const authH = req.headers.authorization;
  if (authH?.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = Buffer.from(authH.slice(6), "base64").toString("utf8");
      const idx = decoded.indexOf(":");
      if (idx > 0) {
        clientId = decodeURIComponent(decoded.slice(0, idx));
        clientSecret = decodeURIComponent(decoded.slice(idx + 1));
      }
    } catch { /* ignore */ }
  }
  // 2) Body
  if (!clientId) clientId = (req.body?.client_id as string) ?? null;
  if (!clientSecret) clientSecret = (req.body?.client_secret as string) ?? null;
  if (!clientId) return null;

  const rows = await db.select().from(baasOauthClients)
    .where(eq(baasOauthClients.clientId, clientId)).limit(1);
  const client = rows[0];
  if (!client || client.revokedAt) return null;

  let secretOk = false;
  if (client.type === "public") {
    secretOk = true; // PKCE-only
  } else if (client.clientSecretHash && clientSecret) {
    secretOk = timingSafeEqualHex(client.clientSecretHash, sha256Hex(clientSecret));
  }
  return { client, secretOk };
}

const authorizeQuerySchema = z.object({
  response_type: z.literal("code"),
  client_id: z.string().min(1),
  redirect_uri: z.string().url(),
  scope: z.string().optional().default(""),
  state: z.string().optional(),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.enum(["S256", "plain"]).default("S256"),
});

export function registerOauthV1(app: Express): void {
  // OAuth-endepunkter trenger urlencoded body (token-endpoint) i tillegg
  // til JSON. Mountes lokalt så vi ikke påvirker resten av /api/v1.
  const urlencoded = express.urlencoded({ extended: false });
  const jsonOrForm = (req: Request, res: Response, next: () => void) => {
    const ct = (req.headers["content-type"] ?? "").toString();
    if (ct.includes("application/x-www-form-urlencoded")) return urlencoded(req, res, next as never);
    return next();
  };

  // ---------- /authorize (GET) ----------
  app.get("/api/v1/oauth/authorize", async (req: Request, res: Response) => {
    const parsed = authorizeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).type("html").send(`<h1>Invalid request</h1><pre>${parsed.error.message}</pre>`);
    }
    const { client_id, redirect_uri, scope, state, code_challenge, code_challenge_method } = parsed.data;
    const userId = getAdminUserId(req);
    if (!userId) {
      const next = encodeURIComponent(req.originalUrl);
      return res.redirect(302, `/admin/login?next=${next}`);
    }
    const rows = await db.select().from(baasOauthClients)
      .where(eq(baasOauthClients.clientId, client_id)).limit(1);
    const client = rows[0];
    if (!client || client.revokedAt) {
      return res.status(400).type("html").send("<h1>Unknown client</h1>");
    }
    if (!client.redirectUris.includes(redirect_uri)) {
      return res.status(400).type("html").send("<h1>redirect_uri not registered</h1>");
    }
    const requested = scope ? scope.split(/\s+/).filter(Boolean) : [];
    const invalid = requested.filter((s) => !client.scopes.includes(s));
    if (invalid.length) {
      return res.status(400).type("html").send(`<h1>Invalid scopes</h1><pre>${invalid.join(", ")}</pre>`);
    }
    // Render minimal consent-skjerm. POST-en under håndterer godkjenning.
    res.type("html").send(`<!doctype html>
<html><head><meta charset="utf-8"><title>Tillat tilgang — ${escapeHtml(client.name)}</title>
<style>body{font-family:system-ui;max-width:520px;margin:60px auto;padding:24px;background:#0b0b0d;color:#eee}
h1{font-size:1.4rem}.client{background:#16161a;padding:16px;border-radius:8px;margin:16px 0}
ul{padding-left:18px}button{padding:10px 16px;border-radius:6px;border:0;cursor:pointer;margin-right:8px}
.allow{background:#10b981;color:#000;font-weight:600}.deny{background:#27272a;color:#eee}</style></head>
<body><h1>Tillat tilgang?</h1>
<div class="client"><strong>${escapeHtml(client.name)}</strong>${client.description ? `<p>${escapeHtml(client.description)}</p>` : ""}</div>
<p>Appen ber om følgende tilganger:</p>
<ul>${requested.map((s) => `<li><code>${escapeHtml(s)}</code></li>`).join("") || "<li><em>ingen scopes</em></li>"}</ul>
<form method="POST" action="/api/v1/oauth/authorize">
  <input type="hidden" name="client_id" value="${escapeHtml(client_id)}">
  <input type="hidden" name="redirect_uri" value="${escapeHtml(redirect_uri)}">
  <input type="hidden" name="scope" value="${escapeHtml(requested.join(" "))}">
  <input type="hidden" name="state" value="${escapeHtml(state ?? "")}">
  <input type="hidden" name="code_challenge" value="${escapeHtml(code_challenge)}">
  <input type="hidden" name="code_challenge_method" value="${escapeHtml(code_challenge_method)}">
  <button class="allow" name="action" value="allow">Tillat</button>
  <button class="deny" name="action" value="deny">Avslå</button>
</form></body></html>`);
  });

  // ---------- /authorize (POST = consent submission) ----------
  app.post("/api/v1/oauth/authorize", jsonOrForm, async (req: Request, res: Response) => {
    const userId = getAdminUserId(req);
    if (!userId) return res.status(401).json({ error: "unauthorized" });
    const body = req.body ?? {};
    const action = String(body.action ?? "allow");
    const clientIdPub = String(body.client_id ?? "");
    const redirectUri = String(body.redirect_uri ?? "");
    const state = body.state ? String(body.state) : null;
    const requested = String(body.scope ?? "").split(/\s+/).filter(Boolean);
    const codeChallenge = String(body.code_challenge ?? "");
    const codeChallengeMethod = String(body.code_challenge_method ?? "S256");

    const rows = await db.select().from(baasOauthClients)
      .where(eq(baasOauthClients.clientId, clientIdPub)).limit(1);
    const client = rows[0];
    if (!client || client.revokedAt || !client.redirectUris.includes(redirectUri)) {
      return res.status(400).type("html").send("<h1>Invalid client / redirect</h1>");
    }
    const url = new URL(redirectUri);
    if (action !== "allow") {
      url.searchParams.set("error", "access_denied");
      if (state) url.searchParams.set("state", state);
      return res.redirect(302, url.toString());
    }
    const invalid = requested.filter((s) => !client.scopes.includes(s));
    if (invalid.length) {
      url.searchParams.set("error", "invalid_scope");
      if (state) url.searchParams.set("state", state);
      return res.redirect(302, url.toString());
    }
    const { raw: code, hash } = generateAuthorizationCode();
    await db.insert(baasOauthAuthorizations).values({
      clientId: client.id,
      tenantId: client.tenantId,
      userId,
      scopes: requested,
      codeHash: hash,
      codeChallenge,
      codeChallengeMethod,
      redirectUri,
      expiresAt: new Date(Date.now() + AUTH_CODE_TTL_S * 1000),
    } as never);
    await logOauthAudit({
      action: "oauth_grant_code",
      tenantId: client.tenantId,
      clientDbId: client.id,
      clientPublicId: client.clientId,
      userId,
      details: { scopes: requested, redirectUri },
      ipAddress: getClientIp(req),
    });
    url.searchParams.set("code", code);
    if (state) url.searchParams.set("state", state);
    res.redirect(302, url.toString());
  });

  // ---------- /token ----------
  app.post("/api/v1/oauth/token", jsonOrForm, async (req: Request, res: Response) => {
    const grantType = String(req.body?.grant_type ?? "");
    const auth = await authenticateClient(req);
    if (!auth) return tokenError(res, 401, "invalid_client", "Unknown client");
    const { client, secretOk } = auth;
    if (client.type === "confidential" && !secretOk) {
      return tokenError(res, 401, "invalid_client", "Bad credentials");
    }
    if (!client.grantTypes.includes(grantType)) {
      return tokenError(res, 400, "unauthorized_client", `grant_type ${grantType} not allowed`);
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");

    if (grantType === "authorization_code") {
      const code = String(req.body?.code ?? "");
      const redirectUri = String(req.body?.redirect_uri ?? "");
      const verifier = String(req.body?.code_verifier ?? "");
      if (!code || !redirectUri || !verifier) {
        return tokenError(res, 400, "invalid_request", "Missing code/redirect_uri/code_verifier");
      }
      const codeHash = sha256Hex(code);
      const authRows = await db.select().from(baasOauthAuthorizations)
        .where(eq(baasOauthAuthorizations.codeHash, codeHash)).limit(1);
      const authz = authRows[0];
      if (!authz || authz.clientId !== client.id) {
        return tokenError(res, 400, "invalid_grant", "Code not found");
      }
      if (authz.usedAt) {
        // Replay: revoker eventuelle utstedte tokens i samme chain.
        await db.execute(sql`
          UPDATE baas_oauth_tokens SET revoked_at = NOW()
          WHERE client_id = ${client.id} AND user_id = ${authz.userId} AND revoked_at IS NULL
        `);
        return tokenError(res, 400, "invalid_grant", "Code already used");
      }
      if (authz.expiresAt < new Date()) {
        return tokenError(res, 400, "invalid_grant", "Code expired");
      }
      if (authz.redirectUri !== redirectUri) {
        return tokenError(res, 400, "invalid_grant", "redirect_uri mismatch");
      }
      if (!verifyPkce(verifier, authz.codeChallenge, authz.codeChallengeMethod)) {
        return tokenError(res, 400, "invalid_grant", "PKCE verification failed");
      }
      // Marker som brukt før utstedelse (idempotent).
      await db.execute(sql`UPDATE baas_oauth_authorizations SET used_at = NOW() WHERE id = ${authz.id}`);

      const at = generateAccessToken();
      const rt = generateRefreshToken();
      const inserted = await db.insert(baasOauthTokens).values({
        clientId: client.id,
        tenantId: client.tenantId,
        userId: authz.userId,
        accessTokenHash: at.hash,
        refreshTokenHash: rt.hash,
        scopes: authz.scopes,
        grantType: "authorization_code",
        expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_S * 1000),
        refreshExpiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_S * 1000),
      } as never).returning();
      await logOauthAudit({
        action: "oauth_token_issued",
        tenantId: client.tenantId,
        clientDbId: client.id,
        clientPublicId: client.clientId,
        userId: authz.userId,
        details: { grantType: "authorization_code", scopes: authz.scopes, tokenId: inserted[0].id },
        ipAddress: getClientIp(req),
      });
      return res.json({
        access_token: at.raw,
        refresh_token: rt.raw,
        token_type: "Bearer",
        expires_in: ACCESS_TOKEN_TTL_S,
        scope: authz.scopes.join(" "),
        token_id: inserted[0].id,
      });
    }

    if (grantType === "refresh_token") {
      const refresh = String(req.body?.refresh_token ?? "");
      if (!refresh) return tokenError(res, 400, "invalid_request", "Missing refresh_token");
      const rHash = sha256Hex(refresh);
      const rows = await db.select().from(baasOauthTokens)
        .where(eq(baasOauthTokens.refreshTokenHash, rHash)).limit(1);
      const existing = rows[0];
      if (!existing || existing.clientId !== client.id) {
        return tokenError(res, 400, "invalid_grant", "Refresh not found");
      }
      if (existing.revokedAt) {
        // Replay-detection: revoker hele chainet.
        await revokeChain(existing.id);
        await logOauthAudit({
          action: "oauth_refresh_replay",
          tenantId: client.tenantId,
          clientDbId: client.id,
          clientPublicId: client.clientId,
          userId: existing.userId,
          details: { replayedTokenId: existing.id },
          ipAddress: getClientIp(req),
        });
        return tokenError(res, 400, "invalid_grant", "Refresh revoked (chain killed)");
      }
      if (existing.refreshExpiresAt && existing.refreshExpiresAt < new Date()) {
        return tokenError(res, 400, "invalid_grant", "Refresh expired");
      }
      // Rotation: revoker forrige, utsted nytt par i samme chain.
      const at = generateAccessToken();
      const rt = generateRefreshToken();
      const requestedScopes = req.body?.scope
        ? String(req.body.scope).split(/\s+/).filter(Boolean)
        : existing.scopes as string[];
      // Scopes må være delmengde av tidligere scopes.
      const invalid = requestedScopes.filter((s) => !(existing.scopes as string[]).includes(s));
      if (invalid.length) return tokenError(res, 400, "invalid_scope", invalid.join(" "));

      const inserted = await db.insert(baasOauthTokens).values({
        clientId: client.id,
        tenantId: client.tenantId,
        userId: existing.userId,
        accessTokenHash: at.hash,
        refreshTokenHash: rt.hash,
        scopes: requestedScopes,
        grantType: "refresh_token",
        parentTokenId: existing.id,
        expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_S * 1000),
        refreshExpiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_S * 1000),
      } as never).returning();
      await db.execute(sql`UPDATE baas_oauth_tokens SET revoked_at = NOW() WHERE id = ${existing.id}`);
      await logOauthAudit({
        action: "oauth_refresh_rotated",
        tenantId: client.tenantId,
        clientDbId: client.id,
        clientPublicId: client.clientId,
        userId: existing.userId,
        details: { parentTokenId: existing.id, newTokenId: inserted[0].id, scopes: requestedScopes },
        ipAddress: getClientIp(req),
      });
      return res.json({
        access_token: at.raw,
        refresh_token: rt.raw,
        token_type: "Bearer",
        expires_in: ACCESS_TOKEN_TTL_S,
        scope: requestedScopes.join(" "),
        token_id: inserted[0].id,
      });
    }

    if (grantType === "client_credentials") {
      if (client.type !== "confidential") {
        return tokenError(res, 400, "unauthorized_client", "client_credentials requires confidential client");
      }
      const requestedScopes = req.body?.scope
        ? String(req.body.scope).split(/\s+/).filter(Boolean)
        : (client.scopes as string[]);
      const invalid = requestedScopes.filter((s) => !(client.scopes as string[]).includes(s));
      if (invalid.length) return tokenError(res, 400, "invalid_scope", invalid.join(" "));
      const at = generateAccessToken();
      // CC har INGEN refresh_token (per RFC 6749 §4.4.3).
      const inserted = await db.insert(baasOauthTokens).values({
        clientId: client.id,
        tenantId: client.tenantId,
        userId: null,
        accessTokenHash: at.hash,
        refreshTokenHash: null,
        scopes: requestedScopes,
        grantType: "client_credentials",
        expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_S * 1000),
      } as never).returning();
      await logOauthAudit({
        action: "oauth_token_issued",
        tenantId: client.tenantId,
        clientDbId: client.id,
        clientPublicId: client.clientId,
        userId: null,
        details: { grantType: "client_credentials", scopes: requestedScopes, tokenId: inserted[0].id },
        ipAddress: getClientIp(req),
      });
      return res.json({
        access_token: at.raw,
        token_type: "Bearer",
        expires_in: ACCESS_TOKEN_TTL_S,
        scope: requestedScopes.join(" "),
        token_id: inserted[0].id,
      });
    }

    return tokenError(res, 400, "unsupported_grant_type", grantType);
  });

  // ---------- /introspect (RFC 7662) ----------
  app.post("/api/v1/oauth/introspect", jsonOrForm, async (req: Request, res: Response) => {
    const auth = await authenticateClient(req);
    if (!auth) return tokenError(res, 401, "invalid_client");
    const token = String(req.body?.token ?? "");
    if (!token) return res.json({ active: false });
    const tokenHint = String(req.body?.token_type_hint ?? "access_token");
    const hash = sha256Hex(token);
    const col = tokenHint === "refresh_token" ? "refresh_token_hash" : "access_token_hash";
    const result = await db.execute(sql.raw(
      `SELECT * FROM baas_oauth_tokens WHERE ${col} = '${hash.replace(/[^a-f0-9]/g, "")}' LIMIT 1`,
    ));
    const row = (result as unknown as { rows?: Array<Record<string, unknown>> }).rows?.[0];
    if (!row) return res.json({ active: false });
    if (row.revoked_at) return res.json({ active: false });
    const exp = row.expires_at as Date | string | null;
    const expDate = exp ? new Date(exp) : null;
    if (expDate && expDate < new Date()) return res.json({ active: false });
    if (row.client_id !== auth.client.id) return res.json({ active: false });
    return res.json({
      active: true,
      scope: ((row.scopes as string[]) ?? []).join(" "),
      client_id: auth.client.clientId,
      token_type: "Bearer",
      exp: expDate ? Math.floor(expDate.getTime() / 1000) : undefined,
      sub: row.user_id ?? undefined,
      tenant_id: row.tenant_id,
      grant_type: row.grant_type,
    });
  });

  // ---------- /revoke (RFC 7009) ----------
  app.post("/api/v1/oauth/revoke", jsonOrForm, async (req: Request, res: Response) => {
    const auth = await authenticateClient(req);
    if (!auth) return tokenError(res, 401, "invalid_client");
    const token = String(req.body?.token ?? "");
    if (!token) return res.status(200).end();
    const hash = sha256Hex(token);
    const revoked = await db.execute(sql`
      UPDATE baas_oauth_tokens SET revoked_at = NOW()
      WHERE client_id = ${auth.client.id}
        AND (access_token_hash = ${hash} OR refresh_token_hash = ${hash})
        AND revoked_at IS NULL
      RETURNING id, user_id
    `);
    const revRows = (revoked as unknown as { rows?: Array<{ id: string; user_id: string | null }> }).rows ?? [];
    for (const r of revRows) {
      await logOauthAudit({
        action: "oauth_token_revoked",
        tenantId: auth.client.tenantId,
        clientDbId: auth.client.id,
        clientPublicId: auth.client.clientId,
        userId: r.user_id,
        details: { tokenId: r.id, revokedBy: "client" },
        ipAddress: getClientIp(req),
      });
    }
    return res.status(200).end();
  });
}

async function revokeChain(tokenId: string): Promise<void> {
  // Revoker alle tokens som har samme rot — enkleste impl: revoker bare
  // dette og alle som peker på det (deres barn rekursivt).
  await db.execute(sql`
    WITH RECURSIVE chain AS (
      SELECT id FROM baas_oauth_tokens WHERE id = ${tokenId}
      UNION ALL
      SELECT t.id FROM baas_oauth_tokens t JOIN chain c ON t.parent_token_id = c.id
    )
    UPDATE baas_oauth_tokens SET revoked_at = NOW()
    WHERE id IN (SELECT id FROM chain) AND revoked_at IS NULL
  `);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// Resolver for OAuth-tokens — brukes av api-key-auth-middlewaren for å la
// `/api/v1/*` ressurs-endepunkter aksepteres med Bearer mco_at_…
export async function resolveOauthAccessToken(raw: string): Promise<{
  tenantId: string; userId: string | null; clientId: string; scopes: string[]; tokenId: string;
} | null> {
  const hash = sha256Hex(raw);
  const rows = await db.select().from(baasOauthTokens)
    .where(eq(baasOauthTokens.accessTokenHash, hash)).limit(1);
  const t = rows[0];
  if (!t || t.revokedAt) return null;
  if (t.expiresAt < new Date()) return null;
  // Best-effort last_used_at bump.
  db.execute(sql`UPDATE baas_oauth_tokens SET last_used_at = NOW() WHERE id = ${t.id}`).catch(() => {});
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    clientId: t.clientId,
    scopes: (t.scopes as string[]) ?? [],
    tokenId: t.id,
  };
}
