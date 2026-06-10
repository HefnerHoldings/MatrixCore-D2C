// AI-prescreening for survey-UGC.
//
// Best-effort: hvis OpenAI ikke er konfigurert eller kallet feiler, returnerer
// vi `null` slik at admin fortsatt kan godkjenne manuelt. Score er 0–100,
// label er pass | warn | fail.
//
// For bilder bruker vi gpt-4o vision; for video bruker vi en filnavn/-størrelse-
// heuristikk inntil vi kobler på en transcoder. Innholdet vurderes mot:
//   - Kvalitet (skarphet/lyd/lys, vurdert subjektivt av modellen)
//   - Representerbart (egnet for offentlig bruk i markedsføring)
//   - Relevant (relatert til selvbruning / huden, tema "Ditt Produkt")

import OpenAI from "openai";
import { logger } from "../logger";

const TAG = "SurveyAiPrescreen";

export interface PrescreenResult {
  score: number;        // 0–100
  label: "pass" | "warn" | "fail";
  notes: {
    quality?: string;
    representable?: string;
    relevant?: string;
    flags?: string[];
  };
}

function clientOrNull(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return new OpenAI({ apiKey: key });
}

function labelFor(score: number): "pass" | "warn" | "fail" {
  if (score >= 70) return "pass";
  if (score >= 40) return "warn";
  return "fail";
}

export async function prescreenImage(args: {
  imageDataUrl: string;
  themeHint?: string;
}): Promise<PrescreenResult | null> {
  const client = clientOrNull();
  if (!client) return null;

  try {
    const theme = args.themeHint ?? "selvbruning og hudpleie";
    const resp = await client.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 600,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Du er en moderator for kunde-bilder (UGC) som skal brukes i markedsføring. " +
            "Vurder bildet på tre dimensjoner: kvalitet (lys/skarphet), representerbart " +
            "(passer offentlig bruk, ingen nakenhet, ingen barn), og relevans for tema. " +
            "Returner JSON: { quality: 0-100, representable: 0-100, relevant: 0-100, " +
            "flags: string[], notes: { quality, representable, relevant } }.",
        },
        {
          role: "user",
          content: [
            { type: "text", text: `Tema: ${theme}` },
            { type: "image_url", image_url: { url: args.imageDataUrl } },
          ],
        },
      ],
    });
    const raw = resp.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as {
      quality?: number;
      representable?: number;
      relevant?: number;
      flags?: string[];
      notes?: { quality?: string; representable?: string; relevant?: string };
    };
    const q = Math.max(0, Math.min(100, Number(parsed.quality ?? 0)));
    const r = Math.max(0, Math.min(100, Number(parsed.representable ?? 0)));
    const v = Math.max(0, Math.min(100, Number(parsed.relevant ?? 0)));
    const score = Math.round((q + r + v) / 3);
    return {
      score,
      label: labelFor(score),
      notes: {
        quality: parsed.notes?.quality,
        representable: parsed.notes?.representable,
        relevant: parsed.notes?.relevant,
        flags: parsed.flags ?? [],
      },
    };
  } catch (err) {
    logger.warn(TAG, "prescreenImage feilet", { err: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

// For video kjører vi en lett heuristikk basert på filstørrelse + mime.
// Faktisk video-prescreen krever transcoder + frame-extraction; det
// dekkes som follow-up. Vi flagger likevel kort for admin.
export function prescreenVideoHeuristic(args: {
  fileSizeBytes: number | null | undefined;
  mimeType: string | null | undefined;
}): PrescreenResult {
  const flags: string[] = [];
  let score = 60;
  if (!args.mimeType || !/^video\//.test(args.mimeType)) {
    flags.push("ukjent_mime_type");
    score -= 20;
  }
  if (args.fileSizeBytes != null) {
    if (args.fileSizeBytes < 200_000) {
      flags.push("svært_kort_klipp");
      score -= 25;
    } else if (args.fileSizeBytes > 200 * 1024 * 1024) {
      flags.push("over_200mb");
      score -= 10;
    }
  }
  return {
    score: Math.max(0, Math.min(100, score)),
    label: labelFor(score),
    notes: {
      quality: "Video har ikke automatisk innholds-screening — sjekk manuelt.",
      flags,
    },
  };
}
