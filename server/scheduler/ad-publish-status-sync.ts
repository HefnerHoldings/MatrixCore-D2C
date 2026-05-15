// Task #2124 — Periodisk status-sync av annonser publisert til Meta/Google.
//
// Når en redaktør publiserer en kreativ via Task #2113 lagrer vi
// `externalAdId` + `publishStatus = "published"`. Men hvis annonsen
// senere blir avvist av plattform-review, pauset, godkjent eller
// fjernet, ser vi det ikke i admin før noen åpner Ads Manager.
//
// Denne jobben:
//   1. Plukker ut alle `adCreatives` med `externalAdId` satt og en
//      ikke-terminal status (skipper "removed" + "failed" — disse er
//      sluttilstander vi ikke kommer ut av automatisk).
//   2. Kaller `publisher.fetchAdStatus(externalAdId)` for hver — som
//      mapper plattform-spesifikk status til vår normaliserte enum
//      ("active" | "paused" | "pending_review" | "rejected" | "removed").
//   3. Skriver tilbake `publishStatus` (+ `publishError` med review-
//      feedback ved "rejected"). Ingen DB-skrivning når status er
//      uendret — sparer write-amp i `processAdSync`-cachen.
//   4. Oppretter et kritisk admin-varsel + audit-event ved overgang
//      til "rejected", men kun ved overgang (vi sjekker forrige status
//      før vi lager varsel slik at en avvist annonse ikke spammer
//      drift hver tikk). Audit-event lages også for "active" / "paused"
//      / "removed"-overganger så vi har et spor.
//
// Kjøres fra `runHourlyTasks` med en intern 20-minutters guard slik at
// vi treffer "hver 15–30 min"-spec'en uten å trenge en egen tikk.

import { db } from "../db";
import { adCreatives } from "@shared/schema";
import { and, eq, isNotNull, inArray, sql } from "drizzle-orm";
import { logger } from "../logger";
import { recordRunSuccess, recordRunError } from "./run-status";

const TAG = "AdPublishStatusSync";
const MIN_TICK_INTERVAL_MS = 20 * 60 * 1000; // 20 min

let lastTickAt = 0;

// Statuser vi IKKE poller på nytt (filtreres ut i SQL-spørringen under):
//   - "removed": plattformen har slettet annonsen — kommer ikke tilbake.
//   - "failed":  publisering feilet før vi fikk en externalAdId å polle.

// Map fra normalisert review-status → audit-action. "active" / "rejected"
// er de viktigste UI-overgangene; resten logger vi for sporbarhet.
const AUDIT_ACTION: Record<string, string> = {
  active: "ad_creative.review_active",
  paused: "ad_creative.review_paused",
  pending_review: "ad_creative.review_pending",
  rejected: "ad_creative.review_rejected",
  removed: "ad_creative.review_removed",
};

interface SyncResult {
  checked: number;
  updated: number;
  rejected: number;
  errors: number;
}

// Task #2132 — Test-hooks. ES-module-eksporter er read-only, så vi
// kan ikke monkey-patche `getAdPublisher`/`createAdminNotification`/
// `logAuditSystem` direkte i tester. I stedet eksponerer vi en eksplisitt
// hook-overstyrer som testene bruker; hookene resettes via `__resetAdSyncTestHooks`.
interface AdSyncTestHooks {
  getAdPublisher?: (platform: string) => { fetchAdStatus: (id: string) => Promise<{ status: string; rawStatus?: string | null; reviewMessage?: string | null }> };
  createAdminNotification?: (type: string, title: string, message: string, link?: string) => Promise<unknown>;
  logAuditSystem?: (args: { actor: string; action: string; entityType: string; entityId: string; details?: unknown }) => Promise<void>;
  resetTickGuard?: boolean;
}
let testHooks: AdSyncTestHooks = {};
export function __setAdSyncTestHooks(h: AdSyncTestHooks): void {
  testHooks = h;
  if (h.resetTickGuard) lastTickAt = 0;
}
export function __resetAdSyncTestHooks(): void {
  testHooks = {};
  lastTickAt = 0;
}

