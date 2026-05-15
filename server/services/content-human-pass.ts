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

function reduceConnectorRepetition(text: string): string {
  // Tell forekomster av overbrukte konnektorer og fjern halvparten av
  // dem (de senere) så variasjonen øker uten å miste alle.
  let result = text;
  for (const re of OVERUSED_CONNECTORS) {
    const matches = Array.from(result.matchAll(re));
    if (matches.length <= 2) continue;
    const toRemove = Math.floor(matches.length / 2);
    let removed = 0;
    result = result.replace(re, (m) => {
      // Behold første halvpart, fjern resten.
      if (removed < matches.length - toRemove) {
        removed += 1;
        return m;
      }
      removed += 1;
      return "";
    });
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

export function applyHumanPass(html: string): string {
  if (!html || typeof html !== "string") return html;
  let result = html;

  // 1) Fjern fyllord. Pas på å bevare påfølgende kapitalisering ved
  //    å re-kapitalisere første bokstav i den resulterende setningen.
  for (const { pattern, replacement } of FILLER_PHRASES) {
    result = result.replace(pattern, replacement);
  }

  // Etter fyllord-fjerning: re-kapitaliser etter punktum + space.
  result = result.replace(/([.!?]\s+)([a-zæøå])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`);
  // Re-kapitaliser starten av hver <p>/<li>/<h*>-blokk.
  result = result.replace(/(<(?:p|li|h[1-6])[^>]*>)\s*([a-zæøå])/g, (_m, tag, ch) => `${tag}${ch.toUpperCase()}`);

  // 2) Variér konnektorer.
  result = reduceConnectorRepetition(result);

  // 3) Variér setningslengde inne i <p>.
  result = varySentenceLength(result);

  // Trim doble mellomrom som kan oppstå etter sletting.
  result = result.replace(/[ \t]{2,}/g, " ").replace(/\s+\n/g, "\n");
  return result.trim();
}

export const __testing = { capitalizeFirst, reduceConnectorRepetition, varySentenceLength, FILLER_PHRASES };
