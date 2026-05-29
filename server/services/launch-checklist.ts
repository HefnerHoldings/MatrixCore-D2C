// Task #3097 — Lansering-klar sjekkliste.
// Task #3103 — Probes som verifiserer at secrets faktisk virker.
//
// Samler alle prod-krav i én tjeneste som rapporterer status per rad.
// Brukes både av admin-UI (live-status) og boot-loggen (sammendrag).
//
// Status:
//   ok    — kravet er oppfylt
//   warn  — ikke-blokkerende mangel (anbefalt, men ikke kritisk)
//   crit  — blokkerer prod-launch
//
// Severity-feltet skiller "blokker" (må fikses før go-live) fra
// "advarsel" (bør fikses, men lansering kan skje).
import { db } from "../db";
import { sql } from "drizzle-orm";

export type LaunchStatus = "ok" | "warn" | "crit";
export type LaunchSeverity = "blocker" | "warning" | "info";

export interface ProbeResult {
  ok: boolean;
  latencyMs: number;
  detail?: string;
  provedAt: string;
}

export interface LaunchCheckRow {
  id: string;
  category: string;
  label: string;
  status: LaunchStatus;
  severity: LaunchSeverity;
  detail: string;
  hint: string;
  docLink?: string;
  probe?: ProbeResult;
}

export interface LaunchChecklistSummary {
  generatedAt: string;
  rows: LaunchCheckRow[];
  totals: {
    ok: number;
    warn: number;
    crit: number;
    blockers: number;
  };
}

// --- Probe cache (in-memory, 60 s TTL) ---
const PROBE_TTL_MS = 60_000;
interface CacheEntry {
  result: ProbeResult;
  expiresAt: number;
}
const probeCache = new Map<string, CacheEntry>();

function getCached(id: string): ProbeResult | null {
  const entry = probeCache.get(id);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    probeCache.delete(id);
    return null;
  }
  return entry.result;
}

function setCache(id: string, result: ProbeResult): void {
  probeCache.set(id, { result, expiresAt: Date.now() + PROBE_TTL_MS });
}

async function runProbe(id: string, fn: () => Promise<ProbeResult>): Promise<ProbeResult> {
  const cached = getCached(id);
  if (cached) return cached;
  const result = await fn();
  setCache(id, result);
  return result;
}

// --- Individual probe functions ---

async function probePostgres(): Promise<ProbeResult> {
  const t0 = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    return { ok: true, latencyMs: Date.now() - t0, detail: "SELECT 1 OK", provedAt: new Date().toISOString() };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      detail: `Tilkobling feilet: ${err instanceof Error ? err.message : String(err)}`,
      provedAt: new Date().toISOString(),
    };
  }
}

async function probeResend(): Promise<ProbeResult> {
  const key = process.env.RESEND_API_KEY || "";
  if (!key) return { ok: false, latencyMs: 0, detail: "Nøkkel ikke satt", provedAt: new Date().toISOString() };
  const t0 = Date.now();
  try {
    const resp = await fetch("https://api.resend.com/api-keys", {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8_000),
    });
    const lat = Date.now() - t0;
    if (resp.ok) return { ok: true, latencyMs: lat, detail: "API-nøkkel validert (200 OK)", provedAt: new Date().toISOString() };
    if (resp.status === 401 || resp.status === 403)
      return { ok: false, latencyMs: lat, detail: `Nøkkel avvist av Resend (HTTP ${resp.status})`, provedAt: new Date().toISOString() };
    return { ok: false, latencyMs: lat, detail: `Uventet HTTP ${resp.status} fra Resend`, provedAt: new Date().toISOString() };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      detail: `Nettverks-feil: ${err instanceof Error ? err.message : String(err)}`,
      provedAt: new Date().toISOString(),
    };
  }
}

