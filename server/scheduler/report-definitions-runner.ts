// Task #636 — RapportBygger runtime engine.
// Task #642 — utvidet til å støtte alle dataSource-verdier UI-en lar
//             admin velge: orders, products, customers, campaigns,
//             articles. Ukjente verdier valideres og avvises med tydelig
//             feilmelding i `automation_runs.errorMessage`. Kolonnene i
//             CSV/HTML/PDF speiler `filters.columns`-lista (når satt og
//             gyldig), ellers brukes en fornuftig default-liste per
//             datakilde.
//
// Plukker opp report_definitions med isActive=true og nextRunAt<=now,
// kjører en enkel data-spørring basert på dataSource, sender resultatet
// som CSV-vedlegg til alle recipients via Resend, og oppdaterer
// lastSentAt + nextRunAt. Hver kjøring loggføres i automation_runs.
//
// Schedule-strenger som støttes (i samsvar med UI-builderen):
//   - 'daily'                     → +24t fra siste kjøring
//   - 'weekly'                    → +7d
//   - 'monthly'                   → +30d
//   - 'manual' / null / ukjent    → ingen automatisk planlegging
import { db } from "../db";
import { eq, and, lte, or, isNull, gte, desc, inArray, type SQL } from "drizzle-orm";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";
import {
  reportDefinitions,
  orders,
  articles,
  customers,
  products,
  adCampaigns,
  aiPulseInsights,
  AI_PULSE_SEVERITIES,
  AI_PULSE_STATUSES,
  type ReportDefinition,
} from "@shared/schema";
import { startRun, finishRun } from "../services/automation/run-history";
import { logger } from "../logger";
import { Resend } from "resend";
import PDFDocument from "pdfkit";

const TAG = "ReportDefinitionsRunner";

let cachedResend: { client: Resend; fromEmail: string } | null = null;

async function getResend(): Promise<{ client: Resend; fromEmail: string } | null> {
  if (cachedResend) return cachedResend;
  try {
    const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
    const xReplitToken = process.env.REPL_IDENTITY
      ? "repl " + process.env.REPL_IDENTITY
      : process.env.WEB_REPL_RENEWAL
        ? "depl " + process.env.WEB_REPL_RENEWAL
        : null;
    if (!hostname || !xReplitToken) return null;
    const data = await fetch(
      `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=resend`,
      { headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken } },
    ).then((r) => r.json()).then((d: { items?: Array<{ settings?: Record<string, string> }> }) => d.items?.[0]);
    const settings = data?.settings ?? {};
    if (!settings.api_key) return null;
    cachedResend = {
      client: new Resend(settings.api_key),
      fromEmail: settings.from_email || "Royal Tan <noreply@betakaroten.plus>",
    };
    return cachedResend;
  } catch {
    return null;
  }
}

function nextRunFromSchedule(schedule: string | null, from: Date = new Date()): Date | null {
  if (!schedule) return null;
  const ms = (() => {
    switch (schedule.toLowerCase()) {
      case "daily":   return 24 * 60 * 60 * 1000;
      case "weekly":  return 7 * 24 * 60 * 60 * 1000;
      case "monthly": return 30 * 24 * 60 * 60 * 1000;
      default:        return null;
    }
  })();
  if (ms === null) return null;
  return new Date(from.getTime() + ms);
}

interface ReportRows {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  summary: string;
}

// ---------------------------------------------------------------------
// Datakilde-bibliotek (Task #642).
// Hver dataSource har:
//   - et sett med kjente kolonner (`columns`) der hver kolonne mapper til
//     en Drizzle-kolonne + en valgfri verdiformatter (typisk timestamp →
//     ISO-streng for CSV-vennlighet),
//   - en default-kolonneliste som brukes når admin ikke har valgt noe i
//     `filters.columns`,
//   - hvilken Drizzle-tabell vi spør mot,
//   - hvilken kolonne som styrer datospennet (siste 30 dager) og om
//     tabellen har en `frontId`-kolonne vi kan filtrere på,
//   - en `summary`-byggefunksjon som lager en lesbar oppsummering for
//     e-post-kroppen ("X ordre, …", "Y artikler, …" osv.).
// ---------------------------------------------------------------------

// Drizzle-typer: `AnyPgColumn` matcher alle kolonner uavhengig av
// underliggende kolonne-konfig (dataType, name osv.) men beholder
// nominal-typing på kolonne-nivå — dvs. en string-literal kan ikke
// snikes inn som "kolonne". Tilsvarende for `AnyPgTable`.
interface ColumnDef {
  expr: AnyPgColumn;
  // Etter at raden er hentet kjører vi value gjennom denne (default = identity).
  format?: (v: unknown) => unknown;
}

// Task #673 — Generisk enum-filter. UI-en eksponerer en multi-select for
// hver registrert nøkkel (f.eks. "severity", "status"); runneren leser
// `filters[key]` (en array av strenger), filtrerer bort ukjente verdier
// mot `allowed`-whitelisten, og legger inn en `IN (...)` WHERE-betingelse
// dersom én eller flere gyldige verdier står igjen. Tom/manglende liste
// = ingen filter (alle verdier inkluderes).
interface EnumFilterDef {
  expr: AnyPgColumn;
  allowed: readonly string[];
  // UI-vennlig label (vises i drawer-en); default = key med stor forbokstav.
  label?: string;
}

