// Task #1136 — Innholds-studio co-pilot endpoints.
//
// Tilbyr fire endepunkter til admin-frontend (`InnholdsStudio.tsx`):
//   GET  /api/admin/content/editorial-brief  — daglig AI-brief, cachet
//   GET  /api/admin/content/ai-activity      — siste 24t utførte AI-handlinger
//   GET  /api/admin/content/topic-gaps       — kategorier med lav dekning
//   GET  /api/admin/content/ai-queue-anomaly — eldste køelementets alder
//   POST /api/admin/content/nl-command       — naturlig-språk-intent → plan
//
// Alle bak requireAdmin. Følger Task #799 røde-feil-pattern: kaster ikke,
// returnerer 4xx/5xx med tekstlig feilmelding på norsk.
import type { Express } from "express";
import { z } from "zod";
import { and, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  aiActionSuggestions,
  articles,
  categories,
  keywordSuggestions,
  mediaAssets,
  pageViews,
} from "@shared/schema";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { callAI, DEFAULT_MODEL_STR } from "../anthropic/client";
import { getSiteSetting, upsertSiteSetting } from "../storage/system";
import { REVERT_WINDOW_MS } from "../ai-copilot";
import { getRunStatuses } from "../scheduler/run-status";
import { getArticleScrollEngagement } from "../services/storefront-analytics";

const BRIEF_KEY_PREFIX = "content.editorial_brief.";

// AI-copilot suggestion-types som regnes som "innholds-handlinger" og dukker
// opp i "AI har gjort i dag"-stripen. Listen kan utvides etter hvert som
// flere typer i `server/ai-copilot.ts` knyttes til innholds-flyten.
const CONTENT_SUGGESTION_TYPES = [
  "flag_articles_for_translation",
  "auto_assign_review",
  // Task #2087 — kvalitets-baserte forslag (informasjonelle; ingen
  // mutasjoner — vises i Innholds-studio for redaktøren). Inngår både
  // i CONTENT_SUGGESTION_TYPES (filter for ai-activity-feeden) og i
  // detector-pipelinen i `runContentSuggestionDetectors()`.
  "low_quality_articles",
  "missing_alt_text",
  "dead_internal_links",
  "low_scroll_articles",
] as const;

export const CONTENT_SUGGESTION_TYPE_LIST = CONTENT_SUGGESTION_TYPES;

function todayKey(): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

interface EditorialBrief {
  date: string;
  headline: string;
  bullets: string[];
  recommendedAction: { label: string; href: string } | null;
  generatedAt: string;
}

