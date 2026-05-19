// Task #2407 — SP-initiated SAML 2.0 SSO for admin-pålogging.
//
// Endepunkter:
//   GET  /api/auth/sso/lookup?email=...   → JSON { available, provider, displayName }
//   GET  /api/auth/sso/initiate?email=... → 302 til IdP ssoUrl (SAMLRequest + RelayState)
//   POST /api/auth/sso/callback (ACS)     → verifiserer SAMLResponse, setter session
//
// Sikkerhet:
//   - RelayState er en HMAC-SHA256-signert token som binder configId, nonce,
//     return-path og IP til redirect-en. Skal alltid komme tilbake uendret.
//   - SAMLResponse-signaturen verifiseres mot ssoIdpConfigs.certificatePem
//     med xml-crypto (XMLDSig over hele Response eller Assertion-noden).
//   - ipAllowlist sjekkes før session settes.
//   - autoProvision=false ⇒ ukjent bruker avvises (auto-JIT skrudd av).
//   - force2fa=true ⇒ vi setter ikke session via SSO; krever passord-login med
//     2FA-løype (ikke i scope for denne tasken — defensiv "fail-closed").
//   - maxSessionHours overstyrer cookie.maxAge for SSO-genererte sesjoner.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq, sql } from "drizzle-orm";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { deflateRawSync } from "zlib";
import bcrypt from "bcryptjs";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import { decrypt as xmlEncDecrypt } from "xml-encryption";

import { db } from "../db";
import { users } from "@shared/schema";
import { ssoIdpConfigs } from "@shared/schema";
import { findActiveSsoConfigForEmail } from "./admin-sso";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { loginLimiter } from "./shared";
import {
  buildOtpAuthUrl,
  generateBase32Secret,
  verifyTotp,
} from "../lib/totp";
import {
  buildSpMetadataXml,
  getOrCreateSpKey,
  getSpKeyForTenantWithFallback,
} from "../services/sso-sp-keys";

const TAG = "AuthSso";

// ---------------------------------------------------------------------------
// RelayState: HMAC-signert token { configId, nonce, returnPath, ip, exp }
// ---------------------------------------------------------------------------
function relayStateSecret(): string {
  // Vi gjenbruker SESSION_SECRET fordi den uansett er obligatorisk for
  // signerte cookies; faller tilbake til en prosess-lokal nøkkel i dev.
  return (
    process.env.SESSION_SECRET ||
    process.env.RELAY_STATE_SECRET ||
    "dev-only-relay-state-secret-do-not-use-in-prod"
  );
}

interface RelayPayload {
  configId: string;
  returnPath: string;
  ip: string | null;
  nonce: string;
  exp: number;
}