// Task #672 — Numerisk terskel-filter. UI-en eksponerer min/max-input pr.
// registrert nøkkel (f.eks. "seoScore"); runneren leser `filters[key]`
// (et objekt `{ min?, max? }`), validerer at verdiene er tall og legger
// inn `>=`/`<=`-betingelser på kolonnen. Tom/manglende grense = ingen
// betingelse for den siden av spennet.
interface NumericFilterDef {
  expr: AnyPgColumn;
  // UI-vennlig label (vises i drawer-en); default = key med stor forbokstav.
  label?: string;
  // Anbefalte grenser som vises i UI-en (typisk 0/100 for score-felter).
  // Ren visnings-hint — runneren håndhever ingen klamping.
  min?: number;
  max?: number;
}

interface DataSourceDef<TKeys extends string = string> {
  from: AnyPgTable;
  columns: Record<TKeys, ColumnDef>;
  defaultColumns: readonly TKeys[];
  // Datospenn-kolonne (createdAt for de fleste). null = ingen tidsfilter.
  rangeColumn: AnyPgColumn | null;
  // Sortering — vanligvis `desc(<createdAt>)`. Vi godtar `SQL` (resultatet
  // av `desc(...)`) eller en bar `AnyPgColumn` (f.eks. asc/desc bygges
  // implisitt av Drizzle ved direkte bruk av kolonne).
  orderBy: SQL | AnyPgColumn;
  // Front-scope hvis tabellen har en frontId-kolonne. Ellers null.
  frontIdColumn: AnyPgColumn | null;
  // Task #673 — valgfri enum-filter-tabell. Map: filter-nøkkel (slik den
  // står i `filters`-jsonb) → kolonne + lovlige verdier.
  enumFilters?: Record<string, EnumFilterDef>;
  // Task #672 — valgfri numerisk-filter-tabell. Map: filter-nøkkel →
  // kolonne + UI-hint for min/max.
  numericFilters?: Record<string, NumericFilterDef>;
  summary: (rowCount: number, daysWindow: number) => string;
}

const isoOrNull = (v: unknown) => {
  if (v == null) return v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object" && v !== null && "toISOString" in (v as Record<string, unknown>)) {
    const fn = (v as { toISOString?: () => string }).toISOString;
    if (typeof fn === "function") return fn.call(v);
  }
  return v;
};

// Helper som låser kolonne-nøklene til den faktiske key-mengden i `columns`.
// `TColumns` infereres fra `columns`-objektet, og `defaultColumns` blir
// constraint til keys i TColumns. Resultat: TS gir feil hvis admin-default
// peker på en kolonne som ikke finnes i registret.
function defineDataSource<const TColumns extends Record<string, ColumnDef>>(
  def: {
    from: AnyPgTable;
    columns: TColumns;
    defaultColumns: readonly (keyof TColumns & string)[];
    rangeColumn: AnyPgColumn | null;
    orderBy: SQL | AnyPgColumn;
    frontIdColumn: AnyPgColumn | null;
    enumFilters?: Record<string, EnumFilterDef>;
    numericFilters?: Record<string, NumericFilterDef>;
    summary: (rowCount: number, daysWindow: number) => string;
  },
): DataSourceDef<keyof TColumns & string> {
  return def as DataSourceDef<keyof TColumns & string>;
}

const ORDERS_DATA_SOURCE = defineDataSource({
  from: orders,
  columns: {
    id:            { expr: orders.id },
    wooOrderId:    { expr: orders.wooOrderId },
    customerId:    { expr: orders.customerId },
    firstName:     { expr: orders.firstName },
    lastName:      { expr: orders.lastName },
    phone:         { expr: orders.phone },
    email:         { expr: orders.email },
    orderValue:    { expr: orders.orderValue },
    // Task #652 — legacy-alias. Eldre rapporter (lagret før kolonne-
    // navnet ble standardisert) refererer `totalAmount` i
    // `filters.columns`. Dagens orders-tabell har ingen slik kolonne;
    // uten denne aliasen ble `totalAmount` filtrert bort av
    // resolveColumns() og admin så bare en tom verdi i CSV-en. Vi
    // mapper aliasen til `orderValue` slik at legacy-rapporter får
    // samme tall ut uten at admin må redigere definisjonen på nytt.
    totalAmount:   { expr: orders.orderValue },
    wooStatus:     { expr: orders.wooStatus },
    paymentStatus: { expr: orders.paymentStatus },
    utmSource:     { expr: orders.utmSource },
    utmCampaign:   { expr: orders.utmCampaign },
    createdAt:     { expr: orders.createdAt, format: isoOrNull },
  },
  defaultColumns: ["id", "wooOrderId", "firstName", "orderValue", "wooStatus", "createdAt"] as const,
  rangeColumn: orders.createdAt,
  orderBy: desc(orders.createdAt),
  frontIdColumn: orders.frontId,
  summary: (n, days) => `${n} ordre (siste ${days} dager)`,
});

