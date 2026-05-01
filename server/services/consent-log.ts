// Task #565 — Felles skrivelogikk for consent_log.
//
// Både legacy-banneret (`POST /api/consent`) og storefront-SDK
// (`POST /api/storefront/v1/consent`) skrev tidligere en ny rad per
// kall. Banneret sendte ett full purposes-map, mens SDK sendte én
// kind av gangen — resultatet var at en kunde som klikket i begge
// flatene fikk mange overlappende rader admin-rapporter måtte
// deduplisere.
//
// Denne helperen samler skrivelogikken på ett sted:
//
//   1. Slår opp gjeldende rad (`isCurrent = true`) for den samme
//      besøkende-identiteten + frontId.
//   2. Slår sammen eksisterende `purposes` med de innkommende — nye
//      verdier overstyrer eldre per kategori-nøkkel.
//   3. Skriver en ny rad med det sammenslåtte settet og
//      `isCurrent = true`. Dette beholder full audit-historikk.
//   4. Markerer den forrige raden som `isCurrent = false` så rapporter
//      kan plukke "siste samtykke" med ett enkelt filter.
//
// Hele demote + insert pakkes i en `db.transaction` slik at observere
// utenfor transaksjonen aldri ser to eller null current-rader for
// samme identitet. Inne i transaksjonen demoter vi forrige current-
// rad FØR vi inserter den nye — det er nødvendig fordi vi har
// partielle unique-indekser som ellers vil avvise det nye insertet
// (PostgreSQL evaluerer constraints på statement-tid, ikke commit-tid,
// med non-deferrable constraints). Ved rollback beholder den gamle
// raden is_current = true.

import { and, desc, eq, isNull } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { db } from "../db";
import { consentLog } from "@shared/schema";

export type ConsentSource = "banner" | "preferences_modal" | "admin_override" | "api";

export interface RecordConsentInput {
  /** Innlogget kunde — eller null for anonym besøkende. */
  customerId: string | null;
  /** Stabil hash for anonym besøkende — eller null hvis customerId er satt. */
  visitorHash: string | null;
  /** Front-scope. NULL = global / ingen front-tilknytning. */
  frontId: string | null;
  /**
   * Nye samtykker som skal flettes inn. Eksempel: `{ marketing: true }`
   * fra SDK, eller `{ necessary: true, marketing: false, analytics: true }`
   * fra banneret. Eksisterende kategorier på siste rad bevares hvis de
   * ikke overstyres her.
   */
  purposes: Record<string, boolean>;
  source: ConsentSource;
  bannerVersion?: number | null;
  ip?: string | null;
  userAgent?: string | null;
}

export interface RecordConsentResult {
  id: string;
  createdAt: Date;
  /** Det sammenslåtte purposes-mappet som ble persistert. */
  purposes: Record<string, boolean>;
}

/**
 * Skriv samtykke til consent_log med "merge into latest row"-semantikk.
 * Se modulkommentaren over for detaljer.
 */
export async function recordConsent(input: RecordConsentInput): Promise<RecordConsentResult> {
  const {
    customerId,
    visitorHash,
    frontId,
    purposes: newPurposes,
    source,
    bannerVersion = null,
    ip = null,
    userAgent = null,
  } = input;

  if (!customerId && !visitorHash) {
    throw new Error("recordConsent: customerId eller visitorHash må være satt");
  }

  // Identitets-betingelsene brukes både til oppslag og UPDATE — bygges
  // én gang for å unngå at de to operasjonene bommer på hverandre.
  const identityConditions: SQL[] = [];
  if (customerId) {
    identityConditions.push(eq(consentLog.customerId, customerId));
  } else {
    // Anonym besøkende: visitorHash kan ikke være null her (sjekket over).
    identityConditions.push(eq(consentLog.visitorHash, visitorHash!));
    // Eksplisitt customerId IS NULL beskytter mot at en anonym
    // besøkende-skriving treffer en innlogget rad som tilfeldigvis
    // delte session-fingeravtrykket.
    identityConditions.push(isNull(consentLog.customerId));
  }
  if (frontId) {
    identityConditions.push(eq(consentLog.frontId, frontId));
  } else {
    identityConditions.push(isNull(consentLog.frontId));
  }

  return db.transaction(async (tx) => {
    // 1. Hent siste gjeldende rad for å kunne flette purposes.
    const [latest] = await tx
      .select()
      .from(consentLog)
      .where(and(eq(consentLog.isCurrent, true), ...identityConditions))
      .orderBy(desc(consentLog.createdAt))
      .limit(1);

    const existingPurposes = (latest?.purposes as Record<string, boolean> | null) ?? {};
    const mergedPurposes: Record<string, boolean> = { ...existingPurposes, ...newPurposes };

    // 2. Demote forrige current-rad(er) FØR vi inserter den nye. Dette
    //    er nødvendig fordi de partielle unique-indeksene
    //    (`consent_log_current_customer_unique` /
    //    `consent_log_current_visitor_unique`) ellers vil avvise det
    //    nye insertet siden Postgres evaluerer constraints på
    //    statement-tid, ikke commit-tid. Atomicitet ivaretas av
    //    transaksjonen — eksterne lesere ser alltid enten den gamle
    //    eller den nye raden, aldri hverken null eller to.
    if (latest) {
      await tx
        .update(consentLog)
        .set({ isCurrent: false })
        .where(and(
          eq(consentLog.isCurrent, true),
          ...identityConditions,
        ));
    }

    // 3. Skriv ny rad med sammenslåtte purposes og isCurrent=true.
    const [inserted] = await tx
      .insert(consentLog)
      .values({
        customerId,
        visitorHash,
        frontId,
        purposes: mergedPurposes,
        bannerVersion,
        source,
        ip,
        userAgent,
        isCurrent: true,
      })
      .returning();

    return {
      id: inserted.id,
      createdAt: inserted.createdAt,
      purposes: mergedPurposes,
    };
  });
}
