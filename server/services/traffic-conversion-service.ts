// Task #1160 — SEO & LLM Trafikk-til-Konvertering-rapport.
//
// Aggregerer sessions + orders + gsc_metrics til en samlet rapport som
// svarer på spørsmålet «Hvilken SEO- og LLM-trafikk skaper faktisk salg?».
// Gjenbruker `classifyTraffic` og `identifyAIPlatform` slik at SEO-radar,
// Attribusjon og denne rapporten er enige om kanal-definisjonene.
//
// Den rene aggregator-helperen er eksportert som `aggregateTrafficConversion`
// slik at unit-testene kan teste alle kant-tilfeller uten å mocke DB.

import { db } from "../db";
import { sessions, orders, gscMetrics } from "@shared/schema";
import { gte, sql, and, eq } from "drizzle-orm";
import { getFrontById } from "../storage/fronts";
import {
  classifyTraffic,
  extractDomain,
  identifyAIPlatform,
  type TrafficType,
} from "../traffic-classifier";

// Status-verdier som teller som ekte konvertering. Identisk med
// VALID_ORDER_STATUSES i analytics-service, men gjenta den her for å
// holde modulen selvstendig (ingen sirkulær import).
const CONVERTING_STATUSES = new Set<string>([
  "completed",
  "processing",
  "pending",
  "woo_created",
  "shipped",
  "delivered",
  "fulfilled",
]);

// ---------------------------------------------------------------------------
// Typer som eksponeres til både rute-laget og frontend-hooken.
// ---------------------------------------------------------------------------

export interface TopStripe {
  seoSessions: number;
  llmSessions: number;
  seoConversions: number;
  llmConversions: number;
  seoRevenue: number;
  llmRevenue: number;
  deltas: {
    seoSessions: number | null;
    llmSessions: number | null;
    seoConversions: number | null;
    llmConversions: number | null;
    seoRevenue: number | null;
    llmRevenue: number | null;
  };
}

export interface ChannelRow {
  channel: string;
  group: "seo" | "llm" | "annet";
  sessions: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
  aov: number;
}

export interface TopPageKeyword {
  query: string;
  clicks: number;
}

export interface TopPageRow {
  pageUrl: string;
  primarySource: "seo" | "llm" | "annet";
  primaryChannel: string;
  sessions: number;
  conversions: number;
  revenue: number;
  keywords: TopPageKeyword[];
}

export interface LlmPlatformDeepDive {
  platform: string;
  sessions: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
  vsOrganicConversionRate: number | null;
  topPages: { pageUrl: string; sessions: number; conversions: number; revenue: number }[];
  topReferrerFragments: { fragment: string; sessions: number }[];
}

export interface DailyTrendPoint {
  // Bøttedato i `YYYY-MM-DD` (UTC). Frontend bruker den som etikett og
  // for sortering. Vi holder oss til UTC for å unngå timezone-skred når
  // sesjoner krysser midnatt lokalt.
  date: string;
  seoSessions: number;
  llmSessions: number;
  otherSessions: number;
  seoConversions: number;
  llmConversions: number;
  seoRevenue: number;
  llmRevenue: number;
}

export interface TrafficConversionReport {
  windowDays: number;
  topStripe: TopStripe;
  channelSplit: ChannelRow[];
  topPages: TopPageRow[];
  llmDeepDive: LlmPlatformDeepDive[];
  // Task #1162 — daglig trend per gruppe slik at frontend kan tegne
  // sparklines under KPI-ene og en stacked area-graf for SEO/LLM/annet.
  dailyTrend: DailyTrendPoint[];
}

// ---------------------------------------------------------------------------
// Pure helper-typer (DB-uavhengige).
// ---------------------------------------------------------------------------

export interface SessionLite {
  id: string;
  visitorId: string;
  firstSeen: Date;
  referrer: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  landingPage: string | null;
}

export interface OrderLite {
  id: string;
  visitorId: string | null;
  sessionId: string | null;
  orderValue: number;
  status: string;
  createdAt: Date;
}

export interface GscRowLite {
  pageUrl: string;
  query: string | null;
  clicks: number;
}

// ---------------------------------------------------------------------------
// Rene helpers.
// ---------------------------------------------------------------------------

/**
 * Klassifiser en session og avled (a) trafikk-type, (b) plattform-/
 * kanal-label. Returnerer { group, channel } der `group` brukes til SEO/
 * LLM-totaler i toppstripen og `channel` er etiketten i kanal-tabellen.
 *
 * Eksportert for å kunne unit-testes direkte.
 */