const ARTICLES_DATA_SOURCE = defineDataSource({
  from: articles,
  columns: {
    id:          { expr: articles.id },
    title:       { expr: articles.title },
    slug:        { expr: articles.slug },
    status:      { expr: articles.status },
    publishedAt: { expr: articles.publishedAt, format: isoOrNull },
    views:       { expr: articles.views },
    seoScore:    { expr: articles.seoScore },
    readabilityScore: { expr: articles.readabilityScore },
    aiQualityScore: { expr: articles.aiQualityScore },
    authorId:    { expr: articles.authorId },
    categoryId:  { expr: articles.categoryId },
    createdAt:   { expr: articles.createdAt, format: isoOrNull },
  },
  defaultColumns: ["id", "title", "status", "publishedAt"] as const,
  rangeColumn: articles.createdAt,
  orderBy: desc(articles.createdAt),
  frontIdColumn: null,
  summary: (n, days) => `${n} artikler (siste ${days} dager)`,
});

const CUSTOMERS_DATA_SOURCE = defineDataSource({
  from: customers,
  columns: {
    id:            { expr: customers.id },
    phone:         { expr: customers.phone },
    email:         { expr: customers.email },
    firstName:     { expr: customers.firstName },
    lastName:      { expr: customers.lastName },
    totalOrders:   { expr: customers.totalOrders },
    totalRevenue:  { expr: customers.totalRevenue },
    clv:           { expr: customers.clv },
    rfmSegment:    { expr: customers.rfmSegment },
    customerType:  { expr: customers.customerType },
    countryCode:   { expr: customers.countryCode },
    subscriptionStatus: { expr: customers.subscriptionStatus },
    firstOrderAt:  { expr: customers.firstOrderAt, format: isoOrNull },
    lastOrderAt:   { expr: customers.lastOrderAt,  format: isoOrNull },
    createdAt:     { expr: customers.createdAt,    format: isoOrNull },
  },
  defaultColumns: ["id", "firstName", "lastName", "email", "phone", "totalOrders", "totalRevenue", "rfmSegment", "createdAt"] as const,
  rangeColumn: customers.createdAt,
  orderBy: desc(customers.createdAt),
  frontIdColumn: null,
  summary: (n, days) => `${n} kunder (registrert siste ${days} dager)`,
});

const PRODUCTS_DATA_SOURCE = defineDataSource({
  from: products,
  columns: {
    id:          { expr: products.id },
    name:        { expr: products.name },
    slug:        { expr: products.slug },
    status:      { expr: products.status },
    weightGrams: { expr: products.weightGrams },
    shippingServiceCode: { expr: products.shippingServiceCode },
    createdAt:   { expr: products.createdAt, format: isoOrNull },
    updatedAt:   { expr: products.updatedAt, format: isoOrNull },
  },
  defaultColumns: ["id", "name", "slug", "status", "createdAt"] as const,
  rangeColumn: null, // produkter er ikke et tidsserie-datasett — ingen 30d-filter.
  orderBy: desc(products.createdAt),
  frontIdColumn: null,
  summary: (n) => `${n} produkter (alle)`,
});

const CAMPAIGNS_DATA_SOURCE = defineDataSource({
  from: adCampaigns,
  columns: {
    id:               { expr: adCampaigns.id },
    name:             { expr: adCampaigns.name },
    objective:        { expr: adCampaigns.objective },
    status:           { expr: adCampaigns.status },
    platform:         { expr: adCampaigns.platform },
    budget:           { expr: adCampaigns.budget },
    budgetType:       { expr: adCampaigns.budgetType },
    totalSpend:       { expr: adCampaigns.totalSpend },
    totalConversions: { expr: adCampaigns.totalConversions },
    totalRevenue:     { expr: adCampaigns.totalRevenue },
    utmSource:        { expr: adCampaigns.utmSource },
    utmMedium:        { expr: adCampaigns.utmMedium },
    startDate:        { expr: adCampaigns.startDate, format: isoOrNull },
    endDate:          { expr: adCampaigns.endDate,   format: isoOrNull },
    createdAt:        { expr: adCampaigns.createdAt, format: isoOrNull },
  },
  defaultColumns: ["id", "name", "platform", "status", "totalSpend", "totalConversions", "totalRevenue", "createdAt"] as const,
  rangeColumn: adCampaigns.createdAt,
  orderBy: desc(adCampaigns.createdAt),
  frontIdColumn: null,
  summary: (n, days) => `${n} kampanjer (opprettet siste ${days} dager)`,
});