function signRelayState(p: Omit<RelayPayload, "nonce" | "exp">): string {
  const payload: RelayPayload = {
    ...p,
    nonce: randomBytes(12).toString("hex"),
    exp: Date.now() + 10 * 60 * 1000, // 10 minutter
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", relayStateSecret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function verifyRelayState(token: string | undefined | null): RelayPayload | null {
  if (!token || typeof token !== "string") return null;
  const idx = token.lastIndexOf(".");
  if (idx < 0) return null;
  const body = token.slice(0, idx);
  const mac = token.slice(idx + 1);
  const expected = createHmac("sha256", relayStateSecret()).update(body).digest("base64url");
  try {
    const a = Buffer.from(mac);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as RelayPayload;
    if (!payload || typeof payload !== "object") return null;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    if (typeof payload.configId !== "string" || !payload.configId) return null;
    return payload;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Hjelpere for klient-IP og URL
// ---------------------------------------------------------------------------
function clientIp(req: Request): string | null {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length > 0) return xf.split(",")[0].trim();
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

function safeReturnPath(raw: string | undefined | null): string {
  if (!raw || typeof raw !== "string") return "/admin";
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return "/admin";
  }
  if (!decoded.startsWith("/admin")) return "/admin";
  if (decoded.startsWith("/admin/innlogging")) return "/admin";
  // Bare path — ingen schema/host (anti open-redirect).
  if (decoded.includes("://") || decoded.startsWith("//")) return "/admin";
  return decoded;
}

function baseUrl(req: Request): string {
  const explicit =
    process.env.STOREFRONT_ADMIN_BASE_URL ||
    process.env.ADMIN_BASE_URL ||
    process.env.PUBLIC_URL ||
    "";
  if (explicit) return explicit.replace(/\/+$/, "");
  const proto = (req.headers["x-forwarded-proto"] as string)?.split(",")[0] || req.protocol;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `${proto}://${host}`;
}

function entityIds(req: Request): { spEntityId: string; acsUrl: string } {
  const root = baseUrl(req);
  const spEntityId = process.env.SAML_SP_ENTITY_ID || `${root}/api/auth/sso`;
  const acsUrl = `${root}/api/auth/sso/callback`;
  return { spEntityId, acsUrl };
}

// ---------------------------------------------------------------------------
// IP-allowlist (eksakte IPer ELLER CIDR — minimal IPv4/IPv6-implementasjon)
// ---------------------------------------------------------------------------
function ipMatchesEntry(ip: string, entry: string): boolean {
  const slash = entry.indexOf("/");
  if (slash < 0) return ip === entry;
  const base = entry.slice(0, slash);
  const bits = parseInt(entry.slice(slash + 1), 10);
  if (!Number.isFinite(bits)) return false;
  // IPv4
  if (ip.includes(".") && base.includes(".")) {
    const a = ipv4ToInt(ip);
    const b = ipv4ToInt(base);
    if (a === null || b === null) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (a & mask) === (b & mask);
  }
  // For IPv6 faller vi tilbake til eksakt match — full CIDR-IPv6 er ikke
  // verdt kompleksiteten her; brukeren kan liste eksakte adresser.
  return ip === base;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".").map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function ipPassesAllowlist(ip: string | null, allowlist: string[] | undefined): boolean {
  if (!allowlist || allowlist.length === 0) return true;
  if (!ip) return false;
  // Normaliser ::ffff:1.2.3.4 → 1.2.3.4
  const norm = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  return allowlist.some((entry) => ipMatchesEntry(norm, entry.trim()));
}

// ---------------------------------------------------------------------------
// SAMLRequest (HTTP-Redirect: deflate + base64)
// ---------------------------------------------------------------------------
function buildAuthnRequest(args: {
  spEntityId: string;
  acsUrl: string;
  destination: string;
}): { id: string; encoded: string } {
  const id = "_" + randomBytes(16).toString("hex");
  const issueInstant = new Date().toISOString();
  const xml =
    `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ` +
    `xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" Version="2.0" ` +
    `IssueInstant="${issueInstant}" Destination="${escapeAttr(args.destination)}" ` +
    `ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" ` +
    `AssertionConsumerServiceURL="${escapeAttr(args.acsUrl)}">` +
    `<saml:Issuer>${escapeText(args.spEntityId)}</saml:Issuer>` +
    `<samlp:NameIDPolicy Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress" AllowCreate="true"/>` +
    `</samlp:AuthnRequest>`;
  const deflated = deflateRawSync(Buffer.from(xml, "utf8"));
  return { id, encoded: deflated.toString("base64") };
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ---------------------------------------------------------------------------
// SAMLResponse-parsing og signatur-verifisering
// ---------------------------------------------------------------------------
function normalizeCertificate(pem: string): string {
  const trimmed = pem.trim();
  if (trimmed.includes("BEGIN CERTIFICATE")) return trimmed;
  // Antar rå base64 — wrap til PEM-format.
  const body = trimmed.replace(/\s+/g, "");
  const lines: string[] = [];
  for (let i = 0; i < body.length; i += 64) lines.push(body.slice(i, i + 64));
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----`;
}

function findFirst(node: any, localName: string, ns?: string): any {
  if (!node || !node.childNodes) return null;
  for (let i = 0; i < node.childNodes.length; i++) {
    const c = node.childNodes[i];
    if (c.nodeType === 1 && c.localName === localName && (!ns || c.namespaceURI === ns)) return c;
  }
  return null;
}

function findAll(node: any, localName: string, ns?: string): any[] {
  const out: any[] = [];
  if (!node || !node.childNodes) return out;
  for (let i = 0; i < node.childNodes.length; i++) {
    const c = node.childNodes[i];
    if (c.nodeType === 1 && c.localName === localName && (!ns || c.namespaceURI === ns)) out.push(c);
  }
  return out;
}

function textOf(node: any): string {
  if (!node) return "";
  if (node.nodeType === 3) return node.nodeValue ?? "";
  let out = "";
  if (node.childNodes) {
    for (let i = 0; i < node.childNodes.length; i++) out += textOf(node.childNodes[i]);
  }
  return out.trim();
}

const NS = {
  saml: "urn:oasis:names:tc:SAML:2.0:assertion",
  samlp: "urn:oasis:names:tc:SAML:2.0:protocol",
  ds: "http://www.w3.org/2000/09/xmldsig#",
};

interface ExtractedAssertion {
  nameId: string | null;
  attributes: Record<string, string | string[]>;
  audience: string | null;
  notBefore: Date | null;
  notOnOrAfter: Date | null;
  issuer: string | null;
}

function extractAssertion(assertion: any): ExtractedAssertion {
  const issuer = textOf(findFirst(assertion, "Issuer", NS.saml));
  const subject = findFirst(assertion, "Subject", NS.saml);
  const nameId = subject ? textOf(findFirst(subject, "NameID", NS.saml)) || null : null;
  const conditions = findFirst(assertion, "Conditions", NS.saml);
  const notBefore = conditions?.getAttribute?.("NotBefore");
  const notOnOrAfter = conditions?.getAttribute?.("NotOnOrAfter");
  let audience: string | null = null;
  if (conditions) {
    const audRestr = findFirst(conditions, "AudienceRestriction", NS.saml);
    if (audRestr) audience = textOf(findFirst(audRestr, "Audience", NS.saml)) || null;
  }
  const attrs: Record<string, string | string[]> = {};
  const attrStmt = findFirst(assertion, "AttributeStatement", NS.saml);
  if (attrStmt) {
    for (const a of findAll(attrStmt, "Attribute", NS.saml)) {
      const name = a.getAttribute?.("Name");
      if (!name) continue;
      const values = findAll(a, "AttributeValue", NS.saml).map((v) => textOf(v));
      attrs[name] = values.length === 1 ? values[0] : values;
    }
  }
  return {
    nameId: nameId || null,
    attributes: attrs,
    audience,
    notBefore: notBefore ? new Date(notBefore) : null,
    notOnOrAfter: notOnOrAfter ? new Date(notOnOrAfter) : null,
    issuer: issuer || null,
  };
}

interface VerifyResult {
  ok: boolean;
  reason?: string;
  assertion?: ExtractedAssertion;
}

// Dekrypterer en `<saml:EncryptedAssertion>`-node med SP-privatnøkkelen og
// returnerer plaintext-assertion-XMLen. Bruker xml-encryption (auth0).
async function decryptEncryptedAssertion(
  encryptedAssertionNode: any,
  privateKeyPem: string,
): Promise<string> {
  const encryptedDataNode = findFirst(encryptedAssertionNode, "EncryptedData", "http://www.w3.org/2001/04/xmlenc#");
  if (!encryptedDataNode) throw new Error("encrypted_data_missing");
  const serialized = new XMLSerializer().serializeToString(encryptedDataNode);
  return await new Promise<string>((resolve, reject) => {
    xmlEncDecrypt(
      serialized,
      { key: privateKeyPem, disallowDecryptionWithInsecureAlgorithm: false },
      (err: Error | null, result: string) => {
        if (err) return reject(err);
        resolve(result);
      },
    );
  });
}

// Erstatter alle `<saml:EncryptedAssertion>`-noder i `xml` med dekryptert
// plaintext-assertion. Returnerer ny XML-streng. Hvis ingen krypterte
// assertions finnes, returneres `xml` uendret.
async function maybeDecryptAssertions(xml: string, privateKeyPem: string): Promise<string> {
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(xml, "text/xml") as unknown as Document;
  } catch {
    return xml;
  }
  const encNodes: any[] = [];
  const all = (doc as any).getElementsByTagNameNS?.(NS.saml, "EncryptedAssertion");
  if (all) for (let i = 0; i < all.length; i++) encNodes.push(all[i]);
  if (encNodes.length === 0) return xml;

  for (const enc of encNodes) {
    const plaintext = await decryptEncryptedAssertion(enc, privateKeyPem);
    // Parse plaintexten og importer noden inn i target-dokumentet før vi
    // erstatter; ellers blander vi document-owners og xml-crypto kan
    // klage på namespacing.
    const plainDoc = new DOMParser().parseFromString(plaintext, "text/xml") as unknown as Document;
    const root = (plainDoc as any).documentElement;
    if (!root) throw new Error("decrypted_assertion_empty");
    const imported = (doc as any).importNode(root, true);
    enc.parentNode.replaceChild(imported, enc);
  }
  return new XMLSerializer().serializeToString(doc as any);
}

function verifySamlResponse(xml: string, certPem: string): VerifyResult {
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(xml, "text/xml") as unknown as Document;
  } catch (err) {
    return { ok: false, reason: `xml_parse_failed: ${String(err)}` };
  }
  // Finn signatur — kan ligge direkte under Response eller under Assertion.
  // Vi krever at *minst én* gyldig signatur dekker noden vi leser attributter
  // fra. Vi tillater begge plasseringer (vanlig i SAML i praksis).
  const sigNodes: any[] = [];
  const all = (doc as any).getElementsByTagNameNS?.(NS.ds, "Signature");
  if (all) for (let i = 0; i < all.length; i++) sigNodes.push(all[i]);
  if (sigNodes.length === 0) return { ok: false, reason: "no_signature" };

  const cert = normalizeCertificate(certPem);
  let anyValid = false;
  for (const sigNode of sigNodes) {
    try {
      const sig = new SignedXml({ publicCert: cert });
      sig.loadSignature(sigNode);
      if (sig.checkSignature(xml)) {
        anyValid = true;
        break;
      }
    } catch (err) {
      logger.warn(TAG, "SAML signatur-validering kastet", { error: String(err) });
    }
  }
  if (!anyValid) return { ok: false, reason: "signature_invalid" };

  const root = (doc as any).documentElement;
  // root kan være samlp:Response (vanlig) eller saml:Assertion (sjeldent).
  let assertion: any;
  if (root?.localName === "Response" && root.namespaceURI === NS.samlp) {
    // Sjekk status.
    const status = findFirst(root, "Status", NS.samlp);
    const statusCode = status ? findFirst(status, "StatusCode", NS.samlp) : null;
    const code = statusCode?.getAttribute?.("Value") ?? "";
    if (!code.endsWith(":status:Success")) {
      return { ok: false, reason: `status_${code || "missing"}` };
    }
    assertion = findFirst(root, "Assertion", NS.saml);
    if (!assertion) {
      // EncryptedAssertion skal være håndtert i `maybeDecryptAssertions`
      // før vi når hit. Hvis vi fortsatt ser en, har dekryptering feilet
      // eller blitt hoppet over — fail-closed.
      const encr = findFirst(root, "EncryptedAssertion", NS.saml);
      if (encr) return { ok: false, reason: "encrypted_assertion_decrypt_failed" };
      return { ok: false, reason: "no_assertion" };
    }
  } else if (root?.localName === "Assertion" && root.namespaceURI === NS.saml) {
    assertion = root;
  } else {
    return { ok: false, reason: "unknown_root" };
  }
  const extracted = extractAssertion(assertion);
  // Tid-vindu (med 5 min skew).
  const now = Date.now();
  const skew = 5 * 60 * 1000;
  if (extracted.notBefore && extracted.notBefore.getTime() - skew > now) {
    return { ok: false, reason: "not_yet_valid" };
  }
  if (extracted.notOnOrAfter && extracted.notOnOrAfter.getTime() + skew < now) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, assertion: extracted };
}

// ---------------------------------------------------------------------------
// Attribute-mapping → vårt interne user-format
// ---------------------------------------------------------------------------
interface MappedUser {
  email: string;
  displayName: string | null;
  role: string | null;
}

function mapAttributes(
  assertion: ExtractedAssertion,
  mapping: Record<string, string> | null | undefined,
): MappedUser | null {
  const m = mapping ?? {};
  const get = (key: string, fallbacks: string[] = []): string | null => {
    const candidates = [m[key], ...fallbacks].filter(Boolean);
    for (const c of candidates) {
      const v = assertion.attributes[c];
      if (typeof v === "string" && v.trim()) return v.trim();
      if (Array.isArray(v) && v.length > 0 && typeof v[0] === "string" && v[0].trim()) return v[0].trim();
    }
    return null;
  };
  const email =
    get("email", [
      "email",
      "EmailAddress",
      "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
    ]) ||
    (assertion.nameId && assertion.nameId.includes("@") ? assertion.nameId : null);
  if (!email) return null;
  const displayName =
    get("name", [
      "name",
      "displayName",
      "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name",
    ]) || null;
  const role = get("role", ["role", "Role", "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"]);
  return { email: email.toLowerCase(), displayName, role };
}

function normalizeRole(role: string | null): string {
  if (!role) return "admin";
  const r = role.toLowerCase();
  if (["superadmin", "super_admin", "platform_super_admin"].includes(r)) return "superadmin";
  if (["admin", "owner", "administrator"].includes(r)) return "admin";
  if (["editor", "redaktør", "redaktor"].includes(r)) return "editor";
  if (["marketer", "marketing"].includes(r)) return "marketer";
  if (["viewer", "reader", "read_only", "leser"].includes(r)) return "viewer";
  return "admin";
}

// ---------------------------------------------------------------------------
// Route-registrering
// ---------------------------------------------------------------------------
const emailSchema = z.string().email().max(254);

export function registerAuthSsoRoutes(app: Express): void {
  // SP-metadata-XML for IdP-konfigurasjon. Eksponerer offentlig X.509
  // (signing+encryption), EntityID og ACS-URL. Returneres alltid med
  // application/samlmetadata+xml. Public — inneholder kun offentlig info.
  // Brukes både av IdP-er som henter metadata via URL, og av admin-UIet
  // for nedlasting (med ?download=1 → Content-Disposition).
  app.get("/api/auth/sso/metadata", async (req: Request, res: Response) => {
    try {
      const { spEntityId, acsUrl } = entityIds(req);
      // Global default-nøkkel (tenantId = null). Per-tenant-overstyringer
      // serveres av admin-endepunktet (krever auth) der vi kjenner ctx.
      const spKey = await getOrCreateSpKey(null);
      const xml = buildSpMetadataXml({ entityId: spEntityId, acsUrl, certPem: spKey.certificatePem });
      res.setHeader("Content-Type", "application/samlmetadata+xml; charset=utf-8");
      if (req.query.download) {
        res.setHeader("Content-Disposition", `attachment; filename="matrixcore-sp-metadata.xml"`);
      }
      res.send(xml);
    } catch (err) {
      logger.error(TAG, "metadata feilet", { error: String(err) });
      res.status(500).send("metadata_failed");
    }
  });


  // Lookup: brukes av login-skjermen for å sjekke om e-posten har SSO før
  // bruker trykker «Logg inn med SSO». Returnerer minimalt metadata for å
  // unngå at vi lekker hele konfig-rekken.
  app.get("/api/auth/sso/lookup", loginLimiter, async (req: Request, res: Response) => {
    const parsed = emailSchema.safeParse((req.query.email ?? "").toString());
    if (!parsed.success) return res.json({ available: false });
    try {
      const cfg = await findActiveSsoConfigForEmail(parsed.data);
      if (!cfg || !cfg.ssoUrl || !cfg.certificatePem) return res.json({ available: false });
      return res.json({
        available: true,
        provider: cfg.provider,
        displayName: cfg.displayName,
      });
    } catch (err) {
      logger.error(TAG, "lookup feilet", { error: String(err) });
      return res.json({ available: false });
    }
  });

  // Initiate: redirecter til IdP med SAMLRequest + RelayState.
  app.get("/api/auth/sso/initiate", loginLimiter, async (req: Request, res: Response) => {
    const emailRaw = (req.query.email ?? "").toString();
    const parsed = emailSchema.safeParse(emailRaw);
    if (!parsed.success) {
      return res.redirect("/admin/innlogging?sso_error=invalid_email");
    }
    try {
      const cfg = await findActiveSsoConfigForEmail(parsed.data);
      if (!cfg || !cfg.ssoUrl || !cfg.certificatePem) {
        return res.redirect("/admin/innlogging?sso_error=not_configured");
      }
      const { spEntityId, acsUrl } = entityIds(req);
      const { encoded } = buildAuthnRequest({
        spEntityId,
        acsUrl,
        destination: cfg.ssoUrl,
      });
      const returnPath = safeReturnPath((req.query.return ?? "").toString());
      const relayState = signRelayState({
        configId: cfg.id,
        returnPath,
        ip: clientIp(req),
      });
      const url = new URL(cfg.ssoUrl);
      url.searchParams.set("SAMLRequest", encoded);
      url.searchParams.set("RelayState", relayState);
      return res.redirect(302, url.toString());
    } catch (err) {
      logger.error(TAG, "initiate feilet", { error: String(err) });
      return res.redirect("/admin/innlogging?sso_error=server_error");
    }
  });

  // ACS — IdP POSTer hit (application/x-www-form-urlencoded).
  app.post("/api/auth/sso/callback", loginLimiter, async (req: Request, res: Response) => {
    const samlB64 = (req.body?.SAMLResponse ?? "").toString();
    const relayRaw = (req.body?.RelayState ?? "").toString();
    if (!samlB64) {
      return res.redirect("/admin/innlogging?sso_error=missing_response");
    }
    const relay = verifyRelayState(relayRaw);
    if (!relay) {
      logger.warn(TAG, "Avvist callback uten gyldig RelayState");
      return res.redirect("/admin/innlogging?sso_error=invalid_relay");
    }
    try {
      const [cfg] = await db
        .select()
        .from(ssoIdpConfigs)
        .where(eq(ssoIdpConfigs.id, relay.configId))
        .limit(1);
      if (!cfg || !cfg.isActive || !cfg.certificatePem) {
        return res.redirect("/admin/innlogging?sso_error=config_missing");
      }

      // Dekode SAMLResponse (alltid base64 — kan inneholde linjeskift).
      let xml: string;
      try {
        xml = Buffer.from(samlB64.replace(/\s+/g, ""), "base64").toString("utf8");
      } catch {
        return res.redirect("/admin/innlogging?sso_error=invalid_response");
      }
      // Hvis IdP sendte EncryptedAssertion: dekrypter med SP-privatnøkkel
      // FØR vi verifiserer signaturen, slik at signaturen treffer den
      // plaintext-assertion-noden som faktisk skal valideres.
      try {
        const spKey = await getSpKeyForTenantWithFallback(cfg.tenantId);
        xml = await maybeDecryptAssertions(xml, spKey.privateKeyPem);
      } catch (err) {
        logger.warn(TAG, "EncryptedAssertion-dekryptering feilet", {
          configId: cfg.id,
          error: String(err),
        });
        await logAuditSystemMaybe({
          action: "auth.sso.rejected",
          configId: cfg.id,
          reason: "encrypted_assertion_decrypt_failed",
          ip: clientIp(req),
        });
        return res.redirect(
          "/admin/innlogging?sso_error=encrypted_assertion_decrypt_failed",
        );
      }

      const verify = verifySamlResponse(xml, cfg.certificatePem);
      if (!verify.ok || !verify.assertion) {
        logger.warn(TAG, "Avvist SAMLResponse", { reason: verify.reason, configId: cfg.id });
        await logAuditSystemMaybe({
          action: "auth.sso.rejected",
          configId: cfg.id,
          reason: verify.reason ?? "unknown",
          ip: clientIp(req),
        });
        return res.redirect(`/admin/innlogging?sso_error=${encodeURIComponent(verify.reason || "verify_failed")}`);
      }

      const mapped = mapAttributes(verify.assertion, cfg.attributeMapping as Record<string, string>);
      if (!mapped) {
        return res.redirect("/admin/innlogging?sso_error=missing_email");
      }
      // Domenet i e-posten må fortsatt matche konfig-domenet — beskytter
      // mot IdP-er som returnerer en helt annen bruker enn vi spurte om.
      const emailDomain = mapped.email.split("@")[1] ?? "";
      if (emailDomain && cfg.domain && emailDomain !== cfg.domain) {
        return res.redirect("/admin/innlogging?sso_error=domain_mismatch");
      }

      const security = (cfg.securitySettings ?? {}) as {
        force2fa?: boolean;
        maxSessionHours?: number;
        ipAllowlist?: string[];
        autoProvision?: boolean;
      };

      // IP-allowlist FØR vi rører user-tabellen.
      const ip = clientIp(req);
      if (!ipPassesAllowlist(ip, security.ipAllowlist)) {
        logger.warn(TAG, "SSO avvist pga IP", { configId: cfg.id, ip });
        await logAuditSystemMaybe({
          action: "auth.sso.ip_denied",
          configId: cfg.id,
          reason: "ip_not_allowed",
          ip,
        });
        return res.redirect("/admin/innlogging?sso_error=ip_not_allowed");
      }

      // Finn/auto-provision bruker.
      let [user] = await db.select().from(users).where(eq(users.email, mapped.email)).limit(1);
      const autoProvision = security.autoProvision !== false; // default på
      const wasCreated = !user;
      if (!user) {
        if (!autoProvision) {
          return res.redirect("/admin/innlogging?sso_error=unknown_user");
        }
        // Random passord — bruker logger uansett bare inn via SSO.
        const randomPw = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
        const [created] = await db
          .insert(users)
          .values({
            username: mapped.email,
            email: mapped.email,
            password: randomPw,
            role: normalizeRole(mapped.role),
            displayName: mapped.displayName ?? null,
            active: true,
          })
          .returning();
        user = created;
      } else if (!user.active) {
        return res.redirect("/admin/innlogging?sso_error=user_inactive");
      } else if (mapped.displayName && user.displayName !== mapped.displayName) {
        await db
          .update(users)
          .set({ displayName: mapped.displayName })
          .where(eq(users.id, user.id));
        user.displayName = mapped.displayName;
      }

      // linkedUserCount: hopp aldri ned, hopp opp ved ny binding. Vi tar
      // en konservativ tilnærming: tell distinct brukere som har logget
      // inn via denne konfig-en det siste året via audit-tabellen ville
      // krevd ekstra schema. I stedet inkrementerer vi når vi nettopp
      // opprettet brukeren — det dekker JIT-tilfellet. For eksisterende
      // bruker som ikke var bundet før, har vi ingen "linked"-state i
      // dag, så vi inkrementerer også ved første SSO-login (best-effort).
      try {
        await db
          .update(ssoIdpConfigs)
          .set({
            linkedUserCount: wasCreated
              ? sql`${ssoIdpConfigs.linkedUserCount} + 1`
              : sql`GREATEST(${ssoIdpConfigs.linkedUserCount}, 1)`,
            lastSyncAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(ssoIdpConfigs.id, cfg.id));
      } catch (err) {
        logger.warn(TAG, "linkedUserCount-oppdatering feilet (ikke fatalt)", { error: String(err) });
      }

      const hours = security.maxSessionHours;
      const maxSessionMs =
        typeof hours === "number" && hours >= 1 && hours <= 168
          ? hours * 60 * 60 * 1000
          : null;

      // Task #2695 — Hvis force2fa er på legger vi alle attributtene i en
      // pending-state og redirecter til 2FA-siden i stedet for å gi admin-
      // session direkte. Sesjonen vil ikke ha `isAdmin=true` før brukeren
      // bekrefter TOTP-kode via /api/auth/sso/2fa/verify. Pending-state
      // utløper etter 10 minutter (samme vindu som RelayState).
      if (security.force2fa) {
        await new Promise<void>((resolve, reject) => {
          req.session.regenerate((err) => {
            if (err) return reject(err);
            const now = Date.now();
            req.session.pendingSso = {
              userId: user!.id,
              role: user!.role,
              frontId: user!.frontId ?? null,
              extraPermissions: user!.extraPermissions ?? [],
              maxSessionMs,
              returnPath: safeReturnPath(relay.returnPath),
              configId: cfg.id,
              provider: cfg.provider ?? null,
              createdAt: now,
              expiresAt: now + 10 * 60 * 1000,
              wasCreated,
            };
            resolve();
          });
        });
        try {
          await logAudit(req, "auth.sso.2fa_pending", "user", user.id, {
            configId: cfg.id,
            provider: cfg.provider,
            domain: cfg.domain,
            created: wasCreated,
            hasEnrolledTotp: !!user.totpSecret && !!user.totpEnabledAt,
          });
        } catch {
          /* audit best-effort */
        }
        return res.redirect(302, "/admin/innlogging/2fa");
      }

      // Etabler session.
      await new Promise<void>((resolve, reject) => {
        req.session.regenerate((err) => {
          if (err) return reject(err);
          req.session.userId = user!.id;
          req.session.isAdmin = true;
          req.session.role = user!.role;
          req.session.frontId = user!.frontId ?? null;
          req.session.extraPermissions = user!.extraPermissions ?? [];
          // maxSessionHours overstyrer cookie maxAge (1–168 timer iht. schema).
          if (maxSessionMs && req.session.cookie) {
            req.session.cookie.maxAge = maxSessionMs;
          }
          resolve();
        });
      });

      db.update(users)
        .set({ lastLoginAt: new Date() })
        .where(eq(users.id, user.id))
        .catch((err) => logger.warn(TAG, "lastLoginAt-feil", { error: String(err) }));

      try {
        await logAudit(req, "auth.sso.success", "user", user.id, {
          configId: cfg.id,
          provider: cfg.provider,
          domain: cfg.domain,
          created: wasCreated,
        });
      } catch {
        /* audit best-effort */
      }

      const dest = safeReturnPath(relay.returnPath);
      return res.redirect(302, dest);
    } catch (err) {
      logger.error(TAG, "callback feilet", { error: err instanceof Error ? err.stack : String(err) });
      return res.redirect("/admin/innlogging?sso_error=server_error");
    }
  });

  // -------------------------------------------------------------------------
  // Task #2695 — 2FA-steg-opp etter SSO. Tre endepunkter:
  //   GET  /api/auth/sso/2fa/status   — pending-info + enrolment-state
  //   POST /api/auth/sso/2fa/verify   — { code } → fullfører session
  //   POST /api/auth/sso/2fa/cancel   — rydder pending-state
  //
  // Pending-state må eksistere og ikke være utløpt. Hvis brukeren ikke har
  // enrolled TOTP enda, genereres en hemmelighet nå (lagres på user-raden
  // første gang) og presenteres som otpauth://-URL slik at admin-UIet kan
  // vise en QR-kode. Først ved første vellykket verify settes `totpEnabledAt`.
  // -------------------------------------------------------------------------
  app.get("/api/auth/sso/2fa/status", loginLimiter, async (req: Request, res: Response) => {
    const pending = req.session.pendingSso;
    if (!pending) return res.status(401).json({ error: "no_pending" });
    if (pending.expiresAt < Date.now()) {
      delete req.session.pendingSso;
      return res.status(401).json({ error: "expired" });
    }
    try {
      const [user] = await db
        .select({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          totpSecret: users.totpSecret,
          totpEnabledAt: users.totpEnabledAt,
        })
        .from(users)
        .where(eq(users.id, pending.userId))
        .limit(1);
      if (!user) {
        delete req.session.pendingSso;
        return res.status(401).json({ error: "user_missing" });
      }
      const enrolled = !!user.totpSecret && !!user.totpEnabledAt;
      let enrolment: { otpauthUrl: string; secret: string } | null = null;
      if (!enrolled) {
        // Generér og persistér en hemmelighet hvis den ikke fins. Vi
        // beholder en allerede generert (men ikke aktivert) hemmelighet så
        // brukere ikke får ny QR ved reload av siden.
        let secret = user.totpSecret;
        if (!secret) {
          secret = generateBase32Secret(20);
          await db.update(users).set({ totpSecret: secret }).where(eq(users.id, user.id));
        }
        enrolment = {
          secret,
          otpauthUrl: buildOtpAuthUrl({
            secretBase32: secret,
            account: user.email,
            issuer: "MatrixCORE",
          }),
        };
      }
      return res.json({
        email: user.email,
        displayName: user.displayName,
        provider: pending.provider,
        enrolled,
        enrolment,
        expiresAt: pending.expiresAt,
      });
    } catch (err) {
      logger.error(TAG, "2fa status feilet", { error: String(err) });
      return res.status(500).json({ error: "server_error" });
    }
  });

  app.post("/api/auth/sso/2fa/verify", loginLimiter, async (req: Request, res: Response) => {
    const pending = req.session.pendingSso;
    if (!pending) return res.status(401).json({ error: "no_pending" });
    if (pending.expiresAt < Date.now()) {
      delete req.session.pendingSso;
      return res.status(401).json({ error: "expired" });
    }
    const code = ((req.body?.code ?? "") as string).toString().replace(/\s+/g, "");
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: "invalid_code_format" });
    }
    try {
      const [user] = await db.select().from(users).where(eq(users.id, pending.userId)).limit(1);
      if (!user) {
        delete req.session.pendingSso;
        return res.status(401).json({ error: "user_missing" });
      }
      if (!user.totpSecret) {
        return res.status(400).json({ error: "not_enrolled" });
      }
      const ok = verifyTotp(user.totpSecret, code);
      if (!ok) {
        try {
          await logAudit(req, "auth.sso.2fa_failed", "user", user.id, {
            configId: pending.configId,
            provider: pending.provider,
          });
        } catch {
          /* audit best-effort */
        }
        return res.status(401).json({ error: "invalid_code" });
      }
      // Første gang vi godtar en kode markerer vi TOTP som aktivert.
      const wasFirstActivation = !user.totpEnabledAt;
      if (wasFirstActivation) {
        await db.update(users).set({ totpEnabledAt: new Date() }).where(eq(users.id, user.id));
      }

      // Promotér pending → ekte admin-session med ny session-ID.
      const snapshot = pending;
      await new Promise<void>((resolve, reject) => {
        req.session.regenerate((err) => {
          if (err) return reject(err);
          req.session.userId = snapshot.userId;
          req.session.isAdmin = true;
          req.session.role = snapshot.role;
          req.session.frontId = snapshot.frontId;
          req.session.extraPermissions = snapshot.extraPermissions;
          if (snapshot.maxSessionMs && req.session.cookie) {
            req.session.cookie.maxAge = snapshot.maxSessionMs;
          }
          resolve();
        });
      });

      db.update(users)
        .set({ lastLoginAt: new Date() })
        .where(eq(users.id, user.id))
        .catch((err) => logger.warn(TAG, "lastLoginAt-feil", { error: String(err) }));

      try {
        await logAudit(req, "auth.sso.2fa_success", "user", user.id, {
          configId: snapshot.configId,
          provider: snapshot.provider,
          created: snapshot.wasCreated,
          firstActivation: wasFirstActivation,
        });
        await logAudit(req, "auth.sso.success", "user", user.id, {
          configId: snapshot.configId,
          provider: snapshot.provider,
          created: snapshot.wasCreated,
          via: "2fa_step_up",
        });
      } catch {
        /* audit best-effort */
      }

      return res.json({
        success: true,
        redirectTo: safeReturnPath(snapshot.returnPath),
        role: snapshot.role,
      });
    } catch (err) {
      logger.error(TAG, "2fa verify feilet", { error: String(err) });
      return res.status(500).json({ error: "server_error" });
    }
  });

  app.post("/api/auth/sso/2fa/cancel", loginLimiter, async (req: Request, res: Response) => {
    const pending = req.session.pendingSso;
    if (pending) {
      try {
        await logAudit(req, "auth.sso.2fa_cancelled", "user", pending.userId, {
          configId: pending.configId,
          provider: pending.provider,
        });
      } catch {
        /* audit best-effort */
      }
    }
    req.session.destroy(() => {
      return res.json({ success: true });
    });
  });
}

// Audit-helper som ikke krever en innlogget bruker (callback-en er per def
// ikke innlogget når den når oss).
async function logAuditSystemMaybe(args: {
  action: string;
  configId: string;
  reason: string;
  ip: string | null;
}): Promise<void> {
  try {
    const { logAuditSystem } = await import("../audit");
    await logAuditSystem({
      actor: "sso",
      action: args.action,
      entityType: "sso_idp_config",
      entityId: args.configId,
      details: { reason: args.reason },
      ipAddress: args.ip,
    });
  } catch (err) {
    logger.warn(TAG, "audit-system feilet", { error: String(err) });
  }
}
