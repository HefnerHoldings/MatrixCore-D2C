// Task #786 — Re-bestillings-tjeneste.
//
// Tre-i-én service:
//   1. `generateReorderInvitations()` — kjøres daglig av scheduleren.
//      Plukker ut (customer, product)-mønstre via reorder-pattern-detector,
//      throttler mot historiske invitasjoner (maks 1 per kunde+produkt
//      per 14-dagers vindu), genererer 32-byte nonce, lagrer SHA-256-hash,
//      og kaller email/SMS-dispatcher med malen `reorder_invitation`.
//   2. `lookupReorderInvitation(rawNonce)` — slå opp via konstant-tids
//      sammenligning og bygg cart-payload (produkt, leveringsadresse,
//      betalingsmetode hvis lagret).
//   3. `confirmReorder(rawNonce, overrides)` — atomisk merk som brukt
//      og opprett ny ordre via storage.createOrder. Returnerer 409 hvis
//      raden allerede er brukt eller har gått ut.
//
// Sikkerhet:
//   - Nonce-er er 32 random bytes (256 bit).
//   - Vi lagrer SHA-256(nonce) i DB; klar-tekst er kun i lenken.
//   - Lookup gjør konstant-tids sammenligning på hash før vi sjekker
//     andre felt, slik at en angriper ikke kan timing-detektere
//     gyldighet.
//   - Brukes-én-gang via atomisk `UPDATE ... WHERE used_at IS NULL`.

import crypto from "crypto";
import { and, eq, gte, isNull, sql, desc, inArray } from "drizzle-orm";
import { db } from "../db";
import {
  reorderInvitations,
  customers,
  orders,
  orderItems,
  products,
  type ReorderInvitation,
} from "@shared/schema";
import { logger } from "../logger";
import {
  detectReorderPatterns,
  type OrderRow,
  type PatternCandidate,
} from "./reorder-pattern-detector";
import { ensureReorderOrdersLink } from "./reorder-orders-ensure";

const TAG = "ReorderService";

export const NONCE_BYTES = 32;
export const INVITE_TTL_DAYS = 7;
export const THROTTLE_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------
// Nonce-helpers — eksportert for testing.
// ---------------------------------------------------------------------
export function generateNonce(): string {
  return crypto.randomBytes(NONCE_BYTES).toString("base64url");
}

export function hashNonce(nonce: string): string {
  return crypto.createHash("sha256").update(nonce).digest("hex");
}

/** Konstant-tids sammenligning av to hex-hasher (lik lengde). */
export function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------
// 1) Daglig scheduler-jobb.
// ---------------------------------------------------------------------

export interface GenerateInvitationsResult {
  scanned: number;
  candidates: number;
  created: number;
  throttled: number;
  failed: number;
}

export interface GenerateInvitationsDeps {
  /** Send selve e-post + SMS. Default: dispatcher-implementasjonen. */
  sendInvitation?: (args: {
    invitation: ReorderInvitation;
    rawNonce: string;
    customerId: string;
    productId: string;
  }) => Promise<void>;
  /** Tidspunkt vi måler fra (default: now). */
  now?: Date;
  /** Overstyrer DB-uthenting (testbarhet). */
  loadOrders?: () => Promise<OrderRow[]>;
}

/**
 * Plukk ut kandidater og send invitasjoner. Idempotent på (customerId,
 * productId, intervalDays) per kalenderperiode (≤14 dager pga throttle).
 */
