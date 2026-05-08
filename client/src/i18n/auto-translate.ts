// Auto-oversetter for admin-UI.
//
// Strategi:
//   - i18next er konfigurert med nb (default) + en. Mange en-verdier er
//     kopier av norsk (dvs. ikke faktisk oversatt).
//   - Når en `t(key)` resolver til samme verdi i en og nb, betyr det at
//     nøkkelen ikke er oversatt. Vi køer den, batcher, og ber serveren
//     oversette via OpenAI. Serveren cacher pr. (key, locale) i DB, så
//     hver streng treffer LLM-en kun én gang.
//   - Når svar kommer tilbake, injiserer vi via `i18n.addResource` og
//     emitter `languageChanged` så React rerendre alle `useTranslation`-
//     komponenter med ny tekst.
//
// Sessions-state hindrer at vi spør om samme nøkkel gjentatte ganger
// innenfor samme sesjon (cache-miss eller LLM-feil → vi gir opp og
// viser norsk inntil neste sidelast).
import i18n from "./index";

const SESSION_DEDUPE_KEY = "admin_i18n_attempted_v1";
const FLUSH_DEBOUNCE_MS = 350;
const MAX_BATCH = 80;

function loadSessionDedupe(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SESSION_DEDUPE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveSessionDedupe(set: Set<string>) {
  try {
    sessionStorage.setItem(SESSION_DEDUPE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    /* private mode */
  }
}

let attempted: Set<string> | null = null;
function getAttempted(): Set<string> {
  if (!attempted) attempted = loadSessionDedupe();
  return attempted;
}

const pending = new Map<string, string>();
let flushTimer: number | null = null;
let installed = false;

// Nøkler vi aldri vil sende til LLM — interne ID-er, kode-rester osv.
function isTranslatable(key: string, source: string): boolean {
  if (!source || source.length < 2) return false;
  if (source.length > 500) return false;
  // Inneholder kode-aktig tegnsetting → trolig en feilaktig nøkkel-verdi
  // (f.eks. "active: isActive(\"...\") || ...") som lå i nb.json.
  if (/^[a-z]+\s*:\s*[A-Za-z]+\s*\(/.test(source)) return false;
  if (/=>|===|!==/.test(source)) return false;
  // Rene tall, datoer, ID-er
  if (/^[\d.,\s\-_/]+$/.test(source)) return false;
  // Allerede engelsk-aktig (ingen norske tegn og ingen norske ord)
  if (!/[æøåÆØÅ]/.test(source) && !/\b(og|eller|ikke|med|for|til|fra|som|den|det|er|på|av|kan|skal|må|du|vi|ny|ordre|kunde|kunder|legg|lagre|slett|opprett|rediger|vis|skjul|åpne|lukk|tilbake|videre)\b/i.test(source)) {
    return false;
  }
  // Allerede en nøkkel-feil (f.eks. "active: isActive(...)" eller key:value-form)
  if (key.split(".").length > 8) return false;
  return true;
}

function flush() {
  flushTimer = null;
  if (pending.size === 0) return;
  const locale = (i18n.language || "").slice(0, 2);
  if (locale === "nb" || locale === "") {
    pending.clear();
    return;
  }

  const items: Array<{ key: string; source: string }> = [];
  const keysInBatch: string[] = [];
  for (const [key, source] of pending) {
    if (items.length >= MAX_BATCH) break;
    items.push({ key, source });
    keysInBatch.push(key);
  }
  for (const k of keysInBatch) pending.delete(k);

  if (items.length === 0) return;

  void fetch("/api/admin/i18n/auto-translate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ targetLocale: locale, items }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data: { translations?: Record<string, string> } | null) => {
      if (!data?.translations) return;
      let added = 0;
      for (const [key, value] of Object.entries(data.translations)) {
        if (typeof value !== "string" || value.length === 0) continue;
        i18n.addResource(locale, "translation", key, value);
        added += 1;
      }
      if (added > 0) {
        // Tving rerender av alle useTranslation-komponenter.
        i18n.emit("languageChanged", locale);
      }
    })
    .catch(() => {
      /* silent — vi prøver igjen ved neste sesjon */
    })
    .finally(() => {
      saveSessionDedupe(getAttempted());
      // Hvis fortsatt køen har innhold, planlegg neste flush.
      if (pending.size > 0 && flushTimer == null) {
        flushTimer = window.setTimeout(flush, FLUSH_DEBOUNCE_MS) as unknown as number;
      }
    });
}

function schedule(key: string, source: string) {
  const seen = getAttempted();
  if (seen.has(key)) return;
  seen.add(key);
  pending.set(key, source);
  if (flushTimer == null) {
    flushTimer = window.setTimeout(flush, FLUSH_DEBOUNCE_MS) as unknown as number;
  }
}

/**
 * Installerer en post-prosessor på i18next som — pr. `t()`-kall — kø-er
 * uoversatte nøkler og injiserer LLM-oversettelser når de kommer.
 *
 * Idempotent: Trygg å kalle flere ganger; kjører kun én gang.
 */
export function installAdminAutoTranslator(): void {
  if (installed) return;
  installed = true;

  i18n.use({
    type: "postProcessor",
    name: "adminAutoTranslate",
    process(value: string, key: string | string[]): string {
      try {
        const locale = (i18n.language || "").slice(0, 2);
        if (locale === "nb" || locale === "") return value;
        if (typeof value !== "string") return value;

        const k = Array.isArray(key) ? key[0] : key;
        if (!k || typeof k !== "string") return value;

        // Hent norsk kilde via samme key-parsing — `postProcess: false`
        // forhindrer rekursjon inn i denne post-prosessoren igjen.
        const nbValue = i18n.t(k, { lng: "nb", postProcess: false } as never);
        if (typeof nbValue !== "string" || nbValue === k) return value;

        // Verdien er bare uoversatt hvis EN-resultatet === NB-resultatet
        // OG strengen ser ut som naturlig norsk tekst.
        if (value !== nbValue) return value;
        if (!isTranslatable(k, nbValue)) return value;

        schedule(k, nbValue);
      } catch {
        /* defensiv — aldri kast fra postProcess */
      }
      return value;
    },
  } as unknown as Parameters<typeof i18n.use>[0]);

  // Sett som default postProcess slik at den kjører på alle t()-kall.
  if (i18n.options) {
    const existing = i18n.options.postProcess;
    const list = Array.isArray(existing)
      ? existing
      : typeof existing === "string"
        ? [existing]
        : [];
    if (!list.includes("adminAutoTranslate")) {
      i18n.options.postProcess = [...list, "adminAutoTranslate"];
    }
  }
}
