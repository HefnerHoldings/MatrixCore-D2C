// Task #1135 — Modernisering av Nettbutikk-dashboard.
//
// Samler endepunktene som gir EcomKommandoSentral en moderne, automatisk
// og proaktiv opplevelse:
//
//   GET  /api/admin/dashboard/forecast-today      — forventet i dag fra siste prognose
//   GET  /api/admin/dashboard/anomaly-baseline    — 28-dagers baseline + z-score for KPI
//   GET  /api/admin/dashboard/morning-brief       — daglig AI-oppsummering (cachet i site_settings)
//   GET  /api/admin/dashboard/ai-actions-today    — copilot-handlinger utført siste 24t
//   GET  /api/admin/dashboard/proactive-insights  — fallback-innsikt (≥3) basert på ekte data
//   GET  /api/admin/dashboard/stream              — SSE som dytter snapshot/ordre-events til klient
//   POST /api/admin/global-search/nl              — naturlig språk → palette-handling
//
// Alle bak requireAdmin. Front-isolasjon styrt av session-front (samme
// mønster som admin-home.ts og income-forecast.ts).

import type { Express, Request, Response } from "express";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  aiActionSuggestions,
  orders,
  productInventory,
  inboxSignals,
  type AiActionSuggestion,
} from "@shared/schema";
import { getLatestSnapshot } from "../services/income-forecast";
import { getSiteSetting, upsertSiteSetting } from "../storage/system";
import { callAI } from "../ai-provider";
import { REVERT_WINDOW_MS } from "../ai-copilot";

const TZ = "Europe/Oslo";
const BASELINE_DAYS = 28;
const MORNING_BRIEF_KEY_PREFIX = "dashboard_morning_brief_v1";

function frontIdOf(req: Request): string | null {
  const sess = (req.session as { frontId?: string } | undefined)?.frontId ?? null;
  return sess ?? req.front?.front?.id ?? null;
}