export async function processAdPublishStatusSync(force: boolean = false): Promise<SyncResult> {
  const result: SyncResult = { checked: 0, updated: 0, rejected: 0, errors: 0 };
  const now = Date.now();
  if (!force && now - lastTickAt < MIN_TICK_INTERVAL_MS) {
    return result;
  }
  lastTickAt = now;

  try {
    // Hent alle kreativer som har en ekstern annonse hos en støttet
    // plattform. `externalAdId` IS NOT NULL sikrer at vi kun poller
    // det som faktisk har en annonse å spørre om. Vi filtrerer ut
    // terminal-statuser i SQL for å holde batch-en liten.
    const rows = await db
      .select({
        id: adCreatives.id,
        externalPlatform: adCreatives.externalPlatform,
        externalAdId: adCreatives.externalAdId,
        publishStatus: adCreatives.publishStatus,
        publishError: adCreatives.publishError,
        name: adCreatives.name,
      })
      .from(adCreatives)
      .where(
        and(
          isNotNull(adCreatives.externalAdId),
          isNotNull(adCreatives.externalPlatform),
          inArray(adCreatives.externalPlatform, ["meta", "facebook", "instagram", "google", "tiktok"]),
          sql`(${adCreatives.publishStatus} IS NULL OR ${adCreatives.publishStatus} NOT IN ('removed', 'failed'))`,
        ),
      );

    if (rows.length === 0) {
      recordRunSuccess("ad_publish_status_sync", "Ingen publiserte annonser å polle.");
      return result;
    }

    const platformsMod = await import("../services/ad-platforms");
    const getAdPublisher = testHooks.getAdPublisher ?? platformsMod.getAdPublisher;
    const { AdPublishError } = platformsMod;

    // Cache publisher per plattform-nøkkel — samme adapter brukes for
    // meta/facebook/instagram, så loadConnection() trigger ikke per rad.
    const publisherCache = new Map<string, ReturnType<typeof getAdPublisher> | null>();

    for (const row of rows) {
      result.checked += 1;
      const platformKey = (row.externalPlatform || "").toLowerCase();
      let publisher = publisherCache.get(platformKey) ?? null;
      if (!publisherCache.has(platformKey)) {
        try {
          publisher = getAdPublisher(platformKey);
        } catch (err) {
          logger.warn(TAG, `Ukjent plattform "${platformKey}" — hopper over`, { error: String(err) });
          publisher = null;
        }
        publisherCache.set(platformKey, publisher);
      }
      if (!publisher) continue;
      if (!row.externalAdId) continue;

      try {
        const status = await publisher.fetchAdStatus(row.externalAdId);
        const prev = row.publishStatus;
        if (prev === status.status) {
          // Uendret — ikke skriv. Sparer write-amp + UI cache-invalidering.
          continue;
        }

        const isRejected = status.status === "rejected";
        // Ved overgang til "rejected" lagrer vi review-feedback i
        // `publishError`. Ved andre overganger nullstiller vi error
        // hvis den var fra forrige rejected-syklus, så UI-en ikke
        // viser stale rejection-melding på en annonse som nå er
        // godkjent.
        const nextError = isRejected
          ? (status.reviewMessage ?? "Avvist av plattformens review uten ytterligere forklaring.").slice(0, 500)
          : (prev === "rejected" ? null : row.publishError);

        await db
          .update(adCreatives)
          .set({
            publishStatus: status.status,
            publishError: nextError,
            updatedAt: new Date(),
          })
          .where(eq(adCreatives.id, row.id));
        result.updated += 1;

        // Audit-spor: alltid logger overgangen.
        try {
          const logAuditSystem = testHooks.logAuditSystem
            ?? (await import("../audit")).logAuditSystem;
          await logAuditSystem({
            actor: "system:ad-publish-status-sync",
            action: AUDIT_ACTION[status.status] ?? "ad_creative.review_status_change",
            entityType: "ad_creative",
            entityId: row.id,
            details: {
              platform: platformKey,
              externalAdId: row.externalAdId,
              previousStatus: prev,
              nextStatus: status.status,
              rawStatus: status.rawStatus ?? null,
              reviewMessage: status.reviewMessage ?? null,
            },
          });
        } catch (err) {
          // Audit er best-effort — ikke la det blokkere status-sync.
          logger.warn(TAG, "Audit-logging feilet", { error: String(err) });
        }

        if (isRejected) {
          result.rejected += 1;
          try {
            const createAdminNotification = testHooks.createAdminNotification
              ?? (await import("../notifications")).createAdminNotification;
            await createAdminNotification(
              "ad_publish_rejected",
              `Annonse avvist på ${platformKey === "google" ? "Google Ads" : platformKey === "tiktok" ? "TikTok Ads" : "Meta"}`,
              `Kreativen "${row.name}" ble avvist ved review. ${status.reviewMessage ? "Årsak: " + status.reviewMessage : "Åpne Ads Manager for detaljer."}`,
              "/admin/marketing/annonser",
            );
          } catch (err) {
            logger.warn(TAG, "Klarte ikke å opprette varsel", { error: String(err) });
          }
        }
      } catch (err) {
        result.errors += 1;
        // AdPublishError er forventet ved manglende konfig / token-utløp;
        // vi logger som warn for å unngå spam når en plattform er offline.
        if (err instanceof AdPublishError) {
          logger.warn(TAG, `${platformKey} status-poll feilet (${err.code})`, { creativeId: row.id, message: err.userMessage });
        } else {
          logger.warn(TAG, `${platformKey} status-poll exception`, { creativeId: row.id, error: String(err) });
        }
      }
    }

    recordRunSuccess(
      "ad_publish_status_sync",
      `Sjekket ${result.checked}, oppdaterte ${result.updated} (${result.rejected} avvist), ${result.errors} feil.`,
    );
    if (result.updated > 0 || result.errors > 0) {
      logger.info(TAG, `Status-sync ferdig: ${result.checked} sjekket, ${result.updated} oppdatert, ${result.rejected} avvist, ${result.errors} feil`);
    }
    return result;
  } catch (err) {
    recordRunError("ad_publish_status_sync", String(err));
    logger.error(TAG, "Status-sync feilet", { error: String(err) });
    return result;
  }
}
