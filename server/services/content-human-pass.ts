// Task #2382 (sub-step 8) — Human-pass post-prosessor
//
// Kjøres etter all AI-tekstgenerering for å gjøre teksten litt mindre
// gjenkjennelig "AI-aktig":
//   - Variere setningslengde (slå sammen korte adjektiv-rekker)
//   - Fjerne typiske AI-fyllord ("i tillegg til dette", "det er viktig
//     å merke seg at", "videre er det verdt å nevne", ...)
//   - Bytte ut overbrukte konnektorer ("derfor"/"dermed" hver setning)
//
// Funksjonen er idempotent og rein — ingen DB- eller API-kall.
// Brukes av artikkel-pipelinen og section-rewrite-endepunktet i Hub.
//
// Task #2414 — Diff-logging av human-pass.
// I tillegg til selve transformeringen tilbyr modulen nå:
//   - `applyHumanPassWithDiff(html)` som returnerer både polert tekst,
//     originalen og en liste med fjernede fyllord/konnektorer.
//   - `logHumanPassAudit({...})` som skriver en `ai_audit_logs`-rad
//     med action="human_pass" slik at AI-historie-fanen kan vise diffen
//     og redaktøren kan trykke "Tilbakestill".
import { db } from "../db";
import { aiAuditLogs } from "@shared/schema";
import { eq } from "drizzle-orm";
import { logger } from "../logger";

const FILLER_PHRASES: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\bI tillegg til dette,?\s*/gi, replacement: "" },
  { pattern: /\bDet er viktig å merke seg at\s+/gi, replacement: "" },
  { pattern: /\bDet er viktig å huske på at\s+/gi, replacement: "" },
  { pattern: /\bVidere er det verdt å nevne(?:\s+at)?\s+/gi, replacement: "" },
  { pattern: /\bSom nevnt tidligere,?\s*/gi, replacement: "" },
  { pattern: /\bI denne sammenheng,?\s*/gi, replacement: "" },
  { pattern: /\bI dagens samfunn,?\s*/gi, replacement: "" },
  { pattern: /\bI dagens moderne verden,?\s*/gi, replacement: "" },
  { pattern: /\bDet kan trygt sies at\s+/gi, replacement: "" },
  { pattern: /\bSamlet sett(?:,|\s)\s*/gi, replacement: "" },
  { pattern: /\bAlt i alt,?\s*/gi, replacement: "" },
  { pattern: /\bAvslutningsvis,?\s*/gi, replacement: "" },
  { pattern: /\bI bunn og grunn,?\s*/gi, replacement: "" },
];

const OVERUSED_CONNECTORS = [/\bDerfor,?\s/gi, /\bDermed,?\s/gi, /\bFølgelig,?\s/gi];

function capitalizeFirst(s: string): string {
  if (!s) return s;
  // Bevar første bokstav HTML-tag intakt
  if (s.startsWith("<")) return s;
  return s[0].toUpperCase() + s.slice(1);
}

interface RemovedPhrase {
  phrase: string;
  count: number;
  category: "filler" | "connector";
}

// Task #2434 — Sjekker om en gitt frase-tekst (slik den ble logget i
// `removedPhrases[i].phrase`) matcher en bestemt regex-pattern. Brukes til å
// hoppe over enkelt-pattern under partial-rollback uten å koble logikken
// hardt til pattern-indeksen.
function patternMatchesPhrase(pattern: RegExp, phrase: string): boolean {
  if (!phrase) return false;
  const probe = new RegExp(pattern.source, pattern.flags.replace("g", ""));
  return probe.test(phrase);
}