function osloDateKey(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function dayOfWeekOslo(d: Date): number {
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(d);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
}

// =========================================================================
// Z-score helper — testbar uten DB.
// =========================================================================
export interface ZResult {
  z: number;
  expected: number;
  stdev: number;
  sampleSize: number;
}

export function computeZScore(actual: number, baseline: number[]): ZResult {
  const n = baseline.length;
  if (n === 0) return { z: 0, expected: 0, stdev: 0, sampleSize: 0 };
  const expected = baseline.reduce((s, v) => s + v, 0) / n;
  const variance = baseline.reduce((s, v) => s + (v - expected) ** 2, 0) / Math.max(n, 1);
  const stdev = Math.sqrt(variance);
  const z = stdev > 0 ? (actual - expected) / stdev : 0;
  return { z, expected, stdev, sampleSize: n };
}

// =========================================================================
// Forecast-today
// =========================================================================

interface ForecastTodayResponse {
  available: boolean;
  expectedRevenue: number | null;
  p10: number | null;
  p90: number | null;
  date: string | null;
  generatedAt: string | null;
  modelVersion: string | null;
  confidencePercent: number | null;
}

async function buildForecastToday(frontId: string | null): Promise<ForecastTodayResponse> {
  const snap = await getLatestSnapshot(frontId, 30);
  if (!snap) {
    return {
      available: false, expectedRevenue: null, p10: null, p90: null,
      date: null, generatedAt: null, modelVersion: null, confidencePercent: null,
    };
  }
  const today = osloDateKey(new Date());
  const dates = (snap.forecastDates as unknown as string[]) ?? [];
  const p50 = (snap.forecastP50 as unknown as number[]) ?? [];
  const p10 = (snap.forecastP10 as unknown as number[]) ?? [];
  const p90 = (snap.forecastP90 as unknown as number[]) ?? [];
  const sub = (snap.forecastSubscription as unknown as number[]) ?? [];
  let idx = dates.indexOf(today);
  // Hvis prognosen er generert før i dag, kan idx være -1 — fall tilbake til
  // første framtid-dag (snapshot[0]) som proxy for "neste 24t".
  if (idx === -1) idx = 0;
  const expected = (p50[idx] ?? 0) + (sub[idx] ?? 0);
  return {
    available: true,
    expectedRevenue: Math.round(expected),
    p10: Math.round((p10[idx] ?? 0) + (sub[idx] ?? 0)),
    p90: Math.round((p90[idx] ?? 0) + (sub[idx] ?? 0)),
    date: today,
    generatedAt: snap.generatedAt instanceof Date ? snap.generatedAt.toISOString() : String(snap.generatedAt),
    modelVersion: snap.modelVersion,
    confidencePercent: snap.confidencePercent,
  };
}

// =========================================================================
// Anomaly-baseline — siste 28 dagers samme-ukedag-tall + dagens faktiske.
// =========================================================================

interface AnomalyMetric {
  metric: "revenue" | "orders";
  actual: number;
  expected: number;
  stdev: number;
  z: number;
  sampleSize: number;
  isAnomaly: boolean;
}

async function buildAnomalyBaseline(frontId: string | null): Promise<{ metrics: AnomalyMetric[]; weekday: number }> {
  const now = new Date();
  const today = osloDateKey(now);
  const weekday = dayOfWeekOslo(now);
  const startKey = osloDateKey(new Date(now.getTime() - (BASELINE_DAYS + 1) * 24 * 3600 * 1000));

  const baseConds = [
    gte(orders.createdAt, new Date(`${startKey}T00:00:00Z`)),
    sql`${orders.status} NOT IN ('cancelled', 'failed')`,
  ];
  if (frontId) baseConds.push(eq(orders.frontId, frontId));

  const rows = await db
    .select({ createdAt: orders.createdAt, orderValue: orders.orderValue })
    .from(orders)
    .where(and(...baseConds));

  // Aggregér per Oslo-dag.
  const byDay = new Map<string, { revenue: number; orders: number }>();
  for (const r of rows) {
    const k = osloDateKey(r.createdAt);
    const cur = byDay.get(k) ?? { revenue: 0, orders: 0 };
    cur.revenue += r.orderValue ?? 0;
    cur.orders += 1;
    byDay.set(k, cur);
  }

  // Bygg baseline fra samme ukedag (siste 4 forekomster av weekday i vinduet).
  const baselineRevenue: number[] = [];
  const baselineOrders: number[] = [];
  for (let i = 1; i <= BASELINE_DAYS; i++) {
    const d = new Date(now.getTime() - i * 24 * 3600 * 1000);
    if (dayOfWeekOslo(d) !== weekday) continue;
    const k = osloDateKey(d);
    const v = byDay.get(k);
    baselineRevenue.push(v?.revenue ?? 0);
    baselineOrders.push(v?.orders ?? 0);
  }

  const todayRow = byDay.get(today) ?? { revenue: 0, orders: 0 };
  const revZ = computeZScore(todayRow.revenue, baselineRevenue);
  const ordZ = computeZScore(todayRow.orders, baselineOrders);

  const metrics: AnomalyMetric[] = [
    {
      metric: "revenue",
      actual: todayRow.revenue,
      expected: Math.round(revZ.expected),
      stdev: Math.round(revZ.stdev),
      z: Number(revZ.z.toFixed(2)),
      sampleSize: revZ.sampleSize,
      isAnomaly: revZ.sampleSize >= 2 && Math.abs(revZ.z) > 2,
    },
    {
      metric: "orders",
      actual: todayRow.orders,
      expected: Math.round(ordZ.expected),
      stdev: Math.round(ordZ.stdev * 10) / 10,
      z: Number(ordZ.z.toFixed(2)),
      sampleSize: ordZ.sampleSize,
      isAnomaly: ordZ.sampleSize >= 2 && Math.abs(ordZ.z) > 2,
    },
  ];

  return { metrics, weekday };
}

// =========================================================================
// Morning brief — cachet daglig AI-oppsummering.
// =========================================================================

interface BriefPriority {
  label: string;
  href: string;
  reason: string;
}

interface MorningBrief {
  date: string;
  headline: string;
  bullets: string[];
  priorities: BriefPriority[];
  generatedAt: string;
  cached: boolean;
}

// Bygg konkrete prioriteringer fra fakta — alltid tilgjengelig (ikke
// AI-generert) slik at admin har direkte CTA-er øverst i morgen-briefen
// uavhengig av AI-utfall. Vi velger de tre høyest-prioriterte fra et
// regelsett: pending-ordre → behandle, oos → restock, signaler → smart-
// inbox, og fall-back til prognose hvis ingenting brenner.
function buildPriorities(facts: Awaited<ReturnType<typeof gatherMorningFacts>>): BriefPriority[] {
  const out: BriefPriority[] = [];
  if (facts.pendingOrders > 0) {
    out.push({
      label: `Behandle ${facts.pendingOrders} ventende ordre`,
      href: "/admin/nettbutikk/ordre",
      reason: "ordre i pending/processing",
    });
  }
  if (facts.oosCount > 0) {
    out.push({
      label: `Restock ${facts.oosCount} produkt${facts.oosCount === 1 ? "" : "er"}`,
      href: "/admin/nettbutikk/lager",
      reason: "ute av lager nå",
    });
  }
  if (facts.signalsCount > 0) {
    out.push({
      label: `Se ${facts.signalsCount} smart-inbox-signal${facts.signalsCount === 1 ? "" : "er"}`,
      href: "/admin/nettbutikk/smart-inboks",
      reason: "AI-prioriterte hendelser",
    });
  }
  if (out.length < 3 && facts.expectedToday !== null) {
    out.push({
      label: `Sjekk dagens prognose: ${facts.expectedToday.toLocaleString("nb-NO")} kr`,
      href: "/admin/nettbutikk/rapport",
      reason: "P50-forecast",
    });
  }
  if (out.length < 3) {
    out.push({
      label: "Generer dagens AI-rapport",
      href: "/admin/nettbutikk/rapport",
      reason: "ingen åpne signaler — bruk tiden offensivt",
    });
  }
  if (out.length < 3) {
    out.push({
      label: "Gå gjennom kanal-fordeling",
      href: "/admin/nettbutikk/rapport",
      reason: "balanse mellom kanalene",
    });
  }
  if (out.length < 3) {
    out.push({
      label: "Sjekk smart-inboks for nye signaler",
      href: "/admin/nettbutikk/smart-inboks",
      reason: "proaktiv overvåkning",
    });
  }
  return out.slice(0, 3);
}

const MORNING_PROMPT_SYSTEM = `Du er en daglig leders økonomi-assistent. Skriv en kort norsk morgen-brief for nettbutikk-admin. Svar ALLTID med ren JSON: {"headline": string, "bullets": [string, ...]}. 3–5 punkter, hver ≤ 110 tegn, fokuser på dagens viktigste.`;

function buildMorningPrompt(facts: {
  date: string;
  yesterdayRevenue: number;
  yesterdayOrders: number;
  weekRevenue: number;
  expectedToday: number | null;
  pendingOrders: number;
  oosCount: number;
  signalsCount: number;
}): string {
  return [
    `Dato: ${facts.date}.`,
    `I går: ${facts.yesterdayRevenue} NOK omsetning på ${facts.yesterdayOrders} ordre.`,
    `Siste 7 dager: ${facts.weekRevenue} NOK.`,
    facts.expectedToday !== null
      ? `Forventet i dag (P50): ${facts.expectedToday} NOK.`
      : `Forventet i dag: ikke tilgjengelig (mangler prognose).`,
    `Ventende ordre nå: ${facts.pendingOrders}.`,
    `Ute-av-lager-produkter: ${facts.oosCount}.`,
    `Åpne smart-inbox-signaler: ${facts.signalsCount}.`,
    `Returner JSON.`,
  ].join("\n");
}

function parseBrief(text: string, today: string): { headline: string; bullets: string[] } | null {
  if (!text) return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1));
    if (typeof obj !== "object" || obj === null) return null;
    const headline = typeof obj.headline === "string" ? obj.headline.slice(0, 200) : "";
    const rawBullets = Array.isArray(obj.bullets) ? obj.bullets : [];
    const bullets = rawBullets
      .filter((b: unknown): b is string => typeof b === "string" && b.trim().length > 0)
      .slice(0, 5)
      .map((b: string) => b.slice(0, 200));
    if (!headline && bullets.length === 0) return null;
    return { headline: headline || `Morgen-brief for ${today}`, bullets };
  } catch {
    return null;
  }
}