// Task #654 — SEO-rapport. Bygger på `articles` med fokus på de
// SEO-spesifikke kolonnene (seoScore, readabilityScore, llmScore,
// lastScoredAt). Vi filtrerer på `lastScoredAt` slik at "siste 30 dager"
// betyr "artikler som faktisk er kvalitetsskoret i perioden" — ellers
// ville rapporten flomme over av artikler uten score.
const SEO_DATA_SOURCE = defineDataSource({
  from: articles,
  columns: {
    id:               { expr: articles.id },
    title:            { expr: articles.title },
    slug:             { expr: articles.slug },
    status:           { expr: articles.status },
    seoScore:         { expr: articles.seoScore },
    readabilityScore: { expr: articles.readabilityScore },
    llmScore:         { expr: articles.llmScore },
    aiQualityScore:   { expr: articles.aiQualityScore },
    publishedAt:      { expr: articles.publishedAt,  format: isoOrNull },
    lastScoredAt:     { expr: articles.lastScoredAt, format: isoOrNull },
  },
  defaultColumns: ["id", "title", "slug", "seoScore", "readabilityScore", "llmScore", "lastScoredAt"] as const,
  rangeColumn: articles.lastScoredAt,
  orderBy: desc(articles.lastScoredAt),
  frontIdColumn: null,
  // Task #672 — terskel-filtre for de tre score-feltene. Admin kan sette
  // min/max for hver, slik at SEO-rapporten kan snevres inn på f.eks.
  // `seoScore < 70` (artikler som trenger oppmerksomhet) eller
  // `llmScore >= 90` (toppartikler å lære av). Score-felter går 0–100.
  numericFilters: {
    seoScore:         { expr: articles.seoScore,         label: "SEO-score",         min: 0, max: 100 },
    readabilityScore: { expr: articles.readabilityScore, label: "Lesbarhets-score", min: 0, max: 100 },
    llmScore:         { expr: articles.llmScore,         label: "LLM-score",         min: 0, max: 100 },
  },
  summary: (n, days) => `${n} artikler SEO-skoret (siste ${days} dager)`,
});

// Task #654 — AI-pulse-rapport. Leser fra `ai_pulse_insights` slik at
// admin kan få ukentlig/månedlig oppsummering av hvilke pulse-signaler
// som ble generert i perioden, deres alvorlighet og status (pending/
// shown/skipped/acted). frontId-kolonnen tillater per-front-rapporter.
const AI_PULSE_DATA_SOURCE = defineDataSource({
  from: aiPulseInsights,
  columns: {
    id:          { expr: aiPulseInsights.id },
    frontId:     { expr: aiPulseInsights.frontId },
    dateKey:     { expr: aiPulseInsights.dateKey },
    signalType:  { expr: aiPulseInsights.signalType },
    signalScore: { expr: aiPulseInsights.signalScore },
    severity:    { expr: aiPulseInsights.severity },
    title:       { expr: aiPulseInsights.title },
    message:     { expr: aiPulseInsights.message },
    status:      { expr: aiPulseInsights.status },
    actionLabel: { expr: aiPulseInsights.actionLabel },
    actionHub:   { expr: aiPulseInsights.actionHub },
    actionTab:   { expr: aiPulseInsights.actionTab },
    shownAt:     { expr: aiPulseInsights.shownAt,   format: isoOrNull },
    actedAt:     { expr: aiPulseInsights.actedAt,   format: isoOrNull },
    createdAt:   { expr: aiPulseInsights.createdAt, format: isoOrNull },
  },
  defaultColumns: ["dateKey", "signalType", "severity", "title", "message", "status"] as const,
  rangeColumn: aiPulseInsights.createdAt,
  orderBy: desc(aiPulseInsights.createdAt),
  frontIdColumn: aiPulseInsights.frontId,
  // Task #673 — admin kan filtrere på alvorlighet og status. Whitelist
  // bygges fra schema-konstantene slik at tester og UI deler sannhet.
  enumFilters: {
    severity: { expr: aiPulseInsights.severity, allowed: AI_PULSE_SEVERITIES, label: "Alvorlighet" },
    status:   { expr: aiPulseInsights.status,   allowed: AI_PULSE_STATUSES,   label: "Status" },
  },
  summary: (n, days) => `${n} AI-pulse-signaler (siste ${days} dager)`,
});

export const REPORT_DATA_SOURCES = ["orders", "products", "customers", "campaigns", "articles", "seo", "ai_pulse"] as const;
export type ReportDataSource = typeof REPORT_DATA_SOURCES[number];

// Etter `defineDataSource` er hver konstant typet med en streng-litteral
// union for kolonne-nøklene. Når vi samler dem i registry-en widener vi
// dem til den generelle `DataSourceDef` (string-keys) — det gir én felles
// type å iterere over uten at vi mister kompile-tids-validering inne i
// hver enkelt definisjon.
const DATA_SOURCE_REGISTRY: Record<ReportDataSource, DataSourceDef> = {
  orders:    ORDERS_DATA_SOURCE,
  articles:  ARTICLES_DATA_SOURCE,
  customers: CUSTOMERS_DATA_SOURCE,
  products:  PRODUCTS_DATA_SOURCE,
  campaigns: CAMPAIGNS_DATA_SOURCE,
  seo:       SEO_DATA_SOURCE,
  ai_pulse:  AI_PULSE_DATA_SOURCE,
};

/**
 * Bestemmer hvilke kolonner som skal være med i rapporten. Admin kan
 * legge `{ "columns": ["id", "totalAmount", ...] }` i `filters`-jsonb;
 * vi tar bare med kolonner som faktisk er kjent for valgt dataSource.
 * Faller tilbake til datasettets default-kolonner hvis ingen gyldige
 * kolonner er valgt.
 */
