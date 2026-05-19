// Task #2756 — App Store metadata sync.
//
// Pushes lokalisert metadata (navn, beskrivelse, keywords, what's new,
// support-URL osv.) fra `app_store_metadata` til:
//   - Apple App Store Connect API (https://api.appstoreconnect.apple.com)
//   - Google Play Android Publisher API (https://androidpublisher.googleapis.com)
//
// Auth-modeller (gjenbruker mønstre fra push-tjenesten):
//   - Apple ASC: ES256-JWT signert med .p8-key (ASC_AUTH_KEY +
//     ASC_KEY_ID + ASC_ISSUER_ID). Token caches i 15 min (Apple maks 20).
//   - Google Play: OAuth2 via service-account-JSON
//     (GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) → google-auth-library token-cache.
//
// Per-front overrides leses fra `fronts.settings.mobileApp.storeCredentials`
// (planlagt MVP-2 — for nå brukes env-vars som system-default).
//
// Adapteren returnerer `{ ok: false, reason: "no_credentials" }` når
// nøkler mangler så caller kan oppdatere `app_store_metadata.sync_status`
// uten å krasje. Faktiske API-kall pakkes inn i try/catch og lagrer
// feilmelding i `sync_error` for diagnose i admin-UI.

import { createSign, createPrivateKey } from "node:crypto";
import { logger } from "../../logger";

export interface MetadataPushPayload {
  appBundleId: string;            // Apple bundle / Google package name
  platform: "apple" | "google";
  locale: string;                 // BCP-47, mappes pr provider
  appVersion: string;             // Versjon-streng metadata gjelder
  name: string;
  subtitle?: string | null;
  shortDescription?: string | null;
  description?: string | null;
  keywords?: string | null;
  whatsNew?: string | null;
  privacyUrl?: string | null;
  supportUrl?: string | null;
  marketingUrl?: string | null;
}

export interface MetadataPushResult {
  ok: boolean;
  reason?: string;
  externalId?: string;            // ID returnert av store (for sporing)
}

// =============================================================
// Apple App Store Connect — ES256-JWT-auth.
// =============================================================
interface AscCredentials {
  authKey: string;   // PEM .p8
  keyId: string;
  issuerId: string;
}

interface AscJwtCacheEntry { jwt: string; expiresAt: number; }
const ascJwtCache = new Map<string, AscJwtCacheEntry>();
const ASC_JWT_TTL_MS = 15 * 60 * 1000;

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function normalizePemKey(raw: string | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.replace(/\\n/g, "\n").trim();
  if (!normalized.includes("BEGIN") || !normalized.includes("PRIVATE KEY")) return null;
  return normalized;
}

function envAsc(): AscCredentials | null {
  const authKey = normalizePemKey(process.env.ASC_AUTH_KEY);
  const keyId = process.env.ASC_KEY_ID;
  const issuerId = process.env.ASC_ISSUER_ID;
  if (!authKey || !keyId || !issuerId) return null;
  return { authKey, keyId, issuerId };
}

function buildAscJwt(creds: AscCredentials): string | null {
  const cacheKey = `${creds.issuerId}:${creds.keyId}`;
  const cached = ascJwtCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.jwt;
  try {
    const header = base64url(Buffer.from(JSON.stringify({
      alg: "ES256", kid: creds.keyId, typ: "JWT",
    })));
    const issuedAt = Math.floor(Date.now() / 1000);
    const payload = base64url(Buffer.from(JSON.stringify({
      iss: creds.issuerId,
      iat: issuedAt,
      exp: issuedAt + 20 * 60,           // Apple maks 20 min
      aud: "appstoreconnect-v1",
    })));
    const signingInput = `${header}.${payload}`;
    const keyObj = createPrivateKey({ key: creds.authKey, format: "pem" });
    const signer = createSign("SHA256");
    signer.update(signingInput);
    signer.end();
    const sig = signer.sign({ key: keyObj, dsaEncoding: "ieee-p1363" });
    const jwt = `${signingInput}.${base64url(sig)}`;
    ascJwtCache.set(cacheKey, { jwt, expiresAt: Date.now() + ASC_JWT_TTL_MS });
    return jwt;
  } catch (err) {
    logger.error("app-store-sync", "ASC JWT signing failed", { error: String(err).slice(0, 200) });
    return null;
  }
}

// App Store Connect bruker iso-639-1 + region: 'nb', 'en-US', 'sv'.
// Vi forventer at admin allerede skriver Apple-locale, men normaliserer
// noen vanlige varianter.
function appleLocale(locale: string): string {
  const lower = locale.toLowerCase();
  if (lower === "no" || lower === "nb-no") return "nb";
  if (lower === "en") return "en-US";
  if (lower === "sv-se") return "sv";
  return locale;
}