function reduceConnectorRepetition(
  text: string,
  removed: RemovedPhrase[],
  skipPhrases: string[] = [],
): string {
  // Tell forekomster av overbrukte konnektorer og fjern halvparten av
  // dem (de senere) så variasjonen øker uten å miste alle.
  let result = text;
  for (const re of OVERUSED_CONNECTORS) {
    if (skipPhrases.some((p) => patternMatchesPhrase(re, p))) continue;
    const matches = Array.from(result.matchAll(re));
    if (matches.length <= 2) continue;
    const toRemove = Math.floor(matches.length / 2);
    let removedLocal = 0;
    let phraseSample: string | null = null;
    result = result.replace(re, (m) => {
      // Behold første halvpart, fjern resten.
      if (removedLocal < matches.length - toRemove) {
        removedLocal += 1;
        return m;
      }
      removedLocal += 1;
      if (!phraseSample) phraseSample = m.trim().replace(/[,.\s]+$/, "");
      return "";
    });
    if (toRemove > 0 && phraseSample) {
      removed.push({ phrase: phraseSample, count: toRemove, category: "connector" });
    }
  }
  return result;
}

function varySentenceLength(html: string): string {
  // Veldig forsiktig: slå sammen to påfølgende korte setninger
  // (hver < 6 ord) inne i samme <p>-blokk via "; " så rytmen brytes.
  return html.replace(/<p>([\s\S]*?)<\/p>/gi, (_match, inner: string) => {
    const sentences = inner.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
    if (sentences.length < 3) return `<p>${inner}</p>`;
    const merged: string[] = [];
    for (let i = 0; i < sentences.length; i++) {
      const cur = sentences[i];
      const nxt = sentences[i + 1];
      const curWords = cur.split(/\s+/).length;
      const nxtWords = nxt ? nxt.split(/\s+/).length : 99;
      if (
        nxt &&
        curWords < 6 &&
        nxtWords < 6 &&
        /[.!?]$/.test(cur) &&
        !/^[A-ZÆØÅ]{2,}/.test(nxt)
      ) {
        merged.push(`${cur.replace(/[.!?]$/, "")}; ${nxt.charAt(0).toLowerCase()}${nxt.slice(1)}`);
        i += 1;
      } else {
        merged.push(cur);
      }
    }
    return `<p>${merged.join(" ")}</p>`;
  });
}

export interface HumanPassDiff {
  originalHtml: string;
  polishedHtml: string;
  removedPhrases: RemovedPhrase[];
  changed: boolean;
}