export function resolveColumns(dataSource: ReportDataSource, filters: unknown): string[] {
  const def = DATA_SOURCE_REGISTRY[dataSource];
  const requested = (filters && typeof filters === "object" && filters !== null
    ? (filters as Record<string, unknown>).columns
    : null);
  if (Array.isArray(requested)) {
    const valid = requested.filter(
      (c): c is string => typeof c === "string" && c in def.columns,
    );
    if (valid.length > 0) return valid;
  }
  return [...def.defaultColumns];
}

/**
 * Task #673 — leser admin-valgte enum-filtre fra `filters[key]`.
 * Returnerer den filtrerte/validerte verdilista (kun strenger som finnes
 * i `allowed`-whitelisten). Tom liste / ukjent dataSource / ukjent
 * key / bare ugyldige verdier → tom array (ingen WHERE-betingelse).
 *
 * Eksportert slik at unit-testene kan validere whitelist-oppførsel uten
 * å treffe DB-en.
 */
export function resolveEnumFilter(
  dataSource: ReportDataSource,
  key: string,
  filters: unknown,
): string[] {
  const def = DATA_SOURCE_REGISTRY[dataSource];
  const enumDef = def.enumFilters?.[key];
  if (!enumDef) return [];
  const requested = (filters && typeof filters === "object" && filters !== null
    ? (filters as Record<string, unknown>)[key]
    : null);
  if (!Array.isArray(requested)) return [];
  return requested.filter(
    (v): v is string => typeof v === "string" && enumDef.allowed.includes(v),
  );
}

/**
 * Task #672 — leser admin-valgte numerisk-terskel-filter fra
 * `filters[key]`. Forventet form: `{ min?: number; max?: number }`.
 * Returnerer normaliserte grenser (kun gyldige, endelige tall) eller
 * `null` for siden av spennet som ikke er satt. Tom/manglende objekt /
 * ukjent dataSource / ukjent key → `{ min: null, max: null }` (ingen
 * WHERE-betingelse).
 *
 * Eksportert slik at unit-testene kan validere parsingen uten DB.
 */
export function resolveNumericFilter(
  dataSource: ReportDataSource,
  key: string,
  filters: unknown,
): { min: number | null; max: number | null } {
  const empty = { min: null, max: null };
  const def = DATA_SOURCE_REGISTRY[dataSource];
  const numDef = def.numericFilters?.[key];
  if (!numDef) return empty;
  if (!filters || typeof filters !== "object") return empty;
  const raw = (filters as Record<string, unknown>)[key];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return empty;
  const obj = raw as Record<string, unknown>;
  const parse = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };
  return { min: parse(obj.min), max: parse(obj.max) };
}

export function isKnownDataSource(value: string): value is ReportDataSource {
  return (REPORT_DATA_SOURCES as readonly string[]).includes(value);
}

/**
 * Task #653 — UI-manifest over hvilke kolonner hver dataSource støtter.
 * Brukes av RapportBygger-drawer-en for å bygge multi-select for
 * `filters.columns`. Holder UI-en i synk med runner-registret uten å
 * duplisere kolonnelista i frontend-koden.
 */
export interface ReportColumnsManifest {
  dataSource: ReportDataSource;
  columns: string[];
  defaultColumns: string[];
  // Task #673 — enum-filtre admin kan velge mellom (severity/status osv.).
  // Tom liste når dataSource ikke har enum-filtre. UI-en bygger en
  // multi-select pr. nøkkel og lagrer valg i `filters[key]`.
  enumFilters: Array<{ key: string; label: string; allowed: string[] }>;
  // Task #672 — numerisk-terskel-filtre (min/max). Tom liste når
  // dataSource ikke har numeriske filtre. UI-en bygger to input-felter
  // pr. nøkkel og lagrer valg i `filters[key] = { min, max }`.
  numericFilters: Array<{ key: string; label: string; min: number | null; max: number | null }>;
}

export function getReportColumnsManifest(): ReportColumnsManifest[] {
  return REPORT_DATA_SOURCES.map((ds) => {
    const def = DATA_SOURCE_REGISTRY[ds];
    const enumFilters = def.enumFilters
      ? Object.entries(def.enumFilters).map(([key, ef]) => ({
          key,
          label: ef.label ?? key.charAt(0).toUpperCase() + key.slice(1),
          allowed: [...ef.allowed],
        }))
      : [];
    const numericFilters = def.numericFilters
      ? Object.entries(def.numericFilters).map(([key, nf]) => ({
          key,
          label: nf.label ?? key.charAt(0).toUpperCase() + key.slice(1),
          min: nf.min ?? null,
          max: nf.max ?? null,
        }))
      : [];
    return {
      dataSource: ds,
      columns: Object.keys(def.columns),
      defaultColumns: [...def.defaultColumns],
      enumFilters,
      numericFilters,
    };
  });
}

const DEFAULT_RANGE_DAYS = 30;

// Task #655 — minste delsett av ReportDefinition som row-generatoren faktisk
// trenger. Lar preview-pathen sende inn et adhoc-objekt (uten å lagre
// noe) men beholder kompatibilitet med scheduler-stien som passerer hele
// `ReportDefinition`-raden.
type ReportInput = Pick<ReportDefinition, "dataSource" | "filters" | "frontId">;