async function probeOpenAI(): Promise<ProbeResult> {
  const key = process.env.OPENAI_API_KEY || "";
  if (!key) return { ok: false, latencyMs: 0, detail: "Nøkkel ikke satt", provedAt: new Date().toISOString() };
  const t0 = Date.now();
  try {
    const resp = await fetch("https://api.openai.com/v1/models?limit=1", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8_000),
    });
    const lat = Date.now() - t0;
    if (resp.ok) return { ok: true, latencyMs: lat, detail: "API-nøkkel validert (200 OK)", provedAt: new Date().toISOString() };
    if (resp.status === 401)
      return { ok: false, latencyMs: lat, detail: `Nøkkel avvist av OpenAI (HTTP 401 — feil eller utløpt nøkkel)`, provedAt: new Date().toISOString() };
    return { ok: false, latencyMs: lat, detail: `Uventet HTTP ${resp.status} fra OpenAI`, provedAt: new Date().toISOString() };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      detail: `Nettverks-feil: ${err instanceof Error ? err.message : String(err)}`,
      provedAt: new Date().toISOString(),
    };
  }
}

async function probeAnthropic(): Promise<ProbeResult> {
  const key = process.env.ANTHROPIC_API_KEY || "";
  if (!key) return { ok: false, latencyMs: 0, detail: "Nøkkel ikke satt", provedAt: new Date().toISOString() };
  const t0 = Date.now();
  try {
    const resp = await fetch("https://api.anthropic.com/v1/models", {
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      signal: AbortSignal.timeout(8_000),
    });
    const lat = Date.now() - t0;
    if (resp.ok) return { ok: true, latencyMs: lat, detail: "API-nøkkel validert (200 OK)", provedAt: new Date().toISOString() };
    if (resp.status === 401 || resp.status === 403)
      return { ok: false, latencyMs: lat, detail: `Nøkkel avvist av Anthropic (HTTP ${resp.status})`, provedAt: new Date().toISOString() };
    return { ok: false, latencyMs: lat, detail: `Uventet HTTP ${resp.status} fra Anthropic`, provedAt: new Date().toISOString() };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      detail: `Nettverks-feil: ${err instanceof Error ? err.message : String(err)}`,
      provedAt: new Date().toISOString(),
    };
  }
}

function probeVapid(): ProbeResult {
  const pub = process.env.VAPID_PUBLIC_KEY || "";
  const priv = process.env.VAPID_PRIVATE_KEY || "";
  const base64url = /^[A-Za-z0-9_-]+$/;
  if (!pub || !priv) return { ok: false, latencyMs: 0, detail: "En eller begge VAPID-nøkler mangler", provedAt: new Date().toISOString() };
  if (!base64url.test(pub)) return { ok: false, latencyMs: 0, detail: "VAPID_PUBLIC_KEY er ikke gyldig base64url", provedAt: new Date().toISOString() };
  if (!base64url.test(priv)) return { ok: false, latencyMs: 0, detail: "VAPID_PRIVATE_KEY er ikke gyldig base64url", provedAt: new Date().toISOString() };
  if (pub.length < 60) return { ok: false, latencyMs: 0, detail: `VAPID_PUBLIC_KEY ser for kort ut (${pub.length} tegn, forventet ≥ 87)`, provedAt: new Date().toISOString() };
  return { ok: true, latencyMs: 0, detail: "Begge VAPID-nøkler er gyldig base64url-format", provedAt: new Date().toISOString() };
}

function probeFcm(): ProbeResult {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON || "";
  if (!raw) return { ok: false, latencyMs: 0, detail: "FCM_SERVICE_ACCOUNT_JSON ikke satt", provedAt: new Date().toISOString() };
  try {
    const parsed = JSON.parse(raw);
    const required = ["project_id", "private_key", "client_email", "type"];
    const missing = required.filter((k) => !parsed[k]);
    if (missing.length > 0)
      return { ok: false, latencyMs: 0, detail: `Manglende felt i service-account JSON: ${missing.join(", ")}`, provedAt: new Date().toISOString() };
    if (parsed.type !== "service_account")
      return { ok: false, latencyMs: 0, detail: `Feil JSON-type: "${parsed.type}" (forventet "service_account")`, provedAt: new Date().toISOString() };
    return {
      ok: true,
      latencyMs: 0,
      detail: `Service-account JSON gyldig (project: ${parsed.project_id})`,
      provedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: 0,
      detail: `JSON-parse feilet: ${err instanceof Error ? err.message : String(err)}`,
      provedAt: new Date().toISOString(),
    };
  }
}

