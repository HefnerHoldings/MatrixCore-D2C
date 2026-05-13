// Task #2192 — Raske AI-forslag i artikkel-editoren.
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
//   4) In-memory LRU-cache på (articleId, field, sha256(prompt)) — identiske
//      kall returneres instant. TTL 10 min, kapasitet 256 entries.

import type { Express, Request, Response } from "express";
import { createHash } from "crypto";
import OpenAI from "openai";
import { requireAdmin } from "../auth";
import { logger } from "../logger";

const TAG = "ArticleSuggestions";
const MODEL = "gpt-4o-mini";
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 256;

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

type CacheEntry = { text: string; ts: number };
const cache = new Map<string, CacheEntry>();

function cacheKey(articleId: string, field: Field, prompt: string): string {
  const h = createHash("sha256").update(prompt.trim()).digest("hex").slice(0, 32);
  return `${articleId}:${field}:${h}`;
}

function cacheGet(key: string): string | null {
  const e = cache.get(key);
  if (!e) return null;
  if (Date.now() - e.ts > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, e);
  return e.text;
}

function cacheSet(key: string, text: string): void {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { text, ts: Date.now() });
}

function getOpenAI(): OpenAI | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
}

function isField(v: unknown): v is Field {
  return v === "headline" || v === "seo" || v === "paragraph";
}

export function _resetSuggestionCacheForTests() {
  cache.clear();
}

export function registerAdminArticleSuggestionsRoutes(app: Express) {
  app.post("/api/admin/articles/:id/suggestions", requireAdmin, async (req: Request, res: Response) => {
    const articleId = String(req.params.id || "").trim();
    const field = req.body?.field;
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt : "";
    const wantStream = req.body?.stream !== false;

    if (!articleId) return res.status(400).json({ error: "Mangler artikkel-id" });
    if (!isField(field)) return res.status(400).json({ error: "Ugyldig felt-type" });
    if (!prompt.trim()) return res.status(400).json({ error: "Mangler prompt" });
    if (prompt.length > 4000) return res.status(400).json({ error: "Prompt er for lang" });

    const key = cacheKey(articleId, field, prompt);
    const cached = cacheGet(key);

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
        return res.end();
      }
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
        if (text) cacheSet(key, text);
        const ms = Date.now() - startedAt;
        logger.info(TAG, "non-stream suggestion", { field, ms, len: text.length });
        return res.json({ text, cached: false, latencyMs: ms });
      } catch (err) {
        logger.error(TAG, "non-stream suggestion failed", { error: String(err) });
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
      if (finalText) cacheSet(key, finalText);
      const totalMs = Date.now() - startedAt;
      const ttftMs = firstTokenAt ? firstTokenAt - startedAt : null;
      logger.info(TAG, "stream suggestion", { field, totalMs, ttftMs, len: finalText.length });
      send("done", { text: finalText, cached: false, latencyMs: totalMs, ttftMs });
      res.end();
    } catch (err) {
      logger.error(TAG, "stream suggestion failed", { error: String(err) });
      send("error", { error: "AI-kall feilet" });
      res.end();
    }
  });
}
