// Task #2254 — Hourly drifts-varsel når en front begynner å sende som Ditt Produkt.
//
// Helse-widgeten i Task #2251 (`/api/admin/health/front-brand`) viser hvilke
// fronter som mangler egen `emailSenderProfileId` og dermed faller stille
// tilbake til Ditt Produkt-avsenderen i `resolveFrontBrand()`. Den krever at
// admin manuelt åpner siden — denne jobben pusher det samme funnet aktivt
// gjennom drift-varslingskanalen så regresjoner fanges samme time.
//
// Logikk:
//   1. Les alle fronter via `storage.getFronts()`.
//   2. Filtrer til aktive, ikke-default fronter uten `emailSenderProfileId`
//      (default-fronten er Ditt Produkt og «faller» derfor ikke).
//   3. For hver kandidat: enforce per-front throttle (24t) i modul-scope så
//      en uløst front IKKE varsler på hver hourly-tick. Når throttle er
//      passert kalles `dispatchAdHocAlert` med `kind=front_brand_fallback`
//      og `entityKey=<frontId>`. Dispatcher-en har sin egen kortere
//      (kind, entityKey)-dedup som backup.
//   4. Når en front får tilbake en avsender (faller ut av kandidat-listen)
//      nullstilles throttle-state'en, så et nytt fall i fremtiden alarmerer
//      umiddelbart i stedet for å vente på 24t-vinduet.
//   5. Lenker til `/admin/_shell/fronts` slik task-spec'en krever.

import { logger } from "../logger";
import { storage } from "../storage";
import { dispatchAdHocAlert, isAlertSnoozed } from "../services/notifications/driftsko-alerts";
import type { Front } from "@shared/schema/fronts";

const TAG = "FrontBrandFallbackWatch";

// Throttle: maks ett varsel per front per dette vinduet. Sammenfaller med
// 24t så drift får én daglig påminnelse for vedvarende mangel — uten å
// spamme hver hourly-tikk. Modul-scope state er per Node-prosess; ved
// restart får vi i verste fall ett ekstra varsel per front (akseptabelt).
const ALERT_REPEAT_MS = 24 * 60 * 60 * 1000;

const lastAlertAt: Map<string, number> = new Map();

export interface FrontBrandFallbackWatchResult {
  scanned: number;
  dispatched: string[];
  skipped: string[];
  throttled: string[];
  snoozed: string[];
  failed: string[];
}

export interface FrontBrandFallbackWatchDeps {
  getFronts?: () => Promise<Front[]>;
  dispatch?: typeof dispatchAdHocAlert;
  isSnoozed?: (kind: "front_brand_fallback", entityKey: string) => Promise<boolean>;
  now?: () => number;
  throttleMs?: number;
}

export async function processFrontBrandFallbackWatch(
  deps: FrontBrandFallbackWatchDeps = {},
): Promise<FrontBrandFallbackWatchResult> {
  const getFronts = deps.getFronts ?? (() => storage.getFronts());
  const dispatch = deps.dispatch ?? dispatchAdHocAlert;
  const isSnoozed = deps.isSnoozed ?? ((kind, entityKey) => isAlertSnoozed(kind, entityKey));
  const now = (deps.now ?? Date.now)();
  const throttleMs = deps.throttleMs ?? ALERT_REPEAT_MS;
  const result: FrontBrandFallbackWatchResult = {
    scanned: 0,
    dispatched: [],
    skipped: [],
    throttled: [],
    snoozed: [],
    failed: [],
  };

  let allFronts: Front[];
  try {
    allFronts = await getFronts();
  } catch (err) {
    logger.warn(TAG, "Klarte ikke lese fronter", {
      error: err instanceof Error ? err.message : String(err),
    });
    return result;
  }

  const candidateIds = new Set<string>();
  const candidates = allFronts.filter((f) => {
    const isCandidate = f.isActive === true && f.isDefault !== true && !f.emailSenderProfileId;
    if (isCandidate) candidateIds.add(f.id);
    return isCandidate;
  });
  result.scanned = candidates.length;

  // Glem state for fronter som ikke lenger er kandidater (avsender koblet
  // tilbake, fronten deaktivert eller slettet) slik at en eventuell senere
  // regresjon alarmerer umiddelbart.
  for (const id of Array.from(lastAlertAt.keys())) {
    if (!candidateIds.has(id)) lastAlertAt.delete(id);
  }

  for (const front of candidates) {
    const previous = lastAlertAt.get(front.id);
    if (previous !== undefined && now - previous < throttleMs) {
      result.throttled.push(front.id);
      continue;
    }
    // Task #2259 — drift kan kvittere ut varselet midlertidig (white-label-
    // pilot e.l.). Sjekk snooze før vi går til dispatcher.
    try {
      const snoozed = await isSnoozed("front_brand_fallback", front.id);
      if (snoozed) {
        result.snoozed.push(front.id);
        continue;
      }
    } catch (err) {
      // Snooze-sjekk skal ikke blokkere varsling — logg og fortsett.
      logger.warn(TAG, "isSnoozed feilet — fortsetter med dispatch", {
        frontId: front.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    try {
      const title = `Front uten egen avsender: ${front.name}`;
      const message = [
        `Fronten "${front.name}" (slug: ${front.slug}) er aktiv, men mangler en bundet`,
        `email-sender-profil. Utgående e-post fra denne fronten faller stille tilbake`,
        `til Ditt Produkt-avsenderen (noreply@betakaroten.plus), så kunder vil se`,
        `«Ditt Produkt» som avsender i stedet for fronten sin egen identitet.`,
        ``,
        `Front-id: ${front.id}`,
        `Domene: ${front.domain ?? "(ikke satt)"}`,
        ``,
        `Åpne fronten i admin og koble en avsender-profil under E-post & SMS.`,
      ].join("\n");
      const dispatchResult = await dispatch({
        kind: "front_brand_fallback",
        entityKey: front.id,
        title,
        message,
        link: "/admin/_shell/fronts",
      });
      if (dispatchResult.status === "sent" || dispatchResult.status === "partial") {
        lastAlertAt.set(front.id, now);
        result.dispatched.push(front.id);
      } else if (dispatchResult.status === "skipped") {
        // Backend dedup'et — behandle som om vi nettopp varslet for å unngå
        // tett re-forsøk på neste tikk.
        lastAlertAt.set(front.id, now);
        result.skipped.push(front.id);
      } else {
        // disabled / failed — ikke sett throttle, så neste tikk forsøker igjen
        // når mottakerlisten/innstillingene er korrigert.
        result.skipped.push(front.id);
      }
    } catch (err) {
      result.failed.push(front.id);
      logger.warn(TAG, "Klarte ikke sende front-brand-fallback-varsel", {
        frontId: front.id,
        slug: front.slug,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (result.scanned > 0) {
    logger.info(
      TAG,
      `Skannet ${result.scanned} kandidat(er) — dispatched:${result.dispatched.length} throttled:${result.throttled.length} snoozed:${result.snoozed.length} skipped:${result.skipped.length} failed:${result.failed.length}`,
    );
  }

  return result;
}

// Test-only: tilbakestill modul-scope state mellom tester.
export function _resetFrontBrandFallbackStateForTests(): void {
  lastAlertAt.clear();
}
