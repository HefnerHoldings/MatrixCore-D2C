// Task #3014 — Fail-closed consent-gate for aktiverings-laget.
//
// Leser samtykke-status fra `customer_consents` (vår eksisterende GDPR-
// modul) og returnerer per purpose. Fail-closed: hvis vi ikke kan
// bestemme samtykke (DB-feil, manglende rad) defaulter vi til FALSE og
// blokkerer aktivering.
//
// Når kunden trekker samtykke (CONSENT_REVOKED-event) trigges
// scheduleConsentCleanup som innen 5 minutter fjerner kunden fra alle
// aktiverte audiencer hos destinasjonene via reverse-ETL sin
// removed-path.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import type { CustomerEvent } from "@shared/contracts/cdp-activation";

const TAG = "CDP/ConsentGate";

export type ConsentPurpose = "marketing" | "tracking" | "personalization";

export interface ConsentState {
  marketing: boolean;
  tracking: boolean;
  personalization: boolean;
}

const EMPTY: ConsentState = { marketing: false, tracking: false, personalization: false };

interface ConsentRow {
  kind: string;
  granted: boolean;
}

/**
 * Fail-closed lookup. Returnerer ALLE-false dersom customerId mangler
 * eller spørringen feiler.
 */
export async function readConsentState(customerId: string | null | undefined): Promise<ConsentState> {
  if (!customerId) return { ...EMPTY };
  try {
    const result = await db.execute<ConsentRow>(sql`
      SELECT kind, granted
        FROM customer_consents
       WHERE customer_id = ${customerId}
       ORDER BY created_at DESC
    `);
    const rows = (result as unknown as { rows: ConsentRow[] }).rows ?? [];
    const seen = new Map<string, boolean>();
    for (const row of rows) {
      // Første (nyeste) per kind vinner.
      if (!seen.has(row.kind)) seen.set(row.kind, !!row.granted);
    }
    return {
      marketing: seen.get("marketing") === true || seen.get("marketing_accept") === true,
      tracking: seen.get("tracking") === true,
      personalization: seen.get("personalization") === true,
    };
  } catch (err) {
    logger.warn(TAG, "fail-closed: kunne ikke lese samtykke", {
      customerId, error: err instanceof Error ? err.message : String(err),
    });
    return { ...EMPTY };
  }
}

// Task #3033 — Consent Mode v2-mapping for Google-økosystemet
// (GA4, Google Ads). MatrixCORE-pixelen kaller `gtag('consent', ...)`
// med dette objektet ved boot (default = DENIED) og ved hver
// consent-endring (update). Mapping:
//   - marketing      → ad_storage, ad_user_data, ad_personalization
//   - tracking       → analytics_storage
//   - personalization → personalization_storage
// Funksjons- og security-storage hardkodes til "granted" siden disse
// dekker drift av siden (sesjons-id, CSRF-cookies); de er ikke i vår
// purpose-modell, men Consent Mode v2 forventer dem.
export interface GoogleConsentModeV2 {
  ad_storage: "granted" | "denied";
  ad_user_data: "granted" | "denied";
  ad_personalization: "granted" | "denied";
  analytics_storage: "granted" | "denied";
  personalization_storage: "granted" | "denied";
  functionality_storage: "granted";
  security_storage: "granted";
}

export function toGoogleConsentModeV2(state: ConsentState): GoogleConsentModeV2 {
  const m = state.marketing ? "granted" : "denied";
  return {
    ad_storage: m,
    ad_user_data: m,
    ad_personalization: state.personalization ? "granted" : "denied",
    analytics_storage: state.tracking ? "granted" : "denied",
    personalization_storage: state.personalization ? "granted" : "denied",
    functionality_storage: "granted",
    security_storage: "granted",
  };
}

/** Kontroller om alle påkrevde purposes er gitt. Tom liste = pass-through. */
export function consentAllows(state: ConsentState, required: ConsentPurpose[]): boolean {
  if (required.length === 0) return true;
  return required.every((p) => state[p] === true);
}

/** Praktisk wrapper for relay-bruk. */
export async function gateEvent(
  event: CustomerEvent,
  required: ConsentPurpose[],
): Promise<{ allowed: boolean; state: ConsentState; reason?: string }> {
  // Hvis eventet bærer sin egen consent-snapshot (lagt på ved publish)
  // bruker vi den — ellers slår vi opp på nytt.
  const state = event.consent && (event.consent.marketing || event.consent.tracking || event.consent.personalization)
    ? event.consent as ConsentState
    : await readConsentState(event.customerId);
  if (!consentAllows(state, required)) {
    return { allowed: false, state, reason: "consent_missing" };
  }
  return { allowed: true, state };
}

// =====================================================================
// Cleanup når consent trekkes.
// =====================================================================
const PENDING_CLEANUP = new Map<string, NodeJS.Timeout>();

/**
 * Planlegg fjerning fra alle aktive destinasjoner. Bruker 5-min vindu
 * for å absorbere "trakk og angret"-kunder (vanlig i UI-er som lagrer
 * preferanser ved hvert klikk).
 */
