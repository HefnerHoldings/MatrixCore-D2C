import { and, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
  customers,
  orders,
  orderItems,
  products,
  reorderInvitations,
  replenishmentPredictions,
  type ReplenishmentPrediction,
} from "@shared/schema";
import { getStorefrontProductBySlug } from "../storage/storefront";
import { logger } from "../logger";
import {
  detectProactivePatterns,
  type OrderRow,
  type PatternCandidate,
} from "./reorder-pattern-detector";
import { signPrefillToken, verifyPrefillToken } from "./replenishment-token";

const TAG = "ReplenishmentService";

const DAY_MS = 24 * 60 * 60 * 1000;
export const PREDICTION_TTL_DAYS = 14;
export const PREDICTION_COOLDOWN_DAYS = 14;
export const RECENT_ORDER_GUARD_DAYS = 7;
export const REORDER_INVITATION_GUARD_DAYS = 14;
export const DEFAULT_MIN_DAYS_AHEAD = 5;
export const DEFAULT_MAX_DAYS_AHEAD = 10;

// =====================================================================
// 1) Scheduler-jobb
// =====================================================================

export interface GeneratePredictionsResult {
  scanned: number;
  candidates: number;
  created: number;
  notified: number;
  throttled: number;
  failed: number;
}

export interface SendNotificationArgs {
  prediction: ReplenishmentPrediction;
  rawToken: string;
  prefillUrl: string;
}

export interface GeneratePredictionsDeps {
  /** Tidspunktet vi måler fra (default: now). */
  now?: Date;
  /** Overstyr DB-uthenting (testbarhet). */
  loadOrders?: () => Promise<Array<OrderRow & { frontId: string | null }>>;
  /**
   * Returner false for å hoppe over en kandidat (f.eks. fordi fronten
   * ikke har skrudd på `replenishment_prediction`-featuren). Default
   * tillater alle.
   */
  isFrontEnabled?: (frontId: string | null) => Promise<boolean>;
  /** Send e-post + SMS. Default: dispatcher-implementasjonen. */
  sendNotification?: (args: SendNotificationArgs) => Promise<{ channels: string[] }>;
  /** Min/max dager før tomt for å regnes som proaktiv. */
  minDaysAhead?: number;
  maxDaysAhead?: number;
}

