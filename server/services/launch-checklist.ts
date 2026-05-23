// Task #3097 — Lansering-klar sjekkliste.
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

export interface LaunchCheckRow {
  id: string;
  category: string;
  label: string;
  status: LaunchStatus;
  severity: LaunchSeverity;
  detail: string;
  hint: string;
  docLink?: string;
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

function envPresent(name: string): boolean {
  const v = process.env[name];
  return typeof v === "string" && v.trim().length > 0;
}

function isProd(): boolean {
  return process.env.NODE_ENV === "production";
}

// Hjelper: bygg en rad der status downgrades til "warn" utenfor prod
// hvis kravet bare gjelder ekte deploy (CACHE_TRANSPORT, CORS, etc.).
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

export async function buildLaunchChecklist(): Promise<LaunchChecklistSummary> {
  const rows: LaunchCheckRow[] = [];

  // ----- Database -----
  {
    const ok = envPresent("POSTGRES_URL") || envPresent("DATABASE_URL");
    rows.push({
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
    rows.push({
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
    rows.push({
      id: "anthropic-key",
      category: "AI",
      label: "ANTHROPIC_API_KEY",
      status: anth ? "ok" : "warn",
      severity: "warning",
      detail: anth ? "Claude-tilkobling tilgjengelig." : "Claude-funksjoner faller tilbake/avskrus.",
      hint: "Sett ANTHROPIC_API_KEY for Claude-baserte generatorer.",
    });
    const oai = envPresent("OPENAI_API_KEY");
    rows.push({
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
    rows.push({
      id: "resend-key",
      category: "Kommunikasjon",
      label: "RESEND_API_KEY",
      status: resend ? "ok" : "warn",
      severity: "warning",
      detail: resend ? "Transaksjons-e-post aktiv." : "E-post-utsendelse er deaktivert.",
      hint: "Sett RESEND_API_KEY for å sende e-post via Resend.",
    });
    const rwh = envPresent("RESEND_WEBHOOK_SECRET");
    rows.push({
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
    rows.push({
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
    rows.push({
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
    rows.push({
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
    rows.push({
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
    rows.push({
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
  }

  // ----- Admin-passord -----
  {
    const pwd = process.env.ADMIN_PASSWORD || "";
    const looksWeak =
      pwd.length === 0 ||
      /^(admin|password|changeme|matrix(core)?|12345?6?|hefner)$/i.test(pwd) ||
      pwd.length < 12;
    rows.push({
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
export async function logLaunchChecklistOnBoot(): Promise<void> {
  try {
    const summary = await buildLaunchChecklist();
    const { ok, warn, crit, blockers } = summary.totals;
    const header = `[launch-checklist] ${ok} ok · ${warn} warn · ${crit} crit (${blockers} blocker(s))`;
    if (crit > 0) {
      // eslint-disable-next-line no-console
      console.error(`\x1b[31m${header}\x1b[0m`);
      for (const r of summary.rows.filter((x) => x.status === "crit")) {
        // eslint-disable-next-line no-console
        console.error(`  \x1b[31m✖ ${r.label}\x1b[0m — ${r.detail}`);
      }
    } else if (warn > 0) {
      // eslint-disable-next-line no-console
      console.warn(`\x1b[33m${header}\x1b[0m`);
    } else {
      // eslint-disable-next-line no-console
      console.log(`\x1b[32m${header}\x1b[0m`);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("[launch-checklist] kunne ikke bygges:", err instanceof Error ? err.message : err);
  }
}