export function applyHumanPassWithDiff(
  html: string,
  options?: { skipPhrases?: string[] },
): HumanPassDiff {
  const skipPhrases = (options?.skipPhrases ?? []).filter((s) => typeof s === "string" && s.length > 0);
  const empty: HumanPassDiff = {
    originalHtml: html,
    polishedHtml: html,
    removedPhrases: [],
    changed: false,
  };
  if (!html || typeof html !== "string") return empty;

  const removed: RemovedPhrase[] = [];
  let result = html;

  // 1) Fjern fyllord. Pas på å bevare påfølgende kapitalisering ved
  //    å re-kapitalisere første bokstav i den resulterende setningen.
  //    Task #2434 — `skipPhrases` lar partial-rollback hoppe over enkelt-
  //    pattern slik at den frasen forblir i teksten.
  for (const { pattern, replacement } of FILLER_PHRASES) {
    if (skipPhrases.some((p) => patternMatchesPhrase(pattern, p))) continue;
    const matches = Array.from(result.matchAll(pattern));
    if (matches.length === 0) continue;
    // Bruk første treff som representativ frase i loggen.
    const phraseSample = matches[0][0].trim().replace(/[,.\s]+$/, "");
    removed.push({ phrase: phraseSample, count: matches.length, category: "filler" });
    result = result.replace(pattern, replacement);
  }

  // Etter fyllord-fjerning: re-kapitaliser etter punktum + space.
  result = result.replace(/([.!?]\s+)([a-zæøå])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`);
  // Re-kapitaliser starten av hver <p>/<li>/<h*>-blokk.
  result = result.replace(/(<(?:p|li|h[1-6])[^>]*>)\s*([a-zæøå])/g, (_m, tag, ch) => `${tag}${ch.toUpperCase()}`);

  // 2) Variér konnektorer.
  result = reduceConnectorRepetition(result, removed, skipPhrases);

  // 3) Variér setningslengde inne i <p>.
  result = varySentenceLength(result);

  // Trim doble mellomrom som kan oppstå etter sletting.
  result = result.replace(/[ \t]{2,}/g, " ").replace(/\s+\n/g, "\n");
  const polished = result.trim();

  return {
    originalHtml: html,
    polishedHtml: polished,
    removedPhrases: removed,
    changed: polished !== html,
  };
}

export function applyHumanPass(html: string): string {
  return applyHumanPassWithDiff(html).polishedHtml;
}

// Task #2414 — Logg en human-pass-kjøring som egen audit-rad. Kalles av
// kall-stedene som faktisk persisterer den polerte teksten (slik at en
// rollback har en effekt). Skriver original + polert i metadata, merker
// raden wasApplied=true (innholdet ER skrevet til DB) og returnerer
// audit-ID-en. Skipper logging når human-pass ikke endret noe.
export async function logHumanPassAudit(params: {
  articleId: string;
  diff: HumanPassDiff;
  source: string;
}): Promise<string | null> {
  const { articleId, diff, source } = params;
  if (!diff.changed) return null;
  try {
    const summaryParts = diff.removedPhrases.map(
      (r) => `«${r.phrase}»${r.count > 1 ? ` ×${r.count}` : ""}`,
    );
    const preview = summaryParts.length > 0
      ? `Fjernet: ${summaryParts.join(", ")}`
      : "Justert setningsrytme";
    const [row] = await db.insert(aiAuditLogs).values({
      articleId,
      action: "human_pass",
      userMessage: null,
      aiResponse: null,
      suggestionType: "human_pass",
      suggestionPreview: preview.slice(0, 240),
      wasApplied: true,
      metadata: JSON.stringify({
        source,
        removedPhrases: diff.removedPhrases,
        originalHtml: diff.originalHtml,
        polishedHtml: diff.polishedHtml,
      }),
    }).returning({ id: aiAuditLogs.id });
    return row?.id ?? null;
  } catch (error) {
    logger.warn("HumanPass", "Kunne ikke logge human-pass diff", {
      articleId, error: String(error),
    });
    return null;
  }
}

// Task #2414 — Etter at en human-pass-rad er logget kan kall-stedet kjøre
// videre post-prosessering (bildegenerering, CTA-injeksjon, osv.) som endrer
// artikkel-innholdet på disk. For at "Tilbakestill" skal være robust må
// `metadata.polishedHtml` reflektere det som faktisk ligger i artikkelen
// _akkurat nå_, ellers vil rollback-endepunktets eksakt-match-sjekk
// returnere 409 selv om editoren ikke har rørt teksten.
//
// Denne funksjonen leser audit-raden, bytter ut polishedHtml-feltet og
// skriver tilbake. originalHtml + removedPhrases beholdes uendret slik at
// diff-visningen og rollback-effekten fortsatt peker på AI-originalen.
export async function updateHumanPassAuditFinalContent(
  auditId: string | null,
  finalContent: string,
): Promise<void> {
  if (!auditId || !finalContent) return;
  try {
    const [row] = await db.select().from(aiAuditLogs).where(eq(aiAuditLogs.id, auditId)).limit(1);
    if (!row || row.action !== "human_pass") return;
    let meta: Record<string, unknown> = {};
    try { meta = JSON.parse(row.metadata || "{}"); } catch { meta = {}; }
    meta.polishedHtml = finalContent;
    meta.polishedHtmlPostProcessed = true;
    await db.update(aiAuditLogs)
      .set({ metadata: JSON.stringify(meta) })
      .where(eq(aiAuditLogs.id, auditId));
  } catch (error) {
    logger.warn("HumanPass", "Kunne ikke oppdatere human-pass polishedHtml", {
      auditId, error: String(error),
    });
  }
}

export const __testing = { capitalizeFirst, reduceConnectorRepetition, varySentenceLength, FILLER_PHRASES };