function probeApns(): ProbeResult {
  const key = process.env.APNS_AUTH_KEY || "";
  const keyId = process.env.APNS_KEY_ID || "";
  const teamId = process.env.APNS_TEAM_ID || "";
  if (!key || !keyId || !teamId)
    return { ok: false, latencyMs: 0, detail: "En eller flere APNS_*-variabler mangler (AUTH_KEY, KEY_ID, TEAM_ID)", provedAt: new Date().toISOString() };
  const normalized = key.replace(/\\n/g, "\n");
  const hasPemHeader = normalized.includes("-----BEGIN PRIVATE KEY-----") || normalized.includes("-----BEGIN EC PRIVATE KEY-----");
  const hasPemFooter = normalized.includes("-----END PRIVATE KEY-----") || normalized.includes("-----END EC PRIVATE KEY-----");
  if (!hasPemHeader || !hasPemFooter)
    return { ok: false, latencyMs: 0, detail: "APNS_AUTH_KEY mangler gyldig PEM-header/footer", provedAt: new Date().toISOString() };
  if (!/^[A-Z0-9]{10}$/.test(keyId))
    return { ok: false, latencyMs: 0, detail: `APNS_KEY_ID ser ugyldig ut: "${keyId}" (forventet 10 store bokstaver/tall)`, provedAt: new Date().toISOString() };
  if (!/^[A-Z0-9]{10}$/.test(teamId))
    return { ok: false, latencyMs: 0, detail: `APNS_TEAM_ID ser ugyldig ut: "${teamId}" (forventet 10 store bokstaver/tall)`, provedAt: new Date().toISOString() };
  return { ok: true, latencyMs: 0, detail: `PEM-format OK, KEY_ID=${keyId}, TEAM_ID=${teamId}`, provedAt: new Date().toISOString() };
}

// --- Helpers ---

function envPresent(name: string): boolean {
  const v = process.env[name];
  return typeof v === "string" && v.trim().length > 0;
}

function isProd(): boolean {
  return process.env.NODE_ENV === "production";
}

function prodOnlyCrit(missing: boolean): LaunchStatus {
  if (!missing) return "ok";
  return isProd() ? "crit" : "warn";
}

async function countNotificationConnectors(): Promise<{ fcm: number; apns: number; web_push: number }> {
  try {
    const rows = await db.execute<{ provider: string; n: number }>(sql`
      SELECT provider, COUNT(*)::int AS n
      FROM connectors_installed
      WHERE kind = 'notification'
      GROUP BY provider
    `);
    const out = { fcm: 0, apns: 0, web_push: 0 };
    for (const r of (rows as unknown as { rows?: Array<{ provider: string; n: number }> }).rows
      ?? (rows as unknown as Array<{ provider: string; n: number }>)) {
      if (r.provider === "fcm") out.fcm = Number(r.n) || 0;
      else if (r.provider === "apns") out.apns = Number(r.n) || 0;
      else if (r.provider === "web_push") out.web_push = Number(r.n) || 0;
    }
    return out;
  } catch {
    return { fcm: 0, apns: 0, web_push: 0 };
  }
}

// Felles hjelper: legg til probe på rad og downgrade status hvis probe feiler
function applyProbe(row: LaunchCheckRow, probe: ProbeResult): LaunchCheckRow {
  const updated = { ...row, probe };
  // Hvis probe feiler og rad var "ok" basert på env-sjekk alene,
  // downgrade til crit (blocker) eller warn (warning/info)
  if (!probe.ok && row.status === "ok") {
    updated.status = row.severity === "blocker" ? "crit" : "warn";
    updated.detail = `${row.detail} — Probe feilet: ${probe.detail ?? "ukjent feil"}`;
  }
  return updated;
}