export function classifySessionForReport(
  s: Pick<SessionLite, "referrer" | "utmSource" | "utmMedium">,
): { type: TrafficType; group: "seo" | "llm" | "annet"; channel: string } {
  const c = classifyTraffic(s.referrer, s.utmSource, s.utmMedium);
  if (c.type === "ai_search") {
    const platform = c.platform
      ?? (s.referrer ? identifyAIPlatform(extractDomain(s.referrer)) : undefined)
      ?? "AI (annet)";
    return { type: "ai_search", group: "llm", channel: platform };
  }
  // UTM-overstyring: hvis kampanje-merking er satt på sesjonen skal den
  // IKKE telle som SEO selv om referrer-domenet er en søkemotor. Dette
  // beskytter SEO-konverterings-tallene mot at nyhetsbrev/sosial/affiliate-
  // kampanjer som tilfeldigvis lander via en Google-søk-redirekt får
  // SEO-kreditt. Vi legger sesjonen i "annet" med kampanje-kilden som
  // kanal-etikett.
  const utmSrc = (s.utmSource ?? "").trim();
  if (c.type === "organic" && utmSrc !== "" && utmSrc !== "google" && utmSrc !== "bing") {
    return { type: "referral", group: "annet", channel: `Kampanje · ${utmSrc}` };
  }
  if (c.type === "organic") {
    const domain = s.referrer ? extractDomain(s.referrer) : "";
    let channel = "Andre søkemotorer";
    if (/(^|\.)google\./.test(domain)) channel = "Google Organic";
    else if (/(^|\.)bing\./.test(domain)) channel = "Bing";
    else if (/(^|\.)yahoo\./.test(domain) || domain === "search.yahoo.com") channel = "Yahoo";
    else if (/(^|\.)duckduckgo\./.test(domain)) channel = "DuckDuckGo";
    else if (/(^|\.)yandex\./.test(domain)) channel = "Yandex";
    else if (/(^|\.)baidu\./.test(domain)) channel = "Baidu";
    else if (/(^|\.)ecosia\./.test(domain)) channel = "Ecosia";
    return { type: "organic", group: "seo", channel };
  }
  const labels: Record<TrafficType, string> = {
    ai_search: "AI",
    organic: "Organisk",
    social: "Sosial",
    paid: "Betalt",
    direct: "Direkte",
    referral: "Henvisning",
  };
  return { type: c.type, group: "annet", channel: labels[c.type] };
}

/**
 * Finn siste session per visitor som startet før order.createdAt. Returnerer
 * `null` når ingen passende session finnes (anonym ordre eller bot).
 */
function findAttributingSession(
  order: OrderLite,
  sessionsByVisitor: Map<string, SessionLite[]>,
): SessionLite | null {
  if (!order.visitorId) return null;
  const list = sessionsByVisitor.get(order.visitorId);
  if (!list || list.length === 0) return null;
  // sessions er sortert ASC etter firstSeen — vi vil ha siste som startet
  // før (eller på) ordre-tidspunktet.
  let match: SessionLite | null = null;
  for (const s of list) {
    if (s.firstSeen.getTime() <= order.createdAt.getTime()) match = s;
    else break;
  }
  return match;
}

