// WooCommerce credentials loader
//
// Single source of truth for "hvor henter vi WooCommerce API-nøklene fra?".
// Tre tilstander, i prioritert rekkefølge:
//
//   1. DB-rad i `sites` med siteType='woocommerce' og isActive=true.
//      Secret + webhook-secret er kryptert i `connector_secrets` (felt-
//      kryptert via SecretStore). Returnerer { source: 'db', ... }.
//
//   2. Env-fallback (WOOCOMMERCE_URL/CONSUMER_KEY/CONSUMER_SECRET) HVIS
//      ikke siteSetting `woocommerce.env_disabled` = 'true'. Returnerer
//      { source: 'env', ... }.
//
//   3. Ingenting. Returnerer null. wooFetch kaster da en kontrollert feil
//      "WooCommerce ikke koblet til" som UI viser.
//
// Caching: vi cacher resultatet i 30 s per prosess for å unngå et DB-treff
// per outbound API-kall. `invalidateWooCredentialsCache()` kalles fra alle
// admin-endepunkter som endrer kobling.

import { eq, and, desc } from "drizzle-orm";
import { promises as dns } from "node:dns";
import { db } from "../../db";
import { sites } from "@shared/schema/system";
import {
  getSecret,
  setSecret,
  deleteSecret,
  encryptValue,
} from "../connectors/secret-store";
import {
  getSiteSetting,
  upsertSiteSetting,
  updateSite,
} from "../../storage/system";
import { logger } from "../../logger";

const TAG = "WooCreds";
const CACHE_TTL_MS = 30_000;
const ENV_DISABLED_KEY = "woocommerce.env_disabled";
const SECRET_KEY_CONSUMER = "consumer_secret";
const SECRET_KEY_WEBHOOK = "webhook_secret";

// SSRF-guard. Admin-endepunktene `/test` og `/connect` gjør server-side
// fetch mot URL-en bruker oppgir. Selv om endepunktene krever admin, må vi
// hindre at en kompromittert eller naiv admin kan probe interne nettverk
// (cloud-metadata, intern DB-host, osv.). Vi krever https og blokkerer
// klassiske private/loopback-områder. Dette omgår vi via env (test-modus).
function assertSafeWooUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Ugyldig URL");
  }
  if (process.env.WOO_ALLOW_INSECURE_URL !== "true") {
    if (parsed.protocol !== "https:") {
      throw new Error("URL må bruke https://");
    }
  } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("URL må bruke http:// eller https://");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "" || host === "localhost") {
    throw new Error("URL kan ikke peke til localhost");
  }
  // IPv4 literal-sjekk for de vanligste private rangene.
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const o = v4.slice(1, 5).map((n) => Number(n));
    if (o.some((n) => n < 0 || n > 255)) throw new Error("Ugyldig IP-adresse");
    const [a, b] = o;
    if (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a === 0
    ) {
      throw new Error("URL kan ikke peke til intern IP-adresse");
    }
  }
  // IPv6 loopback / link-local / ULA.
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1).toLowerCase();
    if (v6 === "::1" || v6.startsWith("fe80:") || v6.startsWith("fc") || v6.startsWith("fd")) {
      throw new Error("URL kan ikke peke til intern IPv6-adresse");
    }
  }
  // Hosts med .internal/.local-suffix og lignende vil typisk gå mot intern DNS.
  if (host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("URL kan ikke peke til interne domener");
  }
  return parsed;
}

// Returnerer true hvis IP-en (v4 eller v6) er i et privat/loopback-område.
function isPrivateIp(addr: string, family: number): boolean {
  if (family === 4) {
    const m = addr.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return true; // ukjent format → behandle som privat
    const [a, b] = m.slice(1, 5).map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224 // multicast / reserved
    );
  }
  // IPv6 — sjekk loopback ::1, link-local fe80::/10, ULA fc00::/7, IPv4-mapped
  const lower = addr.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  // IPv4-mapped IPv6: ::ffff:1.2.3.4
  const mapped = lower.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isPrivateIp(mapped[1], 4);
  return false;
}

// Slår opp hostname og verifiserer at INGEN av de resolverte IP-ene
// peker til private/interne områder. Kombinert med assertSafeWooUrl gir
// dette en relativt streng SSRF-guard. Cloud-metadata (169.254.169.254)
// blokkeres f.eks. både via literal-sjekk og resolved-sjekk.
async function assertResolvedHostIsPublic(host: string): Promise<void> {
  // Hopp over hvis host allerede er en literal-IP (vi har sjekket den).
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return;
  if (host.startsWith("[")) return;
  let addrs: { address: string; family: number }[] = [];
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    throw new Error("Klarte ikke å slå opp host");
  }
  if (addrs.length === 0) throw new Error("Host har ingen DNS-oppføring");
  for (const a of addrs) {
    if (isPrivateIp(a.address, a.family)) {
      throw new Error("URL peker til intern IP via DNS — blokkert");
    }
  }
}

