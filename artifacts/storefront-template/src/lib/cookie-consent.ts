// Task #862 — Persistens av cookie-samtykke for storefront-template.
//
// Vi lagrer besøkerens valg i `localStorage` slik at `<CookieBanner />`
// ikke dukker opp på nytt ved hvert sidebytte. Nøkkelen er versjonert
// slik at admin kan trekke tilbake samtykket ved å bumpe versjonen i
// cookie-banner-konfigurasjonen, og hver lagring får en utløpsdato
// (default 12 måneder, som er øverste grense ePrivacy/Datatilsynet
// anbefaler for cookie-samtykke).
//
// Modulen er rendyrket I/O — ingen React-imports, ingen SDK-kall — slik
// at den kan brukes både av komponenten og direkte i unit-tester.

const STORAGE_KEY = "matrixcore.cookieConsent.v1";
const DEFAULT_TTL_MS = 365 * 24 * 60 * 60 * 1000;

export type CookieConsentChoice = "accepted" | "rejected" | "customized";

export interface StoredCookieConsent {
  /** Hovedvalget brukeren tok i banneret. */
  choice: CookieConsentChoice;
  /** Per-kategori state. Required-kategorier er alltid `true`. */
  categories: Record<string, boolean>;
  /** Versjon av cookie-banner-konfigen valget gjelder for. Når admin
   *  endrer kategori-oppsettet blir gamle samtykker ignorert og
   *  banneret vises på nytt. */
  version: string;
  /** Tidspunkt valget ble lagret (ms epoch). */
  savedAt: number;
  /** Tidspunkt valget utløper (ms epoch). */
  expiresAt: number;
  /** Task #2887 — admin-bumpet banner-versjon kunden så sist. Brukes
   *  av `consent.js`-drop-in-modulen til å rapportere riktig versjon
   *  uten å måtte gjøre et ekstra API-kall. Optional for bakover-
   *  kompatibilitet med tidligere lagrede valg. */
  bannerVersion?: number | null;
}

function safeStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Hent et lagret samtykke. Returnerer `null` hvis ingenting er lagret,
 *  hvis det er utløpt, eller hvis versjonen ikke matcher gjeldende
 *  cookie-banner-versjon. */
export function loadCookieConsent(currentVersion: string, now: number = Date.now()): StoredCookieConsent | null {
  const storage = safeStorage();
  if (!storage) return null;
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCookieConsent>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.choice !== "string" ||
      typeof parsed.version !== "string" ||
      typeof parsed.expiresAt !== "number" ||
      typeof parsed.savedAt !== "number" ||
      !parsed.categories ||
      typeof parsed.categories !== "object"
    ) {
      return null;
    }
    if (parsed.expiresAt <= now) return null;
    if (parsed.version !== currentVersion) return null;
    return parsed as StoredCookieConsent;
  } catch {
    return null;
  }
}

/** Lagre besøkerens valg. Returnerer den lagrede payloaden slik at
 *  kalleren kan rapportere den til back-end. */
export function saveCookieConsent(input: {
  choice: CookieConsentChoice;
  categories: Record<string, boolean>;
  version: string;
  bannerVersion?: number | null;
  ttlMs?: number;
  now?: number;
}): StoredCookieConsent {
  const now = input.now ?? Date.now();
  const ttl = input.ttlMs ?? DEFAULT_TTL_MS;
  const payload: StoredCookieConsent = {
    choice: input.choice,
    categories: input.categories,
    version: input.version,
    savedAt: now,
    expiresAt: now + ttl,
    bannerVersion: input.bannerVersion ?? null,
  };
  const storage = safeStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Quota / privacy-mode — vi kan ikke gjøre noe meningsfullt her.
      // Banneret vil dukke opp igjen, men SDK-kallet har allerede gått.
    }
  }
  return payload;
}

/** Slett lagret samtykke (eksponert for tester / "trekk tilbake"-flyt). */
export function clearCookieConsent(): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    /* ignorert */
  }
}

/** Avled en stabil versjons-streng fra cookie-banner-konfigen. Når admin
 *  endrer hvilke kategorier som finnes (eller `required`-flagget) bytter
 *  versjonen og banneret vises på nytt — gamle samtykker dekker ikke
 *  lenger det nye oppsettet. */
export function deriveCookieConsentVersion(
  categories: ReadonlyArray<{ key: string; required: boolean }>,
): string {
  return categories
    .map((c) => `${c.key}:${c.required ? 1 : 0}`)
    .sort()
    .join("|");
}

/** Eksponert kun for tester. */
export const __COOKIE_CONSENT_STORAGE_KEY__ = STORAGE_KEY;

// =====================================================================
// Task #2887 — Globalt consent-API for tracking-skripter.
//
// Pixels og fraud-SDK kjøres ikke fra React-treet — de er drop-in
// `<script>`-tagger som leses inn av cookie-orchestratoren i
// `<CookieBanner />`. For at de skal kunne early-returne uten samtykke
// uten å måtte importere noe fra storefront-template, eksponerer vi et
// stabilt globalt API på `window.MatrixConsent`:
//
//   - `hasConsent(category)` returnerer `true` hvis besøkeren har
//     samtykket til kategorien (eller kategorien er required).
//   - `getVersion()` returnerer den admin-bumpede banner-versjonen som
//     kunden så sist gang.
//   - `getCategories()` returnerer en kopi av per-kategori-state-mapen.
//
// React-komponenten kaller `installConsentBridge(...)` ved mount og
// igjen etter hvert lagrede valg. Vi dispatcher også en
// `matrixcore:consentchange` CustomEvent slik at drop-in-skripter som
// allerede har lastet kan reagere på endringer (f.eks. fyre en
// kø-event når marketing-samtykke gis i ettertid).
// =====================================================================

