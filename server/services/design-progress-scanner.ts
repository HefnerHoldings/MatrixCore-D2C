// Task #774 — Skanner som leser hello-front (eller frontens egne domener)
// med `?design=1` og parser DOM-en for `data-design-slot` /
// `data-design-status` for å oppdatere `front_design_progress`.
//
// Designet for å være idempotent og defensivt: når fronten ikke svarer
// (mest sannsynlig fordi hello-front-serveren ikke er oppe i denne
// runtime-en) returneres et resultat med `scanned: 0` istedenfor å
// kaste. Det gjør at cron-jobben ikke kollapser på CI eller før første
// front er provisjonert.
//
// SSRF-vern: front.domain er i utgangspunktet noe en admin har satt,
// men cron-jobben kjører med superadmin-privilegier og en kompromittert
// domain-streng kunne ellers blitt brukt til å ramme interne tjenester.
// `isAllowedScanUrl()` håndhever derfor en allowlist:
//   - lokal hello-front-base (HELLO_FRONT_URL eller localhost:5000)
//   - eksplisitt allowlist via DESIGN_SCAN_ALLOWED_HOSTS (komma-separert)
//   - aldri http:// (utenom localhost), aldri private/IP-literal hosts
//   - aldri .internal-suffiks
import { db } from "../db";
import { and, eq } from "drizzle-orm";
import * as net from "node:net";
import {
  fronts,
  frontDesignProgress,
  type FrontDesignProgressStatus,
} from "@shared/schema";
import { logger } from "../logger";

const TAG = "DesignProgressScanner";

export interface ParsedSlot {
  surface: string;
  slotId: string;
  status: FrontDesignProgressStatus;
}

export interface ScanResult {
  frontId: string;
  scanned: number;
  inserted: number;
  updated: number;
  unchanged: number;
  error: string | null;
}

// ---------------------------------------------------------------------
// Pure helpers (testbare uten DB / nettverk).
// ---------------------------------------------------------------------

/**
 * Plukker ut alle `data-design-slot` + `data-design-status`-elementer
 * fra et HTML-dokument. Bruker enkel regex (ingen DOM-parser) fordi
 * front-serveren skal markere slots eksplisitt og vi vil ikke dra inn
 * jsdom for én cron-jobb.
 *
 * `surface`-attributtet er valgfritt; hvis utelatt brukes `slotId` som
 * fallback (f.eks. `block:hero` → surface=`block:hero`).
 */