async function buildEditorialBrief(): Promise<EditorialBrief> {
  // Hent harde fakta vi bygger briefen rundt.
  const [totalRow] = await db.select({ value: sql<number>`COUNT(*)::int` }).from(articles);
  const [draftRow] = await db
    .select({ value: sql<number>`COUNT(*)::int` })
    .from(articles)
    .where(eq(articles.status, "draft"));
  const [reviewRow] = await db
    .select({ value: sql<number>`COUNT(*)::int` })
    .from(articles)
    .where(eq(articles.reviewStatus, "pending"));
  const [queuedRow] = await db
    .select({ value: sql<number>`COUNT(*)::int` })
    .from(articles)
    .where(eq(articles.status, "scheduled"));

  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [publishedWeekRow] = await db
    .select({ value: sql<number>`COUNT(*)::int` })
    .from(articles)
    .where(and(eq(articles.status, "published"), gte(articles.publishedAt, since)));

  const facts = {
    total: Number(totalRow?.value ?? 0),
    drafts: Number(draftRow?.value ?? 0),
    review: Number(reviewRow?.value ?? 0),
    queued: Number(queuedRow?.value ?? 0),
    publishedWeek: Number(publishedWeekRow?.value ?? 0),
  };

  // Default-brief som fallback hvis AI-kallet feiler.
  const fallback: EditorialBrief = {
    date: todayKey(),
    headline:
      facts.review > 0
        ? `${facts.review} artikler venter på review.`
        : facts.drafts > 0
          ? `${facts.drafts} utkast klare for foredling.`
          : `Innholdsflyten er rolig — godt tidspunkt for nye temaer.`,
    bullets: [
      `${facts.publishedWeek} publisert siste 7 dager`,
      `${facts.queued} planlagt i kø`,
      `${facts.drafts} utkast totalt`,
    ],
    recommendedAction: facts.review > 0
      ? { label: `Tildel review (${facts.review})`, href: "review" }
      : facts.drafts > 0
        ? { label: `Åpne utkast (${facts.drafts})`, href: "art" }
        : { label: "Generer nytt innhold", href: "auto" },
    generatedAt: new Date().toISOString(),
  };

  try {
    const prompt = `Du er redaksjonell co-pilot for et norsk e-handels-magasin. Lag en kort, handlingsorientert dagsbrief til admin-redaktøren.

DAGENS FAKTA:
- ${facts.total} artikler totalt
- ${facts.drafts} i utkast
- ${facts.review} venter på review
- ${facts.queued} i AI-kø/planlagt
- ${facts.publishedWeek} publisert siste 7 dager

Returnér KUN gyldig JSON i dette formatet:
{
  "headline": "én kort setning (maks 90 tegn) — den viktigste prioriteten i dag",
  "bullets": ["maks 3 korte punkter (hver maks 70 tegn) som forklarer status"]
}`;

    const ai = await callAI({
      model: DEFAULT_MODEL_STR,
      maxTokens: 400,
      messages: [{ role: "user", content: prompt }],
    });
    const match = ai.text.match(/\{[\s\S]*\}/);
    if (!match) return fallback;
    const parsed = JSON.parse(match[0]) as { headline?: unknown; bullets?: unknown };
    const headline =
      typeof parsed.headline === "string" && parsed.headline.trim().length > 0
        ? parsed.headline.trim().slice(0, 140)
        : fallback.headline;
    const bullets = Array.isArray(parsed.bullets)
      ? parsed.bullets
          .filter((b): b is string => typeof b === "string" && b.trim().length > 0)
          .slice(0, 3)
          .map((b) => b.trim().slice(0, 110))
      : fallback.bullets;
    return {
      date: todayKey(),
      headline,
      bullets: bullets.length > 0 ? bullets : fallback.bullets,
      recommendedAction: fallback.recommendedAction,
      generatedAt: new Date().toISOString(),
    };
  } catch (e) {
    logger.warn("ContentCopilot", "Editorial brief AI-generation failed; using fallback", {
      error: String(e),
    });
    return fallback;
  }
}

// Naturlig-språk-intent-parser: enkel regex-først, AI-fallback for friere
// formuleringer. Holdt uten LLM hvis vi kan, fordi ⌘K skal være snappy.
export interface NlIntent {
  intent:
    | "publiser"
    | "planlegg"
    | "generer"
    | "oversett"
    | "review"
    | "sok"
    | "ukjent";
  query: string;
  navigateTo?: string;
  filter?: Record<string, string>;
  message: string;
}

const VERB_RE: Array<{ re: RegExp; intent: NlIntent["intent"]; nav?: string; filter?: Record<string, string> }> = [
  { re: /\b(publiser|publish)\b/i, intent: "publiser", nav: "kalender" },
  { re: /\b(planlegg|schedul)/i, intent: "planlegg", nav: "kalender" },
  { re: /\b(generer|skriv|lag)\b/i, intent: "generer", nav: "auto" },
  { re: /\b(oversett|translate)\b/i, intent: "oversett", nav: "review", filter: { reviewStatus: "needs_translation" } },
  { re: /\b(review|godkjenn|tildel)\b/i, intent: "review", nav: "review" },
  { re: /\b(s[oø]k|finn|search)\b/i, intent: "sok", nav: "bibliotek" },
];