export async function generateReplenishmentPredictions(
  deps: GeneratePredictionsDeps = {},
): Promise<GeneratePredictionsResult> {
  const now = deps.now ?? new Date();
  const result: GeneratePredictionsResult = {
    scanned: 0,
    candidates: 0,
    created: 0,
    notified: 0,
    throttled: 0,
    failed: 0,
  };

  let orderRows: Array<OrderRow & { frontId: string | null }>;
  try {
    if (deps.loadOrders) {
      orderRows = await deps.loadOrders();
    } else {
      const since = new Date(now.getTime() - 365 * DAY_MS);
      const rows = await db
        .select({
          customerId: orders.customerId,
          productId: orderItems.productId,
          createdAt: orders.createdAt,
          frontId: orders.frontId,
        })
        .from(orders)
        .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
        .where(
          and(
            gte(orders.createdAt, since),
            sql`${orders.customerId} IS NOT NULL`,
            sql`${orderItems.productId} IS NOT NULL`,
            sql`${orders.status} NOT IN ('cancelled', 'failed', 'refunded', 'pending')`,
          ),
        );
      orderRows = rows
        .filter((r): r is { customerId: string; productId: string; createdAt: Date; frontId: string | null } =>
          !!r.customerId && !!r.productId && !!r.createdAt,
        )
        .map((r) => ({
          customerId: r.customerId,
          productId: r.productId,
          createdAt: r.createdAt,
          frontId: r.frontId ?? null,
        }));
    }
  } catch (err) {
    logger.error(TAG, "Klarte ikke laste ordre-historikk", { error: String(err) });
    return result;
  }

  result.scanned = orderRows.length;

  const candidates = detectProactivePatterns(orderRows, {
    now,
    minDaysAhead: deps.minDaysAhead ?? DEFAULT_MIN_DAYS_AHEAD,
    maxDaysAhead: deps.maxDaysAhead ?? DEFAULT_MAX_DAYS_AHEAD,
  });
  result.candidates = candidates.length;

  // Bygg en (customerId, productId) → frontId-lookup fra ordre-rader så
  // vi kan stamp prediksjonene med riktig front for admin-isolasjon.
  const frontByPair = new Map<string, string | null>();
  for (const row of orderRows) {
    const key = `${row.customerId}::${row.productId}`;
    if (!frontByPair.has(key) || (row.frontId && !frontByPair.get(key))) {
      frontByPair.set(key, row.frontId ?? null);
    }
  }

  for (const candidate of candidates) {
    try {
      const frontId = frontByPair.get(`${candidate.customerId}::${candidate.productId}`) ?? null;

      if (deps.isFrontEnabled) {
        const enabled = await deps.isFrontEnabled(frontId);
        if (!enabled) {
          result.throttled++;
          continue;
        }
      }

      const created = await createPredictionForCandidate(candidate, frontId, now);
      if (!created) {
        result.throttled++;
        continue;
      }
      result.created++;

      const rawToken = signPrefillToken(created.id);
      const prefillUrl = buildPrefillUrl(rawToken);
      const sender = deps.sendNotification ?? defaultSendPredictionNotification;
      try {
        const sent = await sender({ prediction: created, rawToken, prefillUrl });
        if (sent.channels.length === 0) {
          // Ingen kanal lyktes — la raden bli liggende som `pending` så
          // den kan retrye på neste scheduler-tikk. Vi setter IKKE
          // notifiedAt/status='sent', og admin-historikken viser ikke
          // en falsk "varslet"-melding.
          logger.warn(TAG, "Ingen varselkanaler lyktes — prediksjonen forblir pending", {
            predictionId: created.id,
          });
          result.failed++;
        } else {
          await markPredictionNotified(created.id, sent.channels, now);
          result.notified++;
        }
      } catch (err) {
        logger.warn(TAG, "Varselutsending feilet — prediksjonen forblir pending", {
          error: String(err),
          predictionId: created.id,
        });
        result.failed++;
      }
    } catch (err) {
      result.failed++;
      logger.warn(TAG, "Kandidat-prosessering feilet", { error: String(err) });
    }
  }

  if (result.created > 0 || result.throttled > 0) {
    logger.info(
      TAG,
      `generateReplenishmentPredictions: ${result.scanned} ordre, ${result.candidates} kandidater, ${result.created} opprettet, ${result.notified} varslet, ${result.throttled} throttlet${result.failed ? `, ${result.failed} feilet` : ""}`,
    );
  }
  return result;
}

/**
 * Opprett en prediksjon hvis throttling tillater det. Returnerer null
 * når noen av guard-en treffer.
 */
