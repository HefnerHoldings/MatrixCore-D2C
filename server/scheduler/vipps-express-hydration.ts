// Task #2968 (T-C) — Vipps express-hydration jobb.
//
// Tidligere ble Vipps userInfo-oppslaget + ordre-oppdateringen kjørt
// inline i `onPaymentCaptured`-grenen av webhook-handleren. Det førte
// til to problemer:
//   1. Hvis Vipps userInfo-API-et var nede eller tregt, henger
//      webhook-tråden i sekunder/minutter mens vi venter, og Vipps
//      retry-er etter timeout — dobbel kjøring som potensielt kunne ha
//      blitt fanget av delsteg-idempotensen, men også uønsket trafikk.
//   2. Hvis hydraten kastet midt-veis (f.eks. e-post-send-feil) ble
//      capture-flyten kortsluttet og resten av webhook-logikken
//      (lager-decrement, tracking, paymentEventBus) hoppet over.
//
// Denne jobben kjøres fra scheduler/runQuickTasks og plukker opp
// ordre som webhook-handleren har markert som "trenger hydration".
// Idempotens-merket ligger på `orders.metadata.vippsExpressHydration`:
//
//   { state: "pending", reference: "vipps-ref", queuedAt: "ISO" }     ← webhook enqueuer
//   { state: "completed", reference: "...", completedAt: "ISO" }      ← jobb satte ferdig
//   { state: "failed", reference: "...", attempts: N, lastError: "" } ← max attempts nådd
//
// Audit-spor i `automation_runs` (kind=`vipps_express_hydration`,
// reference_id=orderId) per kjøring — `referenceId` peker på ordren,
// `status` følger run-tilstanden, `details.attempt`/`details.error`
// gir feilhistorikk uten å støye opp i `orders.metadata`.

import { db } from "../db";
import { eq, and, sql } from "drizzle-orm";
import { orders } from "@shared/schema/orders";
import { automationRuns } from "@shared/schema/admin-modules";
import { logger } from "../logger";

const TAG = "VippsExpressHydration";
const RUN_KIND = "vipps_express_hydration";
const MAX_ATTEMPTS = 5;
const MAX_BATCH = 25;

interface HydrationMarker {
  state: "pending" | "completed" | "failed";
  reference: string;
  frontId: string | null;
  attempts?: number;
  queuedAt?: string;
  completedAt?: string;
  lastError?: string;
}

/**
 * Kalles fra Vipps capture-webhook. Markerer ordren som "trenger
 * hydration" — selve hydringen kjøres av `processVippsExpressHydration`
 * neste quick-tick. Idempotent: gjentatte kall overskriver markøren
 * bare hvis state ikke allerede er `completed`.
 */
export async function enqueueVippsExpressHydration(args: {
  orderId: string;
  reference: string;
  frontId: string | null;
}): Promise<void> {
  const [order] = await db.select({
    id: orders.id, metadata: orders.metadata,
  }).from(orders).where(eq(orders.id, args.orderId)).limit(1);
  if (!order) return;

  const meta = (order.metadata ?? {}) as Record<string, unknown>;
  const existing = meta.vippsExpressHydration as HydrationMarker | undefined;
  if (existing?.state === "completed") {
    return;
  }

  const marker: HydrationMarker = {
    state: "pending",
    reference: args.reference,
    frontId: args.frontId,
    attempts: existing?.attempts ?? 0,
    queuedAt: new Date().toISOString(),
  };

  await db.update(orders).set({
    metadata: { ...meta, vippsExpressHydration: marker },
  }).where(eq(orders.id, args.orderId));

  logger.info(TAG, `enqueued hydration for ${args.orderId}`, { reference: args.reference });
}

/**
 * Quick-tick: plukk opp inntil `MAX_BATCH` ordre med state=`pending`
 * og kjør hydraten. Backoff er implisitt via at vi kjører maks én
 * gang per quick-tick (~5 min) og oppdaterer `attempts`.
 */
