// Task #960 — Foreslår alt-tekst for produktbilder via GPT-4o vision.
//
// Best-effort: hvis OpenAI-nøkkel mangler eller kallet feiler returnerer
// vi `null`, slik at admin kan skrive alt-teksten manuelt. Forslaget er
// alltid på norsk, max ~120 tegn, beskriver bildet og knytter det opp
// mot produktnavnet for å gi SEO- og skjermleser-verdi.

import OpenAI from "openai";
import { logger } from "../logger";

const TAG = "ProductImageAltSuggester";
const MAX_LEN = 140;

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

  try {
    const resp = await client.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 120,
      temperature: 0.4,
      messages: [
        {
          role: "system",
          content:
            "Du skriver beskrivende alt-tekst på norsk for produktbilder i en " +
            "nettbutikk. Hold det kort (under 140 tegn), faktabasert og " +
            "konkret. Beskriv hva som faktisk vises i bildet (vinkel, " +
            "emballasje, miljø, person/hud-type hvis relevant). Ikke start " +
            "med «Bilde av» eller «Et bilde som viser». Inkluder produktnavnet " +
            "kun hvis det er naturlig. Returner kun selve alt-teksten, ingen " +
            "anførselstegn eller forklaring.",
        },
        {
          role: "user",
          content: [
            { type: "text", text: `Produktnavn: ${args.productName}` },
            { type: "image_url", image_url: { url: args.imageUrl } },
          ],
        },
      ],
    });
    const raw = resp.choices[0]?.message?.content ?? "";
    const alt = trimSuggestion(raw);
    if (!alt) return null;
    return { alt };
  } catch (err) {
    logger.warn(TAG, "suggestProductImageAlt feilet", {
      err: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
