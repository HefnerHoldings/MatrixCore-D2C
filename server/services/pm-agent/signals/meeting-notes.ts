// Task #2967 — Møte-notat-tolker. Bruker LLM til å trekke action items
// fra fritekst-notater. Kalles fra både runner-kapabiliteten
// "meeting-notes-extract" og fra dedikert UI-endepunkt.

import { logger } from "../../../logger";

const TAG = "pm-agent/signals/meeting-notes";
const MEETING_TIMEOUT_MS = 25_000;

export interface MeetingActionItem {
  title: string;
  ownerHint?: string | null;
  dueHint?: string | null;
  notes?: string | null;
}

export interface ExtractResult {
  items: MeetingActionItem[];
  costOre: number;
  tokensInput?: number;
  tokensOutput?: number;
}

const SYSTEM = `Du tolker norske møte-notater og plukker ut action items.
Returner KUN gyldig JSON-array, hvert element: {"title": string, "ownerHint": string|null, "dueHint": string|null, "notes": string|null}.
Hvis ingen action items, returner []. Norsk bokmål.`;

export async function extractActionItemsFromNotes(notes: string): Promise<ExtractResult> {
  const text = (notes ?? "").trim();
  if (!text) return { items: [], costOre: 0 };
  try {
    const { callAI } = await import("../../../ai-provider");
    const resp = await Promise.race([
      callAI({
        model: "claude-3-5-sonnet-20241022",
        maxTokens: 1500,
        system: SYSTEM,
        messages: [{ role: "user", content: text.slice(0, 12_000) }],
        temperature: 0.1,
        frontId: null,
      }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("meeting_notes_timeout")), MEETING_TIMEOUT_MS)),
    ]);
    const trimmed = resp.text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    let arr: unknown;
    try {
      arr = JSON.parse(trimmed);
    } catch {
      // Forsøk å finne første JSON-array i teksten.
      const m = trimmed.match(/\[[\s\S]*\]/);
      arr = m ? JSON.parse(m[0]) : [];
    }
    const items = Array.isArray(arr)
      ? arr
          .map((x) => {
            if (!x || typeof x !== "object") return null;
            const o = x as Record<string, unknown>;
            const title = typeof o.title === "string" ? o.title.trim() : "";
            if (!title) return null;
            return {
              title: title.slice(0, 400),
              ownerHint: typeof o.ownerHint === "string" ? o.ownerHint : null,
              dueHint: typeof o.dueHint === "string" ? o.dueHint : null,
              notes: typeof o.notes === "string" ? o.notes : null,
            } as MeetingActionItem;
          })
          .filter((x): x is MeetingActionItem => x !== null)
      : [];
    // Best-effort kost-estimat — 3 øre per 1000 tokens samlet.
    const totalTokens = resp.inputTokens + resp.outputTokens;
    const costOre = Math.max(1, Math.round(totalTokens / 1000 * 3));
    return { items, costOre, tokensInput: resp.inputTokens, tokensOutput: resp.outputTokens };
  } catch (e) {
    logger.warn(TAG, `LLM-kall feilet: ${String(e)}`);
    return { items: [], costOre: 0 };
  }
}