export function parseDesignSlots(html: string): ParsedSlot[] {
  if (!html) return [];
  const out: ParsedSlot[] = [];
  // Matcher åpningstagger som inneholder data-design-slot og evt
  // data-design-status og data-design-surface (rekkefølgen er fri).
  const tagRegex = /<[^>]*\bdata-design-slot=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((m = tagRegex.exec(html)) !== null) {
    const tag = m[0];
    const slotId = m[1];
    const statusMatch = /data-design-status=["']([^"']+)["']/i.exec(tag);
    const surfaceMatch = /data-design-surface=["']([^"']+)["']/i.exec(tag);
    const status = (statusMatch?.[1] ?? "placeholder").toLowerCase();
    const surface = surfaceMatch?.[1] ?? slotId;
    const normalizedStatus: FrontDesignProgressStatus =
      status === "configured" ? "configured" : "placeholder";
    const key = `${surface}::${slotId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ surface, slotId, status: normalizedStatus });
  }
  return out;
}

/**
 * Sammenligner eksisterende rader med nylig parsede slots og bestemmer
 * hva som skal settes inn / oppdateres. Idempotent: kjøre to ganger på
 * samme input gir 0 endringer i andre runde.
 */
export function diffScanResult(
  existing: { surface: string; slotId: string; status: FrontDesignProgressStatus }[],
  parsed: ParsedSlot[],
): {
  inserts: ParsedSlot[];
  updates: ParsedSlot[];
  unchanged: ParsedSlot[];
} {
  const map = new Map<string, FrontDesignProgressStatus>();
  for (const e of existing) map.set(`${e.surface}::${e.slotId}`, e.status);
  const inserts: ParsedSlot[] = [];
  const updates: ParsedSlot[] = [];
  const unchanged: ParsedSlot[] = [];
  for (const p of parsed) {
    const key = `${p.surface}::${p.slotId}`;
    const prev = map.get(key);
    if (prev === undefined) inserts.push(p);
    else if (prev !== p.status) updates.push(p);
    else unchanged.push(p);
  }
  return { inserts, updates, unchanged };
}

export interface FrontProgressRow {
  surface: string;
  slotId: string;
  status: FrontDesignProgressStatus;
}

export interface FrontProgressSummary {
  frontId: string;
  total: number;
  configured: number;
  placeholder: number;
  percent: number;
  pill: "ready" | "needs-work" | "empty-skin";
}

export function computeStatusPill(percent: number): FrontProgressSummary["pill"] {
  if (percent >= 90) return "ready";
  if (percent >= 50) return "needs-work";
  return "empty-skin";
}

export function summarizeFrontProgress(
  frontId: string,
  rows: FrontProgressRow[],
): FrontProgressSummary {
  const total = rows.length;
  const configured = rows.filter((r) => r.status === "configured").length;
  const placeholder = total - configured;
  const percent = total === 0 ? 0 : Math.round((configured / total) * 100);
  return {
    frontId,
    total,
    configured,
    placeholder,
    percent,
    pill: computeStatusPill(percent),
  };
}

export function aggregateOverallPercent(
  summaries: { total: number; configured: number }[],
): number {
  const total = summaries.reduce((s, x) => s + x.total, 0);
  const configured = summaries.reduce((s, x) => s + x.configured, 0);
  if (total === 0) return 0;
  return Math.round((configured / total) * 100);
}

// ---------------------------------------------------------------------
// Skann-implementasjon (krever DB + fetch).
// ---------------------------------------------------------------------

interface FrontLite {
  id: string;
  slug: string;
  domain: string | null;
}

function localHelloFrontBase(): string {
  return process.env.HELLO_FRONT_URL ?? "http://localhost:5000";
}

/**
 * SSRF-guard: returnerer true hvis URL-en peker på den lokale
 * hello-front-basen, eller en host som eksplisitt er listet i
 * DESIGN_SCAN_ALLOWED_HOSTS. Alt annet — inkludert private IP-literaler,
 * .internal-suffikser og http:// for ikke-lokale targets — avvises.
 *
 * Eksportert for tester.
 */
export function isAllowedScanUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;

  // Den lokale hello-front-basen er alltid OK (samme prosess).
  try {
    const localBase = new URL(localHelloFrontBase());
    if (parsed.host === localBase.host) return true;
  } catch {
    // ignore
  }

  // Avvis IP-literaler og .internal-suffiks unconditionally.
  const host = parsed.hostname;
  if (net.isIP(host)) return false;
  if (host === "localhost") return false; // håndteres bare via HELLO_FRONT_URL
  if (host.endsWith(".internal") || host.endsWith(".local")) return false;

  // Krev https for alt utenfor lokal-base.
  if (parsed.protocol !== "https:") return false;

  // Eksplisitt allowlist (per-host, ikke prefiks-match).
  const allowed = new Set(
    (process.env.DESIGN_SCAN_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  return allowed.has(host.toLowerCase());
}

export function buildScanUrl(front: FrontLite): string {
  const base = front.domain
    ? front.domain.startsWith("http")
      ? front.domain
      : `https://${front.domain}`
    : localHelloFrontBase();
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}design=1`;
}

async function fetchFrontHtml(front: FrontLite, opts?: { quiet?: boolean }): Promise<string | null> {
  const url = buildScanUrl(front);
  const quiet = opts?.quiet === true;
  if (!isAllowedScanUrl(url)) {
    // Vanlig tilstand for inaktive/test-fronter uten gyldig domene — i quiet-modus
    // (planlagt skann) hopper vi over uten å spamme loggen. Synlig kun ved
    // eksplisitt brukerutløst skann (API).
    if (!quiet) logger.warn(TAG, `SSRF-guard: nektet skanning av ${front.slug}`, { url });
    return null;
  }
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { "User-Agent": "MatrixCore-DesignScanner/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      if (!quiet) logger.warn(TAG, `Front ${front.slug} responded ${res.status}`);
      return null;
    }
    return await res.text();
  } catch (e: unknown) {
    // Nettverks-/timeout-feil for fronter med stale domener er forventet
    // og logges på info-nivå i quiet-modus så ekte warns ikke drukner.
    if (quiet) {
      logger.info(TAG, `Skipped ${front.slug} (unreachable)`);
    } else {
      logger.warn(TAG, `Fetch failed for ${front.slug}`, { error: String(e) });
    }
    return null;
  }
}

export async function applyScanResult(
  frontId: string,
  parsed: ParsedSlot[],
  updatedBy: string | null = null,
): Promise<ScanResult> {
  const existing = (await db
    .select({
      surface: frontDesignProgress.surface,
      slotId: frontDesignProgress.slotId,
      status: frontDesignProgress.status,
    })
    .from(frontDesignProgress)
    .where(eq(frontDesignProgress.frontId, frontId))) as {
    surface: string;
    slotId: string;
    status: FrontDesignProgressStatus;
  }[];

  const { inserts, updates, unchanged } = diffScanResult(existing, parsed);

  for (const p of inserts) {
    await db.insert(frontDesignProgress).values({
      frontId,
      surface: p.surface,
      slotId: p.slotId,
      status: p.status,
      updatedBy,
    });
  }
  for (const p of updates) {
    await db
      .update(frontDesignProgress)
      .set({ status: p.status, updatedBy, updatedAt: new Date() })
      .where(
        and(
          eq(frontDesignProgress.frontId, frontId),
          eq(frontDesignProgress.surface, p.surface),
          eq(frontDesignProgress.slotId, p.slotId),
        ),
      );
  }

  return {
    frontId,
    scanned: parsed.length,
    inserted: inserts.length,
    updated: updates.length,
    unchanged: unchanged.length,
    error: null,
  };
}

export async function scanFront(
  front: FrontLite,
  updatedBy: string | null = null,
  opts?: { quiet?: boolean },
): Promise<ScanResult> {
  const html = await fetchFrontHtml(front, opts);
  if (html === null) {
    return {
      frontId: front.id,
      scanned: 0,
      inserted: 0,
      updated: 0,
      unchanged: 0,
      error: "fetch_failed",
    };
  }
  const parsed = parseDesignSlots(html);
  return applyScanResult(front.id, parsed, updatedBy);
}

export async function scanDesignProgress(
  opts?: { frontIds?: string[]; updatedBy?: string | null; quiet?: boolean },
): Promise<ScanResult[]> {
  const allFronts = (await db
    .select({ id: fronts.id, slug: fronts.slug, domain: fronts.domain })
    .from(fronts)
    .where(eq(fronts.isActive, true))) as FrontLite[];
  const target = opts?.frontIds?.length
    ? allFronts.filter((f) => opts.frontIds!.includes(f.id))
    : allFronts;
  const out: ScanResult[] = [];
  for (const f of target) {
    out.push(await scanFront(f, opts?.updatedBy ?? null, { quiet: opts?.quiet === true }));
  }
  return out;
}

/**
 * Skrive et enkelt "configured"-merke fra publiserings-løypa
 * (LandingsBygger / ConversionConfigEditor). Idempotent: oppretter raden
 * hvis den ikke finnes, oppdaterer status hvis den finnes.
 */
export async function markSlotConfigured(input: {
  frontId: string;
  surface: string;
  slotId: string;
  updatedBy?: string | null;
}): Promise<void> {
  await applyScanResult(
    input.frontId,
    [{ surface: input.surface, slotId: input.slotId, status: "configured" }],
    input.updatedBy ?? null,
  );
}
