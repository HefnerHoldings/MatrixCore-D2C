// Task #2298 — Booking-tjeneste. Opprett, bekreft, avbestill, marker
// no-show. Bruker tilgjengelighetsmotor til å allokere ressurser
// transaksjons-trygt og oppdaterer kunde-no-show-stats ved no-show.

import { db } from "../../db";
import { and, eq, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  bookings,
  bookingResourceAllocations,
  services,
  customerNoShowStats,
  bookingNoShowPolicy,
  type Booking,
  type Service,
} from "@shared/schema";
import { logger } from "../../logger";
import {
  invalidateAvailabilityCache,
  pickResourcesForSlot,
} from "./availability";
import { verifyPaymentIntent } from "./payments";
// Task #2765 — Push/cancel mot ansattes Google/Outlook-kalendere.
// Fire-and-forget — feiler ikke selve booking-flyten ved kalender-feil.
import { pushBookingToCalendars, removeBookingFromCalendars } from "./calendar-sync";

const TAG = "Bookings";

function token(): string {
  return randomBytes(24).toString("base64url");
}

export interface CreateBookingInput {
  serviceId: string;
  startsAt: Date;
  contactName: string;
  contactEmail: string;
  contactPhone?: string | null;
  customerId?: string | null;
  notes?: string | null;
  depositPaidOre?: number;
  totalPaidOre?: number;
  stripePaymentIntentId?: string | null;
  stripePaymentMethodId?: string | null;
  // Når satt: hopp over tenant-scope-sjekk + Stripe-prepayment-krav.
  // Brukes av admin-route der admin allerede har bekreftet tenant-eierskap
  // og evt. tar betalt på stedet ("walk-in").
  enforceTenantId?: string;
  bypassPaymentRequirement?: boolean;
}

export async function createBooking(input: CreateBookingInput): Promise<Booking> {
  const [svc] = await db
    .select()
    .from(services)
    .where(eq(services.id, input.serviceId))
    .limit(1);
  if (!svc) throw new Error("service_not_found");
  if (!svc.isActive) throw new Error("service_inactive");
  if (input.enforceTenantId && svc.tenantId !== input.enforceTenantId) {
    throw new Error("service_not_found");
  }

  const slot = await pickResourcesForSlot(input.serviceId, input.startsAt);
  if (!slot) throw new Error("slot_unavailable");

  // Sjekk om kunden krever deposit grunnet no-show-historikk.
  if (input.customerId) {
    const requiresDeposit = await customerRequiresDeposit(svc.tenantId, input.customerId);
    if (requiresDeposit && (input.depositPaidOre ?? 0) <= 0 && svc.depositOre > 0) {
      throw new Error("deposit_required");
    }
    const blacklisted = await isCustomerBlacklisted(svc.tenantId, input.customerId);
    if (blacklisted) throw new Error("customer_blacklisted");
  }

  // Stripe-prepayment-håndhevelse — for tjenester med paymentMode != "on_site"
  // krever vi en bekreftet PaymentIntent som matcher tjenesten i metadata.
  let depositPaidOre = input.depositPaidOre ?? 0;
  let totalPaidOre = input.totalPaidOre ?? 0;
  let stripeIntentId = input.stripePaymentIntentId ?? null;
  let stripePaymentMethodId = input.stripePaymentMethodId ?? null;
  const requiresPrepayment =
    !input.bypassPaymentRequirement &&
    (svc.paymentMode === "full" || svc.paymentMode === "deposit");
  if (requiresPrepayment) {
    if (!input.stripePaymentIntentId) throw new Error("payment_required");
    const minAmount =
      svc.paymentMode === "full" ? svc.priceOre : Math.max(1, svc.depositOre || svc.priceOre);
    const verified = await verifyPaymentIntent({
      intentId: input.stripePaymentIntentId,
      expectedMetadata: { kind: "booking_prepayment", serviceId: svc.id },
      minAmountOre: minAmount,
    });
    stripeIntentId = verified.intentId;
    stripePaymentMethodId = verified.paymentMethodId;
    if (svc.paymentMode === "full") {
      totalPaidOre = verified.amountOre;
    } else {
      depositPaidOre = verified.amountOre;
    }
  }

  const confirmTok = token();
  const cancelTok = token();

  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(bookings)
      .values({
        tenantId: svc.tenantId,
        frontId: svc.frontId,
        customerId: input.customerId ?? null,
        serviceId: input.serviceId,
        scheduledFor: input.startsAt,
        endAt: slot.endsAt,
        status: "pending",
        contactName: input.contactName,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone ?? null,
        notes: input.notes ?? null,
        depositPaidOre,
        totalPaidOre,
        confirmToken: confirmTok,
        cancelToken: cancelTok,
        stripePaymentIntentId: stripeIntentId,
        stripePaymentMethodId,
      })
      .returning();

    const occupyFrom = new Date(input.startsAt.getTime() - svc.bufferBeforeMinutes * 60 * 1000);
    const occupyTo = new Date(slot.endsAt.getTime() + svc.bufferAfterMinutes * 60 * 1000);
    if (slot.resourceIds.length > 0) {
      await tx.insert(bookingResourceAllocations).values(
        slot.resourceIds.map((rid) => ({
          bookingId: row.id,
          resourceId: rid,
          allocatedFrom: occupyFrom,
          allocatedTo: occupyTo,
        })),
      );
    }
    return row;
  });

  invalidateAvailabilityCache({ serviceId: input.serviceId });
  logger.info(TAG, `Booking opprettet: ${created.id}`, {
    serviceId: input.serviceId,
    startsAt: input.startsAt.toISOString(),
  });
  // Task #2765 — Fire-and-forget push til ansattes eksterne kalendere.
  void pushBookingToCalendars(created.id).catch((err) => {
    logger.warn(TAG, "pushBookingToCalendars feilet", {
      bookingId: created.id,
      err: err instanceof Error ? err.message : String(err),
    });
  });
  return created;
}