async function gatherMorningFacts(frontId: string | null): Promise<{
  date: string;
  yesterdayRevenue: number;
  yesterdayOrders: number;
  weekRevenue: number;
  expectedToday: number | null;
  pendingOrders: number;
  oosCount: number;
  signalsCount: number;
}> {
  const now = new Date();
  const today = osloDateKey(now);
  const yKey = osloDateKey(new Date(now.getTime() - 24 * 3600 * 1000));
  const wkStart = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

  const baseConds = [gte(orders.createdAt, wkStart), sql`${orders.status} NOT IN ('cancelled', 'failed')`];
  if (frontId) baseConds.push(eq(orders.frontId, frontId));

  const rows = await db
    .select({ createdAt: orders.createdAt, orderValue: orders.orderValue, status: orders.status })
    .from(orders)
    .where(and(...baseConds));

  let yesterdayRevenue = 0, yesterdayOrders = 0, weekRevenue = 0, pendingOrders = 0;
  for (const r of rows) {
    const k = osloDateKey(r.createdAt);
    weekRevenue += r.orderValue ?? 0;
    if (k === yKey) {
      yesterdayRevenue += r.orderValue ?? 0;
      yesterdayOrders += 1;
    }
    if (k === today && (r.status === "pending" || r.status === "processing")) pendingOrders += 1;
  }

  let oosCount = 0;
  try {
    const oos = await db
      .select({ c: sql<number>`COUNT(*)::int` })
      .from(productInventory)
      .where(and(
        eq(productInventory.manageStock, true),
        sql`${productInventory.stockQuantity} <= 0`,
      ));
    oosCount = oos[0]?.c ?? 0;
  } catch { /* ok */ }

  let signalsCount = 0;
  try {
    const sigConds = [isNull(inboxSignals.dismissedAt)];
    if (frontId) sigConds.push(eq(inboxSignals.frontId, frontId));
    const sig = await db
      .select({ c: sql<number>`COUNT(*)::int` })
      .from(inboxSignals)
      .where(and(...sigConds));
    signalsCount = sig[0]?.c ?? 0;
  } catch { /* ok */ }

  const fc = await buildForecastToday(frontId);
  return {
    date: today,
    yesterdayRevenue,
    yesterdayOrders,
    weekRevenue,
    expectedToday: fc.expectedRevenue,
    pendingOrders,
    oosCount,
    signalsCount,
  };
}

