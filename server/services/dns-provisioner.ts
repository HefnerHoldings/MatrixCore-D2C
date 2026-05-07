// Task #709 — Auto-provisjonering av partner-subdomener.
//
// Når admin oppretter en ny `front`-rad, ønsker vi at
// `<slug>.partner.matrixcore.no` skal eksistere på DNS-nivå uten manuelle
// steg. Tidligere måtte drift logge inn hos hosting-leverandøren og lage
// CNAME-recorden selv — kjedelig og feilutsatt når antallet partnere vokser.
//
// Denne tjenesten abstraherer DNS-leverandøren bak ett enkelt API:
// `provisionPartnerSubdomain(slug)`. Ut fra `DNS_PROVIDER`-env velger den
// riktig adapter (Cloudflare, Vercel eller en `noop`-stub som bare rapporterer
// hva _ville_ skjedd). Kallere skal aldri trenge å vite hvilken leverandør
// som er aktiv, og en feil her må aldri velte selve front-opprettelsen —
// resultatet logges på fronten i stedet og admin kan re-trigge senere.
//
// Env-variabler:
//   DNS_PROVIDER             "cloudflare" | "vercel" | "noop" (default: noop)
//   PARTNER_SUBDOMAIN_BASE   Basisdomenet (default: "partner.matrixcore.no")
//   PARTNER_SUBDOMAIN_TARGET CNAME-mål (default: FRONT_TARGET_CNAME eller
//                            "fronts.matrixcore.no")
//   CLOUDFLARE_API_TOKEN     API-token med DNS:Edit på sonen
//   CLOUDFLARE_ZONE_ID       Zone-ID for partner.matrixcore.no
//   VERCEL_API_TOKEN         Personal/team token med project:write
//   VERCEL_PROJECT_ID        Project-ID portalen er deployet til
//   VERCEL_TEAM_ID           (valgfri) team-slug for tokenet
//
// Designnotater:
//  - Vi bygger ikke en lang-levende DNS-klient — alle leverandørene har et
//    enkelt REST-API som kan treffes med `globalThis.fetch`.
//  - Vi mocker `globalThis.fetch` i testene; ingen ekte DNS-kall i CI.
//  - Vi returnerer ALLTID et `DnsProvisionResult` (kaster aldri); det gjør
//    integreringen i POST /api/admin/fronts triviell.

import { logger } from "../logger";

export type DnsProviderName = "cloudflare" | "vercel" | "noop";

export type DnsProvisionStatus =
  | "created"   // Ny record opprettet
  | "exists"    // Record fantes allerede (idempotent)
  | "mismatch"  // Record finnes, men peker mot annet mål — manuell sjekk kreves
  | "skipped"   // Provider = noop / ikke konfigurert / ugyldig slug
  | "failed";   // API-kall feilet (inkl. timeout)