// Spesielle "spørrings-intenter": hele setninger som mappes direkte til en
// drawer/filter i biblioteket. Sjekkes før verb-matchen slik at f.eks.
// «hvilke artikler mangler meta?» fanges opp uten å kollidere med 'søk'.
const QUERY_INTENTS: Array<{
  re: RegExp;
  intent: NlIntent["intent"];
  nav: string;
  filter: Record<string, string>;
  message: string;
}> = [
  {
    re: /(mangler|uten)\s+meta(\s|\?|$)/i,
    intent: "sok",
    nav: "bibliotek",
    filter: { missing: "meta" },
    message: "Åpner biblioteket filtrert på artikler uten meta-tittel/-beskrivelse.",
  },
  {
    re: /(utkast|drafts?)\s+(eldre|older|over)(\s+enn|\s+than)?\s+(\d+)\s*(dag|day)/i,
    intent: "sok",
    nav: "bibliotek",
    filter: { status: "draft", olderThanDays: "7" },
    message: "Åpner biblioteket filtrert på utkast eldre enn det angitte antallet dager.",
  },
  {
    re: /(mangler|uten)\s+(featured|hoved)?bilde/i,
    intent: "sok",
    nav: "bibliotek",
    filter: { missing: "image" },
    message: "Åpner biblioteket filtrert på artikler uten hovedbilde.",
  },
];

export function parseNlCommand(input: string): NlIntent {
  const q = (input || "").trim();
  if (!q) {
    return { intent: "ukjent", query: q, message: "Skriv en kommando, f.eks. 'planlegg artikkel om kollagen'." };
  }
  for (const qi of QUERY_INTENTS) {
    const m = qi.re.exec(q);
    if (m) {
      const filter = { ...qi.filter };
      // Trekk ut tall fra «utkast eldre enn N dager» når det er gitt.
      const dayMatch = q.match(/(\d+)\s*(dag|day)/i);
      if (dayMatch && filter.olderThanDays !== undefined) {
        filter.olderThanDays = dayMatch[1];
      }
      return { intent: qi.intent, query: q, navigateTo: qi.nav, filter, message: qi.message };
    }
  }
  for (const v of VERB_RE) {
    if (v.re.test(q)) {
      const subject = q.replace(v.re, "").trim();
      const messageMap: Record<NlIntent["intent"], string> = {
        publiser: subject ? `Åpner publiseringskalender — søker etter «${subject}».` : "Åpner publiseringskalender.",
        planlegg: subject ? `Åpner kalender for å planlegge «${subject}».` : "Åpner publiseringskalender.",
        generer: subject ? `Åpner AI-pipeline for å generere «${subject}».` : "Åpner AI-pipeline.",
        oversett: "Åpner review-kø filtrert på artikler som trenger oversettelse.",
        review: subject ? `Åpner review-kø — fokus «${subject}».` : "Åpner review-kø.",
        sok: subject ? `Søker i biblioteket etter «${subject}».` : "Åpner artikkel-biblioteket.",
        ukjent: "Forstod ikke kommandoen — prøv et annet verb.",
      };
      const filter: Record<string, string> = { ...(v.filter ?? {}) };
      if (subject) filter.q = subject;
      return {
        intent: v.intent,
        query: q,
        navigateTo: v.nav,
        filter: Object.keys(filter).length > 0 ? filter : undefined,
        message: messageMap[v.intent],
      };
    }
  }
  return {
    intent: "ukjent",
    query: q,
    message: `Forstod ikke «${q.slice(0, 60)}». Prøv f.eks. 'planlegg artikkel om …' eller 'oversett'.`,
  };
}

const nlBodySchema = z.object({ command: z.string().min(1).max(500) });