export async function buildLaunchChecklist(withProbes = false): Promise<LaunchChecklistSummary> {
  const rawRows: LaunchCheckRow[] = [];

  // ----- Database -----
  {
    const ok = envPresent("POSTGRES_URL") || envPresent("DATABASE_URL");
    rawRows.push({
      id: "postgres-url",
      category: "Database",
      label: "POSTGRES_URL",
      status: ok ? "ok" : "crit",
      severity: "blocker",
      detail: ok ? "Database-tilkobling konfigurert." : "Mangler — admin starter ikke uten.",
      hint: "Sett POSTGRES_URL (eller DATABASE_URL) i miljø-variabler.",
    });
  }

  // ----- Cache transport -----
  {
    const v = (process.env.CACHE_TRANSPORT || "memory").toLowerCase();
    const okForProd = v === "postgres-notify";
    const status: LaunchStatus = okForProd ? "ok" : prodOnlyCrit(true);
    rawRows.push({
      id: "cache-transport",
      category: "Deploy",
      label: "CACHE_TRANSPORT=postgres-notify",
      status,
      severity: "blocker",
      detail: okForProd
        ? `Sett til "${v}" — cross-node cache-invalidering aktiv.`
        : `Nåværende verdi: "${v}". Multi-node payment-bus brytes uten postgres-notify.`,
      hint: 'Wrap deploy-`run` i .replit med: bash -c "CACHE_TRANSPORT=postgres-notify node ./dist/index.cjs".',
    });
  }

  // ----- AI -----
  {
    const anth = envPresent("ANTHROPIC_API_KEY");
    rawRows.push({
      id: "anthropic-key",
      category: "AI",
      label: "ANTHROPIC_API_KEY",
      status: anth ? "ok" : "warn",
      severity: "warning",
      detail: anth ? "Claude-tilkobling tilgjengelig." : "Claude-funksjoner faller tilbake/avskrus.",
      hint: "Sett ANTHROPIC_API_KEY for Claude-baserte generatorer.",
    });
    const oai = envPresent("OPENAI_API_KEY");
    rawRows.push({
      id: "openai-key",
      category: "AI",
      label: "OPENAI_API_KEY",
      status: oai ? "ok" : "warn",
      severity: "warning",
      detail: oai ? "OpenAI-tilkobling tilgjengelig." : "GPT-4o-funksjoner faller tilbake.",
      hint: "Sett OPENAI_API_KEY for GPT-4o-baserte tjenester.",
    });
  }

  // ----- Kommunikasjon -----
  {
    const resend = envPresent("RESEND_API_KEY");
    rawRows.push({
      id: "resend-key",
      category: "Kommunikasjon",
      label: "RESEND_API_KEY",
      status: resend ? "ok" : "warn",
      severity: "warning",
      detail: resend ? "Transaksjons-e-post aktiv." : "E-post-utsendelse er deaktivert.",
      hint: "Sett RESEND_API_KEY for å sende e-post via Resend.",
    });
    const rwh = envPresent("RESEND_WEBHOOK_SECRET");
    rawRows.push({
      id: "resend-webhook-secret",
      category: "Kommunikasjon",
      label: "RESEND_WEBHOOK_SECRET",
      status: rwh ? "ok" : prodOnlyCrit(true),
      severity: "blocker",
      detail: rwh
        ? "Resend-webhooks signaturverifiseres."
        : "Webhook-leveranser kan ikke verifiseres — fail-closed i prod.",
      hint: "Sett RESEND_WEBHOOK_SECRET (samme verdi som i Resend-dashboardet).",
    });
  }

  // ----- Betaling -----
  {
    const stripe = envPresent("STRIPE_WEBHOOK_SECRET");
    rawRows.push({
      id: "stripe-webhook-secret",
      category: "Betaling",
      label: "STRIPE_WEBHOOK_SECRET",
      status: stripe ? "ok" : "warn",
      severity: "warning",
      detail: stripe
        ? "Stripe-webhooks signaturverifiseres."
        : "Hvis Stripe brukes: webhooks vil avvises uten secret.",
      hint: "Sett STRIPE_WEBHOOK_SECRET om Stripe er aktiv PSP (primær config i payment_providers).",
    });
    const klarna = envPresent("KLARNA_WEBHOOK_SECRET");
    rawRows.push({
      id: "klarna-webhook-secret",
      category: "Betaling",
      label: "KLARNA_WEBHOOK_SECRET",
      status: klarna ? "ok" : "warn",
      severity: "warning",
      detail: klarna
        ? "Klarna-bearer-token konfigurert."
        : "Klarna har ingen signering — krever delt bearer-token.",
      hint: "Sett KLARNA_WEBHOOK_SECRET (delt bearer mot Klarna).",
    });
  }

  // ----- CORS -----
  {
    const raw = (process.env.STOREFRONT_ALLOWED_ORIGINS || "").trim();
    const list = raw.split(",").map((s) => s.trim()).filter(Boolean);
    const empty = list.length === 0;
    rawRows.push({
      id: "storefront-allowed-origins",
      category: "CORS",
      label: "STOREFRONT_ALLOWED_ORIGINS",
      status: empty ? prodOnlyCrit(true) : "ok",
      severity: "blocker",
      detail: empty
        ? "Tom liste — fail-closed i prod, ingen storefront-origin får svar."
        : `${list.length} origin(s) tillatt: ${list.slice(0, 3).join(", ")}${list.length > 3 ? "…" : ""}`,
      hint: "Sett STOREFRONT_ALLOWED_ORIGINS som komma-liste over godkjente storefront-URLer.",
    });
  }

  // ----- RLS -----
  {
    const enforced = process.env.RLS_ENFORCED === "true";
    rawRows.push({
      id: "rls-enforced",
      category: "Sikkerhet",
      label: "RLS_ENFORCED",
      status: enforced ? "ok" : prodOnlyCrit(true),
      severity: "blocker",
      detail: enforced
        ? "Row-Level-Security håndheves (FORCE) for tenant-isolerte tabeller."
        : "RLS er permissiv — tenant-isolasjon avhenger av app-laget.",
      hint: "Sett RLS_ENFORCED=true når tenant-policy er verifisert. Runbook: docs/architecture/17-tenant-rls-runbook.md.",
      docLink: "docs/architecture/17-tenant-rls-runbook.md",
    });
  }

  // ----- Push (system-default + per-tenant overrides) -----
  {
    const vapid = envPresent("VAPID_PUBLIC_KEY") && envPresent("VAPID_PRIVATE_KEY");
    const fcm = envPresent("FCM_SERVICE_ACCOUNT_JSON");
    const apns =
      envPresent("APNS_AUTH_KEY") && envPresent("APNS_KEY_ID") && envPresent("APNS_TEAM_ID");
    const conn = await countNotificationConnectors();
    const anyChannel = vapid || fcm || apns || conn.fcm + conn.apns + conn.web_push > 0;
    rawRows.push({
      id: "push-config",
      category: "Push",
      label: "Push-sertifikater (FCM/APNS/Web-push)",
      status: anyChannel ? "ok" : "warn",
      severity: "warning",
      detail: anyChannel
        ? `System-default: VAPID=${vapid ? "ja" : "nei"}, FCM=${fcm ? "ja" : "nei"}, APNS=${apns ? "ja" : "nei"}. ` +
          `Per-tenant overrides: FCM=${conn.fcm}, APNS=${conn.apns}, Web-push=${conn.web_push}.`
        : "Ingen push-kanal konfigurert — push-varslinger vil ikke leveres.",
      hint: "Sett VAPID_*, FCM_SERVICE_ACCOUNT_JSON eller APNS_*; eller registrer per-tenant via Connectors-installed.",
    });

    // Separate detaljerte push-rader (kun probe-kandidater)
    if (vapid) {
      rawRows.push({
        id: "vapid-format",
        category: "Push",
        label: "VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (format)",
        status: "ok",
        severity: "warning",
        detail: "VAPID-nøkler satt.",
        hint: "Nøklene må være gyldig base64url (generert med web-push-bibliotek).",
      });
    }
    if (fcm) {
      rawRows.push({
        id: "fcm-json",
        category: "Push",
        label: "FCM_SERVICE_ACCOUNT_JSON (format)",
        status: "ok",
        severity: "warning",
        detail: "FCM service-account JSON satt.",
        hint: "JSON må inneholde project_id, private_key, client_email og type=service_account.",
      });
    }
    if (apns) {
      rawRows.push({
        id: "apns-format",
        category: "Push",
        label: "APNS_AUTH_KEY / APNS_KEY_ID / APNS_TEAM_ID (format)",
        status: "ok",
        severity: "warning",
        detail: "APNS-variabler satt.",
        hint: "AUTH_KEY må være gyldig PEM (.p8), KEY_ID og TEAM_ID må være 10-tegns alfanumeriske strenger.",
      });
    }
  }

  // ----- Admin-passord -----
  {
    const pwd = process.env.ADMIN_PASSWORD || "";
    const looksWeak =
      pwd.length === 0 ||
      /^(admin|password|changeme|matrix(core)?|12345?6?|hefner)$/i.test(pwd) ||
      pwd.length < 12;
    rawRows.push({
      id: "admin-password",
      category: "Sikkerhet",
      label: "ADMIN_PASSWORD",
      status: looksWeak ? prodOnlyCrit(true) : "ok",
      severity: "blocker",
      detail: looksWeak
        ? pwd.length === 0
          ? "Ikke satt — admin-seed hopper over og default-bruker eksisterer ikke."
          : "Ser ut til å være kort/forutsigbart (<12 tegn eller kjent default)."
        : "Satt og avviker fra kjente defaults.",
      hint: "Velg et langt, unikt passord (≥ 12 tegn). Endre i Replit-env-pane og restart.",
    });
  }

  // ----- Kjør probes parallelt hvis forespurt -----
  let rows = rawRows;
  if (withProbes) {
    const probeMap = new Map<string, ProbeResult>();

    const probeJobs: Array<Promise<void>> = [
      runProbe("postgres-url", probePostgres).then((r) => { probeMap.set("postgres-url", r); }),
      runProbe("resend-key", probeResend).then((r) => { probeMap.set("resend-key", r); }),
      runProbe("openai-key", probeOpenAI).then((r) => { probeMap.set("openai-key", r); }),
      runProbe("anthropic-key", probeAnthropic).then((r) => { probeMap.set("anthropic-key", r); }),
      runProbe("vapid-format", async () => probeVapid()).then((r) => { probeMap.set("vapid-format", r); }),
      runProbe("fcm-json", async () => probeFcm()).then((r) => { probeMap.set("fcm-json", r); }),
      runProbe("apns-format", async () => probeApns()).then((r) => { probeMap.set("apns-format", r); }),
    ];

    await Promise.allSettled(probeJobs);

    rows = rawRows.map((row) => {
      const probe = probeMap.get(row.id);
      if (!probe) return row;
      return applyProbe(row, probe);
    });
  }

  // ----- Sammendrag -----
  const totals = rows.reduce(
    (acc, r) => {
      acc[r.status] += 1;
      if (r.severity === "blocker" && r.status === "crit") acc.blockers += 1;
      return acc;
    },
    { ok: 0, warn: 0, crit: 0, blockers: 0 },
  );

  return {
    generatedAt: new Date().toISOString(),
    rows,
    totals,
  };
}