function fallbackBrief(facts: Awaited<ReturnType<typeof gatherMorningFacts>>): { headline: string; bullets: string[] } {
  const bullets: string[] = [];
  bullets.push(
    `I går: ${facts.yesterdayRevenue.toLocaleString("nb-NO")} kr på ${facts.yesterdayOrders} ordre.`,
  );
  if (facts.expectedToday !== null) {
    bullets.push(`Forventet i dag (P50): ${facts.expectedToday.toLocaleString("nb-NO")} kr.`);
  }
  bullets.push(`Siste 7 dager: ${facts.weekRevenue.toLocaleString("nb-NO")} kr.`);
  if (facts.pendingOrders > 0) bullets.push(`${facts.pendingOrders} ordre venter behandling.`);
  if (facts.oosCount > 0) bullets.push(`${facts.oosCount} produkt(er) ute av lager.`);
  if (facts.signalsCount > 0) bullets.push(`${facts.signalsCount} åpne AI-signaler i smart-inbox.`);
  return {
    headline: `Morgen-brief for ${facts.date}`,
    bullets: bullets.slice(0, 5),
  };
}

async function buildMorningBrief(frontId: string | null, force: boolean): Promise<MorningBrief> {
  const today = osloDateKey(new Date());
  const cacheKey = `${MORNING_BRIEF_KEY_PREFIX}_${frontId ?? "system"}_${today}`;

  if (!force) {
    const cached = await getSiteSetting(cacheKey).catch(() => null);
    if (cached) {
      try {
        const obj = JSON.parse(cached) as MorningBrief;
        return { ...obj, cached: true };
      } catch { /* re-generér nedenfor */ }
    }
  }

  const facts = await gatherMorningFacts(frontId);
  let parsed: { headline: string; bullets: string[] } | null = null;
  try {
    const r = await callAI({
      maxTokens: 500,
      system: MORNING_PROMPT_SYSTEM,
      messages: [{ role: "user", content: buildMorningPrompt(facts) }],
      frontId: frontId ?? undefined,
    });
    parsed = parseBrief(r.text, today);
  } catch (err) {
    logger.warn("DashboardPulse", "AI morning brief failed", { error: String(err) });
  }
  const final = parsed ?? fallbackBrief(facts);
  const result: MorningBrief = {
    date: today,
    headline: final.headline,
    bullets: final.bullets,
    priorities: buildPriorities(facts),
    generatedAt: new Date().toISOString(),
    cached: false,
  };
  try {
    await upsertSiteSetting(cacheKey, JSON.stringify(result));
  } catch (err) {
    logger.warn("DashboardPulse", "Could not cache morning brief", { error: String(err) });
  }
  return result;
}