// Task #2087 — query-keys å invalidere på klienten etter at en NL-handling
// utløser navigasjon eller mutasjon. Frontend leser denne arrayen og
// kaller queryClient.invalidateQueries for hver nøkkel slik at admin-sider
// viser oppdatert data uten manuell refresh.
function invalidateKeysForIntent(intent: NlIntent["intent"]): string[] {
  switch (intent) {
    case "publiser":
    case "planlegg":
      return [
        "/api/admin/content/stats",
        "/api/admin/content/topic-gaps",
        "/api/admin/content/editorial-brief",
        "/api/admin/content/ai-queue-anomaly",
      ];
    case "generer":
      return [
        "/api/admin/content/stats",
        "/api/admin/content/topic-gaps",
        "/api/admin/content/suggestions",
      ];
    case "oversett":
    case "review":
      return [
        "/api/admin/content/stats",
        "/api/admin/content/ai-activity",
        "/api/admin/content/suggestions",
      ];
    case "sok":
      return [];
    case "ukjent":
    default:
      return [];
  }
}

// =====================================================================
// Task #2087 — Innholds-forslag (kvalitets-baserte detectors)
// =====================================================================
//
// Hver detektor scanner et bestemt aspekt av innholds-databasen og
// returnerer 0..N forslag med samme `type`-streng som er registrert i
// `CONTENT_SUGGESTION_TYPES`. Forslagene er informasjonelle (ingen
// mutasjon i denne tasken — frontend rendrer dem som "ting redaktøren
// bør se på"). Hvert forslag har en `articleIds`-liste som kan brukes
// til å åpne biblioteket filtrert på akkurat disse artiklene.

export interface ContentSuggestion {
  type: (typeof CONTENT_SUGGESTION_TYPES)[number];
  title: string;
  description: string;
  count: number;
  articleIds: string[];
  examples: Array<{ id: string; title: string; slug: string }>;
  metric?: Record<string, number>;
}

const QUALITY_THRESHOLD = 60;
const SCROLL_VIEW_MIN = 20;
const SCROLL_50_RATE_MAX = 0.3;
const SUGGESTION_BATCH = 25;

async function detectLowQualityArticles(): Promise<ContentSuggestion[]> {
  const rows = await db
    .select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      score: articles.aiQualityScore,
    })
    .from(articles)
    .where(
      and(
        eq(articles.status, "published"),
        isNull(articles.deletedAt),
        isNotNull(articles.aiQualityScore),
        sql`${articles.aiQualityScore} < ${QUALITY_THRESHOLD}`,
      ),
    )
    .orderBy(articles.aiQualityScore)
    .limit(SUGGESTION_BATCH);
  if (rows.length === 0) return [];
  return [
    {
      type: "low_quality_articles",
      title: `${rows.length} publiserte artikler med kvalitets-score under ${QUALITY_THRESHOLD}`,
      description:
        `Disse artiklene fikk lav AI-kvalitets-score sist de ble vurdert. ` +
        `Vurder å forbedre eller refresh-skrive dem.`,
      count: rows.length,
      articleIds: rows.map((r) => r.id),
      examples: rows.slice(0, 3).map((r) => ({ id: r.id, title: r.title, slug: r.slug })),
      metric: { threshold: QUALITY_THRESHOLD },
    },
  ];
}