export async function confirmBooking(bookingId: string, byToken?: string): Promise<Booking> {
  const [existing] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!existing) throw new Error("booking_not_found");
  if (byToken && existing.confirmToken !== byToken) throw new Error("invalid_token");
  if (existing.status === "cancelled") throw new Error("booking_cancelled");
  const [updated] = await db
    .update(bookings)
    .set({ status: "confirmed", confirmedAt: new Date(), updatedAt: new Date() })
    .where(eq(bookings.id, bookingId))
    .returning();
  return updated;
}

export async function cancelBooking(
  bookingId: string,
  opts: { byToken?: string; reason?: string } = {},
): Promise<Booking> {
  const [existing] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!existing) throw new Error("booking_not_found");
  if (opts.byToken && existing.cancelToken !== opts.byToken) throw new Error("invalid_token");
  const [updated] = await db
    .update(bookings)
    .set({
      status: "cancelled",
      cancelledAt: new Date(),
      cancelReason: opts.reason ?? null,
      updatedAt: new Date(),
    })
    .where(eq(bookings.id, bookingId))
    .returning();
  // Task #2765 — Slett pushede kalender-events FØR vi dropper
  // allokeringene, slik at vi fortsatt vet hvilke ressurser/ansatte
  // som hadde bookingen.
  void removeBookingFromCalendars(bookingId).catch((err) => {
    logger.warn(TAG, "removeBookingFromCalendars feilet", {
      bookingId,
      err: err instanceof Error ? err.message : String(err),
    });
  });
  // Frigjør allokering så slot blir bookbart igjen.
  await db.delete(bookingResourceAllocations).where(eq(bookingResourceAllocations.bookingId, bookingId));
  invalidateAvailabilityCache({ serviceId: existing.serviceId });
  return updated;
}