// =========================================================================
// AI-handlinger i dag — copilot-suggestions utført siste 24t.
// =========================================================================

interface AiActionTodayRow {
  id: string;
  type: string;
  title: string;
  consequenceText: string;
  executedAt: string;
  executedBy: string | null;
  reversalToken: string | null;
  revertableUntil: string | null;
  status: string;
}

async function listAiActionsToday(frontId: string | null): Promise<AiActionTodayRow[]> {
  const since = new Date(Date.now() - REVERT_WINDOW_MS);
  const conds = [
    eq(aiActionSuggestions.status, "executed"),
    gte(aiActionSuggestions.executedAt, since),
  ];
  // ai_action_suggestions har ingen egen front_id-kolonne, men flere
  // suggestion-typer legger frontId i context-jsonb. Når en aktiv front
  // er valgt, scoper vi via context->>'frontId' OR (mangler-felt for
  // kontekst-frie systemforslag som loyalty-cleanup). Uten aktiv front
  // returnerer vi tom liste — på linje med global-search-policy.
  if (frontId) {
    conds.push(sql`(${aiActionSuggestions.context}->>'frontId' = ${frontId} OR ${aiActionSuggestions.context}->>'frontId' IS NULL)`);
  } else {
    return [];
  }
  const rows: AiActionSuggestion[] = await db
    .select()
    .from(aiActionSuggestions)
    .where(and(...conds))
    .orderBy(desc(aiActionSuggestions.executedAt))
    .limit(20);
  return rows.map((r): AiActionTodayRow => {
    const exec = r.executedAt ? r.executedAt.toISOString() : new Date().toISOString();
    const revertable = r.executedAt
      ? new Date(r.executedAt.getTime() + REVERT_WINDOW_MS).toISOString()
      : null;
    return {
      id: r.id,
      type: r.type,
      title: r.title,
      consequenceText: r.consequenceText,
      executedAt: exec,
      executedBy: r.executedBy,
      reversalToken: r.reversalToken,
      revertableUntil: revertable,
      status: r.status,
    };
  });
}

// =========================================================================
// Proactive insights — fallback når Smart-Inbox + AI-Copilot er tomme.
// =========================================================================

interface ProactiveInsight {
  id: string;
  tone: "kritisk" | "advarsel" | "mulighet";
  label: string;
  text: string;
  sub: string;
  href: string | null;
}

