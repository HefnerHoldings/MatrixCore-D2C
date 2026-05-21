// Task #2986 — Idempotent retry-jobb for utsatte fulfillment-splittinger.
//
// Når checkout-pipelinen møter en `FulfillmentDeferrableError` (vendor
// midlertidig deaktivert / KYC pending / payouts deaktivert) committes
// ordren og en intensjons-rad skrives i `automation_runs`:
//   kind = 'fulfillment_split_retry'
//   referenceId = order_id
//   idempotencyKey = order_id  (partial unique pr. kind sikrer dedup)
//   status = 'pending'
//   details = { code, vendorId, tenantId, attempts, lastAttemptAt }
//
// Denne jobben:
//   1. Plukker N pending-rader (FIFO på startedAt).
//   2. Task #2998 + #2999 — vendor-varsling i opptil
//      `MAX_VENDOR_NOTIFICATIONS` trinn:
//        - Første varsel når raden har stått pending >= `VENDOR_NOTIFY_AFTER_MS`.
//        - Påminnelse(r) når raden fortsatt er pending,
//          `VENDOR_REMINDER_AFTER_MS` har gått siden forrige varsel, og
//          totalt antall varsler < `MAX_VENDOR_NOTIFICATIONS`.
//      Hver utsendelse claimes atomisk via et betinget UPDATE som inkrementerer
//      `details.vendorNotificationCount` kun hvis terskelen fortsatt holder
//      i DB-en — to parallelle tikker kan derfor ikke sende dobbelt for samme
//      (vendor, ordre). communication_logs får én rad pr. utsendelse via
//      `sendGenericEmail` (initial = type `vendor_fulfillment_blocked`,
//      reminder = `vendor_fulfillment_reminder`).
//   3. Kjører `createFulfillmentOrdersForOrder` på nytt.
//      - Suksess → status='completed'.
//      - Fortsatt deferrable → status='pending', attempts++, errorMessage.
//        Etter MAX_ATTEMPTS markeres raden 'failed' så drift ser den.
//      - Fatal feil → status='failed' med feilmelding.
//   4. Kjøringen er trygg å kalle hvert quick-tick (5 min) — vendor_id +
//      order_id på unique-indeksen i `vendor_fulfillment_orders` hindrer
//      dobbel-insert hvis to ticks plukker samme rad samtidig.
//
// Task #2997 — Drift kan trigge én rad manuelt fra admin-UI via
// `retryFulfillmentSplitRow(rowId)`. Den nullstiller attempts og
// kjører `processSingleRow` synkront, men hopper over varslings-
// claim (vendor er allerede informert eller operatøren tar manuelt
// ansvar).

import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { automationRuns, vendors, orders } from "@shared/schema";
import { logger } from "../logger";

const TAG = "FulfillmentSplitRetry";
const RUN_KIND = "fulfillment_split_retry";
const BATCH_SIZE = 25;
const MAX_ATTEMPTS = 12; // ~1 time hvis quick-tick er hvert 5. min

// Task #2998 — terskel før vi sender FØRSTE vendor-varsel om at en kunde-ordre
// står fast på deres status. Må være LAVERE enn total retry-horisont
// (MAX_ATTEMPTS * 5 min ≈ 1 time) ellers rekker raden å bli markert
// `failed` før vi får varslet. 15 min er kort nok til at varselet sendes mens
// raden fortsatt er pending, og langt nok til at et trivielt transient blip
// ikke utløser e-post.
export const VENDOR_NOTIFY_AFTER_MS = 15 * 60 * 1000;

// Task #2999 — terskel for PÅMINNELSE. Krever at det har gått minst så lang
// tid siden forrige varsel (initial eller tidligere påminnelse) før vi sender
// neste. Settes lavt nok til at en påminnelse rekker innenfor retry-horisonten
// (~1 t) men høyt nok til at vendor får tid til å reagere på forrige varsel.
export const VENDOR_REMINDER_AFTER_MS = 25 * 60 * 1000;

// Task #2999 — hard tak for hvor mange varsler vi sender pr. (vendor, ordre).
// 1 = bare initial (gammel oppførsel). 2 = initial + én påminnelse. Vi setter
// 2 som default; drift kan bumpe senere hvis retry-horisonten utvides.
export const MAX_VENDOR_NOTIFICATIONS = 2;