export async function markNoShow(bookingId: string): Promise<Booking> {
  const [existing] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!existing) throw new Error("booking_not_found");
  if (existing.noShowAt) return existing;

  const [svc] = await db.select().from(services).where(eq(services.id, existing.serviceId)).limit(1);
  const policy = await getOrCreateNoShowPolicy(existing.tenantId);
  const feeOre = svc ? Math.round((svc.priceOre * policy.noShowFeePct) / 100) : 0;

  const [updated] = await db
    .update(bookings)
    .set({
      status: "no_show",
      noShowAt: new Date(),
      noShowFeeOre: feeOre,
      updatedAt: new Date(),
    })
    .where(eq(bookings.id, bookingId))
    .returning();

  // Bump kundens no-show-stat (hvis vi har en customerId).
  if (existing.customerId) {
    await bumpCustomerNoShow(existing.tenantId, existing.customerId, policy.autoBlacklistAfterNoShows);
  }
  return updated;
}

// --------------------- No-show-policy ----------------------------------
export async function getOrCreateNoShowPolicy(tenantId: string) {
  const [row] = await db
    .select()
    .from(bookingNoShowPolicy)
    .where(eq(bookingNoShowPolicy.tenantId, tenantId))
    .limit(1);
  if (row) return row;
  const [created] = await db
    .insert(bookingNoShowPolicy)
    .values({ tenantId })
    .returning();
  return created;
}

export async function updateNoShowPolicy(
  tenantId: string,
  patch: Partial<{
    requireDepositAfterNoShows: number;
    autoBlacklistAfterNoShows: number;
    noShowFeePct: number;
    autoChargeOnNoShow: boolean;
    remindersEmailEnabled: boolean;
    remindersSmsEnabled: boolean;
  }>,
) {
  await getOrCreateNoShowPolicy(tenantId);
  const [updated] = await db
    .update(bookingNoShowPolicy)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(bookingNoShowPolicy.tenantId, tenantId))
    .returning();
  return updated;
}

async function customerRequiresDeposit(tenantId: string, customerId: string): Promise<boolean> {
  const [stat] = await db
    .select()
    .from(customerNoShowStats)
    .where(
      and(
        eq(customerNoShowStats.tenantId, tenantId),
        eq(customerNoShowStats.customerId, customerId),
      ),
    )
    .limit(1);
  if (!stat) return false;
  const policy = await getOrCreateNoShowPolicy(tenantId);
  return stat.noShowCount >= policy.requireDepositAfterNoShows;
}

async function isCustomerBlacklisted(tenantId: string, customerId: string): Promise<boolean> {
  const [stat] = await db
    .select()
    .from(customerNoShowStats)
    .where(
      and(
        eq(customerNoShowStats.tenantId, tenantId),
        eq(customerNoShowStats.customerId, customerId),
      ),
    )
    .limit(1);
  return Boolean(stat?.blacklisted);
}

async function bumpCustomerNoShow(
  tenantId: string,
  customerId: string,
  autoBlacklistAt: number,
): Promise<void> {
  const [existing] = await db
    .select()
    .from(customerNoShowStats)
    .where(
      and(
        eq(customerNoShowStats.tenantId, tenantId),
        eq(customerNoShowStats.customerId, customerId),
      ),
    )
    .limit(1);
  if (!existing) {
    await db.insert(customerNoShowStats).values({
      tenantId,
      customerId,
      noShowCount: 1,
      lastNoShowAt: new Date(),
    });
    return;
  }
  const newCount = existing.noShowCount + 1;
  const shouldBlacklist = !existing.blacklisted && newCount >= autoBlacklistAt;
  await db
    .update(customerNoShowStats)
    .set({
      noShowCount: newCount,
      lastNoShowAt: new Date(),
      blacklisted: shouldBlacklist ? true : existing.blacklisted,
      blacklistedAt: shouldBlacklist ? new Date() : existing.blacklistedAt,
      updatedAt: new Date(),
    })
    .where(eq(customerNoShowStats.id, existing.id));
}