async function detectMissingAltText(): Promise<ContentSuggestion[]> {
  // To kilder: artikler med hovedbilde uten alt-tekst, og media-assets
  // (image_alt_text-katalogen) som mangler altText. Vi rapporterer
  // primært på artikler siden de er det redaktøren faktisk åpner.
  const rows = await db
    .select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
    })
    .from(articles)
    .where(
      and(
        eq(articles.status, "published"),
        isNull(articles.deletedAt),
        isNotNull(articles.featuredImageUrl),
        sql`${articles.featuredImageUrl} <> ''`,
        sql`(${articles.featuredImageAlt} IS NULL OR ${articles.featuredImageAlt} = '')`,
      ),
    )
    .orderBy(desc(articles.publishedAt))
    .limit(SUGGESTION_BATCH);

  let mediaMissing = 0;
  try {
    const [m] = await db
      .select({
        missing: sql<number>`COUNT(*) FILTER (WHERE ${mediaAssets.altText} IS NULL OR ${mediaAssets.altText} = '')::int`,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.type, "image"));
    mediaMissing = Number(m?.missing ?? 0);
  } catch {
    // mediaAssets-tabellen kan være tom i nye miljøer — ignorer.
  }

  if (rows.length === 0 && mediaMissing === 0) return [];
  return [
    {
      type: "missing_alt_text",
      title:
        rows.length > 0
          ? `${rows.length} publiserte artikler har hovedbilde uten alt-tekst`
          : `${mediaMissing} bilder mangler alt-tekst`,
      description:
        `Alt-tekst er kritisk for tilgjengelighet og bilde-SEO. ` +
        `${mediaMissing > 0 ? `${mediaMissing} bilder i media-biblioteket mangler også alt-tekst. ` : ""}` +
        `Generer alt-tekst med AI fra bilde-panelet.`,
      count: rows.length,
      articleIds: rows.map((r) => r.id),
      examples: rows.slice(0, 3).map((r) => ({ id: r.id, title: r.title, slug: r.slug })),
      metric: { mediaAssetsMissing: mediaMissing },
    },
  ];
}

async function detectDeadInternalLinks(): Promise<ContentSuggestion[]> {
  // Bygg slug-settet med én spørring. Scan deretter et bulk-utvalg av
  // publiserte artikler for /blogg/<slug>-mønstre i innholdet eller i
  // article_internal_links-JSONB-feltet. Ingen N+1: én slug-spørring +
  // én artikkel-spørring.
  const slugRows = await db
    .select({ slug: articles.slug })
    .from(articles)
    .where(and(isNull(articles.deletedAt), isNotNull(articles.slug)));
  const allSlugs = new Set(slugRows.map((r) => r.slug));
  if (allSlugs.size === 0) return [];

  const candidates = await db
    .select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      content: articles.content,
      links: articles.articleInternalLinks,
    })
    .from(articles)
    .where(
      and(
        eq(articles.status, "published"),
        isNull(articles.deletedAt),
      ),
    )
    .orderBy(desc(articles.publishedAt))
    .limit(500);

  const extractSlug = (raw: string): string | null => {
    if (!raw) return null;
    const cleaned = raw
      .replace(/^https?:\/\/[^/]+/, "")
      .replace(/^\//, "")
      .replace(/\/$/, "")
      .split("?")[0]
      .split("#")[0];
    if (!cleaned.startsWith("blogg/")) return null;
    const segments = cleaned.split("/");
    return segments[segments.length - 1] || null;
  };

  const offending: Array<{ id: string; title: string; slug: string; deadCount: number }> = [];
  for (const a of candidates) {
    const dead = new Set<string>();
    if (a.content) {
      const re = /href=["']([^"']+)["']/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(a.content)) !== null) {
        const slug = extractSlug(m[1]);
        if (slug && !allSlugs.has(slug)) dead.add(slug);
      }
    }
    if (a.links) {
      try {
        const links = typeof a.links === "string" ? JSON.parse(a.links) : a.links;
        if (Array.isArray(links)) {
          for (const link of links) {
            const raw =
              typeof link === "string" ? link : (link?.slug || link?.url || link?.href || "");
            const slug = extractSlug(typeof raw === "string" ? raw : "");
            if (slug && !allSlugs.has(slug)) dead.add(slug);
          }
        }
      } catch {
        // Ignorer korrupt JSON.
      }
    }
    if (dead.size > 0) {
      offending.push({ id: a.id, title: a.title, slug: a.slug, deadCount: dead.size });
    }
    if (offending.length >= SUGGESTION_BATCH) break;
  }
  if (offending.length === 0) return [];
  const totalDead = offending.reduce((acc, o) => acc + o.deadCount, 0);
  return [
    {
      type: "dead_internal_links",
      title: `${offending.length} artikler har døde interne lenker`,
      description:
        `Lenker peker til artikler som ikke finnes (slettet eller flyttet). ` +
        `Totalt ${totalDead} døde lenker. Reparer ved å oppdatere lenken eller fjerne den.`,
      count: offending.length,
      articleIds: offending.map((o) => o.id),
      examples: offending.slice(0, 3).map((o) => ({ id: o.id, title: o.title, slug: o.slug })),
      metric: { totalDeadLinks: totalDead },
    },
  ];
}