export async function createPredictionForCandidate(
  candidate: PatternCandidate,
  frontId: string | null,
  now: Date = new Date(),
): Promise<ReplenishmentPrediction | null> {
  // Guard 1 — eksisterende prediksjon innen cooldown.
  const cooldownSince = new Date(now.getTime() - PREDICTION_COOLDOWN_DAYS * DAY_MS);
  const [recentPrediction] = await db
    .select({ id: replenishmentPredictions.id })
    .from(replenishmentPredictions)
    .where(
      and(
        eq(replenishmentPredictions.customerId, candidate.customerId),
        eq(replenishmentPredictions.productId, candidate.productId),
        gte(replenishmentPredictions.createdAt, cooldownSince),
      ),
    )
    .limit(1);
  if (recentPrediction) return null;

  // Guard 2 — eksisterende reorder_invitations i guard-vindu.
  const reorderSince = new Date(now.getTime() - REORDER_INVITATION_GUARD_DAYS * DAY_MS);
  const [recentInvite] = await db
    .select({ id: reorderInvitations.id })
    .from(reorderInvitations)
    .where(
      and(
        eq(reorderInvitations.customerId, candidate.customerId),
        eq(reorderInvitations.productId, candidate.productId),
        gte(reorderInvitations.createdAt, reorderSince),
      ),
    )
    .limit(1);
  if (recentInvite) return null;

  // Guard 3 — kunden har bestilt produktet siste 7 dager.
  const recentOrderSince = new Date(now.getTime() - RECENT_ORDER_GUARD_DAYS * DAY_MS);
  const [recentOrder] = await db
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(
      and(
        eq(orders.customerId, candidate.customerId),
        eq(orderItems.productId, candidate.productId),
        gte(orders.createdAt, recentOrderSince),
      ),
    )
    .limit(1);
  if (recentOrder) return null;

  // Last unit price (hvis tilgjengelig).
  const [lastLine] = await db
    .select({ unitPrice: orderItems.unitPrice, quantity: orderItems.quantity })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(
      and(
        eq(orders.customerId, candidate.customerId),
        eq(orderItems.productId, candidate.productId),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);

  const expiresAt = new Date(now.getTime() + PREDICTION_TTL_DAYS * DAY_MS);
  const [inserted] = await db
    .insert(replenishmentPredictions)
    .values({
      frontId,
      customerId: candidate.customerId,
      productId: candidate.productId,
      intervalDays: candidate.intervalDays,
      lastOrderAt: candidate.lastOrderAt,
      predictedRunoutAt: candidate.predictedRunoutAt,
      expectedQuantity: Math.max(1, lastLine?.quantity ?? 1),
      lastUnitPriceMinor: lastLine?.unitPrice ?? null,
      status: "pending",
      notifiedChannels: [],
      expiresAt,
    })
    .returning();
  return inserted;
}

async function markPredictionNotified(
  id: string,
  channels: string[],
  now: Date,
): Promise<void> {
  await db
    .update(replenishmentPredictions)
    .set({
      status: "sent",
      notifiedChannels: channels,
      notifiedAt: now,
      updatedAt: now,
    })
    .where(eq(replenishmentPredictions.id, id));
}

function buildPrefillUrl(rawToken: string): string {
  const baseUrl = process.env.PUBLIC_STOREFRONT_URL ?? "https://betakaroten.plus";
  return `${baseUrl}/forhandsfyll/${rawToken}`;
}

async function defaultSendPredictionNotification(
  args: SendNotificationArgs,
): Promise<{ channels: string[] }> {
  const channels: string[] = [];
  const { prediction, prefillUrl } = args;

  // Hent produktet + kunde-navn for malen.
  const [product] = await db
    .select({ name: products.name, slug: products.slug })
    .from(products)
    .where(eq(products.id, prediction.productId))
    .limit(1);
  const [customer] = await db
    .select({ phone: customers.phone, firstName: customers.firstName })
    .from(customers)
    .where(eq(customers.id, prediction.customerId))
    .limit(1);

  const variables: Record<string, string> = {
    prefillUrl,
    productName: product?.name ?? "produktet ditt",
    daysUntilRunout: String(
      Math.max(0, Math.round((prediction.predictedRunoutAt.getTime() - Date.now()) / DAY_MS)),
    ),
    firstName: customer?.firstName ?? "",
  };

  // E-post — primær. Vi pusher kanalen kun hvis dispatcheren faktisk
  // sendte (eller markerte som duplikat); status="skipped"/"failed"
  // skal IKKE fremstå som varslet i admin-historikken.
  try {
    const { sendCustomerEmail } = await import("./email/dispatcher");
    const result = await sendCustomerEmail({
      kind: "replenishment_prediction",
      customerId: prediction.customerId,
      variables,
    });
    if (result.status === "sent") {
      channels.push("email");
    } else {
      logger.warn(TAG, "E-post hoppet over av dispatcher", {
        status: result.status,
        reason: result.reason ?? null,
        customerId: prediction.customerId,
      });
    }
  } catch (err) {
    logger.warn(TAG, "E-post-utsending feilet", { error: String(err) });
  }

  // SMS — sekundær, krever marketing-consent.
  try {
    if (!customer?.phone) return { channels };
    const { consentLog } = await import("@shared/schema");
    const [latestConsent] = await db
      .select({ purposes: consentLog.purposes })
      .from(consentLog)
      .where(and(eq(consentLog.customerId, prediction.customerId), eq(consentLog.isCurrent, true)))
      .limit(1);
    const purposes = (latestConsent?.purposes as Record<string, boolean> | null) ?? {};
    if (purposes.marketing !== true) {
      logger.info(TAG, "SMS hoppet over — mangler marketing-consent", {
        customerId: prediction.customerId,
      });
      return { channels };
    }
    const body =
      `Hei${customer.firstName ? ` ${customer.firstName}` : ""}! ` +
      `Du går snart tom for ${variables.productName}. ` +
      `Klikk for å fylle handlekurven: ${prefillUrl}`;
    const { sendDirectSms } = await import("./sms/dispatcher");
    const smsResult = await sendDirectSms({ to: customer.phone, body, kind: "replenishment_prediction" });
    if (smsResult.status === "sent") {
      channels.push("sms");
    } else {
      logger.warn(TAG, "SMS hoppet over av dispatcher", {
        status: smsResult.status,
        reason: smsResult.reason ?? null,
        customerId: prediction.customerId,
      });
    }
  } catch (err) {
    logger.warn(TAG, "SMS-utsending feilet", { error: String(err) });
  }

  return { channels };
}

// =====================================================================
// 2) Storefront prefill — lookup + mark used
// =====================================================================

export type PrefillErrorCode =
  | "invalid_token"
  | "not_found"
  | "expired"
  | "already_used"
  | "skipped"
  | "product_missing";

export interface PrefillPayload {
  predictionId: string;
  product: {
    id: string;
    slug: string;
    name: string;
    priceMinor: number;
    currency: string;
    imageUrl: string | null;
  };
  quantity: number;
  predictedRunoutAt: string;
  expiresAt: string;
}

export async function lookupPrefill(
  token: string,
  now: Date = new Date(),
): Promise<{ ok: true; data: PrefillPayload } | { ok: false; error: PrefillErrorCode }> {
  const verified = verifyPrefillToken(token);
  if (!verified) return { ok: false, error: "invalid_token" };

  const [row] = await db
    .select()
    .from(replenishmentPredictions)
    .where(eq(replenishmentPredictions.id, verified.predictionId))
    .limit(1);
  if (!row) return { ok: false, error: "not_found" };
  if (row.status === "skipped") return { ok: false, error: "skipped" };
  if (row.usedAt) return { ok: false, error: "already_used" };
  if (row.expiresAt.getTime() < now.getTime()) return { ok: false, error: "expired" };

  const [product] = await db
    .select()
    .from(products)
    .where(eq(products.id, row.productId))
    .limit(1);
  if (!product) return { ok: false, error: "product_missing" };

  // Hent autoritativ pris fra katalogen (productInventory →
  // productEconomics-fallback). Vi stoler IKKE på den hurtigbufrede
  // `lastUnitPriceMinor`-en — kunden skal alltid betale gjeldende
  // butikkpris, ikke det de betalte forrige gang. Hvis ingen gyldig
  // pris finnes, avslår vi prefill-en helt.
  const live = await getStorefrontProductBySlug(product.slug);
  if (!live || live.priceMinor <= 0) return { ok: false, error: "product_missing" };

  return {
    ok: true,
    data: {
      predictionId: row.id,
      product: {
        id: live.id,
        slug: live.slug,
        name: live.name,
        priceMinor: live.priceMinor,
        currency: "NOK",
        imageUrl: null,
      },
      quantity: row.expectedQuantity,
      predictedRunoutAt: row.predictedRunoutAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    },
  };
}

/**
 * Atomisk consume + payload — primær flyt for storefrontet.
 *
 * Gjør én `UPDATE … WHERE used_at IS NULL RETURNING …`-spørring slik at
 * to samtidige klikk kun får én "vinner". Vinneren får payload-en og
 * status settes til `used`; tape­ren får `already_used`. Vi bruker
 * autoritativ pris fra katalogen (samme som `lookupPrefill`) — aldri
 * den lagrede `lastUnitPriceMinor`.
 */
export async function consumePrefill(
  token: string,
  now: Date = new Date(),
): Promise<{ ok: true; data: PrefillPayload } | { ok: false; error: PrefillErrorCode }> {
  const verified = verifyPrefillToken(token);
  if (!verified) return { ok: false, error: "invalid_token" };

  // Pre-flight: skill mellom 404 (ukjent / skipped / utløpt) og 410
  // (allerede brukt) før vi gjør den atomiske consume-en.
  const [existing] = await db
    .select()
    .from(replenishmentPredictions)
    .where(eq(replenishmentPredictions.id, verified.predictionId))
    .limit(1);
  if (!existing) return { ok: false, error: "not_found" };
  if (existing.status === "skipped") return { ok: false, error: "skipped" };
  if (existing.usedAt) return { ok: false, error: "already_used" };
  if (existing.expiresAt.getTime() < now.getTime()) return { ok: false, error: "expired" };

  // Atomisk consume — kun raden hvor used_at fortsatt er NULL bli oppdatert.
  const claimed = await db
    .update(replenishmentPredictions)
    .set({ usedAt: now, status: "used", updatedAt: now })
    .where(
      and(
        eq(replenishmentPredictions.id, verified.predictionId),
        isNull(replenishmentPredictions.usedAt),
      ),
    )
    .returning();
  if (claimed.length === 0) return { ok: false, error: "already_used" };
  const row = claimed[0];

  const [product] = await db
    .select({ slug: products.slug })
    .from(products)
    .where(eq(products.id, row.productId))
    .limit(1);
  if (!product) return { ok: false, error: "product_missing" };

  const live = await getStorefrontProductBySlug(product.slug);
  if (!live || live.priceMinor <= 0) return { ok: false, error: "product_missing" };

  return {
    ok: true,
    data: {
      predictionId: row.id,
      product: {
        id: live.id,
        slug: live.slug,
        name: live.name,
        priceMinor: live.priceMinor,
        currency: "NOK",
        imageUrl: null,
      },
      quantity: row.expectedQuantity,
      predictedRunoutAt: row.predictedRunoutAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    },
  };
}

/**
 * Marker prediksjonen som brukt. Atomisk: hvis usedAt allerede er satt
 * (f.eks. dobbel-klikk-race) returnerer vi `already_used` og holder
 * status uendret.
 */
export async function markPrefillUsed(
  predictionId: string,
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; error: "already_used" | "not_found" }> {
  const updated = await db
    .update(replenishmentPredictions)
    .set({ usedAt: now, status: "used", updatedAt: now })
    .where(
      and(eq(replenishmentPredictions.id, predictionId), isNull(replenishmentPredictions.usedAt)),
    )
    .returning({ id: replenishmentPredictions.id });
  if (updated.length === 0) {
    const [exists] = await db
      .select({ id: replenishmentPredictions.id })
      .from(replenishmentPredictions)
      .where(eq(replenishmentPredictions.id, predictionId))
      .limit(1);
    if (!exists) return { ok: false, error: "not_found" };
    return { ok: false, error: "already_used" };
  }
  return { ok: true };
}

// =====================================================================
// 3) Admin-helpere
// =====================================================================

export interface AdminPredictionRow {
  id: string;
  frontId: string | null;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  productId: string;
  productName: string | null;
  intervalDays: number;
  lastOrderAt: string;
  predictedRunoutAt: string;
  daysUntilRunout: number;
  expectedQuantity: number;
  lastUnitPriceMinor: number | null;
  status: string;
  notifiedChannels: string[];
  notifiedAt: string | null;
  usedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface AdminPredictionsBuckets {
  zeroToSeven: AdminPredictionRow[];
  eightToFourteen: AdminPredictionRow[];
  fifteenToThirty: AdminPredictionRow[];
  later: AdminPredictionRow[];
}

export interface ListPredictionsOptions {
  frontId?: string | null;
  statuses?: ReadonlyArray<string>;
  limit?: number;
  /** Fritekst-søk mot kunde (navn/e-post) og produktnavn. */
  search?: string;
  /** Vindu-filter målt mot predictedRunoutAt. */
  window?: "0-7" | "8-14" | "15-30" | "later" | "all";
}

export async function listPredictions(
  opts: ListPredictionsOptions = {},
  now: Date = new Date(),
): Promise<{ rows: AdminPredictionRow[]; buckets: AdminPredictionsBuckets }> {
  const conds: Array<ReturnType<typeof eq> | ReturnType<typeof and>> = [];
  if (opts.frontId !== undefined && opts.frontId !== null) {
    conds.push(eq(replenishmentPredictions.frontId, opts.frontId));
  }
  const statuses = opts.statuses ?? ["pending", "sent", "skipped", "used"];
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 1000));

  const window = opts.window ?? "all";
  if (window !== "all") {
    const startDay = window === "0-7" ? 0 : window === "8-14" ? 8 : window === "15-30" ? 15 : 31;
    const endDay = window === "0-7" ? 7 : window === "8-14" ? 14 : window === "15-30" ? 30 : null;
    const startAt = new Date(now.getTime() + startDay * DAY_MS);
    conds.push(gte(replenishmentPredictions.predictedRunoutAt, startAt));
    if (endDay !== null) {
      const endAt = new Date(now.getTime() + (endDay + 1) * DAY_MS);
      conds.push(lte(replenishmentPredictions.predictedRunoutAt, endAt));
    }
  }

  const search = opts.search?.trim();
  if (search && search.length > 0) {
    const needle = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const searchCond = or(
      ilike(customers.firstName, needle),
      ilike(customers.lastName, needle),
      ilike(customers.email, needle),
      ilike(products.name, needle),
    );
    if (searchCond) conds.push(searchCond);
  }

  const rows = await db
    .select({
      id: replenishmentPredictions.id,
      frontId: replenishmentPredictions.frontId,
      customerId: replenishmentPredictions.customerId,
      productId: replenishmentPredictions.productId,
      intervalDays: replenishmentPredictions.intervalDays,
      lastOrderAt: replenishmentPredictions.lastOrderAt,
      predictedRunoutAt: replenishmentPredictions.predictedRunoutAt,
      expectedQuantity: replenishmentPredictions.expectedQuantity,
      lastUnitPriceMinor: replenishmentPredictions.lastUnitPriceMinor,
      status: replenishmentPredictions.status,
      notifiedChannels: replenishmentPredictions.notifiedChannels,
      notifiedAt: replenishmentPredictions.notifiedAt,
      usedAt: replenishmentPredictions.usedAt,
      expiresAt: replenishmentPredictions.expiresAt,
      createdAt: replenishmentPredictions.createdAt,
      customerFirstName: customers.firstName,
      customerLastName: customers.lastName,
      customerEmail: customers.email,
      productName: products.name,
    })
    .from(replenishmentPredictions)
    .leftJoin(customers, eq(customers.id, replenishmentPredictions.customerId))
    .leftJoin(products, eq(products.id, replenishmentPredictions.productId))
    .where(
      and(
        inArray(replenishmentPredictions.status, statuses as string[]),
        ...conds,
      ),
    )
    .orderBy(replenishmentPredictions.predictedRunoutAt)
    .limit(limit);

  const out: AdminPredictionRow[] = rows.map((r) => {
    const days = Math.round((r.predictedRunoutAt.getTime() - now.getTime()) / DAY_MS);
    const fullName = [r.customerFirstName, r.customerLastName].filter(Boolean).join(" ").trim();
    return {
      id: r.id,
      frontId: r.frontId,
      customerId: r.customerId,
      customerName: fullName.length > 0 ? fullName : null,
      customerEmail: r.customerEmail,
      productId: r.productId,
      productName: r.productName,
      intervalDays: r.intervalDays,
      lastOrderAt: r.lastOrderAt.toISOString(),
      predictedRunoutAt: r.predictedRunoutAt.toISOString(),
      daysUntilRunout: days,
      expectedQuantity: r.expectedQuantity,
      lastUnitPriceMinor: r.lastUnitPriceMinor,
      status: r.status,
      notifiedChannels: r.notifiedChannels ?? [],
      notifiedAt: r.notifiedAt ? r.notifiedAt.toISOString() : null,
      usedAt: r.usedAt ? r.usedAt.toISOString() : null,
      expiresAt: r.expiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
    };
  });

  const buckets: AdminPredictionsBuckets = {
    zeroToSeven: [],
    eightToFourteen: [],
    fifteenToThirty: [],
    later: [],
  };
  for (const r of out) {
    if (r.daysUntilRunout <= 7) buckets.zeroToSeven.push(r);
    else if (r.daysUntilRunout <= 14) buckets.eightToFourteen.push(r);
    else if (r.daysUntilRunout <= 30) buckets.fifteenToThirty.push(r);
    else buckets.later.push(r);
  }
  return { rows: out, buckets };
}

