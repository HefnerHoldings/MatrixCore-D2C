// Task #2298 — Booking-tjeneste. Opprett, bekreft, avbestill, marker
// no-show. Bruker tilgjengelighetsmotor til å allokere ressurser
// transaksjons-trygt og oppdaterer kunde-no-show-stats ved no-show.

import { db } from "../../db";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  bookings,
  bookingResourceAllocations,
  services,
  customerNoShowStats,
  bookingNoShowPolicy,
  restaurantTables,
  restaurantMenuItems,
  bookingMenuPreorders,
  type Booking,
  type Service,
} from "@shared/schema";
import { logger } from "../../logger";
import {
  invalidateAvailabilityCache,
  pickResourcesForSlot,
} from "./availability";
import { verifyPaymentIntent, holdOrCancelPaymentIntent } from "./payments";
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
  // Task #2789 — Restaurant-modus: bord-valg + forhåndsbestilt meny.
  restaurant?: {
    tableId: string;
    partySize: number;
    seatingMinutes?: number;
    menuPreorders?: Array<{ menuItemId: string; qty: number; note?: string | null }>;
  };
  // Task #2875 — Intake-svar fra kunden (bransje-template).
  intakeData?: Record<string, unknown> | null;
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

  // Task #2789 — Valider restaurant-input (bord + meny) FØR vi går videre
  // i flyten slik at vi feiler raskt om bordet er reservert eller en
  // forhåndsbestilt rett ikke finnes / er av/aktivert.
  let restaurantPlan:
    | { tableId: string; partySize: number; seatingMinutes: number | null; items: Array<{ menuItemId: string; qty: number; note: string | null; unitPriceOre: number; snapshotName: string }> }
    | null = null;
  if (input.restaurant) {
    const r = input.restaurant;
    const [table] = await db
      .select()
      .from(restaurantTables)
      .where(eq(restaurantTables.id, r.tableId))
      .limit(1);
    if (!table || !table.isActive || table.serviceId !== svc.id) {
      throw new Error("table_not_found");
    }
    if (table.tenantId !== svc.tenantId) throw new Error("table_not_found");
    if (r.partySize > table.seats) throw new Error("table_too_small");

    const seatingMinutes = r.seatingMinutes ?? svc.durationMinutes;
    const endAt = new Date(input.startsAt.getTime() + seatingMinutes * 60 * 1000);
    const conflicts = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.tableId, r.tableId),
          sql`${bookings.status} IN ('pending', 'confirmed')`,
          lt(bookings.scheduledFor, endAt),
          gt(bookings.endAt, input.startsAt),
        ),
      )
      .limit(1);
    if (conflicts.length > 0) throw new Error("table_reserved");

    const items: Array<{ menuItemId: string; qty: number; note: string | null; unitPriceOre: number; snapshotName: string }> = [];
    const preorders = r.menuPreorders ?? [];
    if (preorders.length > 0) {
      const ids = [...new Set(preorders.map((p) => p.menuItemId))];
      const rows = await db
        .select()
        .from(restaurantMenuItems)
        .where(inArray(restaurantMenuItems.id, ids));
      const byId = new Map(rows.map((m) => [m.id, m]));
      for (const p of preorders) {
        const m = byId.get(p.menuItemId);
        if (!m || !m.isActive || m.serviceId !== svc.id) {
          throw new Error("menu_item_not_found");
        }
        items.push({
          menuItemId: m.id,
          qty: p.qty,
          note: p.note ?? null,
          unitPriceOre: m.priceOre,
          snapshotName: m.name,
        });
      }
    }
    restaurantPlan = {
      tableId: r.tableId,
      partySize: r.partySize,
      seatingMinutes: r.seatingMinutes ?? null,
      items,
    };
  }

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
  const rescheduleTok = token();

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
        rescheduleToken: rescheduleTok,
        stripePaymentIntentId: stripeIntentId,
        stripePaymentMethodId,
        tableId: restaurantPlan?.tableId ?? null,
        partySize: restaurantPlan?.partySize ?? null,
        seatingMinutes: restaurantPlan?.seatingMinutes ?? null,
        intakeData: input.intakeData ?? {},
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
    if (restaurantPlan && restaurantPlan.items.length > 0) {
      await tx.insert(bookingMenuPreorders).values(
        restaurantPlan.items.map((it) => ({
          bookingId: row.id,
          menuItemId: it.menuItemId,
          qty: it.qty,
          note: it.note,
          unitPriceOre: it.unitPriceOre,
          snapshotName: it.snapshotName,
        })),
      );
    }
    return row;
  });

  // Task #2789 — Send enkel bekreftelses-e-post (best-effort) som viser
  // valgt bord + forhåndsbestilte retter. Feiler stille så booking-flyten
  // ikke ryker hvis e-post-tjenesten er nede.
  try {
    const { sendBookingConfirmationEmail } = await import("./confirmation-email");
    await sendBookingConfirmationEmail({
      booking: created,
      service: svc,
      tableName: restaurantPlan
        ? (await db.select({ name: restaurantTables.name }).from(restaurantTables).where(eq(restaurantTables.id, restaurantPlan.tableId)).limit(1))[0]?.name ?? null
        : null,
      preorderLines: restaurantPlan?.items ?? [],
    });
  } catch (err) {
    logger.warn(TAG, "Bekreftelses-e-post feilet", { bookingId: created.id, err: String(err) });
  }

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
  if (byToken !== undefined) {
    if (!byToken || existing.confirmToken !== byToken) {
      throw new Error("invalid_token");
    }
  }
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
  if (opts.byToken !== undefined) {
    if (!opts.byToken || existing.cancelToken !== opts.byToken) {
      throw new Error("invalid_token");
    }
  }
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