async function ascRequest(
  jwt: string, method: string, path: string, body?: unknown,
): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> {
  try {
    const res = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
      method,
      headers: {
        authorization: `Bearer ${jwt}`,
        "content-type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const parsed = text ? safeJson(text) : null;
    if (!res.ok) {
      return { ok: false, status: res.status, error: text.slice(0, 200) };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    return { ok: false, status: 0, error: String(err).slice(0, 200) };
  }
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return text; }
}

async function pushToAppStoreConnect(
  payload: MetadataPushPayload, creds: AscCredentials | null,
): Promise<MetadataPushResult> {
  if (!creds) return { ok: false, reason: "no_credentials" };
  const jwt = buildAscJwt(creds);
  if (!jwt) return { ok: false, reason: "asc_auth_failed" };

  // 1. Slå opp app-id via bundle-id (ASC krever intern ID, ikke bundle).
  const appLookup = await ascRequest(
    jwt, "GET",
    `/v1/apps?filter[bundleId]=${encodeURIComponent(payload.appBundleId)}&limit=1`,
  );
  if (!appLookup.ok) {
    return { ok: false, reason: `asc_app_lookup_${appLookup.status}:${appLookup.error}` };
  }
  const appRow = ((appLookup.data as { data?: Array<{ id: string }> })?.data ?? [])[0];
  if (!appRow) return { ok: false, reason: "asc_app_not_found" };

  // 2. Finn redigerbar appStoreVersion (PREPARE_FOR_SUBMISSION) for
  //    versjons-strengen. Hvis ingen finnes, skipper vi (release-tooling
  //    oppretter versjonen — vi syncer bare metadata til en eksisterende).
  const verLookup = await ascRequest(
    jwt, "GET",
    `/v1/apps/${appRow.id}/appStoreVersions?filter[versionString]=${encodeURIComponent(payload.appVersion)}&limit=1`,
  );
  if (!verLookup.ok) {
    return { ok: false, reason: `asc_version_lookup_${verLookup.status}:${verLookup.error}` };
  }
  const versionRow = ((verLookup.data as { data?: Array<{ id: string }> })?.data ?? [])[0];
  if (!versionRow) return { ok: false, reason: "asc_version_not_found" };

  const locale = appleLocale(payload.locale);

  // 3. Lokalisering finnes typisk allerede — vi PATCH'er hvis ja, POST'er
  //    hvis nei.
  const locLookup = await ascRequest(
    jwt, "GET",
    `/v1/appStoreVersions/${versionRow.id}/appStoreVersionLocalizations?filter[locale]=${encodeURIComponent(locale)}&limit=1`,
  );
  const locRow = ((locLookup.data as { data?: Array<{ id: string }> })?.data ?? [])[0];

  const attrs: Record<string, string | null> = {
    description: payload.description ?? null,
    keywords: payload.keywords ?? null,
    marketingUrl: payload.marketingUrl ?? null,
    promotionalText: payload.shortDescription ?? null,
    supportUrl: payload.supportUrl ?? null,
    whatsNew: payload.whatsNew ?? null,
  };

  if (locRow) {
    const update = await ascRequest(jwt, "PATCH", `/v1/appStoreVersionLocalizations/${locRow.id}`, {
      data: {
        type: "appStoreVersionLocalizations",
        id: locRow.id,
        attributes: attrs,
      },
    });
    if (!update.ok) return { ok: false, reason: `asc_patch_${update.status}:${update.error}` };
    return { ok: true, externalId: locRow.id };
  }

  const create = await ascRequest(jwt, "POST", "/v1/appStoreVersionLocalizations", {
    data: {
      type: "appStoreVersionLocalizations",
      attributes: { ...attrs, locale },
      relationships: {
        appStoreVersion: { data: { type: "appStoreVersions", id: versionRow.id } },
      },
    },
  });
  if (!create.ok) return { ok: false, reason: `asc_post_${create.status}:${create.error}` };
  const createdId = (create.data as { data?: { id?: string } })?.data?.id;
  return { ok: true, externalId: createdId };
}

// =============================================================
// Google Play Android Publisher — service-account-OAuth.
// =============================================================
interface PlayCredentials { clientEmail: string; privateKey: string; }

interface PlayTokenCacheEntry { token: string; expiresAt: number; }
const playTokenCache = new Map<string, PlayTokenCacheEntry>();
const PLAY_TOKEN_SAFETY_MS = 5 * 60 * 1000;

function envPlay(): PlayCredentials | null {
  const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { client_email?: string; private_key?: string };
    if (!parsed.client_email || !parsed.private_key) return null;
    return {
      clientEmail: parsed.client_email,
      privateKey: parsed.private_key.replace(/\\n/g, "\n"),
    };
  } catch {
    return null;
  }
}