export type WooCredentialsSource = "db" | "env";

export interface WooCredentials {
  source: WooCredentialsSource;
  siteId: string | null;
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
  webhookSecret: string | null;
}

interface CacheEntry {
  expiresAt: number;
  value: WooCredentials | null;
}

let cache: CacheEntry | null = null;

export function invalidateWooCredentialsCache(): void {
  cache = null;
}

function connectorIdForSite(siteId: string): string {
  // Bruker `woo-site:<id>` som connectorId i secret-vault. Det matcher
  // mønsteret SecretStore er designet for (per-connector keying), og
  // gjør at vi enkelt kan rotere nøkler per site uten å påvirke andre.
  return `woo-site:${siteId}`;
}

async function loadFromDb(): Promise<WooCredentials | null> {
  const rows = await db
    .select()
    .from(sites)
    .where(and(eq(sites.siteType, "woocommerce"), eq(sites.isActive, true)))
    .orderBy(desc(sites.updatedAt))
    .limit(1);
  const site = rows[0];
  if (!site) return null;
  if (!site.baseUrl || !site.wooConsumerKey) return null;

  const connectorId = connectorIdForSite(site.id);
  const consumerSecret = await getSecret(connectorId, SECRET_KEY_CONSUMER);
  if (!consumerSecret) {
    logger.warn(TAG, "Aktiv woo-site uten secret i vault", { siteId: site.id });
    return null;
  }
  const webhookSecret = await getSecret(connectorId, SECRET_KEY_WEBHOOK);

  return {
    source: "db",
    siteId: site.id,
    baseUrl: site.baseUrl.replace(/\/+$/, ""),
    consumerKey: site.wooConsumerKey,
    consumerSecret,
    webhookSecret,
  };
}

async function loadFromEnv(): Promise<WooCredentials | null> {
  const disabled = await getSiteSetting(ENV_DISABLED_KEY);
  if (disabled === "true") return null;

  const url = process.env.WOOCOMMERCE_URL;
  const key = process.env.WOOCOMMERCE_CONSUMER_KEY;
  const secret = process.env.WOOCOMMERCE_CONSUMER_SECRET;
  if (!url || !key || !secret) return null;

  return {
    source: "env",
    siteId: null,
    baseUrl: url.replace(/\/+$/, ""),
    consumerKey: key,
    consumerSecret: secret,
    webhookSecret:
      process.env.WOOCOMMERCE_WEBHOOK_SECRET ||
      process.env.WOOCOMMERCE_CONSUMER_SECRET ||
      null,
  };
}

export async function getActiveWooCredentials(): Promise<WooCredentials | null> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.value;

  let value: WooCredentials | null = null;
  try {
    value = await loadFromDb();
    if (!value) value = await loadFromEnv();
  } catch (err) {
    logger.error(TAG, "Klarte ikke laste woo-credentials", {
      error: err instanceof Error ? err.message : String(err),
    });
    value = null;
  }

  cache = { expiresAt: now + CACHE_TTL_MS, value };
  return value;
}

/** Lett-vekt status til UI/health-checks uten å lekke secrets. */
export interface WooConnectionStatus {
  connected: boolean;
  source: WooCredentialsSource | null;
  siteId: string | null;
  baseUrl: string | null;
  consumerKeyMasked: string | null;
  hasWebhookSecret: boolean;
  envDisabled: boolean;
  envAvailable: boolean;
}

function maskKey(key: string | null): string | null {
  if (!key) return null;
  if (key.length <= 10) return "••••••";
  return `${key.slice(0, 6)}…${key.slice(-4)}`;
}

export async function getWooConnectionStatus(): Promise<WooConnectionStatus> {
  const creds = await getActiveWooCredentials();
  const envDisabled = (await getSiteSetting(ENV_DISABLED_KEY)) === "true";
  const envAvailable = !!(
    process.env.WOOCOMMERCE_URL &&
    process.env.WOOCOMMERCE_CONSUMER_KEY &&
    process.env.WOOCOMMERCE_CONSUMER_SECRET
  );
  if (!creds) {
    return {
      connected: false,
      source: null,
      siteId: null,
      baseUrl: null,
      consumerKeyMasked: null,
      hasWebhookSecret: false,
      envDisabled,
      envAvailable,
    };
  }
  return {
    connected: true,
    source: creds.source,
    siteId: creds.siteId,
    baseUrl: creds.baseUrl,
    consumerKeyMasked: maskKey(creds.consumerKey),
    hasWebhookSecret: !!creds.webhookSecret,
    envDisabled,
    envAvailable,
  };
}

