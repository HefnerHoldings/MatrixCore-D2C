// Task #2469 — Google Merchant Center / Content API for Shopping autentisering.
//
// Henter et OAuth2 access-token mot scopet
// `https://www.googleapis.com/auth/content` slik at adapteren kan kalle
// `productstatuses.list` for å hente reelle avvisninger fra Merchant Center.
//
// To credential-modus støttes — begge ligger i `connector_secrets` for
// kanalen (connectorId = `channel:<channelId>`):
//
//   1. Service account (anbefalt for Merchant Center)
//      - Secret-key: `google_service_account_json` (hele JSON-filen)
//      - Adapteren signerer en JWT (RS256) og bytter den mot et
//        access-token på `oauth2.googleapis.com/token`.
//
//   2. OAuth user refresh-token (fallback)
//      - Secret-keys: `google_oauth_client_id`, `google_oauth_client_secret`,
//        `google_oauth_refresh_token`
//      - Bytter refresh-token mot access-token.
//
// Access-tokenet caches pr. (channelId, modus) i prosess-minne via
// `getCachedToken` fra marketplace-base, slik at vi ikke refresher for hver
// API-kall i samme sync-runde.

import { createSign } from "crypto";
import type { Channel } from "@shared/schema";
import { ChannelAdapterError } from "./types";
import { getCachedToken, loadSecrets, marketplaceFetch } from "./marketplace-base";

const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const CONTENT_SCOPE = "https://www.googleapis.com/auth/content";

interface ServiceAccountJson {
  client_email?: string;
  private_key?: string;
  token_uri?: string;
}

function base64url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input) : input;
  return buf.toString("base64").replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function parseServiceAccount(raw: string): ServiceAccountJson {
  try {
    const parsed = JSON.parse(raw) as ServiceAccountJson;
    if (!parsed.client_email || !parsed.private_key) {
      throw new Error("mangler client_email/private_key");
    }
    return parsed;
  } catch (err) {
    throw new ChannelAdapterError(
      "missing_credentials",
      `Ugyldig Google service-account JSON: ${String(err instanceof Error ? err.message : err)}`,
      "google_shopping",
    );
  }
}

async function tokenViaServiceAccount(channelType: string, raw: string): Promise<{ token: string; expiresInSeconds: number }> {
  const sa = parseServiceAccount(raw);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: sa.client_email,
    scope: CONTENT_SCOPE,
    aud: sa.token_uri || OAUTH_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claim))}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  let signature: Buffer;
  try {
    signature = signer.sign(sa.private_key!.replace(/\\n/g, "\n"));
  } catch (err) {
    throw new ChannelAdapterError(
      "missing_credentials",
      `Klarte ikke signere JWT for Google service-account: ${String(err instanceof Error ? err.message : err)}`,
      channelType,
    );
  }
  const assertion = `${signingInput}.${base64url(signature)}`;
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });
  const res = await marketplaceFetch<{ access_token: string; expires_in: number }>(
    sa.token_uri || OAUTH_TOKEN_URL,
    {
      method: "POST",
      body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      channelType,
      operation: "Google service-account token",
    },
  );
  return { token: res.data.access_token, expiresInSeconds: res.data.expires_in ?? 3600 };
}

async function tokenViaRefresh(channelType: string, clientId: string, clientSecret: string, refreshToken: string): Promise<{ token: string; expiresInSeconds: number }> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  });
  const res = await marketplaceFetch<{ access_token: string; expires_in: number }>(
    OAUTH_TOKEN_URL,
    {
      method: "POST",
      body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      channelType,
      operation: "Google OAuth refresh-token",
    },
  );
  return { token: res.data.access_token, expiresInSeconds: res.data.expires_in ?? 3600 };
}

/** Hent et Content-API access-token for kanalen. Foretrekker service-account
 *  hvis den finnes, faller tilbake til OAuth-refresh-token. */
export async function getMerchantAccessToken(channel: Channel): Promise<string> {
  return getCachedToken(`google-merchant:${channel.id}`, async () => {
    const secrets = await loadSecrets(channel, [
      "google_service_account_json",
      "google_oauth_client_id",
      "google_oauth_client_secret",
      "google_oauth_refresh_token",
    ]);
    if (secrets.google_service_account_json) {
      return tokenViaServiceAccount(channel.type, secrets.google_service_account_json);
    }
    if (secrets.google_oauth_client_id && secrets.google_oauth_client_secret && secrets.google_oauth_refresh_token) {
      return tokenViaRefresh(
        channel.type,
        secrets.google_oauth_client_id,
        secrets.google_oauth_client_secret,
        secrets.google_oauth_refresh_token,
      );
    }
    throw new ChannelAdapterError(
      "missing_credentials",
      `Mangler Google Merchant credentials. Lagre enten "google_service_account_json" eller "google_oauth_client_id"/"google_oauth_client_secret"/"google_oauth_refresh_token" under Kobling/Secrets på kanalen.`,
      channel.type,
    );
  });
}

/** Sjekk om kanalen i det hele tatt har Content-API credentials konfigurert.
 *  Brukes av scheduler-jobben for å hoppe over feed-only-kanaler uten å
 *  trigge en "missing_credentials"-feil i hver runde. */
export async function hasMerchantApiCredentials(channel: Channel): Promise<boolean> {
  const secrets = await loadSecrets(channel, [
    "google_service_account_json",
    "google_oauth_client_id",
    "google_oauth_client_secret",
    "google_oauth_refresh_token",
  ]);
  if (secrets.google_service_account_json) return true;
  return Boolean(
    secrets.google_oauth_client_id &&
    secrets.google_oauth_client_secret &&
    secrets.google_oauth_refresh_token,
  );
}