interface IntentDetails {
  code?: string;
  vendorId?: string;
  tenantId?: string;
  attempts?: number;
  lastAttemptAt?: string | null;
  // Task #2998 — ISO-tidspunkt for når vi sendte FØRSTE varsel-e-post til
  // vendor-kontakten. Beholdes for bakoverkompatibilitet og for å vise
  // første-varsel-tid i drift-UI.
  vendorNotifiedAt?: string | null;
  // Task #2999 — utvidet idempotens. `vendorNotificationCount` teller hvor
  // mange varsler (initial + påminnelser) som er sendt for raden.
  // `vendorLastNotifiedAt` er tidspunktet for den siste utsendelsen og
  // brukes som ankerpunkt for `VENDOR_REMINDER_AFTER_MS`.
  vendorNotificationCount?: number;
  vendorLastNotifiedAt?: string | null;
  vendorNotifyError?: string | null;
}

function vendorPortalKycUrl(): string {
  const admin = (process.env.STOREFRONT_ADMIN_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const pub = (process.env.STOREFRONT_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  const base = admin || pub;
  return base ? `${base}/vendor/login` : "/vendor/login";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function notifyVendorOfBlockedOrder(input: {
  vendorId: string;
  orderId: string;
  tenantId: string;
  code: string | undefined;
  pendingSinceMs: number;
  isReminder: boolean;
  notificationNumber: number;
}): Promise<{ sent: boolean; reason?: string }> {
  let vendor: { id: string; name: string; contactEmail: string | null; contactName: string | null; status: string } | undefined;
  try {
    const rows = await db.select({
      id: vendors.id,
      name: vendors.name,
      contactEmail: vendors.contactEmail,
      contactName: vendors.contactName,
      status: vendors.status,
    }).from(vendors).where(eq(vendors.id, input.vendorId)).limit(1);
    vendor = rows[0];
  } catch (err) {
    return { sent: false, reason: `vendor-oppslag feilet: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (!vendor) return { sent: false, reason: "vendor finnes ikke" };
  const to = vendor.contactEmail?.trim();
  if (!to) return { sent: false, reason: "vendor mangler contactEmail" };

  const orderId = input.orderId;
  const orderRef = orderId.slice(0, 8);
  const portalUrl = vendorPortalKycUrl();
  const hours = Math.max(1, Math.round(input.pendingSinceMs / (60 * 60 * 1000)));
  const reasonLabel = (() => {
    switch (input.code) {
      case "VENDOR_INACTIVE": return "vendor-kontoen står som inaktiv";
      case "VENDOR_KYC_PENDING": return "KYC-godkjenningen er ikke fullført";
      case "VENDOR_PAYOUTS_DISABLED": return "Stripe payouts er deaktivert";
      default: return "vendor-statusen blokkerer fulfillment";
    }
  })();

  const subject = input.isReminder
    ? `Påminnelse: kunde-ordre venter fortsatt på dere`
    : `Handling kreves: kunde-ordre venter på dere`;
  const greeting = vendor.contactName?.trim() ? `Hei ${escapeHtml(vendor.contactName.trim())},` : "Hei,";
  const reminderIntro = input.isReminder
    ? `<p style="margin:0 0 16px;color:#b45309;line-height:1.5"><strong>Dette er en påminnelse</strong> — vi varslet dere tidligere, men ordren står fortsatt og venter. Hvis vi ikke får en avklaring snart må vi refundere kunden manuelt.</p>`
    : "";
  const html = `
<!doctype html><html lang="nb"><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;padding:32px;color:#0f172a">
  <table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;border:1px solid #e2e8f0;padding:32px">
    <tr><td>
      <h1 style="margin:0 0 8px;font-size:20px;color:#0f172a">En kunde-ordre venter på ${escapeHtml(vendor.name)}</h1>
      <p style="margin:0 0 16px;color:#475569;line-height:1.5">${greeting}</p>
      ${reminderIntro}
      <p style="margin:0 0 16px;color:#475569;line-height:1.5">Ordre <strong>#${escapeHtml(orderRef)}</strong> har ventet i ca. ${hours} time(r) fordi ${escapeHtml(reasonLabel)}. Kunden er belastet og vi holder ordren klar, men vi kan ikke sende den til dere før statusen er i orden.</p>
      <p style="margin:0 0 24px;color:#475569;line-height:1.5">Logg inn i vendor-portalen for å fullføre KYC eller bekrefte at kontoen er aktiv. Når statusen er grønn plukker vi ordren opp automatisk.</p>
      <p style="margin:0 0 24px"><a href="${portalUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600">Åpne vendor-portalen</a></p>
      <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.5">Hvis knappen ikke virker, kopier denne lenken inn i nettleseren:<br><span style="word-break:break-all">${portalUrl}</span></p>
    </td></tr>
  </table>
</body></html>`;
  const reminderTextIntro = input.isReminder
    ? `PÅMINNELSE — vi varslet tidligere, men ordren står fortsatt og venter.\n\n`
    : "";
  const text = `${greeting.replace(/<[^>]+>/g, "")}\n\n${reminderTextIntro}Ordre #${orderRef} har ventet ca. ${hours} time(r) fordi ${reasonLabel}. Logg inn i vendor-portalen for å fullføre KYC eller bekrefte at kontoen er aktiv: ${portalUrl}`;

  try {
    const { sendGenericEmail } = await import("../email");
    const result = await sendGenericEmail({
      to,
      subject,
      html,
      text,
      recipientName: vendor.contactName ?? undefined,
      type: input.isReminder ? "vendor_fulfillment_reminder" : "vendor_fulfillment_blocked",
      relatedEntityType: "order",
      relatedEntityId: orderId,
      metadata: {
        vendorId: vendor.id,
        tenantId: input.tenantId,
        code: input.code ?? null,
        pendingHours: hours,
        portalUrl,
        notificationNumber: input.notificationNumber,
        isReminder: input.isReminder,
      },
    });
    if (!result.ok) {
      return { sent: false, reason: result.error ?? "sendGenericEmail returnerte ok=false" };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

type RowOutcome = "completed" | "deferred" | "failed";

interface RowInput {
  id: string;
  referenceId: string;
  details: unknown;
  startedAt: Date | null;
}

// Task #2997 + #2998 + #2999 — Felles per-rad-behandling. Den nattlige
// ticken plukker flere rader, mens admin-"Prøv på nytt"-knappen kjører
// bare én. Begge må oppdatere `automation_runs` på nøyaktig samme måte
// (status, attempts, errorMessage, details). `skipVendorNotify` settes
// av den manuelle retry-knappen i admin — drift har allerede sett raden
// og tar manuelt ansvar; ingen grunn til å sende fersk vendor-e-post i
// samme sekund.
async function processSingleRow(
  row: RowInput,
  opts: { now: Date; skipVendorNotify?: boolean },
): Promise<{ outcome: RowOutcome; notified: boolean }> {
  const { createFulfillmentOrdersForOrder, FulfillmentDeferrableError } =
    await import("../services/marketplace/fulfillment");

  const details = (row.details ?? {}) as IntentDetails;
  const attempts = (details.attempts ?? 0) + 1;
  const tenantId = details.tenantId ?? "default";
  const orderId = row.referenceId;
  const now = opts.now;
  let notified = false;

  // Task #2998 + #2999 — vendor-varsling før retry-forsøket. Vi sender
  // opptil `MAX_VENDOR_NOTIFICATIONS` e-poster pr. (vendor, ordre):
  //   - Initial når raden har stått pending lenger enn `VENDOR_NOTIFY_AFTER_MS`.
  //   - Påminnelse(r) når det har gått >= `VENDOR_REMINDER_AFTER_MS` siden
  //     forrige varsel og totalt antall < `MAX_VENDOR_NOTIFICATIONS`.
  // Idempotensen er CONCURRENCY-SAFE: vi forsøker først å "claime" raden
  // med et atomisk UPDATE som kun lykkes hvis terskelen fortsatt holder i
  // DB-en (count fortsatt = forventet OG (for påminnelse) forrige varsel
  // >= GAP gammel). Den scheduler-tikken som vinner claim-en er den eneste
  // som sender e-posten — to parallelle tikker kan ikke begge sende, selv
  // om de plukket samme rad samtidig. Bakoverkompat: rader fra #2998 som
  // kun har `vendorNotifiedAt` (uten count) behandles som count = 1.
  // Vi setter også et feil-flagg `vendorNotifyError` når selve sendet
  // feiler teknisk — men beholder claim-en så vi ikke spammer vendoren
  // ved gjentatte transient-feil.
  const pendingSinceMs = row.startedAt ? Math.max(0, now.getTime() - row.startedAt.getTime()) : 0;
  const notificationCount = details.vendorNotificationCount
    ?? (details.vendorNotifiedAt ? 1 : 0);
  const lastNotifiedAtIso = details.vendorLastNotifiedAt ?? details.vendorNotifiedAt ?? null;
  const lastNotifiedMs = lastNotifiedAtIso ? Date.parse(lastNotifiedAtIso) : NaN;
  const timeSinceLastMs = Number.isFinite(lastNotifiedMs)
    ? Math.max(0, now.getTime() - lastNotifiedMs)
    : Infinity;

  let shouldNotify: false | { isReminder: boolean; nextCount: number } = false;
  if (!opts.skipVendorNotify && details.vendorId
      && notificationCount < MAX_VENDOR_NOTIFICATIONS) {
    if (notificationCount === 0 && pendingSinceMs >= VENDOR_NOTIFY_AFTER_MS) {
      shouldNotify = { isReminder: false, nextCount: 1 };
    } else if (notificationCount >= 1 && timeSinceLastMs >= VENDOR_REMINDER_AFTER_MS) {
      shouldNotify = { isReminder: true, nextCount: notificationCount + 1 };
    }
  }

  if (shouldNotify && details.vendorId) {
    const notifiedAtIso = new Date().toISOString();
    const nextCount = shouldNotify.nextCount;
    const isReminder = shouldNotify.isReminder;
    const reminderGapSeconds = Math.floor(VENDOR_REMINDER_AFTER_MS / 1000);

    let claimed = false;
    try {
      const claimRows = await db.execute(sql`
        UPDATE ${automationRuns}
           SET details = COALESCE(${automationRuns.details}, '{}'::jsonb)
                         || jsonb_build_object(
                              'vendorNotifiedAt',
                              COALESCE(
                                (COALESCE(${automationRuns.details}, '{}'::jsonb) ->> 'vendorNotifiedAt'),
                                ${notifiedAtIso}::text
                              ),
                              'vendorNotificationCount', ${nextCount}::int,
                              'vendorLastNotifiedAt', ${notifiedAtIso}::text
                            )
         WHERE ${automationRuns.id} = ${row.id}
           AND COALESCE(
                 (COALESCE(${automationRuns.details}, '{}'::jsonb) ->> 'vendorNotificationCount')::int,
                 CASE
                   WHEN (COALESCE(${automationRuns.details}, '{}'::jsonb) ->> 'vendorNotifiedAt') IS NOT NULL
                     THEN 1 ELSE 0
                 END
               ) = ${nextCount - 1}
           AND (
                 ${nextCount} = 1
                 OR (
                   COALESCE(
                     (COALESCE(${automationRuns.details}, '{}'::jsonb) ->> 'vendorLastNotifiedAt'),
                     (COALESCE(${automationRuns.details}, '{}'::jsonb) ->> 'vendorNotifiedAt')
                   ) IS NOT NULL
                   AND EXTRACT(EPOCH FROM (NOW() - COALESCE(
                         (COALESCE(${automationRuns.details}, '{}'::jsonb) ->> 'vendorLastNotifiedAt'),
                         (COALESCE(${automationRuns.details}, '{}'::jsonb) ->> 'vendorNotifiedAt')
                       )::timestamptz)) >= ${reminderGapSeconds}
                 )
               )
         RETURNING id
      `);
      const rowsArr = Array.isArray(claimRows)
        ? claimRows
        : (claimRows as { rows?: unknown[] }).rows ?? [];
      claimed = rowsArr.length > 0;
    } catch (err) {
      logger.warn(TAG, "kunne ikke claime vendor-varsel", {
        orderId, error: err instanceof Error ? err.message : String(err),
      });
    }

    if (claimed) {
      // Vi eier sende-retten. Speil i lokal kopi.
      details.vendorNotifiedAt = details.vendorNotifiedAt ?? notifiedAtIso;
      details.vendorNotificationCount = nextCount;
      details.vendorLastNotifiedAt = notifiedAtIso;
      const outcome = await notifyVendorOfBlockedOrder({
        vendorId: details.vendorId,
        orderId,
        tenantId,
        code: details.code,
        pendingSinceMs,
        isReminder,
        notificationNumber: nextCount,
      });
      if (outcome.sent) {
        notified = true;
        logger.info(TAG, isReminder ? "vendor reminder notified" : "vendor notified", {
          orderId, vendorId: details.vendorId,
          notificationNumber: nextCount,
          pendingMinutes: Math.round(pendingSinceMs / 60_000),
        });
      } else {
        // Lagre feilårsaken på raden, men behold claim-en så vi
        // ikke prøver igjen og spammer vendor ved transiente feil.
        try {
          await db.execute(sql`
            UPDATE ${automationRuns}
               SET details = COALESCE(${automationRuns.details}, '{}'::jsonb)
                             || jsonb_build_object('vendorNotifyError', ${outcome.reason ?? "ukjent feil"}::text)
             WHERE ${automationRuns.id} = ${row.id}
          `);
        } catch { /* best-effort */ }
        logger.warn(TAG, isReminder ? "vendor-påminnelse kunne ikke sendes" : "vendor-varsel kunne ikke sendes", {
          orderId, vendorId: details.vendorId, reason: outcome.reason,
          notificationNumber: nextCount,
        });
      }
    }
  }

  try {
    const created = await createFulfillmentOrdersForOrder({ tenantId, orderId });
    await db.update(automationRuns).set({
      status: "completed",
      finishedAt: new Date(),
      errorMessage: null,
      details: {
        ...details,
        attempts,
        lastAttemptAt: new Date().toISOString(),
        fulfillmentOrdersCreated: created.length,
      } as Record<string, unknown>,
    }).where(eq(automationRuns.id, row.id));
    logger.info(TAG, "deferred split completed", { orderId, attempts, created: created.length });
    return { outcome: "completed", notified };
  } catch (err) {
    const isDeferrable = err instanceof FulfillmentDeferrableError;
    const message = err instanceof Error ? err.message : String(err);
    if (isDeferrable && attempts < MAX_ATTEMPTS) {
      await db.update(automationRuns).set({
        status: "pending",
        errorMessage: message,
        details: {
          ...details,
          code: (err as any).code,
          vendorId: (err as any).vendorId,
          attempts,
          lastAttemptAt: new Date().toISOString(),
        } as Record<string, unknown>,
      }).where(eq(automationRuns.id, row.id));
      return { outcome: "deferred", notified };
    }
    await db.update(automationRuns).set({
      status: "failed",
      finishedAt: new Date(),
      errorMessage: message,
      details: {
        ...details,
        attempts,
        lastAttemptAt: new Date().toISOString(),
        fatal: !isDeferrable,
        exhausted: isDeferrable && attempts >= MAX_ATTEMPTS,
      } as Record<string, unknown>,
    }).where(eq(automationRuns.id, row.id));
    logger.error(TAG, "deferred split gave up", { orderId, attempts, fatal: !isDeferrable, error: message });
    return { outcome: "failed", notified };
  }
}

// Task #2997 — Drift-eksponert "Prøv på nytt"-handler. Brukes av
// admin-UI for én utvalgt rad. Vi nullstiller attempts-telleren slik
// at en operatør som har reaktivert en vendor får full MAX_ATTEMPTS-
// retry-budsjett før raden eventuelt markeres failed igjen.
// `vendorNotifiedAt` / `vendorNotificationCount` bevares — har vendoren
// først blitt varslet skal vi ikke sende på nytt bare fordi drift trykket
// knappen. Returnerer null hvis raden ikke finnes / ikke er av riktig kind.
export async function retryFulfillmentSplitRow(rowId: string): Promise<{
  outcome: RowOutcome;
  errorMessage: string | null;
} | null> {
  const [existing] = await db.select({
    id: automationRuns.id,
    kind: automationRuns.kind,
    referenceId: automationRuns.referenceId,
    details: automationRuns.details,
    startedAt: automationRuns.startedAt,
  }).from(automationRuns).where(eq(automationRuns.id, rowId)).limit(1);
  if (!existing || existing.kind !== RUN_KIND) return null;

  const resetDetails: IntentDetails = {
    ...((existing.details ?? {}) as IntentDetails),
    attempts: 0,
    lastAttemptAt: null,
  };
  // Nullstill tellere før vi prøver — så er state konsistent uansett
  // utfall (selv om processSingleRow kaster en uventet feil).
  await db.update(automationRuns).set({
    status: "pending",
    errorMessage: null,
    finishedAt: null,
    details: resetDetails as Record<string, unknown>,
  }).where(eq(automationRuns.id, rowId));

  const { outcome } = await processSingleRow(
    {
      id: existing.id,
      referenceId: existing.referenceId,
      details: resetDetails,
      startedAt: existing.startedAt,
    },
    { now: new Date(), skipVendorNotify: true },
  );
  const [after] = await db.select({ errorMessage: automationRuns.errorMessage })
    .from(automationRuns).where(eq(automationRuns.id, rowId)).limit(1);
  return { outcome, errorMessage: after?.errorMessage ?? null };
}

// Task #3002 — Bulk "Markér håndtert". Setter raden til 'completed'
// uten å trigge fulfillment. Brukes når drift har løst saken utenfor
// systemet (manuell ordre, vendor-bytte, refusjon) og bare vil få raden
// ut av køen. Vi merker `details.manualOverride=true` så scheduler-
// tikken aldri rører den igjen (tikken plukker uansett bare pending),
// og slik at audit kan skille manuelle complete-rader fra retry-
// completed. `errorMessage` nullstilles og `finishedAt` settes.
// Returnerer null hvis raden ikke finnes eller ikke er av riktig kind.
export async function markFulfillmentSplitManuallyHandled(
  rowId: string,
  actorId: string | null,
): Promise<{ id: string; status: string } | null> {
  const [existing] = await db.select({
    id: automationRuns.id,
    kind: automationRuns.kind,
    details: automationRuns.details,
  }).from(automationRuns).where(eq(automationRuns.id, rowId)).limit(1);
  if (!existing || existing.kind !== RUN_KIND) return null;

  const prev = (existing.details ?? {}) as IntentDetails & Record<string, unknown>;
  const next: Record<string, unknown> = {
    ...prev,
    manualOverride: true,
    manualOverrideAt: new Date().toISOString(),
    manualOverrideBy: actorId ?? "admin",
  };
  await db.update(automationRuns).set({
    status: "completed",
    errorMessage: null,
    finishedAt: new Date(),
    details: next,
  }).where(eq(automationRuns.id, rowId));
  logger.info(TAG, "manually marked handled", { rowId, actorId });
  return { id: rowId, status: "completed" };
}

export async function processFulfillmentSplitRetry(now: Date = new Date()): Promise<{
  picked: number;
  completed: number;
  deferred: number;
  failed: number;
  notified: number;
}> {
  let picked = 0;
  let completed = 0;
  let deferred = 0;
  let failed = 0;
  let notified = 0;

  let pending: Array<{ id: string; referenceId: string; details: unknown; frontId: string | null; startedAt: Date | null }>;
  try {
    pending = await db.select({
      id: automationRuns.id,
      referenceId: automationRuns.referenceId,
      details: automationRuns.details,
      frontId: automationRuns.frontId,
      startedAt: automationRuns.startedAt,
    }).from(automationRuns)
      .where(and(
        eq(automationRuns.kind, RUN_KIND),
        eq(automationRuns.status, "pending"),
      ))
      .orderBy(asc(automationRuns.startedAt))
      .limit(BATCH_SIZE);
  } catch (err) {
    // Tabellen / kolonnen kan mangle i en helt fersk DB før db:push har
    // kjørt. Hopp stille — neste tick prøver igjen.
    logger.warn(TAG, "lookup feilet, hopper over tick", { error: String(err) });
    return { picked, completed, deferred, failed, notified };
  }

  if (pending.length === 0) return { picked, completed, deferred, failed, notified };
  picked = pending.length;

  for (const row of pending) {
    const result = await processSingleRow(row, { now });
    if (result.notified) notified++;
    if (result.outcome === "completed") completed++;
    else if (result.outcome === "deferred") deferred++;
    else failed++;
  }

  if (picked > 0) {
    logger.info(TAG, `tick complete picked=${picked} completed=${completed} deferred=${deferred} failed=${failed} notified=${notified}`);
  }
  return { picked, completed, deferred, failed, notified };
}

// Suppress unused import warning for `sql`/`orders` if future-uses fall away.
void sql;
void orders;