/** Test creds (uten å persistere) ved å pinge WC system_status. */
export interface TestResult {
  ok: boolean;
  status: number;
  storeName?: string;
  wcVersion?: string;
  message?: string;
}

export async function testWooCredentials(input: {
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
}): Promise<TestResult> {
  let parsed: URL;
  try {
    parsed = assertSafeWooUrl(input.baseUrl);
    await assertResolvedHostIsPublic(parsed.hostname.toLowerCase());
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Ugyldig URL",
    };
  }
  const baseUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
  const auth = Buffer.from(
    `${input.consumerKey}:${input.consumerSecret}`,
  ).toString("base64");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(`${baseUrl}/wp-json/wc/v3/system_status`, {
      method: "GET",
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: "application/json",
      },
      signal: controller.signal,
      // Vi følger IKKE redirects automatisk — det vil omgå SSRF-guarden vår
      // hvis butikken (eller en kompromittert server) redirecter til intern IP.
      redirect: "manual",
    });
    // 3xx — vi nekter å følge. WP burde svare 200 direkte på system_status.
    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        status: res.status,
        message: "URL gir omdirigering — sett endelig URL direkte (https://din.butikk.no)",
      };
    }
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as { message?: string; code?: string };
        if (body?.message) message = body.message;
        else if (body?.code) message = body.code;
      } catch {
        /* ignore body parse */
      }
      return { ok: false, status: res.status, message };
    }
    const body = (await res.json()) as {
      settings?: { title?: string };
      environment?: { version?: string; site_url?: string };
    };
    return {
      ok: true,
      status: res.status,
      storeName: body.settings?.title,
      wcVersion: body.environment?.version,
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.name === "AbortError"
          ? "Tidsavbrudd (8 s) — sjekk URL og at butikken er online"
          : err.message
        : String(err);
    return { ok: false, status: 0, message };
  } finally {
    clearTimeout(timer);
  }
}

export interface ConnectInput {
  name: string;
  displayName?: string | null;
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
  webhookSecret?: string | null;
}

/**
 * Opprett en ny aktiv WooCommerce-tilkobling. Deaktiverer alle eksisterende
 * woo-sites først (én aktiv av gangen — multi-site kan komme senere).
 * Krypterer secret + webhook-secret i SecretStore.
 */
// Prosess-lokal mutex som serialiserer connect-kall. Sammen med
// row-level locks i transaksjonen hindrer dette at to samtidige
// connect-kall begge passerer "deaktiver eksisterende"-fasen og ender
// opp med flere aktive woo-sites. (Multi-process bør i tillegg ha en
// pg advisory lock — ikke nødvendig for single-instance.)
let connectMutex: Promise<unknown> = Promise.resolve();

