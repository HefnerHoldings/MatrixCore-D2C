// Task #848 — Påminnelses-jobb som sender e-post til gavekort-mottakere
// 30 og 7 dager før kortet utløper. Sikrer at kunder får sjansen til å
// bruke gjenværende saldo før utløp i stedet for å bli overrasket.
//
// Idempotens: vi sporer hvilke terskler som er sendt direkte i kortets
// `metadata.expiryReminders`-objekt (eks: { "30d": "2026-01-01T..." }).
// På denne måten unngår vi en ekstra tabell og sikrer at hvert kort kun
// får én epost per terskel uavhengig av hvor mange ganger jobben kjører.
//
// Kun kort med `status='active'`, `expiresAt` satt og en gjenværende
// saldo > 0 får påminnelse. Mottaker hentes fra `recipientEmail`, eller
// fra koblet kunde (`customerId → customers.email`) som fallback.
// Avsender resolve-es per-front i `sendGiftCardExpiryReminderEmail` slik
// at hver tenant får sin egen branding.

import { and, eq, gt, gte, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  giftCards,
  customers,
  giftCardReminderEvents,
  giftCardReminderSettings,
  DEFAULT_GIFT_CARD_REMINDER_THRESHOLDS,
  type GiftCard,
  type GiftCardReminderSettings,
} from "@shared/schema";
import { ensureGiftCardBalanceTables } from "../services/gift-card-balance-ensure";
import { sendGiftCardExpiryReminderEmail } from "../services/gift-card-email";
import { maskCode } from "../services/gift-card-balance-service";

const TAG = "GiftCardExpiryReminders";
const BATCH = 200;

export interface ExpiryReminderResult {
  scanned: number;
  sent: number;
  skipped: number;
  failed: number;
}

// Sender-funksjon — injiserbar slik at tester kan stubbe ut Resend-kallet
// uten å gjøre seg avhengige av en levende konnektor. Default-implementasjonen
// (brukt av scheduleren i prod) delegerer til `sendGiftCardExpiryReminderEmail`.
// Task #946: thresholdDays er nå generisk number (eier kan konfigurere f.eks.
// 1, 14, 60 i tillegg til standard 30/7).
export type ExpiryReminderSender = (args: {
  card: GiftCard;
  recipientEmail: string;
  thresholdDays: number;
  settings?: GiftCardReminderSettings | null;
}) => Promise<{ messageId: string | null }>;

export interface ProcessOptions {
  sender?: ExpiryReminderSender;
}

function markerKey(threshold: number): string {
  return `${threshold}d`;
}

// Henter mottaker-epost: foretrekker `recipientEmail` på kortet, faller
// tilbake til `customers.email` via `customerId` hvis den finnes.
async function resolveRecipientEmail(card: GiftCard): Promise<string | null> {
  if (card.recipientEmail && card.recipientEmail.trim().length > 0) {
    return card.recipientEmail.trim();
  }
  if (!card.customerId) return null;
  try {
    const [row] = await db
      .select({ email: customers.email })
      .from(customers)
      .where(eq(customers.id, card.customerId))
      .limit(1);
    const email = row?.email?.trim() ?? null;
    return email && email.length > 0 ? email : null;
  } catch (err) {
    logger.warn(TAG, "kunde-oppslag feilet", {
      err: err instanceof Error ? err.message : String(err),
      cardId: card.id,
    });
    return null;
  }
}

// Sjekker om kortet allerede har en markør for denne terskelen i
// `metadata.expiryReminders`. Tåler at metadata er null/tomt/feil-formet.
function hasMarker(card: GiftCard, threshold: number): boolean {
  const meta = (card.metadata as Record<string, unknown> | null) ?? {};
  const reminders = meta?.expiryReminders;
  if (!reminders || typeof reminders !== "object") return false;
  return Object.prototype.hasOwnProperty.call(reminders, markerKey(threshold));
}