async function getPlayAccessToken(creds: PlayCredentials): Promise<string | null> {
  const cached = playTokenCache.get(creds.clientEmail);
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  try {
    const { JWT } = await import("google-auth-library");
    const jwt = new JWT({
      email: creds.clientEmail,
      key: creds.privateKey,
      scopes: ["https://www.googleapis.com/auth/androidpublisher"],
    });
    const { access_token, expiry_date } = await jwt.authorize();
    if (!access_token) return null;
    const expiresAt = (expiry_date ?? Date.now() + 60 * 60 * 1000) - PLAY_TOKEN_SAFETY_MS;
    playTokenCache.set(creds.clientEmail, { token: access_token, expiresAt });
    return access_token;
  } catch (err) {
    logger.error("app-store-sync", "Play token authorize failed", {
      error: String(err).slice(0, 200),
    });
    return null;
  }
}

// Google Play bruker BCP-47 med region (en-US, nb-NO, sv-SE).
function playLocale(locale: string): string {
  const lower = locale.toLowerCase();
  if (lower === "nb" || lower === "no") return "nb-NO";
  if (lower === "en") return "en-US";
  if (lower === "sv") return "sv-SE";
  return locale;
}

async function playRequest(
  token: string, method: string, path: string, body?: unknown,
): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> {
  try {
    const res = await fetch(`https://androidpublisher.googleapis.com${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const parsed = text ? safeJson(text) : null;
    if (!res.ok) return { ok: false, status: res.status, error: text.slice(0, 200) };
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    return { ok: false, status: 0, error: String(err).slice(0, 200) };
  }
}

async function pushToGooglePlay(
  payload: MetadataPushPayload, creds: PlayCredentials | null,
): Promise<MetadataPushResult> {
  if (!creds) return { ok: false, reason: "no_credentials" };
  const token = await getPlayAccessToken(creds);
  if (!token) return { ok: false, reason: "play_auth_failed" };

  const pkg = encodeURIComponent(payload.appBundleId);
  const locale = playLocale(payload.locale);

  // 1. Opprett en edit (alle Play-endringer går via en edit-transaksjon).
  const editCreate = await playRequest(token, "POST", `/androidpublisher/v3/applications/${pkg}/edits`);
  if (!editCreate.ok) {
    return { ok: false, reason: `play_edit_create_${editCreate.status}:${editCreate.error}` };
  }
  const editId = (editCreate.data as { id?: string })?.id;
  if (!editId) return { ok: false, reason: "play_edit_no_id" };

  // 2. PUT lokalisert listing.
  const listing = await playRequest(
    token, "PUT",
    `/androidpublisher/v3/applications/${pkg}/edits/${editId}/listings/${encodeURIComponent(locale)}`,
    {
      language: locale,
      title: payload.name,
      shortDescription: payload.shortDescription ?? "",
      fullDescription: payload.description ?? "",
      video: "",
    },
  );
  if (!listing.ok) {
    return { ok: false, reason: `play_listing_${listing.status}:${listing.error}` };
  }

  // 3. Release-notes for siste versjon (best-effort — krever versjonen
  //    finnes som "track release").
  if (payload.whatsNew) {
    await playRequest(
      token, "PATCH",
      `/androidpublisher/v3/applications/${pkg}/edits/${editId}/tracks/production`,
      {
        releases: [{
          name: payload.appVersion,
          releaseNotes: [{ language: locale, text: payload.whatsNew }],
        }],
      },
    ).catch(() => null);
  }

  // 4. Commit edit'en.
  const commit = await playRequest(
    token, "POST",
    `/androidpublisher/v3/applications/${pkg}/edits/${editId}:commit`,
  );
  if (!commit.ok) {
    return { ok: false, reason: `play_commit_${commit.status}:${commit.error}` };
  }

  return { ok: true, externalId: editId };
}

// =============================================================
// Public adapter — velger plattform basert på payload.platform.
// =============================================================
export async function pushAppStoreMetadata(
  payload: MetadataPushPayload,
): Promise<MetadataPushResult> {
  if (payload.platform === "apple") {
    return pushToAppStoreConnect(payload, envAsc());
  }
  return pushToGooglePlay(payload, envPlay());
}

/** Test-helper / admin-rotering. */
export function invalidateAppStoreCaches(): void {
  ascJwtCache.clear();
  playTokenCache.clear();
}
