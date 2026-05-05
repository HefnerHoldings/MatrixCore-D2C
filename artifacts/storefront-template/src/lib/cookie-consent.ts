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