// Brukt fra server/index.ts ved oppstart. Fail-loud, ikke fail-fast:
// prosessen starter alltid, men logger en tydelig oppsummering med
// fargekoder i stderr slik at on-call ser kritiske mangler.
// Kjører probes ved boot slik at boot-loggen aldri sier OK
// for en secret som faktisk feiler.
export async function logLaunchChecklistOnBoot(): Promise<void> {
  try {
    const summary = await buildLaunchChecklist(true);
    const { ok, warn, crit, blockers } = summary.totals;
    const header = `[launch-checklist] ${ok} ok · ${warn} warn · ${crit} crit (${blockers} blocker(s))`;
    if (crit > 0) {
      // eslint-disable-next-line no-console
      console.error(`\x1b[31m${header}\x1b[0m`);
      for (const r of summary.rows.filter((x) => x.status === "crit")) {
        const probeNote = r.probe && !r.probe.ok ? ` [probe feilet: ${r.probe.detail}]` : "";
        // eslint-disable-next-line no-console
        console.error(`  \x1b[31m✖ ${r.label}\x1b[0m — ${r.detail}${probeNote}`);
      }
    } else if (warn > 0) {
      // eslint-disable-next-line no-console
      console.warn(`\x1b[33m${header}\x1b[0m`);
      for (const r of summary.rows.filter((x) => x.status === "warn" && x.probe && !x.probe.ok)) {
        // eslint-disable-next-line no-console
        console.warn(`  \x1b[33m⚠ ${r.label}\x1b[0m — probe feilet: ${r.probe!.detail}`);
      }
    } else {
      // eslint-disable-next-line no-console
      console.log(`\x1b[32m${header}\x1b[0m`);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("[launch-checklist] kunne ikke bygges:", err instanceof Error ? err.message : err);
  }
}