async function generateReportRows(
  def: ReportInput,
  opts: { limit?: number } = {},
): Promise<ReportRows> {
  if (!isKnownDataSource(def.dataSource)) {
    // Eksplisitt feil → fanges av outer try/catch og lagres i
    // automation_runs.errorMessage med tydelig tekst.
    throw new Error(
      `Ukjent datakilde: "${def.dataSource}". Støttede verdier: ${REPORT_DATA_SOURCES.join(", ")}.`,
    );
  }

  const dataSource = DATA_SOURCE_REGISTRY[def.dataSource];
  const columns = resolveColumns(def.dataSource, def.filters);
  const since = new Date(Date.now() - DEFAULT_RANGE_DAYS * 24 * 60 * 60 * 1000);

  // Bygg dynamisk select basert på valgte kolonner. Drizzle aksepterer
  // `Record<string, AnyPgColumn | SQL>` i `.select(...)`, og fordi alle
  // kolonner i registret er `AnyPgColumn` ER `selectMap` typesikker —
  // ingen `as any` eller `as never` nødvendig.
  const selectMap: Record<string, AnyPgColumn> = {};
  for (const col of columns) selectMap[col] = dataSource.columns[col].expr;

  // Where-klausul: tidsspenn (når kolonnen finnes) + ev. front-scope.
  const conditions: SQL[] = [];
  if (dataSource.rangeColumn) {
    conditions.push(gte(dataSource.rangeColumn, since));
  }
  if (def.frontId && dataSource.frontIdColumn) {
    conditions.push(eq(dataSource.frontIdColumn, def.frontId));
  }
  // Task #673 — admin-valgte enum-filtre (severity/status osv.). Hvert
  // filter blir til en `IN (...)`-betingelse. Tom/missing/bare ugyldige
  // verdier → ingen WHERE-betingelse (alle rader inkluderes).
  if (dataSource.enumFilters) {
    for (const [key, enumDef] of Object.entries(dataSource.enumFilters)) {
      const values = resolveEnumFilter(def.dataSource, key, def.filters);
      if (values.length > 0) {
        conditions.push(inArray(enumDef.expr, values));
      }
    }
  }
  // Task #672 — admin-valgte numerisk-terskel-filtre. Bygger
  // `kolonne >= min` / `kolonne <= max`-betingelser per registrerte
  // numerisk-nøkkel. `null`-verdier hopper over den siden av spennet,
  // slik at kun-min eller kun-max også fungerer.
  if (dataSource.numericFilters) {
    for (const [key, numDef] of Object.entries(dataSource.numericFilters)) {
      const { min, max } = resolveNumericFilter(def.dataSource, key, def.filters);
      if (min !== null) conditions.push(gte(numDef.expr, min));
      if (max !== null) conditions.push(lte(numDef.expr, max));
    }
  }

  // `.$dynamic()` tillater conditional `.where(...)` uten at TS-typen
  // låses etter første kall — nødvendig når WHERE-klausulen kan være tom.
  const baseQuery = db.select(selectMap).from(dataSource.from).$dynamic();
  const withWhere = conditions.length > 0
    ? baseQuery.where(and(...conditions))
    : baseQuery;
  // Default 1000 rader for scheduler-kjøringer; preview overstyrer typisk
  // til 5–10 rader (Task #655) for å få et raskt sample uten å laste hele
  // datasettet.
  const limit = Math.max(1, Math.min(opts.limit ?? 1000, 1000));
  const rows = await withWhere
    .orderBy(dataSource.orderBy)
    .limit(limit);

  // Formatter verdiene per kolonne (timestamps → ISO osv.).
  const formatted = (rows as Array<Record<string, unknown>>).map((row) => {
    const out: Record<string, unknown> = {};
    for (const c of columns) {
      const fmt = dataSource.columns[c].format;
      out[c] = fmt ? fmt(row[c]) : row[c];
    }
    return out;
  });

  return {
    columns,
    rows: formatted,
    summary: dataSource.summary(formatted.length, DEFAULT_RANGE_DAYS),
  };
}

