// Felles helper for å hente connector-credentials fra Replit-connector-API-et.
// Erstatter ~13 kopier av samme inline-fetch-mønster spredt rundt i kodebasen.
//
// Konsekvenser av å sentralisere:
// - Riktig `X-Replit-Token`-header overalt (flere call-sites hadde
//   `X_REPLIT_TOKEN` med underscore, som er en ugyldig HTTP-header og
//   gjorde at credentials-lookupen feilet stille).
// - Innebygd `AbortSignal.timeout()` slik at en treg connector-API-forespørsel
//   ikke kan henge en bakgrunnsjobb på ubestemt tid.
// - Lett retry (én ekstra runde) på nettverks-/timeout-feil og 5xx-svar
//   slik at midlertidige hikst i Replit-platformen ikke umiddelbart
//   degraderer e-post/SMS-utsending.
//
// Caching av resultatet er fortsatt ansvar for kall-stedet — ulike sites har
// ulike cache-policies (per-prosess, per-request, in-flight-promise).

import { logger } from "../logger";

const TAG = "ReplitConnector";

export class ReplitConnectorError extends Error {
  constructor(
    message: string,
    public readonly code: "no_connector" | "http_error" | "network_error" | "no_credentials",
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "ReplitConnectorError";
  }
}

function resolveAuth(): { hostname: string; xReplitToken: string } | null {
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;
  if (!hostname || !xReplitToken) return null;
  return { hostname, xReplitToken };
}

export interface FetchConnectorOptions {
  /** Timeout per HTTP-forsøk i ms. Default 5000. */
  timeoutMs?: number;
  /** Antall ekstra forsøk ved nettverks-/5xx-feil. Default 1. */
  retries?: number;
}

interface ConnectorListResponse {
  items?: Array<{ settings?: Record<string, string> }>;
}

/**
 * Henter `settings`-objektet for første connector-instans av gitt navn.
 * Returnerer `null` hvis Replit-connector-environment ikke er tilgjengelig
 * (f.eks. lokalt uten `REPLIT_CONNECTORS_HOSTNAME`) eller hvis ingen instans
 * er koblet. Kaster `ReplitConnectorError` ved nettverksfeil etter retries.
 */
export async function fetchConnectorSettings(
  connectorName: string,
  options: FetchConnectorOptions = {},
): Promise<Record<string, string> | null> {
  const auth = resolveAuth();
  if (!auth) return null;

  const timeoutMs = options.timeoutMs ?? 5000;
  const retries = options.retries ?? 1;
  const url = `https://${auth.hostname}/api/v2/connection?include_secrets=true&connector_names=${encodeURIComponent(connectorName)}`;
  const headers = {
    Accept: "application/json",
    "X-Replit-Token": auth.xReplitToken,
  };

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) {
        const json = (await res.json()) as ConnectorListResponse;
        return json.items?.[0]?.settings ?? null;
      }
      // 5xx er forbigående og vert å prøve på nytt; 4xx er ikke (token er feil
      // eller connector-navn er ukjent — ingen retry hjelper).
      lastError = new ReplitConnectorError(
        `Replit connector ${connectorName} svarte ${res.status}`,
        "http_error",
      );
      if (res.status < 500) {
        logger.warn(TAG, `${connectorName}: ${res.status} ${res.statusText}`);
        return null;
      }
    } catch (err) {
      lastError = err;
    }
    if (attempt < retries) {
      // Lett backoff: 200ms, 400ms, ...
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }

  throw new ReplitConnectorError(
    `Klarte ikke hente ${connectorName}-credentials etter ${retries + 1} forsøk`,
    "network_error",
    lastError,
  );
}

/**
 * Diskriminert helse-sjekk: returnerer hvilken klasse av tilstand connectoren
 * er i (env-mangler / 4xx-svar / ikke-koblet / koblet) slik at admin-UI kan
 * vise distinkte meldinger. Til forskjell fra `fetchConnectorSettings`
 * kollapser ikke alle null-cases til samme verdi.
 */
export type ProbeResult =
  | { kind: "ok"; settings: Record<string, string> }
  | { kind: "no_env"; detail: string }
  | { kind: "http_error"; status: number; detail: string }
  | { kind: "no_credentials"; detail: string }
  | { kind: "network_error"; detail: string };

export async function probeConnector(
  connectorName: string,
  options: FetchConnectorOptions = {},
): Promise<ProbeResult> {
  const auth = resolveAuth();
  if (!auth) {
    return { kind: "no_env", detail: "Replit Connectors er ikke tilgjengelig i dette miljøet." };
  }
  const timeoutMs = options.timeoutMs ?? 5000;
  const retries = options.retries ?? 1;
  const url = `https://${auth.hostname}/api/v2/connection?include_secrets=true&connector_names=${encodeURIComponent(connectorName)}`;
  const headers = {
    Accept: "application/json",
    "X-Replit-Token": auth.xReplitToken,
  };
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) {
        const json = (await res.json()) as ConnectorListResponse;
        const settings = json.items?.[0]?.settings;
        if (!settings) {
          return { kind: "no_credentials", detail: "Ingen konnektor er koblet til ennå." };
        }
        return { kind: "ok", settings };
      }
      if (res.status < 500) {
        return {
          kind: "http_error",
          status: res.status,
          detail: `Replit Connectors svarte ${res.status}.`,
        };
      }
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
  return {
    kind: "network_error",
    detail: `Klarte ikke nå Replit Connectors: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  };
}

/**
 * Som `fetchConnectorSettings` men kaster `ReplitConnectorError` med
 * `code: "no_connector"` hvis Replit-connector-environment mangler. Brukes
 * der det er en hardfeil at koblingen ikke er konfigurert.
 */
export async function requireConnectorSettings(
  connectorName: string,
  options: FetchConnectorOptions = {},
): Promise<Record<string, string>> {
  const auth = resolveAuth();
  if (!auth) {
    throw new ReplitConnectorError(
      "Replit connector-environment ikke konfigurert",
      "no_connector",
    );
  }
  const settings = await fetchConnectorSettings(connectorName, options);
  if (!settings) {
    throw new ReplitConnectorError(
      `${connectorName} er ikke koblet`,
      "no_credentials",
    );
  }
  return settings;
}