async function buildProactiveInsights(frontId: string | null): Promise<ProactiveInsight[]> {
  const items: ProactiveInsight[] = [];
  const baseline = await buildAnomalyBaseline(frontId);
  const fc = await buildForecastToday(frontId);

  // 1) Anomaly-basert
  for (const m of baseline.metrics) {
    if (!m.isAnomaly) continue;
    const dir = m.z < 0 ? "under" : "over";
    items.push({
      id: `anomaly-${m.metric}`,
      tone: m.z < 0 ? "advarsel" : "mulighet",
      label: m.metric === "revenue" ? "OMSETNING" : "ORDRE",
      text: m.metric === "revenue"
        ? `${m.actual.toLocaleString("nb-NO")} kr i dag — ${dir} forventet (${m.expected.toLocaleString("nb-NO")} kr)`
        : `${m.actual} ordre i dag — ${dir} forventet (${m.expected})`,
      sub: `Z-score ${m.z.toFixed(2)} på ${m.sampleSize} sammenlignbare dager.`,
      href: "/admin/nettbutikk/rapport",
    });
  }

  // 2) Forventet i dag
  if (fc.available && fc.expectedRevenue !== null) {
    items.push({
      id: "forecast-today",
      tone: "mulighet",
      label: "PROGNOSE",
      text: `Forventet ${fc.expectedRevenue.toLocaleString("nb-NO")} kr i dag (P50)`,
      sub: `Bånd: ${(fc.p10 ?? 0).toLocaleString("nb-NO")}–${(fc.p90 ?? 0).toLocaleString("nb-NO")} kr — modell ${fc.modelVersion}.`,
      href: "/admin/nettbutikk/rapport",
    });
  }

  // 3) Lager
  try {
    const oos = await db
      .select({ c: sql<number>`COUNT(*)::int` })
      .from(productInventory)
      .where(and(
        eq(productInventory.manageStock, true),
        sql`${productInventory.stockQuantity} <= 0`,
      ));
    const oosCount = oos[0]?.c ?? 0;
    if (oosCount > 0) {
      items.push({
        id: "stock-oos",
        tone: "kritisk",
        label: "LAGER",
        text: `${oosCount} produkt(er) ute av lager`,
        sub: "Vurder hastebestilling eller skjul fra storefronten.",
        href: "/admin/nettbutikk/lager",
      });
    }
  } catch { /* ok */ }

  // 4) Pending ordre
  try {
    const conds = [sql`${orders.status} IN ('pending', 'processing')`];
    if (frontId) conds.push(eq(orders.frontId, frontId));
    const pend = await db
      .select({ c: sql<number>`COUNT(*)::int` })
      .from(orders)
      .where(and(...conds));
    const pendingCount = pend[0]?.c ?? 0;
    if (pendingCount > 0) {
      items.push({
        id: "orders-pending",
        tone: "advarsel",
        label: "ORDRE",
        text: `${pendingCount} ordre venter behandling`,
        sub: "Sjekk køen før kl. 14 for samme-dags-forsendelse.",
        href: "/admin/nettbutikk/ordre",
      });
    }
  } catch { /* ok */ }

  // 5) Garantér ≥3 ved å fylle med generisk status hvis lite skjedde.
  if (items.length < 3) {
    items.push({
      id: "status-quiet",
      tone: "mulighet",
      label: "STATUS",
      text: "Roligere tempo enn vanlig — tid for proaktivt arbeid",
      sub: "Bruk vinduet til å gjennomgå kampanjer, lager-prognose eller smart-inbox.",
      href: "/admin/nettbutikk/rapport",
    });
  }
  if (items.length < 3) {
    items.push({
      id: "status-tip",
      tone: "mulighet",
      label: "TIPS",
      text: "Generer en rapport for siste uke",
      sub: "AI-rapport gir overblikk over kanal-fordeling og kampanje-effekt.",
      href: "/admin/nettbutikk/rapport",
    });
  }
  if (items.length < 3) {
    items.push({
      id: "status-ok",
      tone: "mulighet",
      label: "ALT GRØNT",
      text: "Ingen aktive varsler",
      sub: "Smart-inbox, lager og ordre-køen er ryddet.",
      href: null,
    });
  }
  return items.slice(0, 6);
}

// =========================================================================
// SSE stream — pusher snapshot/order-events ved endring.
// =========================================================================

interface DashboardEvent {
  type: "snapshot" | "ping";
  ts: string;
  todayOrders: number;
  todayRevenue: number;
}

async function snapshotForStream(frontId: string | null): Promise<DashboardEvent> {
  const todayKey = osloDateKey(new Date());
  const startOfDay = new Date(`${todayKey}T00:00:00`);
  const conds = [gte(orders.createdAt, startOfDay), sql`${orders.status} NOT IN ('cancelled', 'failed')`];
  if (frontId) conds.push(eq(orders.frontId, frontId));
  const rows = await db
    .select({ orderValue: orders.orderValue })
    .from(orders)
    .where(and(...conds));
  const todayOrders = rows.length;
  const todayRevenue = rows.reduce((s, r) => s + (r.orderValue ?? 0), 0);
  return { type: "snapshot", ts: new Date().toISOString(), todayOrders, todayRevenue };
}

// =========================================================================
// Naturlig språk → palette-handling.
// =========================================================================

interface NlAction {
  intent: string;
  label: string;
  href: string | null;
  hint: string;
}