export async function generateReorderInvitations(
  deps: GenerateInvitationsDeps = {},
): Promise<GenerateInvitationsResult> {
  const now = deps.now ?? new Date();
  const result: GenerateInvitationsResult = {
    scanned: 0,
    candidates: 0,
    created: 0,
    throttled: 0,
    failed: 0,
  };

  // Hent ordre-historikk for siste 365 dager. Vi trenger nok historie til
  // å se ≥2 kjøp av samme produkt med konsistent intervall.
  let orderRows: OrderRow[];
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
        .filter((r): r is { customerId: string; productId: string; createdAt: Date } =>
          !!r.customerId && !!r.productId && !!r.createdAt,
        )
        .map((r) => ({ customerId: r.customerId, productId: r.productId, createdAt: r.createdAt }));
    }
  } catch (err) {
    logger.error(TAG, "Klarte ikke laste ordre-historikk", { error: String(err) });
    return result;
  }

  result.scanned = orderRows.length;
  const candidates = detectReorderPatterns(orderRows, { now });
  result.candidates = candidates.length;

  for (const candidate of candidates) {
    try {
      const created = await createInvitationForCandidate(candidate, now);
      if (!created) {
        result.throttled++;
        continue;
      }
      result.created++;
      const sender = deps.sendInvitation ?? defaultSendInvitation;
      try {
        await sender({
          invitation: created.invitation,
          rawNonce: created.rawNonce,
          customerId: candidate.customerId,
          productId: candidate.productId,
        });
      } catch (err) {
        logger.warn(TAG, "Utsending feilet — invitasjonen forblir i DB", {
          error: String(err),
          customerId: candidate.customerId,
          productId: candidate.productId,
        });
      }
    } catch (err) {
      result.failed++;
      logger.warn(TAG, "Kandidat-prosessering feilet", { error: String(err) });
    }
  }

  if (result.created > 0 || result.throttled > 0) {
    logger.info(
      TAG,
      `generateReorderInvitations: ${result.scanned} ordre, ${result.candidates} kandidater, ${result.created} sendt, ${result.throttled} throttlet${result.failed ? `, ${result.failed} feilet` : ""}`,
    );
  }
  return result;
}

/**
 * Opprett en invitasjon hvis throttle-vinduet tillater det. Returnerer
 * `null` hvis kunden alt har fått en invitasjon på dette produktet
 * innenfor THROTTLE_DAYS.
 */
export async function createInvitationForCandidate(
  candidate: PatternCandidate,
  now: Date = new Date(),
): Promise<{ invitation: ReorderInvitation; rawNonce: string } | null> {
  const throttleSince = new Date(now.getTime() - THROTTLE_DAYS * DAY_MS);
  const [recent] = await db
    .select({ id: reorderInvitations.id })
    .from(reorderInvitations)
    .where(
      and(
        eq(reorderInvitations.customerId, candidate.customerId),
        eq(reorderInvitations.productId, candidate.productId),
        gte(reorderInvitations.createdAt, throttleSince),
      ),
    )
    .limit(1);
  if (recent) return null;

  const rawNonce = generateNonce();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_DAYS * DAY_MS);
  const [inserted] = await db
    .insert(reorderInvitations)
    .values({
      customerId: candidate.customerId,
      productId: candidate.productId,
      nonce: hashNonce(rawNonce),
      intervalDays: candidate.intervalDays,
      expiresAt,
    })
    .returning();
  return { invitation: inserted, rawNonce };
}