export async function skipPrediction(
  id: string,
  frontId: string | null,
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; error: "not_found" | "front_mismatch" }> {
  const [row] = await db
    .select({ id: replenishmentPredictions.id, frontId: replenishmentPredictions.frontId })
    .from(replenishmentPredictions)
    .where(eq(replenishmentPredictions.id, id))
    .limit(1);
  if (!row) return { ok: false, error: "not_found" };
  if (frontId !== null && row.frontId !== frontId) return { ok: false, error: "front_mismatch" };
  await db
    .update(replenishmentPredictions)
    .set({ status: "skipped", updatedAt: now })
    .where(eq(replenishmentPredictions.id, id));
  return { ok: true };
}

export async function sendPredictionNow(
  id: string,
  frontId: string | null,
  now: Date = new Date(),
  sender: (args: SendNotificationArgs) => Promise<{ channels: string[] }> = defaultSendPredictionNotification,
): Promise<{ ok: true; channels: string[] } | { ok: false; error: "not_found" | "front_mismatch" | "already_used" | "send_failed" }> {
  const [row] = await db
    .select()
    .from(replenishmentPredictions)
    .where(eq(replenishmentPredictions.id, id))
    .limit(1);
  if (!row) return { ok: false, error: "not_found" };
  if (frontId !== null && row.frontId !== frontId) return { ok: false, error: "front_mismatch" };
  if (row.usedAt) return { ok: false, error: "already_used" };

  const rawToken = signPrefillToken(row.id);
  const prefillUrl = buildPrefillUrl(rawToken);
  const sent = await sender({ prediction: row, rawToken, prefillUrl });
  if (sent.channels.length === 0) {
    return { ok: false, error: "send_failed" };
  }
  await db
    .update(replenishmentPredictions)
    .set({
      status: "sent",
      notifiedChannels: sent.channels,
      notifiedAt: now,
      updatedAt: now,
    })
    .where(eq(replenishmentPredictions.id, id));
  return { ok: true, channels: sent.channels };
}

// Re-eksport så test/route-laget får én import-overflate.
export { signPrefillToken, verifyPrefillToken } from "./replenishment-token";
