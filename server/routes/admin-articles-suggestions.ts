// Task #2192 — Raske AI-forslag i artikkel-editoren.
// Task #2202 — Cachen er nå persistert i Postgres slik at identiske
//   forslag-kall returnerer instant også etter server-restart og på
//   tvers av Node-prosesser. Tidligere LRU-Map-en i denne fila bodde
//   per-prosess og forsvant ved deploy/restart eller når en annen
//   instans håndterte requesten — alle redaktører fikk dermed samme
//   "kalde første gang"-opplevelsen.
//
// POST /api/admin/articles/:id/suggestions
//   body: { field: "headline" | "seo" | "paragraph", prompt: string, stream?: boolean }
//
// Mål: p50 < 1 s, p95 < 2 s for korte ledetekster.
//
// Strategi:
//   1) gpt-4o-mini (vesentlig raskere enn Claude/gpt-4o for korte forslag)
//   2) Kort system-prompt + max_tokens-cap per felt-type
//   3) SSE-streaming så editoren viser tegn umiddelbart
//   4) To-lags cache med (articleId, field, sha256(prompt))-nøkkel:
//      - L1: liten in-process LRU (≤256 entries) som tar trykket fra
//        rapid-retries i samme prosess. Cross-process-invalidering går
//        via `getDefaultCacheTransport()`-pub/sub (samme buss som
//        `SharedCache` bruker — postgres-NOTIFY i prod).
//      - L2: `ai_suggestion_cache`-tabellen i Postgres (TTL 30 min via
//        `expires_at`). Overlever restart og deles mellom prosesser.
//   5) Hit-rate logges hver 50. request slik at vi kan følge med på
//      hvor mye cachen faktisk hjelper.
//   6) `invalidateArticleSuggestions(articleId)` kalles fra publish-
//      ruten (og kan kalles fra andre artikkel-mutasjoner ved behov).

import type { Express, Request, Response } from "express";
import { createHash } from "crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import OpenAI from "openai";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { db } from "../db";
import { getDefaultCacheTransport } from "../cache/shared-cache";
import {
  aiSuggestionCache,
  AI_SUGGESTION_CACHE_DDL,
} from "@shared/schema/ai-suggestion-cache";
import {
  recordLatencySample,
  getLatencyStats,
  getAiSuggestionLatencyAlertSettings,
  updateAiSuggestionLatencyAlertSettings,
  aiSuggestionLatencyAlertSettingsSchema,
  getLatencyBuckets,
} from "../services/ai-suggestion-latency";

const TAG = "ArticleSuggestions";
const MODEL = "gpt-4o-mini";
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min — midten av 10–60-min-vinduet i task-spec
const L1_MAX = 256;
const LOG_EVERY = 50;
const INVALIDATE_CHANNEL = "ai_suggestion_cache_invalidate";

type Field = "headline" | "seo" | "paragraph";

const SYSTEM_BY_FIELD: Record<Field, string> = {
  headline:
    "Du er en norsk SEO-redaktør. Foreslå én kort, fengende tittel (maks 70 tegn). " +
    "Svar bare med tittelen, ingen anførselstegn eller forklaring.",
  seo:
    "Du er en norsk SEO-spesialist. Skriv en meta-beskrivelse på 140–155 tegn. " +
    "Svar bare med beskrivelsen, ingen markdown eller forklaring.",
  paragraph:
    "Du er en norsk innholdsforfatter for et luksus-merke. Skriv ETT avsnitt " +
    "(2–4 setninger) i en presis, varm tone. Ingen overskrifter eller markdown.",
};

const MAX_TOKENS_BY_FIELD: Record<Field, number> = {
  headline: 40,
  seo: 90,
  paragraph: 220,
};

// ---------------------------------------------------------------------
// L1 (in-process LRU) — kun en hot-cache foran Postgres
// ---------------------------------------------------------------------

type L1Entry = { text: string; expiresAt: number };
const l1 = new Map<string, L1Entry>();

function l1Get(key: string): string | null {
  const e = l1.get(key);
  if (!e) return null;
  if (e.expiresAt <= Date.now()) {
    l1.delete(key);
    return null;
  }
  // LRU bump
  l1.delete(key);
  l1.set(key, e);
  return e.text;
}

function l1Set(key: string, text: string, expiresAtMs: number): void {
  if (l1.size >= L1_MAX) {
    const oldest = l1.keys().next().value;
    if (oldest) l1.delete(oldest);
  }
  l1.set(key, { text, expiresAt: expiresAtMs });
}

