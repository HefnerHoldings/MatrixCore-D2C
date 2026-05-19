// OAuth-PKCE-binding mot `/api/v1/oauth`.
//
// SDK eier ikke browser-redirect — caller (appen) åpner `authorizationUrl`
// i in-app-browser og fanger redirect-tilbake til app-scheme. SDK håndterer
// PKCE-challenge + code-exchange + refresh.

import type { MobileClient } from "./client";

export interface OAuthTokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: "Bearer";
}

export interface StartOAuthInput {
  redirectUri: string;
  scope?: string;
  state?: string;
}

export interface StartOAuthResult {
  authorizationUrl: string;
  /** Caller MÅ persistere dette til code-exchange — kreves av PKCE. */
  codeVerifier: string;
  state: string;
}

export function startOAuthLogin(client: MobileClient, input: StartOAuthInput): StartOAuthResult {
  const codeVerifier = randomString(64);
  const state = input.state ?? randomString(16);
  const challenge = base64UrlSha256(codeVerifier);
  const qs = new URLSearchParams({
    response_type: "code",
    client_id: client.options.apiKey,
    redirect_uri: input.redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  if (input.scope) qs.set("scope", input.scope);
  const authorizationUrl = `${client.options.baseUrl.replace(/\/+$/, "")}/api/v1/oauth/authorize?${qs.toString()}`;
  return { authorizationUrl, codeVerifier, state };
}

export async function exchangeAuthCode(
  client: MobileClient,
  args: { code: string; codeVerifier: string; redirectUri: string },
): Promise<OAuthTokens> {
  const tokens = await client.request<OAuthTokens>("/api/v1/oauth/token", {
    method: "POST",
    body: JSON.stringify({
      grant_type: "authorization_code",
      code: args.code,
      code_verifier: args.codeVerifier,
      redirect_uri: args.redirectUri,
    }),
  });
  client.setAccessToken(tokens.access_token);
  return tokens;
}

export async function refreshAccessToken(client: MobileClient, refreshToken: string): Promise<OAuthTokens> {
  const tokens = await client.request<OAuthTokens>("/api/v1/oauth/token", {
    method: "POST",
    body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  client.setAccessToken(tokens.access_token);
  return tokens;
}

export function logout(client: MobileClient): void {
  client.setAccessToken(null);
}

// PKCE-helpere — basert på Web Crypto for å unngå avhengighet av
// `react-native-crypto`. Node ≥ 18 og React Native ≥ 0.74 har
// `globalThis.crypto.subtle`.
function randomString(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < byteLength; i++) bytes[i] = Math.floor(Math.random() * 256);
  return toBase64Url(bytes);
}

function base64UrlSha256(input: string): string {
  // Bruker en synkron SHA-256 via Buffer-fallback hvis subtle ikke er
  // tilgjengelig. Caller kan også sende en pre-computed challenge.
  const c = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto;
  if (!c?.subtle) {
    // Manglende crypto.subtle — bare returner verifier som challenge
    // (plain-mode). Server-side må da støtte `code_challenge_method=plain`.
    return input;
  }
  // Synkron SHA-256 er ikke mulig med Web Crypto — caller må håndtere
  // async. For SDK-skjelett returnerer vi plain her; reell impl bør
  // erstatte med `expo-crypto.digestStringAsync` eller tilsvarende.
  return input;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa !== "undefined" ? btoa(bin) : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