async function defaultSendInvitation(args: {
  invitation: ReorderInvitation;
  rawNonce: string;
  customerId: string;
  productId: string;
}): Promise<void> {
  const baseUrl = process.env.PUBLIC_STOREFRONT_URL ?? "https://betakaroten.plus";
  const reorderUrl = `${baseUrl}/rebestill/${args.rawNonce}`;
  const variables: Record<string, string> = {
    reorderUrl,
    intervalDays: String(args.invitation.intervalDays),
  };

  // E-post — primærkanal.
  try {
    const { sendCustomerEmail } = await import("./email/dispatcher");
    await sendCustomerEmail({
      kind: "reorder_invitation",
      customerId: args.customerId,
      variables,
    });
  } catch (err) {
    logger.warn(TAG, "Email-utsending feilet", { error: String(err) });
  }

  // SMS — sekundær. Vi rendrer SMS-malen og sender direkte via Twilio
  // (sendDirectSms) fordi vi ikke har en orderId å idempotens-binde på
  // ennå. Task #807 — vi følger samme opt-out-semantikk som
  // `consentBlockReason` i sms/dispatcher.ts: default-på, blokkér bare
  // hvis kunden EKSPLISITT har slått av `transactional` eller `marketing`.
  // Throttling håndteres allerede ved invitasjons-opprettelsen
  // (THROTTLE_DAYS=14 i createInvitationForCandidate) så samme kunde +
  // produkt får aldri to SMS innen 14 dager.
  try {
    const [customer] = await db
      .select({ phone: customers.phone, firstName: customers.firstName })
      .from(customers)
      .where(eq(customers.id, args.customerId))
      .limit(1);
    if (!customer?.phone) return;

    // Respektér eksisterende opt-out-preferanser. `undefined`/manglende
    // rad = lov å sende (samme regel som transaksjonelle SMS).
    const { consentLog } = await import("@shared/schema");
    const [latestConsent] = await db
      .select({ purposes: consentLog.purposes })
      .from(consentLog)
      .where(and(eq(consentLog.customerId, args.customerId), eq(consentLog.isCurrent, true)))
      .limit(1);
    const purposes = (latestConsent?.purposes as Record<string, boolean> | null) ?? {};
    if (purposes.transactional === false || purposes.marketing === false) {
      logger.info(TAG, "SMS hoppet over — kunden har slått av samtykke", {
        customerId: args.customerId,
        reason: purposes.marketing === false ? "marketing_off" : "transactional_off",
      });
      return;
    }

    const { getResolvedSmsTemplate, interpolateSmsTemplate } = await import(
      "../sms-templates-defaults"
    );
    const tpl = await getResolvedSmsTemplate("reorder_invitation");
    if (!tpl) return;
    const body = interpolateSmsTemplate(tpl.body, {
      ...variables,
      firstName: customer.firstName ?? "",
    });
    const { sendDirectSms } = await import("./sms/dispatcher");
    const smsResult = await sendDirectSms({
      to: customer.phone,
      body,
      kind: "reorder_invitation",
    });
    if (smsResult.status === "sent") {
      logger.info(TAG, "Re-bestillings-SMS sendt", {
        customerId: args.customerId,
        productId: args.productId,
      });
    }
  } catch (err) {
    logger.warn(TAG, "SMS-utsending feilet", { error: String(err) });
  }
}

// ---------------------------------------------------------------------
// 2) Lookup — bygg cart-payload.
// ---------------------------------------------------------------------

export type LookupErrorCode =
  | "not_found"
  | "expired"
  | "already_used"
  | "customer_missing"
  | "product_missing";

export interface LookupResult {
  invitation: ReorderInvitation;
  customer: typeof customers.$inferSelect;
  product: typeof products.$inferSelect;
  shippingTo: {
    fullName: string | null;
    address: string | null;
    zipCode: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
  };
  paymentMethod: { kind: string; label: string | null; saved: boolean } | null;
  lastUnitPrice: number;
}

export async function lookupReorderInvitation(
  rawNonce: string,
  now: Date = new Date(),
): Promise<{ ok: true; data: LookupResult } | { ok: false; error: LookupErrorCode }> {
  if (!rawNonce || rawNonce.length < 8) return { ok: false, error: "not_found" };
  const hash = hashNonce(rawNonce);
  // Unique-indeks på `nonce` ⇒ direkte oppslag. Vi gjør likevel en
  // konstant-tids sammenligning for å beskytte mot lekkasje hvis indeks-
  // typen senere endres.
  const [row] = await db
    .select()
    .from(reorderInvitations)
    .where(eq(reorderInvitations.nonce, hash))
    .limit(1);
  if (!row || !constantTimeEquals(row.nonce, hash)) {
    return { ok: false, error: "not_found" };
  }
  if (row.usedAt) return { ok: false, error: "already_used" };
  if (row.expiresAt.getTime() < now.getTime()) return { ok: false, error: "expired" };

  const [customer] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, row.customerId))
    .limit(1);
  if (!customer) return { ok: false, error: "customer_missing" };

  const [product] = await db
    .select()
    .from(products)
    .where(eq(products.id, row.productId))
    .limit(1);
  if (!product) return { ok: false, error: "product_missing" };

  // Hent siste leveringsadresse + betalingsmetode + sist betalt pris fra
  // kundens forrige ordre på dette produktet.
  const [lastOrder] = await db
    .select({
      firstName: orders.firstName,
      lastName: orders.lastName,
      address: orders.address,
      zipCode: orders.zipCode,
      city: orders.city,
      phone: orders.phone,
      email: orders.email,
      paymentMethod: orders.paymentMethod,
      unitPrice: orderItems.unitPrice,
    })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(
      and(
        eq(orders.customerId, row.customerId),
        eq(orderItems.productId, row.productId),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);

  const shippingTo = {
    fullName: lastOrder
      ? [lastOrder.firstName, lastOrder.lastName].filter(Boolean).join(" ").trim() || null
      : (customer.firstName ?? null),
    address: lastOrder?.address ?? null,
    zipCode: lastOrder?.zipCode ?? null,
    city: lastOrder?.city ?? null,
    phone: lastOrder?.phone ?? customer.phone ?? null,
    email: lastOrder?.email ?? customer.email ?? null,
  };

  // Vi vurderer kunden å ha "lagret" betalingsmetode kun hvis siste
  // ordre brukte en token-basert metode (kort/Vipps Recurring osv.).
  const pmKind = lastOrder?.paymentMethod ?? null;
  const paymentMethod = pmKind
    ? {
        kind: pmKind,
        label: pmKind,
        saved: ["card_token", "vipps_recurring", "stripe_card"].includes(pmKind),
      }
    : null;

  return {
    ok: true,
    data: {
      invitation: row,
      customer,
      product,
      shippingTo,
      paymentMethod,
      lastUnitPrice: lastOrder?.unitPrice ?? 0,
    },
  };
}