export function scheduleConsentCleanup(customerId: string, delayMs = 5 * 60_000): void {
  const existing = PENDING_CLEANUP.get(customerId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    PENDING_CLEANUP.delete(customerId);
    void runConsentCleanup(customerId).catch((err) => {
      logger.error(TAG, "consent cleanup feilet", {
        customerId, error: err instanceof Error ? err.message : String(err),
      });
    });
  }, delayMs);
  timer.unref?.();
  PENDING_CLEANUP.set(customerId, timer);
}

export async function runConsentCleanup(customerId: string): Promise<{ removed: number }> {
  // Re-sjekk samtykke — hvis kunden i mellomtiden ga samtykke igjen,
  // gjør vi ingenting.
  const state = await readConsentState(customerId);
  if (state.marketing || state.tracking) {
    return { removed: 0 };
  }
  // Finn profil-id + kundens tenant. Tenanten brukes til å scope
  // destinasjons-utvalget — vi må ALDRI rope mot adaptere som tilhører
  // en annen tenant.
  const profileRows = await db.execute<{ id: string }>(sql`
    SELECT id FROM unified_profiles WHERE customer_id = ${customerId} LIMIT 1
  `);
  const profileId = ((profileRows as unknown as { rows: Array<{ id: string }> }).rows ?? [])[0]?.id;
  if (!profileId) return { removed: 0 };
  const custTenantRows = await db.execute<{ tenant_id: string | null }>(sql`
    SELECT tenant_id FROM customers WHERE id = ${customerId} LIMIT 1
  `);
  const customerTenantId = ((custTenantRows as unknown as { rows: Array<{ tenant_id: string | null }> }).rows ?? [])[0]?.tenant_id ?? null;

  // Triggere reverse-ETL removed-path. Vi laster destinasjoner og
  // dispatcher en delta-removal for medlemmet på hvert aktivt segment
  // som inneholder profilen.
  let removed = 0;
  try {
    // Tenant-scope: bare destinasjoner som tilhører kundens tenant
    // (eller tenant-null/system-default når kunden selv er tenant-null).
    const dests = await db.execute<{ id: string; segment_id: string | null }>(sql`
      SELECT id, segment_id FROM cdp_destinations
       WHERE status = 'active'
         AND (
           (${customerTenantId}::text IS NULL AND tenant_id IS NULL)
           OR (${customerTenantId}::text IS NOT NULL AND (tenant_id = ${customerTenantId} OR tenant_id IS NULL))
         )
    `);
    const destRows = (dests as unknown as { rows: Array<{ id: string; segment_id: string | null }> }).rows ?? [];
    if (destRows.length === 0) return { removed: 0 };

    const { getDestinationAdapter } = await import("./destinations");
    const { resolveDestinationCredentials } = await import("./destination-credentials");
    // Last fullt profil-snapshot for å bygge AudienceMember-stub.
    const profileRow = await db.execute<{
      primary_email: string | null; primary_phone: string | null;
      first_name: string | null; last_name: string | null;
    }>(sql`
      SELECT primary_email, primary_phone, first_name, last_name
        FROM unified_profiles WHERE id = ${profileId} LIMIT 1
    `);
    const p = ((profileRow as unknown as { rows: Array<{
      primary_email: string | null; primary_phone: string | null;
      first_name: string | null; last_name: string | null;
    }> }).rows ?? [])[0];

    const memberStub = {
      profileId, customerId,
      email: p?.primary_email ?? null,
      phone: p?.primary_phone ?? null,
      firstName: p?.first_name ?? null,
      lastName: p?.last_name ?? null,
      countryCode: null as string | null,
    };
    for (const d of destRows) {
      try {
        const destRow = await db.execute<{
          id: string; type: string; tenant_id: string | null;
          settings: Record<string, unknown>; credentials: Record<string, unknown>;
          credentials_ref: string | null; segment_id: string | null;
          status: string; respect_suppression: boolean;
        }>(sql`SELECT * FROM cdp_destinations WHERE id = ${d.id} LIMIT 1`);
        const destFull = ((destRow as unknown as { rows: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!destFull) continue;
        const adapter = getDestinationAdapter(destFull.type as string);
        if (!adapter || !adapter.syncDelta) continue;
        const creds = await resolveDestinationCredentials(destFull as never);
        await adapter.syncDelta({ ...destFull as never, credentials: creds }, { added: [], removed: [memberStub] });
        await db.execute(sql`
          INSERT INTO cdp_destination_syncs (destination_id, segment_id, trigger, status, members_total, members_sent, members_suppressed, members_failed)
          VALUES (${d.id}, ${d.segment_id}, 'realtime', 'success', 1, 0, 0, 0)
        `);
        removed += 1;
      } catch (err) {
        logger.warn(TAG, "delta-removal feilet", {
          destinationId: d.id, customerId, error: String(err),
        });
      }
    }
  } catch (err) {
    logger.warn(TAG, "kunne ikke laste destinasjoner", { error: String(err) });
  }
  logger.info(TAG, "consent-cleanup fullført", { customerId, removed });
  return { removed };
}