export async function processVippsExpressHydration(options?: {
  // Test-injeksjon (Task #2977): la testen overstyre hydraten slik at
  // vi kan asserte markør-state-machinen uten å hit-e ekte Vipps userInfo,
  // Resend eller Twilio. I prod kalles `processVippsExpressHydration()`
  // uten argumenter og bruker den ekte hydratoren.
  hydrator?: (orderId: string, reference: string, frontId: string | null) => Promise<void>;
}): Promise<{
  picked: number; completed: number; failed: number;
}> {
  const hydrator = options?.hydrator ?? hydrateExpressOrderFromVippsUserInfo;
  // Plukker fra `orders.metadata->'vippsExpressHydration'->>'state' = 'pending'`.
  // GIN-indeks på `orders.metadata` finnes allerede (multi-tenant base);
  // jsonb-uttrykket gjør planneren glad uansett.
  const rows = await db.execute<{ id: string; metadata: Record<string, unknown> }>(sql`
    SELECT id, metadata FROM orders
    WHERE metadata->'vippsExpressHydration'->>'state' = 'pending'
    ORDER BY (metadata->'vippsExpressHydration'->>'queuedAt') ASC
    LIMIT ${MAX_BATCH}
  `);
  const batch = rows.rows as Array<{ id: string; metadata: Record<string, unknown> }>;
  if (batch.length === 0) return { picked: 0, completed: 0, failed: 0 };

  let completed = 0;
  let failed = 0;
  for (const row of batch) {
    const marker = (row.metadata?.vippsExpressHydration as HydrationMarker | undefined);
    if (!marker || marker.state !== "pending") continue;
    const attempt = (marker.attempts ?? 0) + 1;

    const [run] = await db.insert(automationRuns).values({
      kind: RUN_KIND,
      referenceId: row.id,
      frontId: marker.frontId ?? null,
      status: "running",
      details: { attempt, reference: marker.reference },
    }).returning();

    try {
      await hydrator(row.id, marker.reference, marker.frontId);
      // Suksess: oppdater markøren til completed og lukk audit-run.
      const fresh = await db.select({ metadata: orders.metadata })
        .from(orders).where(eq(orders.id, row.id)).limit(1);
      const meta = (fresh[0]?.metadata ?? {}) as Record<string, unknown>;
      const next: HydrationMarker = {
        state: "completed",
        reference: marker.reference,
        frontId: marker.frontId,
        attempts: attempt,
        completedAt: new Date().toISOString(),
      };
      await db.update(orders).set({
        metadata: { ...meta, vippsExpressHydration: next },
      }).where(eq(orders.id, row.id));
      await db.update(automationRuns).set({
        status: "completed",
        finishedAt: new Date(),
        details: { attempt, reference: marker.reference },
      }).where(eq(automationRuns.id, run.id));
      completed++;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const isTerminal = attempt >= MAX_ATTEMPTS;
      const next: HydrationMarker = {
        state: isTerminal ? "failed" : "pending",
        reference: marker.reference,
        frontId: marker.frontId,
        attempts: attempt,
        lastError: errMsg,
        queuedAt: marker.queuedAt,
      };
      // Re-les metadata for å unngå å overskrive konkurrent oppdatering
      // (annen tab/admin redigert ordren mens vi kjørte).
      const fresh = await db.select({ metadata: orders.metadata })
        .from(orders).where(eq(orders.id, row.id)).limit(1);
      const meta = (fresh[0]?.metadata ?? {}) as Record<string, unknown>;
      await db.update(orders).set({
        metadata: { ...meta, vippsExpressHydration: next },
      }).where(eq(orders.id, row.id));
      await db.update(automationRuns).set({
        status: isTerminal ? "failed" : "running",
        finishedAt: isTerminal ? new Date() : null,
        errorMessage: errMsg,
        details: { attempt, reference: marker.reference, error: errMsg },
      }).where(eq(automationRuns.id, run.id));
      logger.warn(TAG, `hydration attempt ${attempt} feilet for ${row.id}`, {
        error: errMsg, terminal: isTerminal,
      });
      if (isTerminal) failed++;
    }
  }
  return { picked: batch.length, completed, failed };
}

/**
 * Hentet ut av `vipps-webhook-handler.ts` (tidligere
 * `hydrateExpressOrderFromVippsUserInfo`). Selve logikken er uendret —
 * vi flytter den bare ut av webhook-stien så Vipps userInfo-API-et
 * ikke holder webhook-svaret oppe.
 */
