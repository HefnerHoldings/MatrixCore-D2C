// Auto-translate-rute for admin-UI.
//
// Klienten oppdager nøkler hvor en-verdien fortsatt er identisk med nb-
// verdien (dvs. ikke ekte oversatt) og sender dem hit i batcher.
//
// Vi:
//   1. Slår opp i `admin_i18n_translations` (cache).
//   2. For nøkler som mangler — eller hvor `source_text` har endret seg —
//      kaller vi OpenAI for batch-oversettelse.
//   3. Lagrer resultatet (UPSERT) og returnerer hele kartet.
//
// Cachen gjør at hver streng bare oversettes én gang. Norsk er kilden;
// alle andre språk genereres herfra.
import type { Express, Request, Response } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import OpenAI from "openai";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  adminI18nTranslations,
  ADMIN_I18N_TABLE_DDL,
} from "@shared/schema/admin-i18n-cache";
import { z } from "zod";

const SUPPORTED_TARGETS = new Set(["en"]);
const MAX_ITEMS_PER_REQUEST = 100;
const TRANSLATE_MODEL = "gpt-4o-mini";

const itemSchema = z.object({
  key: z.string().min(1).max(512),
  source: z.string().min(1).max(2000),
});

const bodySchema = z.object({
  targetLocale: z.string().min(2).max(8),
  items: z.array(itemSchema).min(1).max(MAX_ITEMS_PER_REQUEST),
});

let tableReady: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db
      .execute(ADMIN_I18N_TABLE_DDL)
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

let openaiClient: OpenAI | null = null;
function getOpenAI(): OpenAI | null {
  if (!process.env.OPENAI_API_KEY) return null;
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return openaiClient;
}

interface CachedRow {
  key: string;
  sourceText: string;
  translatedText: string;
}

async function loadCache(
  locale: string,
  keys: string[],
): Promise<Map<string, CachedRow>> {
  if (keys.length === 0) return new Map();
  const rows = await db
    .select({
      key: adminI18nTranslations.key,
      sourceText: adminI18nTranslations.sourceText,
      translatedText: adminI18nTranslations.translatedText,
    })
    .from(adminI18nTranslations)
    .where(
      and(
        eq(adminI18nTranslations.locale, locale),
        inArray(adminI18nTranslations.key, keys),
      ),
    );
  const out = new Map<string, CachedRow>();
  for (const row of rows) out.set(row.key, row);
  return out;
}

async function persistTranslations(
  locale: string,
  entries: Array<{ key: string; source: string; translated: string }>,
): Promise<void> {
  if (entries.length === 0) return;
  // Bulk-upsert — én tur til DB pr. batch (≤80 rader).
  await db
    .insert(adminI18nTranslations)
    .values(
      entries.map((e) => ({
        key: e.key,
        locale,
        sourceText: e.source,
        translatedText: e.translated,
      })),
    )
    .onConflictDoUpdate({
      target: [adminI18nTranslations.key, adminI18nTranslations.locale],
      set: {
        sourceText: sql`EXCLUDED.source_text`,
        translatedText: sql`EXCLUDED.translated_text`,
        updatedAt: sql`NOW()`,
      },
    });
}

const LOCALE_LABELS: Record<string, string> = {
  en: "English",
};