const NL_PROMPT_SYSTEM = `Du er en kommandopalett-router for et norsk admin-dashboard. Svar ALLTID med ren JSON: {"intent": string, "label": string, "href": string|null, "hint": string}. 'href' skal være en relativ /admin-rute eller null hvis ukjent. 'intent' er en kort engelsk slug. Ingen markdown.`;

const NL_HELP = [
  "ordre → /admin/nettbutikk/ordre",
  "kunder → /admin/nettbutikk/kunder",
  "produkter → /admin/nettbutikk/prod",
  "abonnement → /admin/nettbutikk/abo",
  "kampanjer → /admin/marked/kamp",
  "smart-inbox → /admin/nettbutikk/smart-inboks",
  "rapport / AI-analyse → /admin/nettbutikk/rapport",
  "drift / system → /admin/matrixcore/drift",
  "BNPL → /admin/nettbutikk/bnpl",
  "lager → /admin/nettbutikk/lager",
];

const NL_KEYWORDS: Array<{ test: RegExp; action: NlAction }> = [
  { test: /\b(ordre|ordr|ordrer|bestilling)/i, action: { intent: "open_orders", label: "Åpne ordre", href: "/admin/nettbutikk/ordre", hint: "Ordre-listen i nettbutikk-huben." } },
  { test: /\b(kunde|kunder|kjøper)/i, action: { intent: "open_customers", label: "Åpne kunder", href: "/admin/nettbutikk/kunder", hint: "Kunde-listen." } },
  { test: /\b(produkt|sku|vare)/i, action: { intent: "open_products", label: "Åpne produkter", href: "/admin/nettbutikk/prod", hint: "Produkt-listen." } },
  { test: /\b(abo|abonnement|recurring|mrr)/i, action: { intent: "open_subs", label: "Åpne abonnement", href: "/admin/nettbutikk/abo", hint: "Abonnement-listen." } },
  { test: /\b(kampanj|annonse|ad)/i, action: { intent: "open_campaigns", label: "Åpne kampanjer", href: "/admin/marked/kamp", hint: "Kampanjer i markedsføring-huben." } },
  { test: /\b(smart\W?inbox|inboks|signal)/i, action: { intent: "open_smart_inbox", label: "Åpne smart-inbox", href: "/admin/nettbutikk/smart-inboks", hint: "AI-prioriterte signaler." } },
  { test: /\b(rapport|analyse|ai-?analyse)/i, action: { intent: "open_report", label: "Generer rapport", href: "/admin/nettbutikk/rapport", hint: "AI-rapport for nettbutikken." } },
  { test: /\b(drift|system|status|kø|webhook)/i, action: { intent: "open_drift", label: "Åpne drift-konsoll", href: "/admin/matrixcore/drift", hint: "System- og integrasjons-status." } },
  { test: /\b(bnpl|klarna|delbetaling|senere)/i, action: { intent: "open_bnpl", label: "Åpne BNPL", href: "/admin/nettbutikk/bnpl", hint: "Delbetalings-puls." } },
  { test: /\b(lager|stock|restock|tom)/i, action: { intent: "open_inventory", label: "Åpne lager", href: "/admin/nettbutikk/lager", hint: "Lager-status og varsler." } },
  { test: /\b(forecast|prognose|forventet)/i, action: { intent: "open_forecast", label: "Åpne inntektsprognose", href: "/admin/nettbutikk/rapport", hint: "Forventet omsetning 30/60/90 dager." } },
];

export function classifyNl(query: string): NlAction | null {
  for (const { test, action } of NL_KEYWORDS) {
    if (test.test(query)) return { ...action };
  }
  return null;
}

async function classifyWithAi(query: string): Promise<NlAction | null> {
  try {
    const r = await callAI({
      maxTokens: 200,
      system: `${NL_PROMPT_SYSTEM}\nGyldige ruter:\n${NL_HELP.join("\n")}`,
      messages: [{ role: "user", content: query }],
    });
    const start = r.text.indexOf("{");
    const end = r.text.lastIndexOf("}");
    if (start === -1 || end === -1) return null;
    const obj = JSON.parse(r.text.slice(start, end + 1));
    if (typeof obj !== "object" || obj === null) return null;
    const href = typeof obj.href === "string" && obj.href.startsWith("/admin") ? obj.href : null;
    const label = typeof obj.label === "string" && obj.label.length > 0 ? obj.label : "AI-forslag";
    const intent = typeof obj.intent === "string" ? obj.intent.slice(0, 64) : "ai_suggestion";
    const hint = typeof obj.hint === "string" ? obj.hint.slice(0, 200) : "";
    if (!href) return null;
    return { intent, label, href, hint };
  } catch (err) {
    logger.warn("DashboardPulse", "NL classify failed", { error: String(err) });
    return null;
  }
}

