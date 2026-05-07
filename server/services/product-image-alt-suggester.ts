// Task #960 — Foreslår alt-tekst for produktbilder via GPT-4o vision.
//
// Best-effort: hvis OpenAI-nøkkel mangler eller kallet feiler returnerer
// vi `null`, slik at admin kan skrive alt-teksten manuelt. Forslaget er
// alltid på norsk, max ~140 tegn, beskriver bildet og knytter det opp
// mot produktnavnet for å gi SEO- og skjermleser-verdi.
//
// Selve prompten ligger i `ai-prompts-store.ts` under nøkkelen
// `product_image_alt_suggest` slik at admin kan tune systemprompt,
// modell og temperatur uten kode-endring. Vi bruker direkte OpenAI-
// klient her fordi `runTemplate` ikke støtter image_url-input.

import OpenAI from "openai";
import { db } from "../db";
import { logger } from "../logger";
import { aiPromptInvocations } from "@shared/schema";
import {
  ensureAiPromptTables,
  getActiveTemplate,
  renderTemplate,
} from "./ai-prompts-store";

const TAG = "ProductImageAltSuggester";
const MAX_LEN = 140;
const PROMPT_KEY = "product_image_alt_suggest";

function clientOrNull(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return new OpenAI({ apiKey: key });
}

function trimSuggestion(raw: string): string {
  let s = raw.trim().replace(/^["']+|["']+$/g, "").replace(/\s+/g, " ");
  if (s.length > MAX_LEN) s = s.slice(0, MAX_LEN).trim();
  return s;
}

export async function suggestProductImageAlt(args: {
  imageUrl: string;
  productName: string;
}): Promise<{ alt: string } | null> {
  const client = clientOrNull();
  if (!client) {
    logger.info(TAG, "OPENAI_API_KEY mangler — hopper over alt-tekst-forslag");
    return null;
  }

  await ensureAiPromptTables();
  const template = await getActiveTemplate(PROMPT_KEY);
  if (!template) {
    logger.warn(TAG, `Aktiv prompt-template '${PROMPT_KEY}' mangler`);
    return null;
  }

  const userPrompt = renderTemplate(template.userPromptTemplate, {
    productName: args.productName,
  });

  const startedAt = Date.now();
  let inputTokens = 0;
  let outputTokens = 0;
  let success = true;
  let errorMessage: string | null = null;
  try {
    const resp = await client.chat.completions.create({
      model: template.model,
      max_tokens: 120,
      temperature: template.temperature,
      messages: [
        { role: "system", content: template.systemPrompt },
        {
          role: "user",
          content: [
            { type: "text", text: userPrompt },
            { type: "image_url", image_url: { url: args.imageUrl } },
          ],
        },
      ],
    });
    inputTokens = resp.usage?.prompt_tokens ?? 0;
    outputTokens = resp.usage?.completion_tokens ?? 0;
    const raw = resp.choices[0]?.message?.content ?? "";
    const alt = trimSuggestion(raw);
    if (!alt) {
      success = false;
      errorMessage = "tomt svar fra modell";
      return null;
    }
    return { alt };
  } catch (err) {
    success = false;
    errorMessage = String(err instanceof Error ? err.message : err).slice(0, 500);
    logger.warn(TAG, "suggestProductImageAlt feilet", { err: errorMessage });
    return null;
  } finally {
    const latencyMs = Date.now() - startedAt;
    try {
      await db.insert(aiPromptInvocations).values({
        templateId: template.id,
        templateKey: template.key,
        templateVersion: template.version,
        inputTokens,
        outputTokens,
        costOre: 0,
        latencyMs,
        success,
        errorMessage,
        frontId: null,
      });
    } catch (logErr) {
      logger.warn(TAG, "kunne ikke logge invokasjon", { err: String(logErr) });
    }
  }
}
