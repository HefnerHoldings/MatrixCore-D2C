// Task #2870 — AI-oversettelse av DAM alt-tekst på tvers av locales.
//
// `aiTranslateAssetAltText()` leser eksisterende alt-tekst for kilde-
// locale (eller bruker en angitt sourceText), oversetter via gpt-4o-mini,
// og merger inn i `assets.altTextTranslations`-mappen. Eksisterende
// manuelle oversettelser (locales som allerede har en verdi) bevares
// med mindre `overwrite=true` settes — speiler manual-vinner-prinsippet
// fra `pim/translations.ts`.
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { assets } from "@shared/schema";
import { logger } from "../../logger";
import { logAuditSystem } from "../../audit";
import OpenAI from "openai";

const TAG = "DAM/AssetTranslate";
const MODEL = "gpt-4o-mini";

function clientOrNull(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return new OpenAI({ apiKey: key });
}

export async function aiTranslateAssetAltText(args: {
  assetId: string;
  fromLocale: string;
  toLocales: string[];
  overwrite?: boolean;
}): Promise<{ translated: number; skipped: number; errors: string[] }> {
  const client = clientOrNull();
  const errors: string[] = [];
  if (!client) {
    return { translated: 0, skipped: 0, errors: ["OPENAI_API_KEY mangler"] };
  }
  const [row] = await db.select().from(assets).where(eq(assets.id, args.assetId)).limit(1);
  if (!row) return { translated: 0, skipped: 0, errors: ["Asset ikke funnet"] };

  const map = { ...(row.altTextTranslations ?? {}) } as Record<string, string>;
  const source = map[args.fromLocale];
  if (!source || !source.trim()) {
    return { translated: 0, skipped: 0, errors: [`Mangler alt-tekst for ${args.fromLocale}`] };
  }

  let translated = 0;
  let skipped = 0;
  for (const target of args.toLocales) {
    if (target === args.fromLocale) { skipped++; continue; }
    if (!args.overwrite && map[target] && map[target].trim()) { skipped++; continue; }
    try {
      const resp = await client.chat.completions.create({
        model: MODEL,
        temperature: 0.2,
        max_tokens: 200,
        messages: [
          {
            role: "system",
            content: `You translate short image alt-text for accessibility. Source locale: ${args.fromLocale}. Target locale: ${target}. Keep it concise (max ~120 chars), descriptive, and natural. Reply with ONLY the translated alt-text — no quotes, no commentary.`,
          },
          { role: "user", content: source },
        ],
      });
      const out = (resp.choices[0]?.message?.content ?? "").trim();
      if (!out) { errors.push(`empty for ${target}`); continue; }
      map[target] = out;
      translated++;
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err).slice(0, 200);
      errors.push(`${target}: ${msg}`);
      logger.warn(TAG, "alt-text translation failed", { target, err: msg });
    }
  }

  if (translated > 0) {
    await db.update(assets)
      .set({ altTextTranslations: map, updatedAt: new Date() })
      .where(eq(assets.id, args.assetId));
  }

  await logAuditSystem({
    actor: "system:dam-ai-translate",
    action: "dam_ai_translate_alt",
    entityType: "asset",
    entityId: args.assetId,
    details: { fromLocale: args.fromLocale, toLocales: args.toLocales, translated, skipped, errors: errors.length },
  });

  return { translated, skipped, errors };
}