// =========================================================================
// Route-registrering.
// =========================================================================

export function registerDashboardPulseRoutes(app: Express): void {
  app.get("/api/admin/dashboard/forecast-today", requireAdmin, async (req, res) => {
    try {
      const data = await buildForecastToday(frontIdOf(req));
      res.json(data);
    } catch (err) {
      logger.error("DashboardPulse", "forecast-today failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente forecast-today" });
    }
  });

  app.get("/api/admin/dashboard/anomaly-baseline", requireAdmin, async (req, res) => {
    try {
      const data = await buildAnomalyBaseline(frontIdOf(req));
      res.json(data);
    } catch (err) {
      logger.error("DashboardPulse", "anomaly-baseline failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke beregne anomaly-baseline" });
    }
  });

  app.get("/api/admin/dashboard/morning-brief", requireAdmin, async (req, res) => {
    try {
      const force = req.query.force === "1";
      const data = await buildMorningBrief(frontIdOf(req), force);
      res.json(data);
    } catch (err) {
      logger.error("DashboardPulse", "morning-brief failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente morgen-brief" });
    }
  });

  app.get("/api/admin/dashboard/ai-actions-today", requireAdmin, async (req, res) => {
    try {
      const actions = await listAiActionsToday(frontIdOf(req));
      res.json({ actions, revertWindowMs: REVERT_WINDOW_MS });
    } catch (err) {
      logger.error("DashboardPulse", "ai-actions-today failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente AI-handlinger" });
    }
  });

  app.get("/api/admin/dashboard/proactive-insights", requireAdmin, async (req, res) => {
    try {
      const items = await buildProactiveInsights(frontIdOf(req));
      res.json({ items });
    } catch (err) {
      logger.error("DashboardPulse", "proactive-insights failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente proaktive innsikter" });
    }
  });

  app.get("/api/admin/dashboard/stream", requireAdmin, async (req, res) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const frontId = frontIdOf(req);
    const send = (event: string, data: unknown) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch { /* socket closed */ }
    };

    let lastSig = "";
    const tick = async () => {
      try {
        const snap = await snapshotForStream(frontId);
        const sig = `${snap.todayOrders}|${snap.todayRevenue}`;
        if (sig !== lastSig) {
          lastSig = sig;
          send("snapshot", snap);
        } else {
          send("ping", { ts: snap.ts });
        }
      } catch (err) {
        logger.warn("DashboardPulse", "stream tick failed", { error: String(err) });
      }
    };

    // Initial snapshot
    await tick();
    const interval = setInterval(tick, 10_000);
    const cleanup = () => {
      clearInterval(interval);
      try { res.end(); } catch { /* ok */ }
    };
    req.on("close", cleanup);
    req.on("error", cleanup);
  });

  app.post("/api/admin/global-search/nl", requireAdmin, async (req, res) => {
    const parse = z.object({ query: z.string().min(1).max(500) }).safeParse(req.body);
    if (!parse.success) return res.status(400).json({ error: "Ugyldig query" });
    try {
      const q = parse.data.query.trim();
      // Heuristic-først: rask og uten AI-tokens.
      const heur = classifyNl(q);
      if (heur) {
        return res.json({ action: heur, source: "heuristic" });
      }
      const ai = await classifyWithAi(q);
      if (ai) {
        return res.json({ action: ai, source: "ai" });
      }
      res.json({ action: null, source: "none" });
    } catch (err) {
      logger.error("DashboardPulse", "nl-search failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke tolke query" });
    }
  });
}

// Eksportert for tester.
export const __testHelpers = {
  computeZScore,
  classifyNl,
  parseBrief,
  fallbackBrief,
  buildPriorities,
};
