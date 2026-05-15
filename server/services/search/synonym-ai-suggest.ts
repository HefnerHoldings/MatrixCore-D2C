// Task #2303 — AI-foreslåtte synonymer fra mislykkede søk.
//
// Vi bruker `search_analytics_events` (events der `result_count = 0`
// eller veldig lav CTR) som inngang og ber GPT-4o-mini om å foreslå
// 1-3 synonym-grupper per problem-query. Forslagene lagres som
// `pending` i `search_synonym_ai_suggestions` — admin må godkjenne
// før de aktiveres som ekte `search_synonyms`-rader.

import OpenAI from "openai";
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

const TAG = "SynonymAiSuggest";
let ensurePromise: Promise<void> | null = null;

export async function ensureSynonymAiSuggestionsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_synonym_ai_suggestions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR,
          front_id VARCHAR,
          locale TEXT NOT NULL DEFAULT 'nb',
          source_query TEXT NOT NULL,
          suggested_terms TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          rationale TEXT,
          confidence REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'pending',
          decided_by VARCHAR,
          decided_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_synonym_ai_suggestions_status_idx ON search_synonym_ai_suggestions (status)`);
    } catch (err) {
      logger.warn(TAG, "ensureTable feilet", { err: String(err) });
    }
  })();
  return ensurePromise;
}

interface NoResultRow extends Record<string, unknown> {
  query_norm: string;
  searches: number;
}

async function fetchNoResultQueries(opts: { frontId: string | null; limit: number }): Promise<NoResultRow[]> {
  const r = await db.execute<NoResultRow>(sql`
    SELECT query_norm, COUNT(*)::int AS searches
    FROM search_analytics_events
    WHERE event_name = 'search_performed'
      AND result_count = 0
      AND created_at > NOW() - INTERVAL '30 days'
      ${opts.frontId ? sql`AND front_id = ${opts.frontId}` : sql``}
    GROUP BY query_norm
    HAVING COUNT(*) >= 2
    ORDER BY searches DESC
    LIMIT ${opts.limit}
  `);
  return r.rows;
}

interface AiSuggestion { synonyms: string[]; rationale: string; confidence: number }

async function askOpenAI(query: string, sampleProductNames: string[]): Promise<AiSuggestion | null> {
  if (!process.env.OPENAI_API_KEY) return null;
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const prompt = `Du er en e-handels-søkeekspert for norske kunder. En kunde søkte "${query}" men fikk INGEN treff.

Eksempler på faktiske produktnavn i katalogen:
${sampleProductNames.slice(0, 20).map((n, i) => `${i + 1}. ${n}`).join("\n")}