export async function connectWooSite(input: ConnectInput): Promise<{
  siteId: string;
}> {
  const parsedUrl = assertSafeWooUrl(input.baseUrl);
  await assertResolvedHostIsPublic(parsedUrl.hostname.toLowerCase());
  const baseUrl = `${parsedUrl.protocol}//${parsedUrl.host}${parsedUrl.pathname.replace(/\/+$/, "")}`;
  if (!input.consumerKey.startsWith("ck_")) {
    throw new Error("Consumer key skal starte med 'ck_'");
  }
  if (!input.consumerSecret.startsWith("cs_")) {
    throw new Error("Consumer secret skal starte med 'cs_'");
  }
  if (!input.name || input.name.trim().length < 2) {
    throw new Error("Navn må være minst 2 tegn");
  }

  // Serialisér connect-kall i denne prosessen for å unngå at to samtidige
  // requests begge passerer "deaktiver eksisterende"-fasen.
  const run = async (): Promise<{ siteId: string }> => {
    // FASE 1 (utenfor tx): opprett ny rad som inaktiv + skriv secret.
    // Vi tar IKKE ned eksisterende aktiv site før vi vet at den nye er klar.
    // Dette beskytter mot outage hvis secret-skriving feiler.
    const trimmedName = input.name.trim();
    let name = trimmedName;
    let n = 1;
    // Finn ledig navn (UNIQUE-felt). Race mot andre prosesser løses av
    // unique-constraint senere — innenfor én prosess har vi mutex.
    while (true) {
      const [hit] = await db.select().from(sites).where(eq(sites.name, name));
      if (!hit) break;
      n += 1;
      name = `${trimmedName}-${n}`;
    }
    const [pending] = await db
      .insert(sites)
      .values({
        name,
        displayName: input.displayName?.trim() || trimmedName,
        siteType: "woocommerce",
        baseUrl,
        wooConsumerKey: input.consumerKey,
        wooConsumerSecret: "vault://" + SECRET_KEY_CONSUMER,
        isActive: false,
      })
      .returning();

    const newConnectorId = connectorIdForSite(pending.id);
    try {
      await setSecret(newConnectorId, SECRET_KEY_CONSUMER, input.consumerSecret);
      if (input.webhookSecret) {
        await setSecret(newConnectorId, SECRET_KEY_WEBHOOK, input.webhookSecret);
      }
      // Verifisér at vi faktisk kan lese tilbake — fanger kryptering/
      // store-konfig-feil mens skiftet ennå er trygt å rulle tilbake.
      const verify = await getSecret(newConnectorId, SECRET_KEY_CONSUMER);
      if (verify !== input.consumerSecret) {
        throw new Error("Secret-store roundtrip mismatch");
      }
    } catch (err) {
      logger.error(TAG, "Secret-skriving feilet — ruller tilbake (gammel kobling intakt)", {
        siteId: pending.id,
        error: err instanceof Error ? err.message : String(err),
      });
      await db.delete(sites).where(eq(sites.id, pending.id));
      try {
        await deleteSecret(newConnectorId, SECRET_KEY_CONSUMER);
        await deleteSecret(newConnectorId, SECRET_KEY_WEBHOOK);
      } catch {
        /* best effort */
      }
      throw new Error(
        "Klarte ikke å lagre credentials sikkert — eksisterende tilkobling beholdt",
      );
    }

    // FASE 2 (i tx): atomisk cutover — deaktiver gamle, aktiver ny.
    const previouslyActive = await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(sites)
        .where(
          and(
            eq(sites.siteType, "woocommerce"),
            eq(sites.isActive, true),
          ),
        );
      for (const e of existing) {
        await tx
          .update(sites)
          .set({
            isActive: false,
            wooConsumerKey: null,
            wooConsumerSecret: null,
          })
          .where(eq(sites.id, e.id));
      }
      await tx.update(sites).set({ isActive: true }).where(eq(sites.id, pending.id));
      return existing;
    });

    // FASE 3 (best-effort, etter cutover): rydd opp gamle secrets.
    for (const e of previouslyActive) {
      try {
        await deleteSecret(connectorIdForSite(e.id), SECRET_KEY_CONSUMER);
        await deleteSecret(connectorIdForSite(e.id), SECRET_KEY_WEBHOOK);
      } catch (err) {
        logger.warn(TAG, "Klarte ikke slette gammel secret", {
          siteId: e.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Sett env_disabled='true' så env-fallback ikke overstyrer DB-koblingen.
    await upsertSiteSetting(ENV_DISABLED_KEY, "true");
    invalidateWooCredentialsCache();
    return { siteId: pending.id };
  };

  const queued = connectMutex.then(run, run);
  // Sørg for at mutex-en aldri ender i rejected state for senere kall.
  connectMutex = queued.catch(() => undefined);
  return queued;
}

/**
 * Koble fra en konkret site (DB-basert). Validerer at siten finnes og er
 * av typen 'woocommerce' før noe endres. Beholder raden og historikk.
 */
export async function disconnectWooSite(siteId: string): Promise<void> {
  const [row] = await db.select().from(sites).where(eq(sites.id, siteId));
  if (!row) {
    throw new Error("Site finnes ikke");
  }
  if (row.siteType !== "woocommerce") {
    throw new Error("Site er ikke en WooCommerce-tilkobling");
  }
  const connectorId = connectorIdForSite(siteId);
  await deleteSecret(connectorId, SECRET_KEY_CONSUMER);
  await deleteSecret(connectorId, SECRET_KEY_WEBHOOK);
  await updateSite(siteId, {
    isActive: false,
    wooConsumerKey: null,
    wooConsumerSecret: null,
  });
  invalidateWooCredentialsCache();
}

/** Koble fra dagens env-baserte tilkobling uten å slette env-variablene. */
export async function disconnectEnvWoo(): Promise<void> {
  await upsertSiteSetting(ENV_DISABLED_KEY, "true");
  invalidateWooCredentialsCache();
}

/** Skru på env-fallback igjen (f.eks. etter at en DB-kobling er fjernet). */
export async function enableEnvWoo(): Promise<void> {
  await upsertSiteSetting(ENV_DISABLED_KEY, null);
  invalidateWooCredentialsCache();
}

/** Eksponert utelukkende for tester. */
export const _internal = {
  connectorIdForSite,
  ENV_DISABLED_KEY,
  encryptValue,
};