async function hydrateExpressOrderFromVippsUserInfo(
  orderId: string,
  reference: string,
  frontId: string | null,
): Promise<void> {
  const { resolveProvider } = await import("../services/payments/registry");
  const { VippsAdapter } = await import("../services/payments/vipps-adapter");
  const { getVippsProviderOverride } = await import("../services/payments/vipps-provider-override");
  const provider = await resolveProvider(frontId, getVippsProviderOverride("vipps"));
  if (!(provider instanceof VippsAdapter)) {
    logger.warn(TAG, `express hydrate: resolved provider er ikke VippsAdapter`, { orderId, frontId });
    return;
  }
  const sub = await provider.getEpaymentProfileSub(reference);
  if (!sub) {
    logger.warn(TAG, `express hydrate: Vipps returnerte ingen profile.sub`, { orderId, reference });
    return;
  }
  const userInfo = await provider.getUserInfo(sub);
  if (!userInfo) {
    logger.warn(TAG, `express hydrate: Vipps userInfo tom`, { orderId, sub });
    return;
  }

  const givenName = (userInfo.given_name ?? "").trim();
  const familyName = (userInfo.family_name ?? "").trim();
  const fullName = (userInfo.name ?? "").trim();
  const splitName = !givenName && fullName ? fullName.split(/\s+/) : [];
  const firstName = givenName || splitName[0] || "";
  const lastName = familyName || (splitName.length > 1 ? splitName.slice(1).join(" ") : "");
  const email = (userInfo.email ?? "").trim().toLowerCase();
  const phone = normalizeVippsPhone(userInfo.phone_number);
  const addr = userInfo.address ?? userInfo.other_addresses?.[0] ?? null;
  const street = (addr?.street_address ?? "").trim();
  const zip = (addr?.postal_code ?? "").trim();
  const city = (addr?.region ?? "").trim();

  const updateValues: Record<string, unknown> = {};
  if (firstName) updateValues.firstName = firstName;
  if (lastName) updateValues.lastName = lastName;
  if (email) updateValues.email = email;
  if (phone) updateValues.phone = phone;
  if (street) updateValues.address = street;
  if (zip) updateValues.zipCode = zip;
  if (city) updateValues.city = city;
  updateValues.status = sql`CASE WHEN ${orders.status} = 'pending_express' THEN 'pending' ELSE ${orders.status} END`;

  await db.update(orders).set(updateValues).where(eq(orders.id, orderId));
  logger.info(TAG, `express hydrate OK`, {
    orderId, hasEmail: Boolean(email), hasPhone: Boolean(phone), hasAddress: Boolean(street),
  });

  if (email || phone) {
    try {
      const [orderRow] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (orderRow) {
        const orderNumber = orderRow.wooOrderId ? `RT-${orderRow.wooOrderId}` : `RT-${orderRow.id.slice(0, 8)}`;
        const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
        const minSideUrl = orderRow.phone
          ? `${baseUrl}/min-side?phone=${encodeURIComponent(orderRow.phone)}`
          : `${baseUrl}/min-side`;
        if (orderRow.email && orderRow.email !== "express-pending@matrixcore.no") {
          const { sendOrderConfirmationEmail } = await import("../email");
          await sendOrderConfirmationEmail({
            customerEmail: orderRow.email,
            firstName: orderRow.firstName,
            orderNumber,
            productName: "Royal Tan",
            productDescription: "Express-kjøp",
            productPrice: orderRow.orderValue ?? 0,
            shippingPrice: 0,
            totalPrice: orderRow.orderValue ?? 0,
            customerPhone: orderRow.phone,
            displayCurrency: orderRow.displayCurrency,
            displayLocale: orderRow.displayLocale,
            frontId: orderRow.frontId ?? null,
          }).catch((err) => {
            logger.error(TAG, `express bekreftelses-e-post feilet`, { orderId, error: String(err) });
          });
        }
        if (orderRow.phone && !orderRow.phone.startsWith("+47-EXPRESS-")) {
          const { sendOrderConfirmationSMS } = await import("../sms");
          await sendOrderConfirmationSMS(orderRow.phone, orderRow.firstName, orderNumber, minSideUrl).catch((err) => {
            logger.error(TAG, `express bekreftelses-SMS feilet`, { orderId, error: String(err) });
          });
        }
      }
    } catch (err: unknown) {
      logger.error(TAG, `express bekreftelse-bygging feilet`, { orderId, error: String(err) });
    }
  }
}

function normalizeVippsPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("47") && digits.length === 10) return `+${digits}`;
  if (digits.length === 8) return `+47${digits}`;
  return digits.startsWith("47") ? `+${digits}` : `+${digits}`;
}