Foreslå 2-5 synonymer/alternative skrivemåter som kunne ha matchet kundens intensjon. Inkluder kunde-spørringen som ett av termene. Svar i JSON:
{ "synonyms": ["${query}", "...", "..."], "rationale": "kort begrunnelse på norsk", "confidence": 0.0-1.0 }`;

  try {
    const resp = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
      max_tokens: 300,
    });
    const text = resp.choices[0]?.message?.content;
    if (!text) return null;
    const parsed = JSON.parse(text) as { synonyms?: unknown; rationale?: unknown; confidence?: unknown };
    const syns = Array.isArray(parsed.synonyms)
      ? parsed.synonyms.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim().toLowerCase())
      : [];
    const uniq = Array.from(new Set(syns));
    if (uniq.length < 2) return null;
    const rationale = typeof parsed.rationale === "string" ? parsed.rationale : "";
    const confidence = typeof parsed.confidence === "number" ? Math.max(0, Math.min(1, parsed.confidence)) : 0.5;
    return { synonyms: uniq, rationale, confidence };
  } catch (err) {
    logger.warn(TAG, "OpenAI-kall feilet", { err: String(err), query });
    return null;
  }
}

async function fetchSampleProductNames(limit = 30): Promise<string[]> {
  const r = await db.execute<{ name: string } & Record<string, unknown>>(sql`
    SELECT name FROM products WHERE status = 'active' ORDER BY updated_at DESC LIMIT ${limit}
  `);
  return r.rows.map((row) => String(row.name ?? ""));
}

export interface RunSuggestResult {
  scanned: number;
  suggested: number;
  skipped: number;
}

export async function runSynonymAiSuggestionLoop(opts: {
  frontId?: string | null;
  tenantId?: string | null;
  maxQueries?: number;
} = {}): Promise<RunSuggestResult> {
  await ensureSynonymAiSuggestionsTable();
  const result: RunSuggestResult = { scanned: 0, suggested: 0, skipped: 0 };
  if (!process.env.OPENAI_API_KEY) {
    logger.info(TAG, "OPENAI_API_KEY mangler — hopp over kjøring");
    return result;
  }
  const frontId = opts.frontId ?? null;
  const queries = await fetchNoResultQueries({ frontId, limit: opts.maxQueries ?? 10 });
  if (queries.length === 0) return result;
  const sampleNames = await fetchSampleProductNames();

  for (const q of queries) {
    result.scanned += 1;
    // Hopp over hvis vi allerede har et pending/approved-forslag for samme query
    const exists = await db.execute<{ c: number } & Record<string, unknown>>(sql`
      SELECT COUNT(*)::int AS c FROM search_synonym_ai_suggestions
      WHERE source_query = ${q.query_norm}
        AND status IN ('pending', 'approved')
        AND COALESCE(front_id, '') = ${frontId ?? ""}
    `);
    if (Number(exists.rows[0]?.c ?? 0) > 0) { result.skipped += 1; continue; }
    const suggestion = await askOpenAI(q.query_norm, sampleNames);
    if (!suggestion) { result.skipped += 1; continue; }
    await db.execute(sql`
      INSERT INTO search_synonym_ai_suggestions
        (tenant_id, front_id, source_query, suggested_terms, rationale, confidence, status)
      VALUES
        (${opts.tenantId ?? null}, ${frontId}, ${q.query_norm}, ${suggestion.synonyms}::text[],
         ${suggestion.rationale}, ${suggestion.confidence}, 'pending')
    `);
    result.suggested += 1;
  }
  return result;
}

export interface SynonymAiSuggestion {
  id: string;
  frontId: string | null;
  sourceQuery: string;
  suggestedTerms: string[];
  rationale: string | null;
  confidence: number;
  status: "pending" | "approved" | "rejected";
  createdAt: Date;
}

export async function listAiSuggestions(opts: { status?: "pending" | "approved" | "rejected"; frontId?: string | null; limit?: number } = {}): Promise<SynonymAiSuggestion[]> {
  await ensureSynonymAiSuggestionsTable();
  const r = await db.execute<Record<string, unknown>>(sql`
    SELECT * FROM search_synonym_ai_suggestions
    WHERE 1=1
      ${opts.status ? sql`AND status = ${opts.status}` : sql``}
      ${opts.frontId !== undefined ? sql`AND COALESCE(front_id, '') = ${opts.frontId ?? ""}` : sql``}
    ORDER BY created_at DESC
    LIMIT ${opts.limit ?? 100}
  `);
  return r.rows.map((row) => ({
    id: String(row.id),
    frontId: (row.front_id as string | null) ?? null,
    sourceQuery: String(row.source_query),
    suggestedTerms: Array.isArray(row.suggested_terms) ? row.suggested_terms.map(String) : [],
    rationale: (row.rationale as string | null) ?? null,
    confidence: Number(row.confidence ?? 0),
    status: (row.status as "pending" | "approved" | "rejected") ?? "pending",
    createdAt: new Date(row.created_at as string),
  }));
}

export async function decideAiSuggestion(opts: {
  id: string;
  decision: "approved" | "rejected";
  decidedBy: string | null;
}): Promise<{ ok: boolean; promotedSynonymId?: string | null }> {
  await ensureSynonymAiSuggestionsTable();
  const cur = await db.execute<Record<string, unknown>>(sql`
    SELECT * FROM search_synonym_ai_suggestions WHERE id = ${opts.id}
  `);
  const row = cur.rows[0];
  if (!row) return { ok: false };
  await db.execute(sql`
    UPDATE search_synonym_ai_suggestions
    SET status = ${opts.decision}, decided_by = ${opts.decidedBy}, decided_at = NOW()
    WHERE id = ${opts.id}
  `);
  if (opts.decision !== "approved") return { ok: true, promotedSynonymId: null };
  const terms = (Array.isArray(row.suggested_terms) ? row.suggested_terms.map(String) : []).filter(Boolean);
  if (terms.length < 2) return { ok: true, promotedSynonymId: null };
  const ins = await db.execute<{ id: string } & Record<string, unknown>>(sql`
    INSERT INTO search_synonyms (front_id, terms, note, updated_by)
    VALUES (${(row.front_id as string | null) ?? null}, ${terms}::text[],
            ${`AI-godkjent fra "${String(row.source_query)}"`}, ${opts.decidedBy})
    RETURNING id
  `);
  return { ok: true, promotedSynonymId: ins.rows[0]?.id ?? null };
}
