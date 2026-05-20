// Task #2965 — Enkel norsk dato-parser for quick-add i Mine oppgaver.
//
// Parser et tekst-input som "Ringe Anders i morgen kl 9", trekker ut en
// valgfri Date og returnerer den rensede titteln. Bevisst minimal —
// håndterer de mest vanlige norske dag-uttrykkene + klokkeslett. Holdes
// pure (ingen Date.now()-call utenfor entry-punktet) slik at den er
// trivielt testbar.
//
// Eksempler:
//   "Ringe Anders i morgen kl 9"  → { title: "Ringe Anders", dueAt: <i morgen 09:00> }
//   "Levere rapport fredag 14:30" → { title: "Levere rapport", dueAt: <neste fredag 14:30> }
//   "Skrive notat"                → { title: "Skrive notat", dueAt: null }

export interface ParsedQuickAdd {
  title: string;
  dueAt: Date | null;
}

const WEEKDAYS_NB: Record<string, number> = {
  // Søndag = 0 ifølge JS Date.getDay()
  "søndag": 0,
  "sondag": 0,
  "mandag": 1,
  "tirsdag": 2,
  "onsdag": 3,
  "torsdag": 4,
  "fredag": 5,
  "lørdag": 6,
  "lordag": 6,
};

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function setTime(d: Date, hour: number, minute: number): Date {
  const out = new Date(d);
  out.setHours(hour, minute, 0, 0);
  return out;
}

function nextWeekday(from: Date, target: number): Date {
  const base = startOfDay(from);
  const diff = (target - base.getDay() + 7) % 7 || 7;
  base.setDate(base.getDate() + diff);
  return base;
}

interface DateMatch {
  date: Date;
  matchedTokens: string[];
}

function tryParseDayKeyword(words: string[], now: Date): DateMatch | null {
  const lower = words.map((w) => w.toLowerCase());
  // i dag
  for (let i = 0; i < lower.length - 1; i++) {
    if (lower[i] === "i" && lower[i + 1] === "dag") {
      return { date: startOfDay(now), matchedTokens: [String(i), String(i + 1)] };
    }
    if (lower[i] === "i" && (lower[i + 1] === "morgen" || lower[i + 1] === "morra")) {
      const d = startOfDay(now);
      d.setDate(d.getDate() + 1);
      return { date: d, matchedTokens: [String(i), String(i + 1)] };
    }
    if (lower[i] === "i" && lower[i + 1] === "overmorgen") {
      const d = startOfDay(now);
      d.setDate(d.getDate() + 2);
      return { date: d, matchedTokens: [String(i), String(i + 1)] };
    }
    if (lower[i] === "neste" && WEEKDAYS_NB[lower[i + 1]] !== undefined) {
      const d = nextWeekday(now, WEEKDAYS_NB[lower[i + 1]]);
      d.setDate(d.getDate() + 7);
      return { date: d, matchedTokens: [String(i), String(i + 1)] };
    }
  }
  // ren ukedag som "fredag"
  for (let i = 0; i < lower.length; i++) {
    if (WEEKDAYS_NB[lower[i]] !== undefined) {
      return { date: nextWeekday(now, WEEKDAYS_NB[lower[i]]), matchedTokens: [String(i)] };
    }
  }
  return null;
}

interface TimeMatch {
  hour: number;
  minute: number;
  matchedTokens: string[];
}

function tryParseTime(words: string[]): TimeMatch | null {
  const lower = words.map((w) => w.toLowerCase());
  // "kl 9" / "kl. 9" / "kl 09:30"
  for (let i = 0; i < lower.length; i++) {
    const w = lower[i].replace(/\.$/, "");
    if (w === "kl") {
      const next = lower[i + 1];
      if (!next) continue;
      const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(next);
      if (m) {
        const h = parseInt(m[1], 10);
        const min = m[2] ? parseInt(m[2], 10) : 0;
        if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
          return { hour: h, minute: min, matchedTokens: [String(i), String(i + 1)] };
        }
      }
    }
  }
  // Standalone "14:30" eller "9:00"
  for (let i = 0; i < lower.length; i++) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(lower[i]);
    if (m) {
      const h = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        return { hour: h, minute: min, matchedTokens: [String(i)] };
      }
    }
  }
  return null;
}

export function parseNorskDato(input: string, now: Date = new Date()): ParsedQuickAdd {
  const trimmed = input.trim();
  if (!trimmed) return { title: "", dueAt: null };

  // Split på whitespace, behold original-tokens slik at vi kan rekonstruere
  // titteln uten påvirkede dato-ord.
  const tokens = trimmed.split(/\s+/);

  const consumed = new Set<number>();
  const day = tryParseDayKeyword(tokens, now);
  if (day) day.matchedTokens.forEach((idx) => consumed.add(parseInt(idx, 10)));

  const time = tryParseTime(tokens);
  if (time) time.matchedTokens.forEach((idx) => consumed.add(parseInt(idx, 10)));

  let dueAt: Date | null = null;
  if (day && time) {
    dueAt = setTime(day.date, time.hour, time.minute);
  } else if (day) {
    // Hvis ingen klokkeslett — bruk slutten av arbeidsdagen (17:00) som
    // pent default-tidspunkt for "i dag"/"i morgen"/"fredag".
    dueAt = setTime(day.date, 17, 0);
  } else if (time) {
    // Bare klokkeslett, ingen dag → tolk som i dag (eller i morgen hvis
    // tidspunktet allerede har passert).
    const candidate = setTime(now, time.hour, time.minute);
    if (candidate.getTime() < now.getTime()) {
      candidate.setDate(candidate.getDate() + 1);
    }
    dueAt = candidate;
  }

  const title = tokens
    .filter((_, idx) => !consumed.has(idx))
    .join(" ")
    .trim();

  return { title: title || trimmed, dueAt };
}