export type ConsentCategoryKey = string;

export interface ConsentSnapshot {
  /** Per-kategori-state. Required-kategorier er alltid `true`. */
  categories: Record<string, boolean>;
  /** Admin-bumpet banner-versjon kunden så sist (kan være null hvis
   *  back-end ikke har bumpet ennå eller før første lagring). */
  bannerVersion: number | null;
  /** Lokal versjons-streng utledet fra kategori-oppsettet. */
  configVersion: string;
  /** Hva kunden valgte sist. `null` hvis ikke noe er lagret ennå. */
  choice: CookieConsentChoice | null;
  /** ISO-tidspunkt for sist lagring (eller null). */
  savedAt: number | null;
}

export interface MatrixConsentGlobal {
  hasConsent: (category: ConsentCategoryKey) => boolean;
  getVersion: () => number | null;
  getCategories: () => Record<string, boolean>;
  getSnapshot: () => ConsentSnapshot;
}

const REQUIRED_KEY = "__required__";

interface BridgeState {
  snapshot: ConsentSnapshot;
  requiredKeys: Set<string>;
}

let bridgeState: BridgeState | null = null;

function buildSnapshot(input: {
  categories: ReadonlyArray<{ key: string; required: boolean }>;
  bannerVersion: number | null;
  stored: StoredCookieConsent | null;
}): ConsentSnapshot {
  const configVersion = deriveCookieConsentVersion(input.categories);
  const baseline: Record<string, boolean> = {};
  for (const c of input.categories) baseline[c.key] = c.required;
  const categories = input.stored?.categories
    ? { ...baseline, ...input.stored.categories }
    : baseline;
  // Required-kategorier kan aldri være false uansett hva som ligger
  // lagret — beskytter mot en korruptert localStorage.
  for (const c of input.categories) if (c.required) categories[c.key] = true;
  return {
    categories,
    bannerVersion: input.bannerVersion,
    configVersion,
    choice: input.stored?.choice ?? null,
    savedAt: input.stored?.savedAt ?? null,
  };
}

/** Installerer/oppdaterer `window.MatrixConsent` og fyrer
 *  `matrixcore:consentchange` på `window` slik at drop-in-skripter kan
 *  reagere på samtykke-endringer i sanntid. */
export function installConsentBridge(input: {
  categories: ReadonlyArray<{ key: string; required: boolean }>;
  bannerVersion?: number | null;
  stored?: StoredCookieConsent | null;
}): ConsentSnapshot {
  const snapshot = buildSnapshot({
    categories: input.categories,
    bannerVersion: input.bannerVersion ?? null,
    stored: input.stored ?? null,
  });
  const requiredKeys = new Set(input.categories.filter((c) => c.required).map((c) => c.key));
  bridgeState = { snapshot, requiredKeys };

  if (typeof window !== "undefined") {
    const api: MatrixConsentGlobal = {
      hasConsent(category) {
        if (!category) return false;
        if (requiredKeys.has(category)) return true;
        return bridgeState?.snapshot.categories[category] === true;
      },
      getVersion() {
        return bridgeState?.snapshot.bannerVersion ?? null;
      },
      getCategories() {
        return { ...(bridgeState?.snapshot.categories ?? {}) };
      },
      getSnapshot() {
        return bridgeState?.snapshot ?? snapshot;
      },
    };
    (api as unknown as Record<string, unknown>)[REACT_BRIDGE_FLAG] = true;
    (window as unknown as { MatrixConsent: MatrixConsentGlobal }).MatrixConsent = api;
    try {
      window.dispatchEvent(new CustomEvent("matrixcore:consentchange", { detail: snapshot }));
    } catch {
      /* CustomEvent finnes ikke i veldig gamle nettlesere — ignorer. */
    }
  }
  // Eksponert kun for tester / direkte JS-bruk uten DOM.
  if (typeof globalThis !== "undefined") {
    (globalThis as Record<string, unknown>)[REQUIRED_KEY] = requiredKeys;
  }
  return snapshot;
}

// Flagg som consent.js drop-in sjekker for å vite om React-bridgen
// allerede er installert (i så fall lar den vinne).
const REACT_BRIDGE_FLAG = "__matrixcoreReactBridge";

/** Sluttbruker-API uten DOM-tilgang (tester). */
export function hasConsent(category: ConsentCategoryKey): boolean {
  if (!bridgeState) return false;
  if (bridgeState.requiredKeys.has(category)) return true;
  return bridgeState.snapshot.categories[category] === true;
}

/** Eksponert kun for tester. */
export function __resetConsentBridge(): void {
  bridgeState = null;
  if (typeof window !== "undefined") {
    delete (window as unknown as { MatrixConsent?: unknown }).MatrixConsent;
  }
}