async function detectLowScrollArticles(): Promise<ContentSuggestion[]> {
  // Gjenbruker Task #1514-aggregatet. "bouncer"-flagg samsvarer med
  // ArticleScrollEngagementCard i InnholdsAutomatikk.tsx: views ≥ 20 og
  // scroll50Rate < 0.3 over siste 30 dager.
  let report;
  try {
    report = await getArticleScrollEngagement(30);
  } catch (e) {
    logger.warn("ContentCopilot", "low_scroll_articles detector failed", { error: String(e) });
    return [];
  }
  const bouncers = report.rows
    .filter((r) => r.views >= SCROLL_VIEW_MIN && (r.scroll50Rate ?? 1) < SCROLL_50_RATE_MAX)
    .sort((a, b) => b.views - a.views)
    .slice(0, SUGGESTION_BATCH);
  if (bouncers.length === 0) return [];

  // Map slug → article-id for å gi redaktøren noe å klikke på.
  const slugs = bouncers.map((b) => b.articleSlug);
  const idRows = slugs.length > 0
    ? await db
        .select({ id: articles.id, slug: articles.slug, title: articles.title })
        .from(articles)
        .where(inArray(articles.slug, slugs))
    : [];
  const bySlug = new Map(idRows.map((r) => [r.slug, r]));
  const enriched = bouncers
    .map((b) => {
      const a = bySlug.get(b.articleSlug);
      if (!a) return null;
      return { id: a.id, title: a.title, slug: a.slug, views: b.views, scroll50Rate: b.scroll50Rate };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (enriched.length === 0) return [];
  return [
    {
      type: "low_scroll_articles",
      title: `${enriched.length} artikler bouncer (lav scroll-rate siste 30d)`,
      description:
        `Disse artiklene har minst ${SCROLL_VIEW_MIN} visninger, men under ` +
        `${Math.round(SCROLL_50_RATE_MAX * 100)}% av leserne ruller forbi midten. ` +
        `Vurder å skrive om intro/hook eller forbedre lesbarheten.`,
      count: enriched.length,
      articleIds: enriched.map((e) => e.id),
      examples: enriched.slice(0, 3).map((e) => ({ id: e.id, title: e.title, slug: e.slug })),
      metric: { viewsMin: SCROLL_VIEW_MIN, scroll50RateMax: SCROLL_50_RATE_MAX },
    },
  ];
}

const CONTENT_SUGGESTION_DETECTORS: Array<() => Promise<ContentSuggestion[]>> = [
  detectLowQualityArticles,
  detectMissingAltText,
  detectDeadInternalLinks,
  detectLowScrollArticles,
];

export async function runContentSuggestionDetectors(): Promise<ContentSuggestion[]> {
  const out: ContentSuggestion[] = [];
  for (const det of CONTENT_SUGGESTION_DETECTORS) {
    try {
      const items = await det();
      for (const item of items) out.push(item);
    } catch (e) {
      logger.warn("ContentCopilot", `detector failed: ${String(e)}`);
    }
  }
  return out;
}

export function registerContentCopilotRoutes(app: Express): void {
  app.get("/api/admin/content/editorial-brief", requireAdmin, async (_req, res) => {
    try {
      const key = `${BRIEF_KEY_PREFIX}${todayKey()}`;
      const cached = await getSiteSetting(key);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as EditorialBrief;
          if (parsed && parsed.date === todayKey()) return res.json(parsed);
        } catch {
          // Korrupt cache — bygg ny.
        }
      }
      const brief = await buildEditorialBrief();
      await upsertSiteSetting(key, JSON.stringify(brief));
      res.json(brief);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentCopilot", `editorial-brief failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke generere redaksjonell brief" });
    }
  });

  app.get("/api/admin/content/ai-activity", requireAdmin, async (_req, res) => {
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const rows = await db
        .select({
          id: aiActionSuggestions.id,
          type: aiActionSuggestions.type,
          title: aiActionSuggestions.title,
          consequenceText: aiActionSuggestions.consequenceText,
          executedAt: aiActionSuggestions.executedAt,
          revertedAt: aiActionSuggestions.revertedAt,
          status: aiActionSuggestions.status,
          reversalToken: aiActionSuggestions.reversalToken,
        })
        .from(aiActionSuggestions)
        .where(
          and(
            sql`${aiActionSuggestions.type} = ANY(${CONTENT_SUGGESTION_TYPES as unknown as string[]})`,
            sql`${aiActionSuggestions.executedAt} IS NOT NULL`,
            gte(aiActionSuggestions.executedAt, since),
          ),
        )
        .orderBy(desc(aiActionSuggestions.executedAt))
        .limit(20);

      const now = Date.now();
      const items = rows.map((r) => {
        const executed = r.executedAt instanceof Date ? r.executedAt.getTime() : 0;
        const remaining = Math.max(0, REVERT_WINDOW_MS - (now - executed));
        return {
          id: r.id,
          type: r.type,
          title: r.title,
          consequenceText: r.consequenceText,
          executedAt: r.executedAt?.toISOString() ?? null,
          revertedAt: r.revertedAt?.toISOString() ?? null,
          status: r.status,
          // Returnér tokenet slik at UI kan kalle revert-endepunktet
          // direkte. Endepunktet er bak requireAdmin så dette er trygt.
          reversalToken: r.reversalToken ?? null,
          revertable: r.status === "executed" && remaining > 0 && !!r.reversalToken,
          revertWindowRemainingMs: remaining,
        };
      });
      res.json({ items, revertWindowMs: REVERT_WINDOW_MS });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentCopilot", `ai-activity failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente AI-aktivitet" });
    }
  });

  app.get("/api/admin/content/topic-gaps", requireAdmin, async (_req, res) => {
    try {
      // Task #2087 — N+1 fjernet: keyword-lookup gjøres med en LATERAL
      // sub-select i samme spørring. Vi henter også suggestedKeyword direkte,
      // og filtrerer bort kategorier med god dekning i SQL slik at vi ikke
      // overhenter rader som umiddelbart kastes.
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const rows = await db.execute<{
        category_id: string;
        category_name: string;
        category_slug: string;
        article_count: number | string;
        view_count: number | string;
        suggested_keyword: string | null;
      }>(sql`
        SELECT
          c.id   AS category_id,
          c.name AS category_name,
          c.slug AS category_slug,
          COALESCE(COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'published' AND a.deleted_at IS NULL), 0)::int AS article_count,
          COALESCE(SUM(pv.views), 0)::int AS view_count,
          kw.keyword AS suggested_keyword
        FROM ${categories} c
        LEFT JOIN ${articles} a ON a.category_id = c.id
        LEFT JOIN (
          SELECT a2.category_id, COUNT(*)::int AS views
          FROM ${pageViews} pv2
          JOIN ${articles} a2 ON pv2.url = ('/blogg/' || a2.slug)
          WHERE pv2.created_at >= ${since}
          GROUP BY a2.category_id
        ) pv ON pv.category_id = c.id
        LEFT JOIN LATERAL (
          SELECT ${keywordSuggestions.keyword} AS keyword
          FROM ${keywordSuggestions}
          WHERE ${keywordSuggestions.categoryId} = c.id
            AND ${keywordSuggestions.used} = false
          ORDER BY ${keywordSuggestions.searchVolume} DESC NULLS LAST
          LIMIT 1
        ) kw ON true
        GROUP BY c.id, c.name, c.slug, kw.keyword
        HAVING
          COALESCE(COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'published' AND a.deleted_at IS NULL), 0) < 8
          OR COALESCE(SUM(pv.views), 0) < 100
        ORDER BY article_count ASC, view_count ASC
        LIMIT 6
      `);

      const gaps = rows.rows.map((row) => ({
        categoryId: row.category_id,
        categoryName: row.category_name,
        categorySlug: row.category_slug,
        articleCount: Number(row.article_count),
        views30d: Number(row.view_count),
        suggestedKeyword: row.suggested_keyword ?? null,
      }));

      res.json({ gaps });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentCopilot", `topic-gaps failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente tema-hull" });
    }
  });

  app.get("/api/admin/content/ai-queue-anomaly", requireAdmin, async (_req, res) => {
    try {
      // Eldste artikkel i `scheduled`-status (= AI-kø/planlagt). Hvis denne er
      // mer enn 2 timer gammel uten å ha blitt publisert, flagger vi anomali.
      const [oldest] = await db
        .select({ scheduledAt: articles.scheduledAt, updatedAt: articles.updatedAt })
        .from(articles)
        .where(and(eq(articles.status, "scheduled"), isNull(articles.deletedAt)))
        .orderBy(articles.updatedAt)
        .limit(1);
      const ref = oldest?.scheduledAt ?? oldest?.updatedAt ?? null;
      const ageMs = ref ? Date.now() - new Date(ref).getTime() : 0;
      const anomaly = ageMs > 2 * 60 * 60 * 1000;
      res.json({
        anomaly,
        oldestAgeMinutes: ref ? Math.round(ageMs / 60000) : 0,
        oldestSince: ref ? new Date(ref).toISOString() : null,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentCopilot", `ai-queue-anomaly failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke beregne kø-anomali" });
    }
  });

  app.get("/api/admin/content/job-status", requireAdmin, async (_req, res) => {
    try {
      const jobs = getRunStatuses(["auto_publish", "auto_unpublish", "auto_assign_review"]);
      res.json({ jobs });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentCopilot", `job-status failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente jobb-status" });
    }
  });

  app.post("/api/admin/content/nl-command", requireAdmin, async (req, res) => {
    const parse = nlBodySchema.safeParse(req.body);
    if (!parse.success) {
      return res.status(400).json({ error: "Mangler kommando" });
    }
    try {
      const intent = parseNlCommand(parse.data.command);
      // Task #2087 — gi klienten en eksplisitt liste over query-keys den
      // bør invalidere etter at NL-handlingen forplanter seg gjennom UI.
      // Klienten matcher mot startsWith() slik at parameteriserte varianter
      // (`/api/admin/content/ai-activity?limit=20`) også fanges.
      const invalidate = invalidateKeysForIntent(intent.intent);
      res.json({ ...intent, invalidate });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentCopilot", `nl-command failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke tolke kommandoen" });
    }
  });

  // Task #2087 — kvalitets-baserte forslag for Innholds-studio.
  // Returnerer alle forslag fra `runContentSuggestionDetectors()`.
  app.get("/api/admin/content/suggestions", requireAdmin, async (_req, res) => {
    try {
      const suggestions = await runContentSuggestionDetectors();
      res.json({
        suggestions,
        availableTypes: CONTENT_SUGGESTION_TYPES,
        generatedAt: new Date().toISOString(),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ContentCopilot", `suggestions failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente innholds-forslag" });
    }
  });
}