// Task #2875 — Flytt en eksisterende booking til et nytt tidspunkt.
// Beholder samme allokerte payment-intent (kunden er allerede belastet
// for tjenesten — flytte-handling skal ikke trigge ny betaling). Sjekker
// at det nye tidspunktet er ledig, oppdaterer rad + allokeringer
// atomisk, og rensker allokeringer for det gamle tidspunktet.
//
// Per-tjeneste-konfig:
//   - `cancelDeadlineHours` håndheves også her — kunden kan ikke flytte
//     etter at "endre-fristen" har passert.
//   - Eksterne kalender-events oppdateres ved at vi sletter + re-pusher
//     i bakgrunnen (fire-and-forget).
export interface RescheduleBookingInput {
  bookingId: string;
  newStartsAt: Date;
  byToken?: string;
  enforceTenantId?: string;
  // Når true (admin-flow) hopper vi over `cancelDeadlineHours`-sjekken.
  bypassDeadline?: boolean;
}

export async function rescheduleBooking(input: RescheduleBookingInput): Promise<Booking> {
  const [existing] = await db.select().from(bookings).where(eq(bookings.id, input.bookingId)).limit(1);
  if (!existing) throw new Error("booking_not_found");
  if (input.enforceTenantId && existing.tenantId !== input.enforceTenantId) {
    throw new Error("booking_not_found");
  }
  if (input.byToken !== undefined) {
    if (!input.byToken || existing.rescheduleToken !== input.byToken) {
      throw new Error("invalid_token");
    }
  }
  if (existing.status === "cancelled") throw new Error("booking_cancelled");
  if (existing.status === "no_show") throw new Error("booking_no_show");
  if (existing.status === "completed") throw new Error("booking_completed");

  const [svc] = await db.select().from(services).where(eq(services.id, existing.serviceId)).limit(1);
  if (!svc) throw new Error("service_not_found");

  if (!input.bypassDeadline) {
    const deadlineH = svc.cancelDeadlineHours ?? 2;
    if (deadlineH > 0) {
      const cutoff = new Date(existing.scheduledFor.getTime() - deadlineH * 60 * 60 * 1000);
      if (Date.now() > cutoff.getTime()) throw new Error("deadline_passed");
    }
  }

  // Snapshot eksisterende allokeringer slik at vi kan restore dem hvis
  // pick/conflict-sjekk feiler — ellers ville en mislykket reschedule
  // etterlate bookingen uten ressurs-allokeringer og frigi det gamle
  // sloten ved en feil.
  const existingAllocs = await db
    .select()
    .from(bookingResourceAllocations)
    .where(eq(bookingResourceAllocations.bookingId, existing.id));

  async function restoreAllocs(): Promise<void> {
    if (existingAllocs.length === 0) return;
    await db.insert(bookingResourceAllocations).values(
      existingAllocs.map((a) => ({
        bookingId: a.bookingId,
        resourceId: a.resourceId,
        allocatedFrom: a.allocatedFrom,
        allocatedTo: a.allocatedTo,
      })),
    );
  }

  // Frigjør gammel allokering FØR vi sjekker tilgjengelighet, ellers
  // ser tilgjengelighets-motoren bookingen som opptatt i sitt eget
  // gamle slot.
  await db
    .delete(bookingResourceAllocations)
    .where(eq(bookingResourceAllocations.bookingId, existing.id));

  let newSlot: Awaited<ReturnType<typeof pickResourcesForSlot>>;
  try {
    newSlot = await pickResourcesForSlot(existing.serviceId, input.newStartsAt);
  } catch (err) {
    await restoreAllocs();
    throw err;
  }
  if (!newSlot) {
    await restoreAllocs();
    throw new Error("slot_unavailable");
  }

  // Restaurant-modus: hvis bookingen var koblet til et bord, sjekk at
  // bordet også er ledig i det nye vinduet.
  if (existing.tableId) {
    const newEnd = newSlot.endsAt;
    const conflicts = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.tableId, existing.tableId),
          sql`${bookings.id} <> ${existing.id}`,
          sql`${bookings.status} IN ('pending', 'confirmed')`,
          lt(bookings.scheduledFor, newEnd),
          gt(bookings.endAt, input.newStartsAt),
        ),
      )
      .limit(1);
    if (conflicts.length > 0) {
      await restoreAllocs();
      throw new Error("table_reserved");
    }
  }

  const occupyFrom = new Date(input.newStartsAt.getTime() - svc.bufferBeforeMinutes * 60 * 1000);
  const occupyTo = new Date(newSlot.endsAt.getTime() + svc.bufferAfterMinutes * 60 * 1000);

  const updated = await db.transaction(async (tx) => {
    await tx
      .delete(bookingResourceAllocations)
      .where(eq(bookingResourceAllocations.bookingId, existing.id));
    if (newSlot.resourceIds.length > 0) {
      await tx.insert(bookingResourceAllocations).values(
        newSlot.resourceIds.map((rid) => ({
          bookingId: existing.id,
          resourceId: rid,
          allocatedFrom: occupyFrom,
          allocatedTo: occupyTo,
        })),
      );
    }
    const [row] = await tx
      .update(bookings)
      .set({
        scheduledFor: input.newStartsAt,
        endAt: newSlot.endsAt,
        rescheduledCount: (existing.rescheduledCount ?? 0) + 1,
        rescheduledAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, existing.id))
      .returning();
    return row;
  });

  invalidateAvailabilityCache({ serviceId: existing.serviceId });
  logger.info(TAG, `Booking ${existing.id} flyttet til ${input.newStartsAt.toISOString()}`);

  // Eksterne kalender-events: slett og re-push i bakgrunnen.
  void (async () => {
    try {
      await removeBookingFromCalendars(existing.id);
      await pushBookingToCalendars(existing.id);
    } catch (err) {
      logger.warn(TAG, "Calendar-resync etter reschedule feilet", {
        bookingId: existing.id,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  })();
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