function l1DeleteByArticle(articleId: string): number {
  const prefix = `${articleId}:`;
  let n = 0;
  for (const k of [...l1.keys()]) {
    if (k.startsWith(prefix)) {
      l1.delete(k);
      n++;
    }
  }
  return n;
}

// ---------------------------------------------------------------------
// L2 (Postgres) — persistent cache
// ---------------------------------------------------------------------

let tableReady: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db
      .execute(AI_SUGGESTION_CACHE_DDL)
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

function cacheKey(articleId: string, field: Field, prompt: string): string {
  const h = createHash("sha256").update(prompt.trim()).digest("hex").slice(0, 32);
  return `${articleId}:${field}:${h}`;
}

function promptHash(prompt: string): string {
  return createHash("sha256").update(prompt.trim()).digest("hex").slice(0, 32);
}

async function cacheGet(
  articleId: string,
  field: Field,
  prompt: string,
): Promise<string | null> {
  const hash = promptHash(prompt);
  const key = `${articleId}:${field}:${hash}`;

  // L1 først
  const l1Hit = l1Get(key);
  if (l1Hit !== null) {
    recordHit("l1");
    return l1Hit;
  }

  // L2 (Postgres)
  try {
    await ensureTable();
    const rows = await db
      .select({
        text: aiSuggestionCache.suggestionText,
        expiresAt: aiSuggestionCache.expiresAt,
      })
      .from(aiSuggestionCache)
      .where(
        and(
          eq(aiSuggestionCache.articleId, articleId),
          eq(aiSuggestionCache.field, field),
          eq(aiSuggestionCache.promptHash, hash),
          gt(aiSuggestionCache.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (rows.length > 0) {
      const row = rows[0];
      l1Set(key, row.text, new Date(row.expiresAt).getTime());
      recordHit("l2");
      return row.text;
    }
  } catch (err) {
    logger.error(TAG, "L2 cache lookup failed", { error: String(err) });
  }
  recordMiss();
  return null;
}

async function cacheSet(
  articleId: string,
  field: Field,
  prompt: string,
  text: string,
): Promise<void> {
  const hash = promptHash(prompt);
  const key = `${articleId}:${field}:${hash}`;
  const expiresAt = new Date(Date.now() + CACHE_TTL_MS);
  l1Set(key, text, expiresAt.getTime());
  try {
    await ensureTable();
    await db
      .insert(aiSuggestionCache)
      .values({
        articleId,
        field,
        promptHash: hash,
        suggestionText: text,
        expiresAt,
      })
      .onConflictDoUpdate({
        target: [
          aiSuggestionCache.articleId,
          aiSuggestionCache.field,
          aiSuggestionCache.promptHash,
        ],
        set: {
          suggestionText: text,
          expiresAt,
          createdAt: new Date(),
        },
      });
  } catch (err) {
    logger.error(TAG, "L2 cache write failed", { error: String(err) });
  }
}

/**
 * Tøm cache for en artikkel — kalles fra publish-ruten (og kan brukes
 * fra andre artikkel-mutasjoner ved behov). Sletter både L1 lokalt og
 * L2 i Postgres, og publiserer en pub/sub-melding så andre prosesser
 * tømmer sin egen L1.
 */
export async function invalidateArticleSuggestions(
  articleId: string,
): Promise<void> {
  if (!articleId) return;
  const removed = l1DeleteByArticle(articleId);
  try {
    await ensureTable();
    await db
      .delete(aiSuggestionCache)
      .where(eq(aiSuggestionCache.articleId, articleId));
  } catch (err) {
    logger.error(TAG, "L2 invalidate failed", {
      articleId,
      error: String(err),
    });
  }
  try {
    getDefaultCacheTransport().publish(
      INVALIDATE_CHANNEL,
      JSON.stringify({ articleId, instanceId: INSTANCE_ID }),
    );
  } catch (err) {
    logger.error(TAG, "invalidate publish failed", { error: String(err) });
  }
  if (removed > 0) {
    logger.info(TAG, "L1 invalidated", { articleId, removed });
  }
}

// ---------------------------------------------------------------------
// Cross-process L1-invalidering
// ---------------------------------------------------------------------

const INSTANCE_ID = `${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
let subscribed = false;
function ensureSubscribed(): void {
  if (subscribed) return;
  subscribed = true;
  try {
    getDefaultCacheTransport().subscribe(INVALIDATE_CHANNEL, (raw) => {
      try {
        const msg = JSON.parse(raw) as { articleId?: string; instanceId?: string };
        if (!msg || typeof msg.articleId !== "string") return;
        if (msg.instanceId === INSTANCE_ID) return; // ignorer eget ekko
        const removed = l1DeleteByArticle(msg.articleId);
        if (removed > 0) {
          logger.info(TAG, "L1 evicted by remote invalidation", {
            articleId: msg.articleId,
            removed,
          });
        }
      } catch {
        /* ignore malformed messages */
      }
    });
  } catch (err) {
    logger.error(TAG, "subscribe failed", { error: String(err) });
  }
}

// ---------------------------------------------------------------------
// Hit-rate-metrics
// ---------------------------------------------------------------------

let hitsL1 = 0;
let hitsL2 = 0;
let misses = 0;
let logCounter = 0;

function recordHit(layer: "l1" | "l2"): void {
  if (layer === "l1") hitsL1++;
  else hitsL2++;
  bumpLog();
}

function recordMiss(): void {
  misses++;
  bumpLog();
}

function bumpLog(): void {
  logCounter++;
  if (logCounter < LOG_EVERY) return;
  const total = hitsL1 + hitsL2 + misses;
  const hitRatePct =
    total > 0 ? Math.round(((hitsL1 + hitsL2) / total) * 1000) / 10 : 0;
  logger.info(TAG, "suggestion cache stats", {
    hitsL1,
    hitsL2,
    misses,
    hitRate: `${hitRatePct}%`,
    l1Size: l1.size,
    ttlMs: CACHE_TTL_MS,
  });
  logCounter = 0;
}

export interface SuggestionCacheStats {
  hitsL1: number;
  hitsL2: number;
  misses: number;
  hitRate: number;
  l1Size: number;
  resetAt: string;
}

let resetAt = new Date();

export function getSuggestionCacheStats(): SuggestionCacheStats {
  const total = hitsL1 + hitsL2 + misses;
  return {
    hitsL1,
    hitsL2,
    misses,
    hitRate: total > 0 ? (hitsL1 + hitsL2) / total : 0,
    l1Size: l1.size,
    resetAt: resetAt.toISOString(),
  };
}

export function resetSuggestionCacheStats(): void {
  hitsL1 = 0;
  hitsL2 = 0;
  misses = 0;
  logCounter = 0;
  resetAt = new Date();
}

export function _suggestionCacheStatsForTests() {
  const total = hitsL1 + hitsL2 + misses;
  return {
    hitsL1,
    hitsL2,
    misses,
    hitRate: total > 0 ? (hitsL1 + hitsL2) / total : 0,
    l1Size: l1.size,
  };
}

// ---------------------------------------------------------------------
// OpenAI-klient
// ---------------------------------------------------------------------

function getOpenAI(): OpenAI | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
}

function isField(v: unknown): v is Field {
  return v === "headline" || v === "seo" || v === "paragraph";
}

export async function _resetSuggestionCacheForTests(): Promise<void> {
  l1.clear();
  hitsL1 = 0;
  hitsL2 = 0;
  misses = 0;
  logCounter = 0;
  resetAt = new Date();
  try {
    await ensureTable();
    await db
      .delete(aiSuggestionCache)
      .where(lt(aiSuggestionCache.expiresAt, new Date(8640000000000000)));
  } catch {
    /* test helper — best effort */
  }
}

/**
 * Test-helper: forhåndsfyll L1-cachen synkront så cache-hit-grenen kan
 * testes uten å treffe OpenAI eller være avhengig av Postgres.
 */
export function _seedSuggestionCacheForTests(
  articleId: string,
  field: Field,
  prompt: string,
  text: string,
): void {
  const key = cacheKey(articleId, field, prompt);
  l1Set(key, text, Date.now() + CACHE_TTL_MS);
}

// ---------------------------------------------------------------------
// Route
// ---------------------------------------------------------------------

export function registerAdminArticleSuggestionsRoutes(app: Express) {
  ensureSubscribed();

  // Task #2208 — eksponer cache-stats til admin-dashbordet.
  app.get("/api/admin/ai/suggestion-cache-stats", requireAdmin, (_req, res) => {
    res.json(getSuggestionCacheStats());
  });

  app.post("/api/admin/ai/suggestion-cache-stats/reset", requireAdmin, (_req, res) => {
    resetSuggestionCacheStats();
    res.json(getSuggestionCacheStats());
  });

  // Task #2213 — historisk treff-rate (24t / 7d) for sparkline.
  app.get(
    "/api/admin/ai/suggestion-cache-stats/history",
    requireAdmin,
    async (req: Request, res: Response) => {
      const raw = String(req.query.range || "24h");
      const range: "24h" | "7d" = raw === "7d" ? "7d" : "24h";
      const hours = range === "7d" ? 24 * 7 : 24;
      try {
        const { readAiSuggestionCacheHistory } = await import(
          "../scheduler/ai-suggestion-cache-snapshot"
        );
        const points = await readAiSuggestionCacheHistory(hours);
        res.json({ range, points });
      } catch (err) {
        logger.error(TAG, "history endpoint failed", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Kunne ikke hente historikk" });
      }
    },
  );

  app.post("/api/admin/articles/:id/suggestions", requireAdmin, async (req: Request, res: Response) => {
    const articleId = String(req.params.id || "").trim();
    const field = req.body?.field;
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt : "";
    const wantStream = req.body?.stream !== false;

    if (!articleId) return res.status(400).json({ error: "Mangler artikkel-id" });
    if (!isField(field)) return res.status(400).json({ error: "Ugyldig felt-type" });
    if (!prompt.trim()) return res.status(400).json({ error: "Mangler prompt" });
    if (prompt.length > 4000) return res.status(400).json({ error: "Prompt er for lang" });

    const reqStartedAt = Date.now();
    const cached = await cacheGet(articleId, field, prompt);

    // Cache-hit: returner instant. SSE-klient får hele teksten i ett event.
    if (cached) {
      if (wantStream) {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
          "X-Cache": "HIT",
        });
        res.write(`event: delta\ndata: ${JSON.stringify({ text: cached })}\n\n`);
        res.write(`event: done\ndata: ${JSON.stringify({ text: cached, cached: true })}\n\n`);
        res.end();
        void recordLatencySample({
          field,
          totalMs: Date.now() - reqStartedAt,
          ttftMs: 0,
          cached: true,
          success: true,
        });
        return;
      }
      void recordLatencySample({
        field,
        totalMs: Date.now() - reqStartedAt,
        ttftMs: 0,
        cached: true,
        success: true,
      });
      return res.json({ text: cached, cached: true });
    }

    const openai = getOpenAI();
    if (!openai) {
      return res.status(503).json({ error: "OpenAI ikke konfigurert" });
    }

    const startedAt = Date.now();

    if (!wantStream) {
      try {
        const completion = await openai.chat.completions.create({
          model: MODEL,
          temperature: 0.7,
          max_tokens: MAX_TOKENS_BY_FIELD[field],
          messages: [
            { role: "system", content: SYSTEM_BY_FIELD[field] },
            { role: "user", content: prompt },
          ],
        });
        const text = (completion.choices[0]?.message?.content ?? "").trim();
        if (text) await cacheSet(articleId, field, prompt, text);
        const ms = Date.now() - startedAt;
        logger.info(TAG, "non-stream suggestion", { field, ms, len: text.length });
        void recordLatencySample({ field, totalMs: ms, cached: false, success: true });
        return res.json({ text, cached: false, latencyMs: ms });
      } catch (err) {
        logger.error(TAG, "non-stream suggestion failed", { error: String(err) });
        void recordLatencySample({
          field,
          totalMs: Date.now() - startedAt,
          cached: false,
          success: false,
        });
        return res.status(500).json({ error: "AI-kall feilet" });
      }
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Content-Encoding": "identity",
      "X-Cache": "MISS",
    });
    // Tving headers ut umiddelbart så klienten kan starte å parse SSE.
    res.flushHeaders?.();

    const send = (event: string, data: unknown) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        // Flush gjennom evt. mellomliggende streams for raskest mulig levering.
        (res as unknown as { flush?: () => void }).flush?.();
      } catch {
        /* socket closed */
      }
    };

    // Propager klient-disconnect til OpenAI så vi ikke brenner tokens
    // på en strøm ingen lytter til.
    const upstreamAbort = new AbortController();
    let aborted = false;
    req.on("close", () => {
      aborted = true;
      upstreamAbort.abort();
    });

    let acc = "";
    let firstTokenAt = 0;

    try {
      const stream = await openai.chat.completions.create(
        {
          model: MODEL,
          temperature: 0.7,
          max_tokens: MAX_TOKENS_BY_FIELD[field],
          stream: true,
          messages: [
            { role: "system", content: SYSTEM_BY_FIELD[field] },
            { role: "user", content: prompt },
          ],
        },
        { signal: upstreamAbort.signal },
      );

      for await (const chunk of stream) {
        if (aborted) break;
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          if (!firstTokenAt) firstTokenAt = Date.now();
          acc += delta;
          send("delta", { text: delta });
        }
      }

      const finalText = acc.trim();
      if (finalText) await cacheSet(articleId, field, prompt, finalText);
      const totalMs = Date.now() - startedAt;
      const ttftMs = firstTokenAt ? firstTokenAt - startedAt : null;
      logger.info(TAG, "stream suggestion", { field, totalMs, ttftMs, len: finalText.length });
      send("done", { text: finalText, cached: false, latencyMs: totalMs, ttftMs });
      res.end();
      void recordLatencySample({
        field,
        totalMs,
        ttftMs,
        cached: false,
        success: !aborted && finalText.length > 0,
      });
    } catch (err) {
      logger.error(TAG, "stream suggestion failed", { error: String(err) });
      send("error", { error: "AI-kall feilet" });
      res.end();
      void recordLatencySample({
        field,
        totalMs: Date.now() - startedAt,
        ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
        cached: false,
        success: false,
      });
    }
  });

  // Task #2210 — CRUD for hvilke e-post / SMS-mottakere som får push-varsel
  // når p95 for AI-forslag bryter SLO. Cooldown deles med admin-feed-varselet
  // (samme 30 min) — selve push-en sendes fra `maybeNotifyOnBreach`.
  app.get(
    "/api/admin/articles/suggestions/latency-alerts",
    requireAdmin,
    async (_req: Request, res: Response) => {
      try {
        const settings = await getAiSuggestionLatencyAlertSettings();
        return res.json({ settings });
      } catch (err) {
        logger.error(TAG, "GET latency-alerts feilet", { error: String(err) });
        return res.status(500).json({ error: "Kunne ikke hente innstillinger" });
      }
    },
  );

  app.put(
    "/api/admin/articles/suggestions/latency-alerts",
    requireAdmin,
    async (req: Request, res: Response) => {
      const parsed = aiSuggestionLatencyAlertSettingsSchema.partial().safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: "Ugyldig payload",
          details: parsed.error.flatten(),
        });
      }
      try {
        const next = await updateAiSuggestionLatencyAlertSettings(parsed.data);
        return res.json({ settings: next });
      } catch (err) {
        logger.error(TAG, "PUT latency-alerts feilet", { error: String(err) });
        return res.status(500).json({ error: "Kunne ikke lagre innstillinger" });
      }
    },
  );

  // Task #2203 — Aggregert latency-statistikk for AI-forslag-endepunktet.
  // Brukes av admin-dashbord for å vise p50/p95 og avdekke SLO-brudd.
  app.get(
    "/api/admin/articles/suggestions/latency-stats",
    requireAdmin,
    async (req: Request, res: Response) => {
      const raw = Number(req.query.windowMinutes ?? req.query.window ?? 60);
      const windowMinutes = Number.isFinite(raw) && raw > 0 && raw <= 60 * 24 * 7
        ? Math.floor(raw)
        : 60;
      try {
        const stats = await getLatencyStats(windowMinutes);
        return res.json({ stats, fetchedAt: new Date().toISOString() });
      } catch (err) {
        logger.error(TAG, "latency-stats failed", { error: String(err) });
        return res.status(500).json({ error: "Kunne ikke hente latency-stats" });
      }
    },
  );

  // Task #2209 — Trend-buckets for sparkline i admin-panelet.
  app.get(
    "/api/admin/articles/suggestions/latency-buckets",
    requireAdmin,
    async (req: Request, res: Response) => {
      const winRaw = Number(req.query.windowMinutes ?? req.query.window ?? 24 * 60);
      const bucketRaw = Number(req.query.bucketMinutes ?? req.query.bucket ?? 60);
      const windowMinutes = Number.isFinite(winRaw) && winRaw > 0 && winRaw <= 60 * 24 * 30
        ? Math.floor(winRaw)
        : 24 * 60;
      const bucketMinutes = Number.isFinite(bucketRaw) && bucketRaw > 0 && bucketRaw <= windowMinutes
        ? Math.floor(bucketRaw)
        : 60;
      try {
        const result = await getLatencyBuckets(windowMinutes, bucketMinutes);
        return res.json({ ...result, fetchedAt: new Date().toISOString() });
      } catch (err) {
        logger.error(TAG, "latency-buckets failed", { error: String(err) });
        return res.status(500).json({ error: "Kunne ikke hente latency-buckets" });
      }
    },
  );
}

// Eksporter for unit-tester (samme nøkkel-konvensjon som L2-PK).
export { cacheKey };