// Maks-tid per HTTP-kall mot leverandøren. Settes via env, default 8s.
// Vi bruker AbortController så vi aldri lar et hengende API-kall blokkere
// front-opprettelsen i ubestemt tid (admin-flows skal være snappy).
const FETCH_TIMEOUT_MS = (() => {
  const raw = Number(process.env.DNS_PROVIDER_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 8000;
})();

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface DnsProvisionResult {
  provider: DnsProviderName;
  status: DnsProvisionStatus;
  /** Fullt kvalifisert domenenavn vi har forsøkt å sette opp. */
  fqdn: string;
  /** CNAME-målet vi peker mot (samme som SSL-/front-targetet). */
  target: string;
  /** Provider-spesifikk record-ID (Cloudflare) når tilgjengelig. */
  recordId?: string;
  /** Menneske-lesbar feilmelding når status="failed". */
  error?: string;
  /** Fritt valgfri provider-respons for debugging (admin-UI viser ikke). */
  providerResponse?: unknown;
}

// Slug-validering for subdomener: 1–63 tegn, små bokstaver/tall/bindestrek,
// må starte og slutte med alfanumerisk. (Samme regel som DNS-spec krever for
// hver label, og samme regex som tenant-resolveren tillater.)
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isValidPartnerSlug(slug: string): boolean {
  // Vi krever at slug-en allerede er lowercase — uppercase bokstaver skal
  // avvises (kallere normaliserer hvis de vil tillate det).
  return SLUG_RE.test(slug.trim());
}

/** Slå opp valgt leverandør fra env (default: noop). */
export function getConfiguredProvider(): DnsProviderName {
  const raw = (process.env.DNS_PROVIDER ?? "").trim().toLowerCase();
  if (raw === "cloudflare") return "cloudflare";
  if (raw === "vercel") return "vercel";
  return "noop";
}

/** Basisdomenet alle partner-subdomener henger under. */
export function getPartnerSubdomainBase(): string {
  return (process.env.PARTNER_SUBDOMAIN_BASE ?? "partner.matrixcore.no")
    .trim()
    .toLowerCase()
    .replace(/^\.+|\.+$/g, "");
}

/** CNAME-målet partner-subdomenene peker mot. */
export function getPartnerSubdomainTarget(): string {
  const explicit = (process.env.PARTNER_SUBDOMAIN_TARGET ?? "").trim().toLowerCase();
  if (explicit) return explicit;
  const fallback = (process.env.FRONT_TARGET_CNAME ?? "fronts.matrixcore.no").trim().toLowerCase();
  return fallback;
}

/** Bygg fullt kvalifisert hostname for en partner-slug. */
export function partnerSubdomainFor(slug: string): string {
  const clean = slug.trim().toLowerCase();
  const base = getPartnerSubdomainBase();
  return `${clean}.${base}`;
}

/** Sjekk om aktiv leverandør har de minimumskredentialene som trengs. */
export function isDnsProviderConfigured(): boolean {
  switch (getConfiguredProvider()) {
    case "cloudflare":
      return Boolean((process.env.CLOUDFLARE_API_TOKEN ?? "").trim()) &&
             Boolean((process.env.CLOUDFLARE_ZONE_ID ?? "").trim());
    case "vercel":
      return Boolean((process.env.VERCEL_API_TOKEN ?? "").trim()) &&
             Boolean((process.env.VERCEL_PROJECT_ID ?? "").trim());
    case "noop":
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Cloudflare-adapter
// ---------------------------------------------------------------------------
// API: POST   https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records
//      GET    https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records?name=<fqdn>
// Auth: Bearer <CLOUDFLARE_API_TOKEN>
// Vi behandler 81057 ("Record already exists") som idempotent suksess.

interface CloudflareRecord {
  id: string;
  name: string;
  type: string;
  content: string;
}

interface CloudflareEnvelope<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result?: T;
}

async function cloudflareProvision(fqdn: string, target: string): Promise<DnsProvisionResult> {
  const token = (process.env.CLOUDFLARE_API_TOKEN ?? "").trim();
  const zoneId = (process.env.CLOUDFLARE_ZONE_ID ?? "").trim();
  const baseUrl = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/dns_records`;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // Sjekk først om recorden allerede finnes — idempotent oppførsel ved
  // re-trigging. Bruker `?name=`-filteret som Cloudflare støtter. Hvis
  // recorden finnes men peker mot ET ANNET mål, returnerer vi `mismatch`
  // i stedet for `exists` — det skjuler ellers misconfig.
  try {
    const existsRes = await fetchWithTimeout(`${baseUrl}?name=${encodeURIComponent(fqdn)}&type=CNAME`, { headers });
    const existsBody = (await existsRes.json()) as CloudflareEnvelope<CloudflareRecord[]>;
    if (existsRes.ok && existsBody.success && Array.isArray(existsBody.result) && existsBody.result.length > 0) {
      const record = existsBody.result[0];
      const actual = (record.content ?? "").toLowerCase().replace(/\.$/, "");
      const want = target.toLowerCase().replace(/\.$/, "");
      if (actual && actual !== want) {
        return {
          provider: "cloudflare",
          status: "mismatch",
          fqdn,
          target,
          recordId: record.id,
          error: `CNAME finnes, men peker mot "${actual}" (forventet "${want}")`,
        };
      }
      return {
        provider: "cloudflare",
        status: "exists",
        fqdn,
        target,
        recordId: record.id,
      };
    }
  } catch (err: unknown) {
    // Ikke fatalt — fortsett til create-forsøket.
    logger.warn("DnsProvisioner", "Cloudflare lookup feilet, prøver opprettelse", {
      fqdn,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    const res = await fetchWithTimeout(baseUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: "CNAME",
        name: fqdn,
        content: target,
        ttl: 1,        // 1 = automatic
        proxied: false, // partner-portalen termineres på vår host, ikke Cloudflare-proxy
        comment: "Auto-opprettet av MatrixCore (Task #709)",
      }),
    });
    const body = (await res.json()) as CloudflareEnvelope<CloudflareRecord>;
    if (res.ok && body.success && body.result) {
      return {
        provider: "cloudflare",
        status: "created",
        fqdn,
        target,
        recordId: body.result.id,
      };
    }
    // 81057 — record finnes allerede (race med en annen kjøring).
    if (body.errors?.some((e) => e.code === 81057)) {
      return { provider: "cloudflare", status: "exists", fqdn, target };
    }
    const message = body.errors?.map((e) => `${e.code}: ${e.message}`).join("; ")
      ?? `HTTP ${res.status}`;
    return {
      provider: "cloudflare",
      status: "failed",
      fqdn,
      target,
      error: message,
      providerResponse: body,
    };
  } catch (err: unknown) {
    return {
      provider: "cloudflare",
      status: "failed",
      fqdn,
      target,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ---------------------------------------------------------------------------
// Vercel-adapter
// ---------------------------------------------------------------------------
// API: POST https://api.vercel.com/v10/projects/{projectId}/domains
// Auth: Bearer <VERCEL_API_TOKEN>
// Vi anser 409 / "domain_already_in_use" som idempotent.
//
// Merk: Vercel-modellen er at man legger til _domenet_ på prosjektet — Vercel
// lager DNS-recorden hos den underliggende registraren hvis den eier sonen.
// For partner.matrixcore.no antar vi sonen er "vendet over" til Vercel
// (vanligste oppsett for kunder som bruker Vercel som DNS-host).

interface VercelDomainResponse {
  name?: string;
  verified?: boolean;
  error?: { code?: string; message?: string };
}

async function vercelProvision(fqdn: string, target: string): Promise<DnsProvisionResult> {
  const token = (process.env.VERCEL_API_TOKEN ?? "").trim();
  const projectId = (process.env.VERCEL_PROJECT_ID ?? "").trim();
  const teamId = (process.env.VERCEL_TEAM_ID ?? "").trim();
  const teamQuery = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
  const url = `https://api.vercel.com/v10/projects/${encodeURIComponent(projectId)}/domains${teamQuery}`;

  try {
    const res = await fetchWithTimeout(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: fqdn }),
    });
    const body = (await res.json()) as VercelDomainResponse;
    if (res.ok && body.name) {
      return { provider: "vercel", status: "created", fqdn, target };
    }
    if (res.status === 409 || body.error?.code === "domain_already_in_use") {
      return { provider: "vercel", status: "exists", fqdn, target };
    }
    return {
      provider: "vercel",
      status: "failed",
      fqdn,
      target,
      error: body.error?.message ?? `HTTP ${res.status}`,
      providerResponse: body,
    };
  } catch (err: unknown) {
    return {
      provider: "vercel",
      status: "failed",
      fqdn,
      target,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ---------------------------------------------------------------------------
// Removal-adaptere (Task #1035)
// ---------------------------------------------------------------------------
// Når en front slettes ønsker vi å rive ned `<slug>.partner.matrixcore.no`
// hos leverandøren slik at vi ikke samler opp foreldreløse CNAME-records.
// Begge adaptere er idempotente: 404 fra leverandøren behandles som suksess
// (recorden var allerede borte — ønsket sluttilstand).

export type DnsRemovalStatus =
  | "removed"   // Record ble fjernet av oss nå
  | "absent"    // Record fantes ikke (idempotent)
  | "skipped"   // Provider = noop / ikke konfigurert / ugyldig slug
  | "failed";   // API-kall feilet

export interface DnsRemovalResult {
  provider: DnsProviderName;
  status: DnsRemovalStatus;
  fqdn: string;
  /** Cloudflare record-id vi forsøkte å slette (når kjent). */
  recordId?: string;
  /** Menneske-lesbar feilmelding når status="failed". */
  error?: string;
  /** Provider-respons for debugging. */
  providerResponse?: unknown;
}

/**
 * Slett en CNAME for et partner-subdomene hos Cloudflare.
 *
 * Vi prøver primært å bruke `recordId` (som vi lagret i
 * `provisioningProgress.dns_subdomain.data.recordId` ved opprettelse). Hvis
 * den mangler eller leverandøren returnerer 404 på den, gjør vi et
 * lookup på `?name=<fqdn>&type=CNAME` og sletter alle treff. 404 → absent.
 */
async function cloudflareRemove(fqdn: string, recordId: string | undefined): Promise<DnsRemovalResult> {
  const token = (process.env.CLOUDFLARE_API_TOKEN ?? "").trim();
  const zoneId = (process.env.CLOUDFLARE_ZONE_ID ?? "").trim();
  const baseUrl = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/dns_records`;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // 1) Forsøk direkte slett mot lagret record-id.
  if (recordId) {
    try {
      const res = await fetchWithTimeout(`${baseUrl}/${encodeURIComponent(recordId)}`, {
        method: "DELETE",
        headers,
      });
      if (res.status === 404) {
        // Record finnes ikke lenger — fortsett til lookup-stien for å
        // håndtere tilfellet der id-en var stale men en ny record finnes.
      } else {
        const body = (await res.json().catch(() => ({}))) as CloudflareEnvelope<unknown>;
        if (res.ok && body.success !== false) {
          return { provider: "cloudflare", status: "removed", fqdn, recordId };
        }
        // 81044 = "Record does not exist" → idempotent absent.
        if (body.errors?.some((e) => e.code === 81044 || e.code === 7003)) {
          // Fall gjennom til lookup — det _kan_ finnes en annen record
          // med samme navn (manuelt opprettet) vi også skal rive ned.
        } else if (!res.ok) {
          // Logg-verdig feil, men prøv likevel lookup-stien som fallback.
          logger.warn("DnsProvisioner", "Cloudflare DELETE by id feilet, prøver lookup", {
            fqdn,
            recordId,
            status: res.status,
            errors: body.errors,
          });
        }
      }
    } catch (err: unknown) {
      logger.warn("DnsProvisioner", "Cloudflare DELETE by id kastet, prøver lookup", {
        fqdn,
        recordId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 2) Lookup → slett alle CNAME-records med samme navn.
  try {
    const lookupRes = await fetchWithTimeout(
      `${baseUrl}?name=${encodeURIComponent(fqdn)}&type=CNAME`,
      { headers },
    );
    const lookupBody = (await lookupRes.json().catch(() => ({}))) as CloudflareEnvelope<CloudflareRecord[]>;
    if (!lookupRes.ok || !lookupBody.success) {
      const message = lookupBody.errors?.map((e) => `${e.code}: ${e.message}`).join("; ")
        ?? `HTTP ${lookupRes.status}`;
      // 404 på lookup tolkes som absent.
      if (lookupRes.status === 404) {
        return { provider: "cloudflare", status: "absent", fqdn, recordId };
      }
      return {
        provider: "cloudflare",
        status: "failed",
        fqdn,
        recordId,
        error: message,
        providerResponse: lookupBody,
      };
    }
    const records = Array.isArray(lookupBody.result) ? lookupBody.result : [];
    if (records.length === 0) {
      return { provider: "cloudflare", status: "absent", fqdn, recordId };
    }
    let removed = 0;
    for (const rec of records) {
      const delRes = await fetchWithTimeout(`${baseUrl}/${encodeURIComponent(rec.id)}`, {
        method: "DELETE",
        headers,
      });
      const delBody = (await delRes.json().catch(() => ({}))) as CloudflareEnvelope<unknown>;
      if (delRes.ok && delBody.success !== false) {
        removed += 1;
        continue;
      }
      if (delRes.status === 404 || delBody.errors?.some((e) => e.code === 81044 || e.code === 7003)) {
        // Allerede borte — tell ikke som feil.
        continue;
      }
      const message = delBody.errors?.map((e) => `${e.code}: ${e.message}`).join("; ")
        ?? `HTTP ${delRes.status}`;
      return {
        provider: "cloudflare",
        status: "failed",
        fqdn,
        recordId: rec.id,
        error: message,
        providerResponse: delBody,
      };
    }
    return {
      provider: "cloudflare",
      status: removed > 0 ? "removed" : "absent",
      fqdn,
      recordId,
    };
  } catch (err: unknown) {
    return {
      provider: "cloudflare",
      status: "failed",
      fqdn,
      recordId,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Slett et partner-domene fra Vercel-prosjektet.
 * API: DELETE https://api.vercel.com/v9/projects/{projectId}/domains/{domain}
 * 404 → absent (idempotent).
 */
async function vercelRemove(fqdn: string): Promise<DnsRemovalResult> {
  const token = (process.env.VERCEL_API_TOKEN ?? "").trim();
  const projectId = (process.env.VERCEL_PROJECT_ID ?? "").trim();
  const teamId = (process.env.VERCEL_TEAM_ID ?? "").trim();
  const teamQuery = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
  const url = `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(fqdn)}${teamQuery}`;

  try {
    const res = await fetchWithTimeout(url, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });
    if (res.status === 404) {
      return { provider: "vercel", status: "absent", fqdn };
    }
    if (res.ok || res.status === 204) {
      return { provider: "vercel", status: "removed", fqdn };
    }
    const body = (await res.json().catch(() => ({}))) as VercelDomainResponse;
    // Noen Vercel-feilkoder som også betyr "borte allerede".
    if (body.error?.code === "not_found" || body.error?.code === "domain_not_found") {
      return { provider: "vercel", status: "absent", fqdn };
    }
    return {
      provider: "vercel",
      status: "failed",
      fqdn,
      error: body.error?.message ?? `HTTP ${res.status}`,
      providerResponse: body,
    };
  } catch (err: unknown) {
    return {
      provider: "vercel",
      status: "failed",
      fqdn,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Hovedinngang for DNS-opprydding ved sletting av en front (Task #1035).
 * Returnerer alltid; kaster aldri. Idempotent — 404 fra leverandøren
 * tolkes som suksess (status="absent").
 *
 * `recordId` er Cloudflare-record-id-en vi lagret ved opprettelse
 * (`provisioningProgress.dns_subdomain.data.recordId`). Hvis den mangler
 * faller vi tilbake til lookup-by-name.
 */
export async function removePartnerSubdomain(
  slug: string,
  recordId?: string,
): Promise<DnsRemovalResult> {
  const provider = getConfiguredProvider();
  const fqdn = partnerSubdomainFor(slug);

  if (!isValidPartnerSlug(slug)) {
    return {
      provider,
      status: "skipped",
      fqdn,
      error: "Ugyldig slug for partner-subdomene",
    };
  }

  if (provider === "noop" || !isDnsProviderConfigured()) {
    logger.info("DnsProvisioner", `Hopper over auto-DNS-rydding for ${fqdn} (provider=${provider})`, {
      configured: isDnsProviderConfigured(),
    });
    return { provider, status: "skipped", fqdn };
  }

  let result: DnsRemovalResult;
  if (provider === "cloudflare") {
    result = await cloudflareRemove(fqdn, recordId);
  } else {
    result = await vercelRemove(fqdn);
  }

  if (result.status === "failed") {
    logger.error("DnsProvisioner", `DNS-rydding feilet for ${fqdn}`, {
      provider,
      error: result.error,
    });
  } else {
    logger.info("DnsProvisioner", `DNS-${result.status} for ${fqdn}`, {
      provider,
      recordId: result.recordId,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Hovedinngang — velger adapter, validerer slug, og logger resultatet.
// Returnerer alltid; kaster aldri.
// ---------------------------------------------------------------------------

export async function provisionPartnerSubdomain(slug: string): Promise<DnsProvisionResult> {
  const provider = getConfiguredProvider();
  const fqdn = partnerSubdomainFor(slug);
  const target = getPartnerSubdomainTarget();

  if (!isValidPartnerSlug(slug)) {
    return {
      provider,
      status: "skipped",
      fqdn,
      target,
      error: "Ugyldig slug for partner-subdomene",
    };
  }

  if (provider === "noop" || !isDnsProviderConfigured()) {
    logger.info("DnsProvisioner", `Hopper over auto-DNS for ${fqdn} (provider=${provider})`, {
      configured: isDnsProviderConfigured(),
    });
    return {
      provider,
      status: "skipped",
      fqdn,
      target,
    };
  }

  let result: DnsProvisionResult;
  if (provider === "cloudflare") {
    result = await cloudflareProvision(fqdn, target);
  } else {
    result = await vercelProvision(fqdn, target);
  }

  if (result.status === "failed") {
    logger.error("DnsProvisioner", `DNS-opprettelse feilet for ${fqdn}`, {
      provider,
      error: result.error,
    });
  } else {
    logger.info("DnsProvisioner", `DNS-${result.status} for ${fqdn}`, {
      provider,
      target,
      recordId: result.recordId,
    });
  }
  return result;
}