function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function rowsToCsv(report: ReportRows): string {
  const head = report.columns.map(escapeCsv).join(",");
  const body = report.rows.map((row) => report.columns.map((c) => escapeCsv((row as Record<string, unknown>)[c])).join(",")).join("\n");
  return `${head}\n${body}`;
}

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function rowsToHtmlTable(report: ReportRows): string {
  const head = report.columns.map((c) => `<th style="text-align:left;border-bottom:1px solid #ccc;padding:6px 10px">${escapeHtml(c)}</th>`).join("");
  const body = report.rows
    .map(
      (row) =>
        `<tr>${report.columns
          .map((c) => `<td style="border-bottom:1px solid #eee;padding:6px 10px">${escapeHtml((row as Record<string, unknown>)[c])}</td>`)
          .join("")}</tr>`,
    )
    .join("");
  return `<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

async function rowsToPdf(report: ReportRows, title: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(16).text(title, { underline: true });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor("#333").text(report.summary);
    doc.moveDown(0.5);
    doc.fillColor("#000").fontSize(9);
    // Enkel tabell — én kolonne per linje for kompakthet og PDF-lesbarhet.
    for (const row of report.rows.slice(0, 200)) {
      const line = report.columns.map((c) => `${c}: ${(row as Record<string, unknown>)[c] ?? ""}`).join("  |  ");
      doc.text(line);
    }
    if (report.rows.length > 200) {
      doc.moveDown(0.5).fillColor("#666").text(`… og ${report.rows.length - 200} flere rader (avkortet i PDF)`, { italic: true });
    }
    doc.end();
  });
}

async function dispatchReport(def: ReportDefinition, report: ReportRows): Promise<{ delivered: number; skipped: string[] }> {
  if (def.recipients.length === 0) return { delivered: 0, skipped: ["no_recipients"] };

  const safeName = def.name.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const subject = `Rapport: ${def.name}`;
  const format = (def.format ?? "csv").toLowerCase();

  // Task #643 — test-injection-seam. Når en stub er installert hopper
  // vi over Resend-oppslag og leverer via stubben i stedet. Catch-en
  // dekker BARE selve dynamiske importen — feil i stub-kallet skal
  // kastes videre, ellers ville en flaky stub stille bytte til ekte
  // Resend-stien og skjule problemet.
  let stub: ReturnType<typeof import("../services/automation/test-stubs").getRuntimeStub<"reportSend">> = null;
  try {
    const mod = await import("../services/automation/test-stubs");
    stub = mod.getRuntimeStub("reportSend");
  } catch { /* registry-modulen kunne ikke lastes — fall through */ }
  if (stub) {
    let delivered = 0;
    const skipped: string[] = [];
    for (const to of def.recipients) {
      const r = await stub({ to, subject, html: `<p>Stubbed: ${escapeHtml(def.name)}</p>`, format });
      if (r.ok) delivered++;
      else skipped.push(`${to}: ${r.error ?? "unknown"}`);
    }
    return { delivered, skipped };
  }

  const resend = await getResend();
  if (!resend) return { delivered: 0, skipped: ["resend_not_configured"] };

  // Bygg innhold + ev. vedlegg basert på valgt format.
  let html: string;
  let attachments: Array<{ filename: string; content: string }> | undefined;

  switch (format) {
    case "html": {
      // HTML-rapport rendres inline i e-postkroppen, ingen vedlegg.
      html = `
<p>Hei,</p>
<p>Her er den planlagte rapporten <strong>${escapeHtml(def.name)}</strong>.</p>
<p>${escapeHtml(report.summary)}</p>
${rowsToHtmlTable(report)}
<p style="margin-top:16px">– MatrixCore-automatisering</p>`;
      attachments = undefined;
      break;
    }
    case "pdf": {
      const pdfBuffer = await rowsToPdf(report, def.name);
      html = `
<p>Hei,</p>
<p>Her er den planlagte rapporten <strong>${escapeHtml(def.name)}</strong>.</p>
<p>${escapeHtml(report.summary)}</p>
<p>PDF-rapporten ligger som vedlegg.</p>
<p>– MatrixCore-automatisering</p>`;
      attachments = [{ filename: `${safeName}.pdf`, content: pdfBuffer.toString("base64") }];
      break;
    }
    case "csv":
    default: {
      const csv = rowsToCsv(report);
      html = `
<p>Hei,</p>
<p>Her er den planlagte rapporten <strong>${escapeHtml(def.name)}</strong>.</p>
<p>${escapeHtml(report.summary)}</p>
<p>CSV-data ligger som vedlegg.</p>
<p>– MatrixCore-automatisering</p>`;
      attachments = [{ filename: `${safeName}.csv`, content: Buffer.from(csv, "utf-8").toString("base64") }];
      break;
    }
  }

  let delivered = 0;
  const skipped: string[] = [];
  for (const to of def.recipients) {
    try {
      await resend.client.emails.send({
        from: resend.fromEmail,
        to,
        subject,
        html,
        attachments,
      });
      delivered++;
    } catch (err) {
      skipped.push(`${to}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { delivered, skipped };
}