// Skriver markøren atomisk via JSONB-merge slik at vi aldri overskriver
// andre nøkler i `metadata`. Kjøres KUN etter vellykket sending — slik
// at en feilet leveranse blir prøvd på nytt ved neste daglige pass.
async function writeMarker(cardId: string, threshold: number, now: Date): Promise<void> {
  const key = markerKey(threshold);
  const iso = now.toISOString();
  await db.execute(sql`
    UPDATE gift_cards
    SET metadata = jsonb_set(
          COALESCE(metadata, '{}'::jsonb),
          '{expiryReminders}',
          COALESCE(metadata->'expiryReminders', '{}'::jsonb)
            || jsonb_build_object(${key}::text, ${iso}::text),
          true
        ),
        updated_at = NOW()
    WHERE id = ${cardId}
  `);
}

async function processThreshold(
  threshold: number,
  now: Date,
  sender: ExpiryReminderSender,
  settingsByFront: Map<string | null, GiftCardReminderSettings>,
  globalThresholds: number[],
): Promise<{ scanned: number; sent: number; skipped: number; failed: number }> {
  // Vinduet er [now + threshold, now + threshold + 1 døgn). Et 24-timers
  // sveip-vindu sammen med daglig skedulering sikrer at hvert kort får
  // nøyaktig én sjanse til å bli plukket opp per terskel — uten å miste
  // kort hvis jobben ble overhoppet noen timer for sent.
  const windowStart = new Date(now.getTime() + threshold * 86400_000);
  const windowEnd = new Date(windowStart.getTime() + 86400_000);

  let candidates: GiftCard[];
  try {
    candidates = await db
      .select()
      .from(giftCards)
      .where(
        and(
          eq(giftCards.status, "active"),
          isNotNull(giftCards.expiresAt),
          gte(giftCards.expiresAt, windowStart),
          lt(giftCards.expiresAt, windowEnd),
          gt(giftCards.currentBalanceOre, 0),
        ),
      )
      .limit(BATCH);
  } catch (err) {
    logger.warn(TAG, `kort-spørring feilet (${threshold}d)`, {
      err: err instanceof Error ? err.message : String(err),
    });
    return { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  }

  if (candidates.length === 0) {
    return { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  }

  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const card of candidates) {
    // Per-front-overstyringer: hvis denne fronten har en egen settings-rad,
    // og terskelen ikke er listet der, hopp over uten å skrive markør (slik
    // at endringer i settings tar effekt umiddelbart). Hvis fronten ikke har
    // noen rad, faller vi tilbake til den globale konfigurasjonen.
    const cardFrontId = card.issuedFrontId ?? null;
    const cardSettings = settingsByFront.get(cardFrontId) ?? settingsByFront.get(null) ?? null;
    const effectiveThresholds = cardSettings?.thresholdsDays?.length
      ? cardSettings.thresholdsDays
      : globalThresholds;
    if (!effectiveThresholds.includes(threshold)) {
      skipped++;
      continue;
    }

    if (hasMarker(card, threshold)) {
      skipped++;
      continue;
    }
    const email = await resolveRecipientEmail(card);
    if (!email) {
      // Ingen mottaker-epost = ingenting å sende. Marker uansett slik at
      // vi ikke skanner dette kortet på nytt hver dag.
      try {
        await writeMarker(card.id, threshold, now);
      } catch {
        // ignore — neste pass prøver igjen
      }
      skipped++;
      continue;
    }

    try {
      const sendResult = await sender({
        card,
        recipientEmail: email,
        thresholdDays: threshold,
        settings: cardSettings,
      });
      // Task #947 — logg event-rad slik at Resend webhook (delivered/opened)
      // kan kobles til kortet via messageId, og admin-rapporten kan måle
      // konvertering pr terskel. Best-effort: feiler vi her er sendingen
      // allerede ute, så vi vil heller miste én rad enn å sende på nytt.
      try {
        await db.insert(giftCardReminderEvents).values({
          giftCardId: card.id,
          thresholdDays: threshold,
          messageId: sendResult?.messageId ?? null,
          frontId: card.issuedFrontId ?? null,
          recipientEmail: email,
          balanceAtSendOre: card.currentBalanceOre,
          expiresAt: card.expiresAt ?? null,
          sentAt: now,
        });
      } catch (logErr) {
        logger.warn(TAG, "logging av reminder-event feilet", {
          err: logErr instanceof Error ? logErr.message : String(logErr),
          cardId: card.id,
          threshold,
        });
      }
      // KUN ved vellykket sending markerer vi terskelen som sendt slik
      // at en midlertidig Resend-feil ikke "brenner" varselet.
      try {
        await writeMarker(card.id, threshold, now);
        sent++;
      } catch (err) {
        logger.warn(TAG, "marker-skriving feilet etter vellykket sending", {
          err: err instanceof Error ? err.message : String(err),
          cardId: card.id,
          threshold,
        });
        // Tell som sent — eposten gikk ut. Faren er at neste pass
        // sender en duplikat hvis markøren ikke ble persistert; det
        // er mindre ille enn å miste varselet helt.
        sent++;
      }
    } catch (err) {
      logger.warn(TAG, `påminnelses-epost feilet for kort ${maskCode(card.code)}`, {
        err: err instanceof Error ? err.message : String(err),
        cardId: card.id,
        threshold,
      });
      failed++;
    }
  }

  return { scanned: candidates.length, sent, skipped, failed };
}

export async function processGiftCardExpiryReminders(
  now: Date = new Date(),
  options: ProcessOptions = {},
): Promise<ExpiryReminderResult> {
  try {
    await ensureGiftCardBalanceTables();
  } catch (err) {
    logger.warn(TAG, "ensureGiftCardBalanceTables feilet", {
      err: err instanceof Error ? err.message : String(err),
    });
    return { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const sender: ExpiryReminderSender = options.sender ?? sendGiftCardExpiryReminderEmail;

  // Task #946 — last alle (aktive) settings-rader i ett kall, slik at vi
  // kan slå opp per-front uten N+1. Globale defaulter (frontId IS NULL)
  // ligger på `null`-nøkkelen i map-en og brukes for fronter uten
  // egen rad. Unionen av alle terskler avgjør hvilke vinduer vi skanner.
  let settingsRows: GiftCardReminderSettings[] = [];
  try {
    settingsRows = await db
      .select()
      .from(giftCardReminderSettings)
      .where(eq(giftCardReminderSettings.isActive, true));
  } catch (err) {
    logger.warn(TAG, "kunne ikke laste reminder-settings, bruker built-in defaults", {
      err: err instanceof Error ? err.message : String(err),
    });
  }
  const settingsByFront = new Map<string | null, GiftCardReminderSettings>();
  for (const row of settingsRows) settingsByFront.set(row.frontId ?? null, row);

  const globalRow = settingsByFront.get(null);
  const globalThresholds = globalRow?.thresholdsDays?.length
    ? globalRow.thresholdsDays
    : [...DEFAULT_GIFT_CARD_REMINDER_THRESHOLDS];

  const thresholdSet = new Set<number>(globalThresholds);
  for (const row of settingsRows) {
    for (const t of row.thresholdsDays ?? []) thresholdSet.add(t);
  }
  // Filter ut ugyldige verdier (negative/null/0) for å unngå menings-løse
  // sveip-vinduer i fortiden eller akkurat-nå.
  const allThresholds = Array.from(thresholdSet)
    .filter((t) => Number.isInteger(t) && t > 0)
    .sort((a, b) => b - a);

  const totals: ExpiryReminderResult = { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  for (const threshold of allThresholds) {
    const r = await processThreshold(threshold, now, sender, settingsByFront, globalThresholds);
    totals.scanned += r.scanned;
    totals.sent += r.sent;
    totals.skipped += r.skipped;
    totals.failed += r.failed;
  }

  if (totals.scanned > 0 || totals.sent > 0 || totals.failed > 0) {
    logger.info(
      TAG,
      `Expiry reminders: scanned=${totals.scanned} sent=${totals.sent} skipped=${totals.skipped} failed=${totals.failed}`,
    );
  }
  return totals;
}