async function translateBatch(
  locale: string,
  items: Array<{ key: string; source: string }>,
): Promise<Map<string, string>> {
  const client = getOpenAI();
  if (!client) {
    logger.warn("AdminI18nTranslate", "OPENAI_API_KEY mangler — hopper over oversettelse");
    return new Map();
  }
  const target = LOCALE_LABELS[locale] ?? locale;

  const numbered = items.map((it, idx) => `${idx + 1}. ${it.source}`).join("\n");
  const system = [
    `You are a professional Norwegian→${target} translator for an e-commerce admin UI.`,
    "Translate each numbered Norwegian string to natural, concise UI English.",
    "Preserve any {{placeholders}}, HTML/JSX tags, leading/trailing punctuation and arrow symbols (→, …) exactly.",
    "Do NOT add quotes, explanations or numbering — return ONLY a JSON object.",
    `Output strictly: {"translations": [{"i": 1, "t": "..."}, ...]} with one entry per input line.`,
  ].join(" ");

  let raw: string | null = null;
  try {
    const completion = await client.chat.completions.create({
      model: TRANSLATE_MODEL,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: numbered },
      ],
    });
    raw = completion.choices[0]?.message?.content ?? null;
  } catch (err) {
    logger.error("AdminI18nTranslate", "OpenAI-kall feilet", {
      error: err instanceof Error ? err.message : String(err),
      count: items.length,
    });
    return new Map();
  }

  if (!raw) return new Map();
  let parsed: { translations?: Array<{ i?: number; t?: string }> } = {};
  try {
    parsed = JSON.parse(raw);
  } catch {
    logger.warn("AdminI18nTranslate", "Kunne ikke parse OpenAI-respons", { raw: raw.slice(0, 200) });
    return new Map();
  }
  const out = new Map<string, string>();
  for (const entry of parsed.translations ?? []) {
    if (typeof entry.i !== "number" || typeof entry.t !== "string") continue;
    const item = items[entry.i - 1];
    if (!item) continue;
    const value = entry.t.trim();
    if (value.length === 0) continue;
    out.set(item.key, value);
  }
  return out;
}

export function registerAdminI18nTranslateRoutes(app: Express): void {
  app.post("/api/admin/i18n/auto-translate", requireAdmin, async (req: Request, res: Response) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_body", detail: parsed.error.flatten() });
    }
    const { targetLocale, items } = parsed.data;
    const locale = targetLocale.slice(0, 2).toLowerCase();
    if (!SUPPORTED_TARGETS.has(locale)) {
      return res.status(400).json({ error: "unsupported_locale", supported: Array.from(SUPPORTED_TARGETS) });
    }

    try {
      await ensureTable();
    } catch (err) {
      logger.error("AdminI18nTranslate", "ensureTable feilet", {
        error: err instanceof Error ? err.message : String(err),
      });
      return res.status(500).json({ error: "table_init_failed" });
    }

    // Dedupliser per request — flere widgets kan be om samme nøkkel.
    const byKey = new Map<string, string>();
    for (const it of items) byKey.set(it.key, it.source);
    const uniqueKeys = Array.from(byKey.keys());

    let cache: Map<string, CachedRow>;
    try {
      cache = await loadCache(locale, uniqueKeys);
    } catch (err) {
      logger.error("AdminI18nTranslate", "loadCache feilet", {
        error: err instanceof Error ? err.message : String(err),
      });
      cache = new Map();
    }

    const translations: Record<string, string> = {};
    const needsTranslation: Array<{ key: string; source: string }> = [];

    for (const key of uniqueKeys) {
      const source = byKey.get(key)!;
      const cached = cache.get(key);
      if (cached && cached.sourceText === source) {
        translations[key] = cached.translatedText;
      } else {
        needsTranslation.push({ key, source });
      }
    }

    if (needsTranslation.length > 0) {
      const fresh = await translateBatch(locale, needsTranslation);
      const persistEntries: Array<{ key: string; source: string; translated: string }> = [];
      for (const { key, source } of needsTranslation) {
        const translated = fresh.get(key);
        if (translated && translated !== source) {
          translations[key] = translated;
          persistEntries.push({ key, source, translated });
        }
      }
      if (persistEntries.length > 0) {
        try {
          await persistTranslations(locale, persistEntries);
        } catch (err) {
          logger.error("AdminI18nTranslate", "persistTranslations feilet", {
            error: err instanceof Error ? err.message : String(err),
            count: persistEntries.length,
          });
        }
      }
    }

    res.json({
      translations,
      cached: uniqueKeys.length - needsTranslation.length,
      translated: needsTranslation.length > 0 ? Object.keys(translations).length - (uniqueKeys.length - needsTranslation.length) : 0,
    });
  });
}