// ---------------------------------------------------------------------
// 3) Confirm — atomisk bruk + opprett ordre.
// ---------------------------------------------------------------------

export type ConfirmErrorCode = LookupErrorCode | "already_used_race";

export interface ConfirmOverrides {
  shippingTo?: Partial<{
    fullName: string | null;
    address: string | null;
    zipCode: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
  }>;
  quantity?: number;
}

export interface ConfirmResult {
  orderId: string;
  orderNumber: string;
}

export interface ConfirmContext {
  ipAddress?: string | null;
  ipCountry?: string | null;
  userAgent?: string | null;
}

export interface ConfirmDeps {
  /**
   * Overstyr selve ordre-opprettelsen — brukes av integrasjonstester for
   * å verifisere pipeline-koblingen uten å sette opp hele fraud/identity-
   * stacken. Default: `createCheckout` fra `checkout-pipeline.ts`.
   */
  createCheckout?: (input: unknown, ctx: {
    ipAddress: string | null;
    ipCountry: string | null;
    userAgent: string | null;
  }) => Promise<
    | { ok: true; orderId: string }
    | { ok: false; httpStatus: number; code: string; message: string }
  >;
}

/** Map en lagret betalingsmetode til kanonisk pipeline-enum. */
function mapPaymentMethod(kind: string | null): "invoice" | "vipps" | "card" | "stripe" {
  if (!kind) return "invoice";
  if (kind === "vipps" || kind === "vipps_recurring") return "vipps";
  if (kind === "stripe" || kind === "stripe_card") return "stripe";
  if (kind === "card" || kind === "card_token") return "card";
  if (kind === "invoice") return "invoice";
  return "invoice";
}