export async function processReportDefinitionsJob(): Promise<void> {
  const now = new Date();
  let due: ReportDefinition[];
  try {
    // Whitelist støttede schedules (daily/weekly/monthly). Tidligere
    // versjoner aksepterte 'quarterly' og evt. fritekst — uten denne
    // whitelisten ville nextRunFromSchedule returnere null, nextRunAt
    // bli stående NULL, og raden ville bli plukket opp ved hver tick
    // (perpetual re-run / spam).
    due = await db
      .select()
      .from(reportDefinitions)
      .where(
        and(
          eq(reportDefinitions.isActive, true),
          inArray(reportDefinitions.schedule, ["daily", "weekly", "monthly"]),
          or(isNull(reportDefinitions.nextRunAt), lte(reportDefinitions.nextRunAt, now)),
        ),
      );
  } catch (err) {
    logger.warn(TAG, `List report-definitions failed: ${String(err)}`);
    return;
  }
  if (due.length === 0) return;

  for (const def of due) {
    const runId = await startRun({
      kind: "report_definition",
      referenceId: def.id,
      frontId: def.frontId,
      details: { schedule: def.schedule, dataSource: def.dataSource, recipients: def.recipients.length },
    });

    try {
      const report = await generateReportRows(def);
      const dispatch = await dispatchReport(def, report);

      const next = nextRunFromSchedule(def.schedule, now);
      await db
        .update(reportDefinitions)
        .set({
          lastSentAt: dispatch.delivered > 0 ? now : def.lastSentAt,
          nextRunAt: next,
          updatedAt: now,
        })
        .where(eq(reportDefinitions.id, def.id));

      if (dispatch.delivered === 0 && dispatch.skipped.length > 0) {
        await finishRun({
          runId,
          status: "failed",
          errorMessage: `Ingen mottaker fikk rapporten. ${dispatch.skipped.join("; ")}`,
          details: { rows: report.rows.length, recipients: def.recipients.length, skipped: dispatch.skipped },
          notifyTitle: `Rapport feilet: ${def.name}`,
          notifyLink: "/admin/matrixcore/rapport",
        });
      } else {
        await finishRun({
          runId,
          status: "completed",
          details: {
            rows: report.rows.length,
            delivered: dispatch.delivered,
            skipped: dispatch.skipped,
            summary: report.summary,
            columns: report.columns,
          },
        });
        if (dispatch.delivered > 0) {
          logger.info(TAG, `Report "${def.name}" delivered to ${dispatch.delivered}/${def.recipients.length} recipient(s)`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await finishRun({
        runId,
        status: "failed",
        errorMessage: msg,
        notifyTitle: `Rapport feilet: ${def.name}`,
        notifyLink: "/admin/matrixcore/rapport",
      });
      // Sett nextRunAt videre slik at en ugyldig dataSource ikke fører
      // til perpetual re-run hver scheduler-tick (jf. whitelist-kommentar
      // over). Lar lastSentAt være urørt.
      try {
        const next = nextRunFromSchedule(def.schedule, now);
        await db
          .update(reportDefinitions)
          .set({ nextRunAt: next, updatedAt: now })
          .where(eq(reportDefinitions.id, def.id));
      } catch {
        // best-effort
      }
      logger.error(TAG, `Report "${def.name}" failed: ${msg}`);
    }
  }
}

// ---------------------------------------------------------------------
// Task #655 — Forhåndsvisnings-API.
// Eksponerer `generateReportPreview` som tar et adhoc-input (dataSource,
// filters, frontId, format, name, limit) og returnerer et lite sample
// (5–10 rader) i ønsket format. Bruker SAMME `generateReportRows` +
// `rowsToCsv|rowsToHtmlTable|rowsToPdf` som scheduleren slik at preview
// matcher det som faktisk blir sendt — kun limit og kilde-objektet er
// annerledes.
// ---------------------------------------------------------------------
export type ReportPreviewFormat = "csv" | "html" | "pdf";

export interface ReportPreviewInput {
  dataSource: string;
  filters?: unknown;
  frontId?: string | null;
  format?: string;
  name?: string;
  limit?: number;
}

export interface ReportPreviewResult {
  format: ReportPreviewFormat;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  summary: string;
  sampleSize: number;
  csv?: string;
  html?: string;
  pdfBase64?: string;
}

const PREVIEW_DEFAULT_LIMIT = 10;
const PREVIEW_MAX_LIMIT = 50;

function normalizePreviewFormat(value: string | undefined): ReportPreviewFormat {
  const v = (value ?? "csv").toLowerCase();
  if (v === "html") return "html";
  if (v === "pdf") return "pdf";
  return "csv";
}

export async function generateReportPreview(input: ReportPreviewInput): Promise<ReportPreviewResult> {
  if (typeof input.dataSource !== "string" || !isKnownDataSource(input.dataSource)) {
    throw new Error(
      `Ukjent datakilde: "${String(input.dataSource)}". Støttede verdier: ${REPORT_DATA_SOURCES.join(", ")}.`,
    );
  }
  const limit = Math.max(1, Math.min(input.limit ?? PREVIEW_DEFAULT_LIMIT, PREVIEW_MAX_LIMIT));
  const previewDef: ReportInput = {
    dataSource: input.dataSource,
    filters: (input.filters ?? {}) as ReportDefinition["filters"],
    frontId: input.frontId ?? null,
  };
  const report = await generateReportRows(previewDef, { limit });

  const format = normalizePreviewFormat(input.format);
  const result: ReportPreviewResult = {
    format,
    columns: report.columns,
    rows: report.rows,
    summary: report.summary,
    sampleSize: report.rows.length,
  };
  switch (format) {
    case "html":
      result.html = rowsToHtmlTable(report);
      break;
    case "pdf": {
      const title = (input.name ?? "").trim() || "Rapport — forhåndsvisning";
      const buf = await rowsToPdf(report, title);
      result.pdfBase64 = buf.toString("base64");
      break;
    }
    case "csv":
    default:
      result.csv = rowsToCsv(report);
      break;
  }
  return result;
}

// Test-API (Task #642 + #655). Vi eksponerer den interne row-generatoren
// + preview-helperen slik at node:test-suiten kan kjøre én iterasjon per
// dataSource og verifisere CSV-output uten å booe en full scheduler-tick.
export const __testApi = {
  generateReportRows,
  generateReportPreview,
  rowsToCsv,
  rowsToHtmlTable,
  resolveColumns,
  resolveEnumFilter,
  REPORT_DATA_SOURCES,
};