function safeRate(numerator: number, denominator: number): number {
  if (!denominator || !Number.isFinite(denominator)) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

function safeDelta(current: number, previous: number): number | null {
  if (!previous || !Number.isFinite(previous)) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * Format `Date` til `YYYY-MM-DD` i UTC. Brukes som bøtte-nøkkel for
 * `dailyTrend` slik at sortering blir leksikografisk.
 */
function toIsoDay(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Selve aggregator-helperen. Tar inn rene rader fra DB og returnerer
 * den ferdige rapporten. DB-uavhengig så vi kan teste hele kontrakten.
 *
 * `windowStart` er valgfri — når den er satt fyller vi `dailyTrend` med
 * en kontinuerlig serie bøtter (også for dager uten trafikk). Når den
 * mangler bygger vi bøttene fra dataene som finnes (greit for tester
 * uten kjent vindu-start).
 */
export function aggregateTrafficConversion(
  windowDays: number,
  currentSessions: SessionLite[],
  currentOrders: OrderLite[],
  priorSessions: SessionLite[],
  priorOrders: OrderLite[],
  gscRows: GscRowLite[],
  windowStart?: Date,
): TrafficConversionReport {
  // Indekser sessions per visitor (sortert ASC etter firstSeen) slik at
  // attribusjons-oppslaget blir O(log n) per ordre. Vi er innenfor noen
  // tusen sessions/ordre per vindu, så lineær walk er trygt nok.
  const indexSessions = (rows: SessionLite[]): Map<string, SessionLite[]> => {
    const m = new Map<string, SessionLite[]>();
    for (const s of rows) {
      const arr = m.get(s.visitorId) ?? [];
      arr.push(s);
      m.set(s.visitorId, arr);
    }
    for (const arr of m.values()) {
      arr.sort((a, b) => a.firstSeen.getTime() - b.firstSeen.getTime());
    }
    return m;
  };
  const curByVisitor = indexSessions(currentSessions);
  const prevByVisitor = indexSessions(priorSessions);

  const classifyMemo = new Map<string, ReturnType<typeof classifySessionForReport>>();
  const classify = (s: SessionLite) => {
    const key = `${s.referrer ?? ""}|${s.utmSource ?? ""}|${s.utmMedium ?? ""}`;
    let v = classifyMemo.get(key);
    if (!v) {
      v = classifySessionForReport(s);
      classifyMemo.set(key, v);
    }
    return v;
  };

  // ---- Aggregér sessions per kanal og per gruppe ----
  interface ChannelAcc {
    channel: string;
    group: "seo" | "llm" | "annet";
    sessions: number;
    conversions: number;
    revenue: number;
  }
  const acc = new Map<string, ChannelAcc>();
  let seoSessions = 0, llmSessions = 0;
  for (const s of currentSessions) {
    const c = classify(s);
    if (c.group === "seo") seoSessions++;
    else if (c.group === "llm") llmSessions++;
    const key = `${c.group}::${c.channel}`;
    const cur = acc.get(key) ?? { channel: c.channel, group: c.group, sessions: 0, conversions: 0, revenue: 0 };
    cur.sessions++;
    acc.set(key, cur);
  }

  // ---- Attribuér ordrer til sessions (last-touch før ordre-tidspunktet) ----
  interface PageAcc {
    pageUrl: string;
    primaryGroup: "seo" | "llm" | "annet";
    primaryChannel: string;
    sessions: number;
    conversions: number;
    revenue: number;
  }
  const pageAcc = new Map<string, PageAcc>();
  // Bygg page-base fra sessions først (slik at sider med trafikk men 0
  // ordre også vises hvis de matcher topp-listen).
  for (const s of currentSessions) {
    if (!s.landingPage) continue;
    const c = classify(s);
    const cur = pageAcc.get(s.landingPage) ?? {
      pageUrl: s.landingPage,
      primaryGroup: c.group,
      primaryChannel: c.channel,
      sessions: 0,
      conversions: 0,
      revenue: 0,
    };
    cur.sessions++;
    // primaryChannel beregnes i en egen pass under (per (page, channel)-
    // counts) — vi initialiserer bare med første kanal vi ser her.
    pageAcc.set(s.landingPage, cur);
  }

  // For å beregne primaryChannel mer riktig: tell sessions per (page, channel).
  const pageChannelCount = new Map<string, Map<string, { group: "seo" | "llm" | "annet"; sessions: number }>>();
  for (const s of currentSessions) {
    if (!s.landingPage) continue;
    const c = classify(s);
    let inner = pageChannelCount.get(s.landingPage);
    if (!inner) { inner = new Map(); pageChannelCount.set(s.landingPage, inner); }
    const ck = `${c.group}::${c.channel}`;
    const cur = inner.get(ck) ?? { group: c.group, sessions: 0 };
    cur.sessions++;
    inner.set(ck, cur);
  }
  for (const [pageUrl, channels] of pageChannelCount) {
    let bestCh = "", bestGroup: "seo" | "llm" | "annet" = "annet", bestN = -1;
    for (const [ck, v] of channels) {
      if (v.sessions > bestN) {
        bestN = v.sessions;
        bestGroup = v.group;
        bestCh = ck.split("::")[1] ?? "";
      }
    }
    const p = pageAcc.get(pageUrl);
    if (p) { p.primaryGroup = bestGroup; p.primaryChannel = bestCh; }
  }

  let seoConversions = 0, llmConversions = 0;
  let seoRevenue = 0, llmRevenue = 0;

  // For LLM deep-dive: per platform → per landing-page.
  interface LlmAcc {
    sessions: number;
    conversions: number;
    revenue: number;
    pages: Map<string, { sessions: number; conversions: number; revenue: number }>;
    referrerFragments: Map<string, number>;
  }
  const llmAcc = new Map<string, LlmAcc>();
  // Forhåndsfyll med session-tellere
  for (const s of currentSessions) {
    const c = classify(s);
    if (c.group !== "llm") continue;
    let a = llmAcc.get(c.channel);
    if (!a) {
      a = { sessions: 0, conversions: 0, revenue: 0, pages: new Map(), referrerFragments: new Map() };
      llmAcc.set(c.channel, a);
    }
    a.sessions++;
    if (s.landingPage) {
      const p = a.pages.get(s.landingPage) ?? { sessions: 0, conversions: 0, revenue: 0 };
      p.sessions++;
      a.pages.set(s.landingPage, p);
    }
    if (s.referrer) {
      try {
        const u = new URL(s.referrer);
        const frag = u.searchParams.get("q") ?? u.pathname;
        if (frag && frag.length > 1) {
          const trimmed = frag.slice(0, 80);
          a.referrerFragments.set(trimmed, (a.referrerFragments.get(trimmed) ?? 0) + 1);
        }
      } catch { /* ignorer ugyldige URL-er */ }
    }
  }

  for (const o of currentOrders) {
    if (!CONVERTING_STATUSES.has(o.status)) continue;
    const session = findAttributingSession(o, curByVisitor);
    if (!session) continue;
    const c = classify(session);
    const key = `${c.group}::${c.channel}`;
    const ch = acc.get(key);
    if (ch) {
      ch.conversions++;
      ch.revenue += o.orderValue ?? 0;
    }
    if (c.group === "seo") {
      seoConversions++;
      seoRevenue += o.orderValue ?? 0;
    } else if (c.group === "llm") {
      llmConversions++;
      llmRevenue += o.orderValue ?? 0;
      const a = llmAcc.get(c.channel);
      if (a) {
        a.conversions++;
        a.revenue += o.orderValue ?? 0;
        if (session.landingPage) {
          const p = a.pages.get(session.landingPage) ?? { sessions: 0, conversions: 0, revenue: 0 };
          p.conversions++;
          p.revenue += o.orderValue ?? 0;
          a.pages.set(session.landingPage, p);
        }
      }
    }
    if (session.landingPage) {
      const p = pageAcc.get(session.landingPage);
      if (p) {
        p.conversions++;
        p.revenue += o.orderValue ?? 0;
      }
    }
  }

  // ---- Forrige periode for delta-beregning ----
  let prevSeoSessions = 0, prevLlmSessions = 0;
  let prevSeoConv = 0, prevLlmConv = 0;
  let prevSeoRev = 0, prevLlmRev = 0;
  for (const s of priorSessions) {
    const c = classify(s);
    if (c.group === "seo") prevSeoSessions++;
    else if (c.group === "llm") prevLlmSessions++;
  }
  for (const o of priorOrders) {
    if (!CONVERTING_STATUSES.has(o.status)) continue;
    const session = findAttributingSession(o, prevByVisitor);
    if (!session) continue;
    const c = classify(session);
    if (c.group === "seo") { prevSeoConv++; prevSeoRev += o.orderValue ?? 0; }
    else if (c.group === "llm") { prevLlmConv++; prevLlmRev += o.orderValue ?? 0; }
  }

  // ---- GSC keyword-join per page ----
  const gscByPage = new Map<string, Map<string, number>>();
  for (const r of gscRows) {
    if (!r.query) continue;
    let inner = gscByPage.get(r.pageUrl);
    if (!inner) { inner = new Map(); gscByPage.set(r.pageUrl, inner); }
    inner.set(r.query, (inner.get(r.query) ?? 0) + r.clicks);
  }

  // ---- Bygg responsen ----
  const channelSplit: ChannelRow[] = Array.from(acc.values())
    .map((c) => ({
      channel: c.channel,
      group: c.group,
      sessions: c.sessions,
      conversions: c.conversions,
      conversionRate: safeRate(c.conversions, c.sessions),
      revenue: c.revenue,
      aov: c.conversions > 0 ? Math.round(c.revenue / c.conversions) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue || b.sessions - a.sessions);

  const topPages: TopPageRow[] = Array.from(pageAcc.values())
    .filter((p) => p.sessions > 0 || p.conversions > 0)
    .sort((a, b) => b.revenue - a.revenue || b.conversions - a.conversions || b.sessions - a.sessions)
    .slice(0, 25)
    .map((p) => {
      const showKeywords = p.primaryGroup === "seo";
      const kwMap = showKeywords ? gscByPage.get(p.pageUrl) : undefined;
      const keywords: TopPageKeyword[] = kwMap
        ? Array.from(kwMap.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([query, clicks]) => ({ query, clicks }))
        : [];
      return {
        pageUrl: p.pageUrl,
        primarySource: p.primaryGroup,
        primaryChannel: p.primaryChannel,
        sessions: p.sessions,
        conversions: p.conversions,
        revenue: p.revenue,
        keywords,
      };
    });

  const organicConversionRate = safeRate(seoConversions, seoSessions);
  const llmDeepDive: LlmPlatformDeepDive[] = Array.from(llmAcc.entries())
    .map(([platform, a]) => {
      const cr = safeRate(a.conversions, a.sessions);
      return {
        platform,
        sessions: a.sessions,
        conversions: a.conversions,
        conversionRate: cr,
        revenue: a.revenue,
        vsOrganicConversionRate: organicConversionRate > 0
          ? Math.round((cr - organicConversionRate) * 100) / 100
          : null,
        topPages: Array.from(a.pages.entries())
          .map(([pageUrl, v]) => ({ pageUrl, ...v }))
          .sort((x, y) => y.revenue - x.revenue || y.sessions - x.sessions)
          .slice(0, 5),
        topReferrerFragments: Array.from(a.referrerFragments.entries())
          .map(([fragment, sessions]) => ({ fragment, sessions }))
          .sort((x, y) => y.sessions - x.sessions)
          .slice(0, 5),
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.sessions - a.sessions);

  // ---- Daglig trend (Task #1162) ----
  // Bøtt sessions per (dag, gruppe) og ordrer per (dag, attribuert gruppe).
  // Vi bruker UTC for konsistens med datakilden i DB-laget.
  interface DailyAcc {
    seoSessions: number;
    llmSessions: number;
    otherSessions: number;
    seoConversions: number;
    llmConversions: number;
    seoRevenue: number;
    llmRevenue: number;
  }
  const dailyAcc = new Map<string, DailyAcc>();
  const ensureDay = (key: string): DailyAcc => {
    let d = dailyAcc.get(key);
    if (!d) {
      d = { seoSessions: 0, llmSessions: 0, otherSessions: 0, seoConversions: 0, llmConversions: 0, seoRevenue: 0, llmRevenue: 0 };
      dailyAcc.set(key, d);
    }
    return d;
  };

  // Fyll med kontinuerlig serie hvis vi vet vindu-starten.
  if (windowStart) {
    const start = new Date(Date.UTC(
      windowStart.getUTCFullYear(),
      windowStart.getUTCMonth(),
      windowStart.getUTCDate(),
    ));
    for (let i = 0; i < windowDays; i++) {
      const d = new Date(start.getTime());
      d.setUTCDate(d.getUTCDate() + i);
      ensureDay(toIsoDay(d));
    }
  }

  for (const s of currentSessions) {
    const key = toIsoDay(s.firstSeen);
    const d = ensureDay(key);
    const c = classify(s);
    if (c.group === "seo") d.seoSessions++;
    else if (c.group === "llm") d.llmSessions++;
    else d.otherSessions++;
  }
  for (const o of currentOrders) {
    if (!CONVERTING_STATUSES.has(o.status)) continue;
    const session = findAttributingSession(o, curByVisitor);
    if (!session) continue;
    const c = classify(session);
    if (c.group !== "seo" && c.group !== "llm") continue;
    const key = toIsoDay(o.createdAt);
    const d = ensureDay(key);
    if (c.group === "seo") {
      d.seoConversions++;
      d.seoRevenue += o.orderValue ?? 0;
    } else {
      d.llmConversions++;
      d.llmRevenue += o.orderValue ?? 0;
    }
  }

  const dailyTrend: DailyTrendPoint[] = Array.from(dailyAcc.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, d]) => ({ date, ...d }));

  const topStripe: TopStripe = {
    seoSessions,
    llmSessions,
    seoConversions,
    llmConversions,
    seoRevenue,
    llmRevenue,
    deltas: {
      seoSessions: safeDelta(seoSessions, prevSeoSessions),
      llmSessions: safeDelta(llmSessions, prevLlmSessions),
      seoConversions: safeDelta(seoConversions, prevSeoConv),
      llmConversions: safeDelta(llmConversions, prevLlmConv),
      seoRevenue: safeDelta(seoRevenue, prevSeoRev),
      llmRevenue: safeDelta(llmRevenue, prevLlmRev),
    },
  };

  return { windowDays, topStripe, channelSplit, topPages, llmDeepDive, dailyTrend };
}

// ---------------------------------------------------------------------------
// CSV-eksport (Task #1161) — bygger CSV-tekst med to seksjoner: kanal-tabell
// og topp landingssider. Eksportert som ren helper slik at unit-tester kan
// verifisere både kolonner, formel-injection-beskyttelse og UTF-8 BOM uten
// å booting Express. Re-bruker samme `TrafficConversionReport`-form som
// frontend rendrer, så CSV og skjerm er garantert konsistente.
// ---------------------------------------------------------------------------

const CSV_FORMULA_TRIGGER = /^[=+\-@\t\r\n]/;
function csvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const s = typeof raw === "string" ? raw : String(raw);
  // Nøytraliser formel-injection — `=HYPERLINK(...)` o.l. skal ikke
  // utføres når en revisor åpner CSV-en i Excel/Numbers/LibreOffice.
  const safe = CSV_FORMULA_TRIGGER.test(s) ? `\t${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function groupLabel(group: "seo" | "llm" | "annet"): string {
  if (group === "seo") return "SEO";
  if (group === "llm") return "LLM";
  return "Annet";
}

export function buildTrafficConversionCsv(report: TrafficConversionReport): string {
  const lines: string[] = [];
  const row = (cells: unknown[]) => lines.push(cells.map(csvCell).join(","));

  row([`SEO & LLM trafikk-til-konvertering — siste ${report.windowDays} dager`]);
  row([]);

  // --- Seksjon 1: kanal-tabell ---
  row(["Kanal-tabell"]);
  row(["Gruppe", "Kanal", "Sesjoner", "Konverteringer", "Konv-rate %", "Omsetning (NOK)", "AOV (NOK)"]);
  for (const c of report.channelSplit) {
    row([
      groupLabel(c.group),
      c.channel,
      c.sessions,
      c.conversions,
      c.conversionRate.toFixed(2).replace(".", ","),
      Math.round(c.revenue),
      c.aov,
    ]);
  }
  row([]);

  // --- Seksjon 2: topp landingssider ---
  row(["Topp landingssider"]);
  row(["Side", "Primær gruppe", "Primær kanal", "Sesjoner", "Konverteringer", "Omsetning (NOK)", "Topp søkeord (GSC)"]);
  for (const p of report.topPages) {
    const kw = p.keywords
      .map((k) => `${k.query} (${k.clicks})`)
      .join(" · ");
    row([
      p.pageUrl,
      groupLabel(p.primarySource),
      p.primaryChannel,
      p.sessions,
      p.conversions,
      Math.round(p.revenue),
      kw,
    ]);
  }

  // BOM for at Excel åpner æøå riktig + CRLF for at de fleste verktøy
  // håndterer linje-skift som forventet.
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------------------
// DB-laget — henter rader og kaller helperen.
// ---------------------------------------------------------------------------

export async function getTrafficConversionReport(
  days: number,
  frontId?: string | null,
): Promise<TrafficConversionReport> {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const priorStart = new Date(start);
  priorStart.setDate(priorStart.getDate() - days);
  const priorEnd = new Date(start.getTime() - 1);

  // Task #1163 — Multi-tenant: når en front er valgt skal sessions,
  // orders og gsc_metrics filtreres slik at tallene kun reflekterer
  // den valgte fronten.
  //
  //   * orders har `front_id`-kolonnen — direkte WHERE-filter.
  //   * sessions/gsc_metrics har ikke `front_id`. Vi matcher i stedet
  //     hostnavnet som er bakt inn i `landing_page`/`page_url` mot
  //     front.domain + front.host_aliases. Rader uten identifiserbar
  //     vert blir utelatt for valgt-front-visningen, hvilket er ønsket
  //     oppførsel: ukjent eierskap skal ikke krediteres til en spesifikk
  //     front.
  let frontHosts: string[] | null = null;
  if (frontId) {
    const front = await getFrontById(frontId);
    if (front) {
      const hosts = new Set<string>();
      if (front.domain) hosts.add(front.domain.toLowerCase());
      for (const alias of front.hostAliases ?? []) {
        if (alias) hosts.add(String(alias).toLowerCase());
      }
      frontHosts = Array.from(hosts);
    } else {
      // Ukjent front-id → tom rapport (ingen treff). Bedre enn å
      // stille faller tilbake til "alle fronter".
      frontHosts = [];
    }
  }

  // Postgres-uttrykk som plukker host-delen ut av en URL og lower-caser.
  // `landing_page` kan være full URL ("https://host/path"), bare path
  // ("/foo") eller NULL. SUBSTRING returnerer NULL når mønsteret ikke
  // matcher, slik at relative paths blir filtrert bort under host-match.
  const sessionHostMatch = frontHosts !== null
    ? sql`LOWER(SUBSTRING(${sessions.landingPage} FROM '://([^/?#]+)')) = ANY(${frontHosts}::text[])`
    : sql`true`;
  const gscHostMatch = frontHosts !== null
    ? sql`LOWER(SUBSTRING(${gscMetrics.pageUrl} FROM '://([^/?#]+)')) = ANY(${frontHosts}::text[])`
    : sql`true`;
  const orderFrontMatch = frontId ? eq(orders.frontId, frontId) : sql`true`;

  // Hent sessions i begge vinduer. Filtrer bort intern admin-trafikk slik
  // at tallene matcher SeoRadar/Attribusjon.
  const [curSess, priorSess, curOrd, priorOrd, gsc] = await Promise.all([
    db
      .select({
        id: sessions.id,
        visitorId: sessions.visitorId,
        firstSeen: sessions.firstSeen,
        referrer: sessions.referrer,
        utmSource: sessions.utmSource,
        utmMedium: sessions.utmMedium,
        landingPage: sessions.landingPage,
      })
      .from(sessions)
      .where(and(
        gte(sessions.firstSeen, start),
        sql`${sessions.isAdmin} = false`,
        sessionHostMatch,
      )),
    db
      .select({
        id: sessions.id,
        visitorId: sessions.visitorId,
        firstSeen: sessions.firstSeen,
        referrer: sessions.referrer,
        utmSource: sessions.utmSource,
        utmMedium: sessions.utmMedium,
        landingPage: sessions.landingPage,
      })
      .from(sessions)
      .where(and(
        gte(sessions.firstSeen, priorStart),
        sql`${sessions.firstSeen} <= ${priorEnd}`,
        sql`${sessions.isAdmin} = false`,
        sessionHostMatch,
      )),
    db
      .select({
        id: orders.id,
        visitorId: orders.visitorId,
        sessionId: orders.sessionId,
        orderValue: orders.orderValue,
        status: orders.status,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(and(
        gte(orders.createdAt, start),
        orderFrontMatch,
      )),
    db
      .select({
        id: orders.id,
        visitorId: orders.visitorId,
        sessionId: orders.sessionId,
        orderValue: orders.orderValue,
        status: orders.status,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(and(
        gte(orders.createdAt, priorStart),
        sql`${orders.createdAt} <= ${priorEnd}`,
        orderFrontMatch,
      )),
    db
      .select({
        pageUrl: gscMetrics.pageUrl,
        query: gscMetrics.query,
        clicks: gscMetrics.clicks,
      })
      .from(gscMetrics)
      .where(and(
        gte(gscMetrics.date, start),
        gscHostMatch,
      )),
  ]);

  const toSessionLite = (r: typeof curSess[number]): SessionLite => ({
    id: r.id,
    visitorId: r.visitorId,
    firstSeen: r.firstSeen,
    referrer: r.referrer,
    utmSource: r.utmSource,
    utmMedium: r.utmMedium,
    landingPage: r.landingPage,
  });
  const toOrderLite = (r: typeof curOrd[number]): OrderLite => ({
    id: r.id,
    visitorId: r.visitorId,
    sessionId: r.sessionId,
    orderValue: Number(r.orderValue ?? 0),
    status: r.status ?? "pending",
    createdAt: r.createdAt,
  });

  return aggregateTrafficConversion(
    days,
    curSess.map(toSessionLite),
    curOrd.map(toOrderLite),
    priorSess.map(toSessionLite),
    priorOrd.map(toOrderLite),
    gsc.map((r) => ({ pageUrl: r.pageUrl, query: r.query, clicks: r.clicks })),
    start,
  );
}