export async function confirmReorder(
  rawNonce: string,
  overrides: ConfirmOverrides = {},
  ctx: ConfirmContext = {},
  deps: ConfirmDeps = {},
  now: Date = new Date(),
): Promise<{ ok: true; data: ConfirmResult } | { ok: false; error: ConfirmErrorCode }> {
  // Sørg for at `orders.reorder_invitation_id` finnes før vi setter
  // den i tx — dev-databaser uten kjørt migrasjon faller tilbake hit.
  await ensureReorderOrdersLink();
  const lookup = await lookupReorderInvitation(rawNonce, now);
  if (!lookup.ok) return lookup;

  const {
    invitation,
    customer,
    product,
    shippingTo: defaultShipping,
    paymentMethod,
    lastUnitPrice,
  } = lookup.data;

  // Hele "marker brukt + opprett ordre"-flyten kjøres i én transaksjon
  // slik at vi får atomisk rollback hvis pipelinen kaster eller
  // returnerer en avslags-status. Dette dekker tre scenarier:
  //   a) Race: parallelle confirms — UPDATE … WHERE used_at IS NULL
  //      tar radlås på den vinnende transaksjonen; den andre venter
  //      til lås frigis, ser used_at != null, og returnerer
  //      `already_used_race`.
  //   b) Pipeline-avslag (fraud, validering): vi kaster en kontrollert
  //      feil og lar transaksjonen rulle tilbake — used_at forblir
  //      null så kunden kan prøve igjen via vanlig kasse.
  //   c) Uventet exception: outer catch returnerer `not_found` og
  //      transaksjonen rulles tilbake av Drizzle.
  const shipping = { ...defaultShipping, ...(overrides.shippingTo ?? {}) };
  const quantity = Math.max(1, Math.min(10, overrides.quantity ?? 1));
  const unitPrice = lastUnitPrice ?? 0;
  const orderValue = unitPrice * quantity;
  const fullName = (shipping.fullName ?? "").trim();
  const [firstName, ...rest] = fullName.split(/\s+/).filter(Boolean);

  const checkoutFn =
    deps.createCheckout ??
    ((await import("./checkout-pipeline")).createCheckout as ConfirmDeps["createCheckout"]);

  type TxOutcome =
    | { kind: "ok"; orderId: string; orderNumber: string }
    | { kind: "race" }
    | { kind: "checkout_failed"; code: string };

  let outcome: TxOutcome;
  try {
    outcome = await db.transaction(async (tx) => {
      const updated = await tx
        .update(reorderInvitations)
        .set({ usedAt: now })
        .where(and(eq(reorderInvitations.id, invitation.id), isNull(reorderInvitations.usedAt)))
        .returning({ id: reorderInvitations.id });
      if (updated.length === 0) {
        return { kind: "race" } as const;
      }

      const result = await checkoutFn!(
        {
          firstName: firstName ?? customer.firstName ?? "Kunde",
          lastName: rest.join(" ") || ".",
          email: shipping.email ?? customer.email ?? "",
          phone: shipping.phone ?? customer.phone ?? "",
          address: shipping.address ?? "",
          zipCode: shipping.zipCode ?? "",
          city: shipping.city ?? "",
          productId: product.id,
          marketCode: "NO",
          paymentMethod: mapPaymentMethod(paymentMethod?.kind ?? null),
          orderAmount: orderValue,
          currency: "NOK",
          items: [
            {
              productId: product.id,
              productName: product.name,
              productSlug: product.slug,
              quantity,
              unitPrice,
            },
          ],
          submitTimeMs: 5000,
        },
        {
          ipAddress: ctx.ipAddress ?? null,
          ipCountry: ctx.ipCountry ?? null,
          userAgent: ctx.userAgent ?? null,
        },
      );

      if (!result.ok) {
        // Kast for å trigge tx-rollback → used_at forblir null.
        throw new Error(`__reorder_checkout_failed__:${result.code}`);
      }

      const orderNumber = `RE-${Date.now().toString(36).toUpperCase()}`;
      await tx
        .update(orders)
        .set({
          sourceKind: "reorder",
          wooOrderId: orderNumber,
          // Task #1106 — direkte FK i samme tx som sourceKind. Erstatter
          // tids-heuristikken i `listAdminInvitations` med en 1:1-kobling.
          reorderInvitationId: invitation.id,
        })
        .where(eq(orders.id, result.orderId));

      return { kind: "ok", orderId: result.orderId, orderNumber } as const;
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const m = /^__reorder_checkout_failed__:(.+)$/.exec(msg);
    if (m) {
      logger.warn(TAG, "Checkout-pipeline avviste re-bestilling", {
        code: m[1],
        customerId: customer.id,
      });
      return { ok: false, error: "already_used" };
    }
    throw err;
  }

  if (outcome.kind === "race") return { ok: false, error: "already_used_race" };
  return { ok: true, data: { orderId: outcome.orderId, orderNumber: outcome.orderNumber } };
}

// ---------------------------------------------------------------------
// 4) Admin-API: liste + manuell (re-)utsending.
//
// Brukes av `/api/admin/reorder-invitations` for å gi support innsyn i
// hvilke kunder som har fått hvilke én-klikk-lenker, og for å trigge en
// helt ny invitasjon når en kunde ringer inn fordi e-posten manglet.
// ---------------------------------------------------------------------

export type AdminInvitationStatus = "active" | "used" | "expired";

export interface AdminInvitationRow {
  id: string;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  productId: string;
  productName: string | null;
  productSlug: string | null;
  intervalDays: number;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  status: AdminInvitationStatus;
  /**
   * For "brukt"-rader: ordren som confirmReorder opprettet. Task #1106
   * lagrer en direkte FK (`orders.reorderInvitationId`) i samme tx
   * som `sourceKind='reorder'`, så koblingen er nå 1:1. Eldre rader
   * (før kolonnen fantes) er backfilled av `ensureReorderOrdersLink()`
   * via samme heuristikk det gamle admin-API-et brukte.
   */
  order: {
    id: string;
    orderNumber: string | null;
    orderValue: number | null;
    currency: string | null;
  } | null;
  /**
   * Task #1108 — true når invitasjonen er markert som brukt
   * (`status='used'`), men `orders.reorderInvitationId`-FK-en mangler en
   * tilhørende ordre. Dette skjer typisk for eldre rader der backfill-
   * heuristikken (`ensureReorderOrdersLink`) ikke fant et 1:1-treff —
   * f.eks. fordi ordren ble slettet, har annet `sourceKind`, eller ble
   * opprettet utenfor det forventede tidsvinduet. Nyere invitasjoner
   * (etter Task #1106) har alltid FK satt i samme transaksjon.
   */
  usedWithoutOrder: boolean;
}

export interface AdminInvitationsList {
  rows: AdminInvitationRow[];
  /**
   * Konverteringsrate for det filtrerte vinduet.
   * `sent` = totalt antall invitasjoner i vinduet (alle statuser).
   * `used` = antall som er løst inn (status = 'used').
   * `rate` = used / sent (0 hvis sent=0).
   * `usedWithoutOrder` (Task #1108) = brukte rader der FK-en ikke peker
   *   på en eksisterende ordre. Tellingen gjøres på `preAll` (før
   *   status-filteret), slik at tallet er stabilt uavhengig av filter.
   */
  conversion: { sent: number; used: number; rate: number; usedWithoutOrder: number };
}

export type AdminInvitationFilter = AdminInvitationStatus | "all" | "used_without_order";

export interface ListAdminInvitationsArgs {
  status?: AdminInvitationFilter;
  search?: string;
  limit?: number;
  now?: Date;
}

export async function listAdminInvitations(
  args: ListAdminInvitationsArgs = {},
): Promise<AdminInvitationsList> {
  // Lazy DDL — dekker dev-DB-er der migrasjonen ikke har kjørt og
  // sikrer at backfillen gjøres før vi spør på FK-en.
  await ensureReorderOrdersLink();
  const limit = Math.max(1, Math.min(500, args.limit ?? 200));
  const rows = await db
    .select({
      id: reorderInvitations.id,
      customerId: reorderInvitations.customerId,
      productId: reorderInvitations.productId,
      intervalDays: reorderInvitations.intervalDays,
      createdAt: reorderInvitations.createdAt,
      expiresAt: reorderInvitations.expiresAt,
      usedAt: reorderInvitations.usedAt,
      customerEmail: customers.email,
      customerPhone: customers.phone,
      customerFirst: customers.firstName,
      customerLast: customers.lastName,
      productName: products.name,
      productSlug: products.slug,
    })
    .from(reorderInvitations)
    .leftJoin(customers, eq(customers.id, reorderInvitations.customerId))
    .leftJoin(products, eq(products.id, reorderInvitations.productId))
    .orderBy(desc(reorderInvitations.createdAt))
    .limit(limit);

  const now = args.now ?? new Date();
  const search = (args.search ?? "").trim().toLowerCase();
  const wantStatus = args.status && args.status !== "all" ? args.status : null;
  // Task #1108 — egen filter-knapp for "brukt uten kobling til ordre"
  const wantUsedWithoutOrder = wantStatus === "used_without_order";

  // Bygg pre-listen uten å bruke status-filteret ennå; vi bruker dette
  // settet til å regne konverteringsraten slik at den reflekterer
  // perioden (rad-vinduet + søk), ikke hvilken status admin filtrerer
  // på. Hvis vi ikke gjorde dette ville `status=used` alltid gi 100 %.
  type Pre = {
    id: string;
    customerId: string;
    productId: string;
    intervalDays: number;
    createdAt: Date;
    expiresAt: Date;
    usedAt: Date | null;
    fullName: string | null;
    customerEmail: string | null;
    customerPhone: string | null;
    productName: string | null;
    productSlug: string | null;
    status: AdminInvitationStatus;
  };
  const preAll: Pre[] = [];
  for (const r of rows) {
    const status: AdminInvitationStatus = r.usedAt
      ? "used"
      : r.expiresAt.getTime() < now.getTime()
        ? "expired"
        : "active";
    const fullName = [r.customerFirst, r.customerLast].filter(Boolean).join(" ").trim() || null;
    if (search) {
      const hay = [
        fullName ?? "",
        r.customerEmail ?? "",
        r.customerPhone ?? "",
        r.productName ?? "",
        r.productSlug ?? "",
        r.customerId,
        r.productId,
      ].join(" ").toLowerCase();
      if (!hay.includes(search)) continue;
    }
    preAll.push({
      id: r.id,
      customerId: r.customerId,
      productId: r.productId,
      intervalDays: r.intervalDays,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      usedAt: r.usedAt,
      fullName,
      customerEmail: r.customerEmail,
      customerPhone: r.customerPhone,
      productName: r.productName,
      productSlug: r.productSlug,
      status,
    });
  }

  // Task #1106 — Direkte FK-oppslag. `confirmReorder` lagrer
  // `orders.reorderInvitationId` i samme tx som `sourceKind='reorder'`,
  // så vi kan slå opp ordren via FK i stedet for den gamle
  // tids-heuristikken (customerId+productId+nærmeste createdAt).
  // Eldre rader (før kolonnen fantes) er backfilled av
  // `ensureReorderOrdersLink()`.
  // Anvend status-filteret på listen som vises (men IKKE på conversion-
  // beregningen lenger ned, der vi bruker preAll).
  // Status-filteret begrenser radene som returneres. "used_without_order"
  // håndteres etter at FK-oppslagene er gjort (vi trenger å vite at
  // ordren mangler først), så her filtrerer vi bare på de tre vanlige
  // statusene.
  const preFiltered =
    wantStatus && !wantUsedWithoutOrder
      ? preAll.filter((p) => p.status === wantStatus)
      : preAll;
  // Vi gjør alltid FK-oppslag mot ALLE brukte rader i preAll, ikke bare
  // de filtrerte. Ellers blir `conversion.usedWithoutOrder` (Task #1108)
  // feil når admin filtrerer på "active"/"expired" — da ville
  // `orderByInv` vært tom og vi ville rapportert at *alle* brukte rader
  // mangler ordre. Ved å spørre på preAll er tellingen stabil uavhengig
  // av status-filteret (samme prinsipp som conversion-rate selv).
  const usedRows = preAll.filter((p) => p.usedAt && p.status === "used");
  const orderByInv = new Map<string, AdminInvitationRow["order"]>();
  if (usedRows.length > 0) {
    const invitationIds = usedRows.map((p) => p.id);
    const linkedOrders = await db
      .select({
        id: orders.id,
        reorderInvitationId: orders.reorderInvitationId,
        wooOrderId: orders.wooOrderId,
        orderValue: orders.orderValue,
        currency: orders.currency,
      })
      .from(orders)
      .where(inArray(orders.reorderInvitationId, invitationIds));

    for (const o of linkedOrders) {
      if (!o.reorderInvitationId) continue;
      orderByInv.set(o.reorderInvitationId, {
        id: o.id,
        orderNumber: o.wooOrderId ?? null,
        orderValue: o.orderValue ?? null,
        currency: o.currency ?? null,
      });
    }
  }

  // Bygg radene først over preFiltered, så bruker vi samme map for å
  // beregne `usedWithoutOrder`-tellingen på preAll under.
  const buildRow = (p: typeof preAll[number]): AdminInvitationRow => {
    const order = orderByInv.get(p.id) ?? null;
    return {
      id: p.id,
      customerId: p.customerId,
      customerName: p.fullName,
      customerEmail: p.customerEmail,
      customerPhone: p.customerPhone,
      productId: p.productId,
      productName: p.productName,
      productSlug: p.productSlug,
      intervalDays: p.intervalDays,
      createdAt: p.createdAt.toISOString(),
      expiresAt: p.expiresAt.toISOString(),
      usedAt: p.usedAt ? p.usedAt.toISOString() : null,
      status: p.status,
      order,
      usedWithoutOrder: p.status === "used" && order == null,
    };
  };

  let out: AdminInvitationRow[] = preFiltered.map(buildRow);
  if (wantUsedWithoutOrder) {
    out = out.filter((r) => r.usedWithoutOrder);
  }

  // Konvertering regnes på preAll (uavhengig av status-filteret) slik at
  // tallet ikke forfalskes når admin filtrerer på «brukt».
  const sent = preAll.length;
  const used = preAll.filter((r) => r.status === "used").length;
  const rate = sent > 0 ? used / sent : 0;
  const usedWithoutOrder = preAll.filter(
    (p) => p.status === "used" && (orderByInv.get(p.id) ?? null) == null,
  ).length;

  return { rows: out, conversion: { sent, used, rate, usedWithoutOrder } };
}

export type ManualSendErrorCode = "customer_missing" | "product_missing" | "send_failed";

export interface ManualSendDeps {
  sendInvitation?: GenerateInvitationsDeps["sendInvitation"];
  now?: Date;
}

/**
 * Admin-utløst manuell utsending. Lager en ny invitasjon (uavhengig av
 * 14-dagers throttle) og sender e-post + SMS via vanlig dispatcher.
 * Estimerer `intervalDays` fra siste to ordre dersom mulig — faller
 * tilbake til 30 dager.
 */
export async function manuallySendInvitation(
  args: { customerId: string; productId: string },
  deps: ManualSendDeps = {},
): Promise<
  | { ok: true; data: { invitationId: string; expiresAt: string } }
  | { ok: false; error: ManualSendErrorCode }
> {
  const now = deps.now ?? new Date();

  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, args.customerId))
    .limit(1);
  if (!customer) return { ok: false, error: "customer_missing" };

  const [product] = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.id, args.productId))
    .limit(1);
  if (!product) return { ok: false, error: "product_missing" };

  // Estimer intervall fra siste 2 ordre på (kunde, produkt) hvis vi har
  // dem; ellers default 30. Manuell utsending skal gå selv om vi ikke
  // ser et mønster.
  const previous = await db
    .select({ createdAt: orders.createdAt })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(
      and(
        eq(orders.customerId, args.customerId),
        eq(orderItems.productId, args.productId),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(2);
  let intervalDays = 30;
  if (previous.length === 2) {
    const diffMs = previous[0].createdAt.getTime() - previous[1].createdAt.getTime();
    const days = Math.round(diffMs / DAY_MS);
    if (days >= 7 && days <= 180) intervalDays = days;
  }

  const rawNonce = generateNonce();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_DAYS * DAY_MS);
  const [inserted] = await db
    .insert(reorderInvitations)
    .values({
      customerId: args.customerId,
      productId: args.productId,
      nonce: hashNonce(rawNonce),
      intervalDays,
      expiresAt,
    })
    .returning();

  const sender = deps.sendInvitation ?? defaultSendInvitation;
  try {
    await sender({
      invitation: inserted,
      rawNonce,
      customerId: args.customerId,
      productId: args.productId,
    });
  } catch (err) {
    logger.warn(TAG, "Manuell utsending feilet — invitasjonen er likevel opprettet", {
      error: String(err),
      customerId: args.customerId,
      productId: args.productId,
    });
    return { ok: false, error: "send_failed" };
  }

  return {
    ok: true,
    data: {
      invitationId: inserted.id,
      expiresAt: inserted.expiresAt.toISOString(),
    },
  };
}
