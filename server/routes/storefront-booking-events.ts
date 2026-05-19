// Task #2298 — Public storefront-API for booking + events.
//
// Endepunkter (alle på `/api/v1/...` for konsistens med eksisterende
// storefront-API). `frontId` er PÅKREVD på listings for å hindre
// cross-tenant lekkasje.
//
//   GET    /api/v1/services?frontId=...
//   GET    /api/v1/services/:id/availability?from=YYYY-MM-DD&to=YYYY-MM-DD
//   POST   /api/v1/bookings/payment-intent     (deposit/full Stripe-prepayment)
//   POST   /api/v1/bookings
//   POST   /api/v1/bookings/:id/cancel?token=...
//   POST   /api/v1/bookings/:id/confirm?token=...
//   GET    /api/v1/bookings/:id/confirm?token=...      (1-klikks fra e-post)
//   GET    /api/v1/bookings/:id/cancel?token=...       (1-klikks fra e-post)
//   GET    /api/v1/events?frontId=...
//   GET    /api/v1/events/:id?frontId=...
//   POST   /api/v1/events/:id/tickets/payment-intent
//   POST   /api/v1/events/:id/tickets

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db";
import { asyncHandler, publicLimiter } from "./shared";
import {
  services,
  events,
  ticketTypes,
  tickets,
  bookingAutoRefunds,
  restaurantTables,
  restaurantMenuItems,
  bookings,
} from "@shared/schema";
import { lt, gt, inArray } from "drizzle-orm";
import { restaurantBookingInput, intakeData as intakeDataSchema } from "@shared/contracts/storefront-v1";
import { computeAvailableSlots } from "../services/booking/availability";
import { createBooking, confirmBooking, cancelBooking, rescheduleBooking } from "../services/booking/bookings";
import { createBookingPaymentIntent, refundPaymentIntentIfCharged } from "../services/booking/payments";
import { buildBookingIcs } from "../services/booking/ics";
import { verifyBookingLink } from "../services/booking/signed-links";
import { logger } from "../logger";
import { issueTicketsForIntent } from "../services/events/tickets";
import { sendTicketConfirmationEmail } from "../services/events/ticket-email";
import { autoRefunds } from "@shared/schema";
import { sendAutoRefundEmail } from "../email";

// Task #2544 — Hvis booking/billett-utstedelse feiler ETTER vellykket
// Stripe-betaling skal vi automatisk refundere kunden i stedet for å
// la dem sitte med belastet kort + supportref. Disse feil-kodene skal
// IKKE trigge refusjon (enten ble kunden ikke belastet, betalingen
// hører til en annen ressurs, eller billetter er allerede utstedt
// for den intent-en).
const REFUND_SKIP_PREFIXES = [
  "payment_required",
  "payment_not_completed",
  "payment_amount_too_low",
  "payment_metadata_mismatch",
  "payment_intent_already_consumed",
  "invalid_payment_intent",
  "stripe_not_configured",
  "amount_must_be_positive",
];

function shouldAutoRefund(errorMessage: string): boolean {
  return !REFUND_SKIP_PREFIXES.some((p) => errorMessage === p || errorMessage.startsWith(`${p}:`));
}

interface RefundedFailurePayload {
  error: string;
  refunded: boolean;
  refundedAmountOre?: number;
  refundId?: string;
  refundReason?: string;
  message?: string;
}

async function buildPostPaymentFailureResponse(
  intentId: string,
  originalError: string,
  metadata: Record<string, string>,
  contact?: { email?: string | null; name?: string | null },
): Promise<RefundedFailurePayload> {
  const result = await refundPaymentIntentIfCharged(intentId, {
    ...metadata,
    original_error: originalError,
  });
  // Task #2616 — persistér auto-refusjons-hendelsen til
  // `booking_auto_refunds` slik at drift kan revidere i admin-UI selv
  // når logger-rotasjonen har skylt warn/info-meldingene. Fail-soft:
  // en feil her skal ALDRI hindre selve refund-flyten/respons-utgivelsen.
  try {
    const kind = metadata.kind ?? "unknown";
    const service: "booking" | "ticket" | "unknown" =
      kind === "booking_prepayment" ? "booking" : kind === "ticket_purchase" ? "ticket" : "unknown";
    const resourceId =
      service === "booking"
        ? metadata.serviceId ?? null
        : service === "ticket"
          ? metadata.eventId ?? null
          : null;
    await db.insert(bookingAutoRefunds).values({
      tenantId: metadata.tenantId ?? null,
      frontId: metadata.frontId ?? null,
      service,
      eventKind: kind,
      resourceId,
      stripePaymentIntentId: intentId,
      refundStatus: result.reason,
      refunded: result.refunded,
      refundId: result.refundId ?? null,
      amountOre: result.amountOre ?? null,
      intentStatus: result.intentStatus ?? null,
      originalError,
      refundError: result.error ?? null,
      metadata,
    });
  } catch (persistErr: unknown) {
    logger.error("StorefrontBookingEvents", "Klarte ikke å persistere booking_auto_refund-rad", {
      intentId,
      error: persistErr instanceof Error ? persistErr.message : String(persistErr),
    });
  }
  if (result.refunded) {
    logger.warn("StorefrontBookingEvents", "Auto-refundert etter feil", {
      intentId,
      originalError,
      refundReason: result.reason,
      ...metadata,
    });
    // Task #2615 — persistér refusjonen så kunden ser den på Min Side.
    // Fail-soft: hvis insert feiler logger vi og går videre med å gi
    // kunden refunded-svaret som før.
    if (result.amountOre && result.amountOre > 0) {
      try {
        await db.insert(autoRefunds).values({
          tenantId: metadata.tenantId || null,
          frontId: metadata.frontId || null,
          kind: metadata.kind || "unknown",
          stripePaymentIntentId: intentId,
          stripeRefundId: result.refundId || null,
          reason: result.reason,
          amountOre: result.amountOre,
          currency: "nok",
          originalError,
          contactEmail: contact?.email ? contact.email.trim().toLowerCase() : null,
          metadata,
        }).onConflictDoNothing({ target: autoRefunds.stripePaymentIntentId });
      } catch (err) {
        logger.error("StorefrontBookingEvents", "Kunne ikke persistere auto-refusjon", {
          intentId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      // Fire-and-forget kvitterings-e-post. Sender ikke hvis Resend ikke
      // er koblet på (dev) — feilen er logget i communication_logs.
      if (contact?.email) {
        void sendAutoRefundEmail({
          to: contact.email,
          firstName: contact.name || null,
          amountOre: result.amountOre,
          currency: "nok",
          kind: metadata.kind || "unknown",
          reason: result.reason,
          intentId,
          frontId: metadata.frontId || null,
        }).catch((e) => logger.error("StorefrontBookingEvents", "Auto-refund email failed", {
          intentId, error: String(e),
        }));
      }
    }
    return {
      error: originalError,
      refunded: true,
      refundedAmountOre: result.amountOre,
      refundId: result.refundId,
      refundReason: result.reason,
      message:
        "Vi kunne dessverre ikke fullføre bestillingen, så betalingen er refundert automatisk. Du skal se beløpet tilbake på kortet i løpet av noen virkedager. Du finner refusjonen igjen på Min side.",
    };
  }
  logger.error("StorefrontBookingEvents", "Kunne ikke auto-refundere etter feil", {
    intentId,
    originalError,
    refundReason: result.reason,
    refundError: result.error,
    ...metadata,
  });
  return {
    error: originalError,
    refunded: false,
    refundReason: result.reason,
    message:
      "Vi kunne ikke fullføre bestillingen. Kontakt support og oppgi referanse " +
      intentId +
      " så hjelper vi deg med refundering.",
  };
}

export function registerStorefrontBookingEventsRoutes(app: Express): void {
  // ----- Services list (public, krever frontId for å unngå tenant-lekkasje) -----
  app.get(
    "/api/v1/services",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : null;
      if (!frontId) return res.status(400).json({ error: "frontId_required" });
      const rows = await db
        .select()
        .from(services)
        .where(and(eq(services.isActive, true), eq(services.frontId, frontId)))
        .orderBy(asc(services.name));
      res.json({
        services: rows.map((s) => ({
          id: s.id,
          slug: s.slug,
          name: s.name,
          description: s.description,
          durationMinutes: s.durationMinutes,
          priceOre: s.priceOre,
          depositOre: s.depositOre,
          paymentMode: s.paymentMode,
          category: s.category,
          intakeFields: Array.isArray(s.intakeFields) ? s.intakeFields : [],
          cancelDeadlineHours: s.cancelDeadlineHours,
          holdCardForNoShow: s.holdCardForNoShow,
        })),
      });
    }),
  );

  app.get(
    "/api/v1/services/:id/availability",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const from = String(req.query.from || "");
      const to = String(req.query.to || from);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
        return res.status(400).json({ error: "from required (YYYY-MM-DD)" });
      }
      // frontId-filter: fail-closed — påkrevd og MÅ matche tjenestens front.
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : "";
      if (!frontId) return res.status(400).json({ error: "frontId_required" });
      const [svc] = await db.select().from(services).where(eq(services.id, req.params.id)).limit(1);
      if (!svc || !svc.isActive) return res.status(404).json({ error: "not_found" });
      if (svc.frontId !== frontId) return res.status(404).json({ error: "not_found" });
      const slots = await computeAvailableSlots({
        serviceId: req.params.id,
        fromDateIso: from,
        toDateIso: /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : from,
      });
      res.json({
        slots: slots.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt })),
      });
    }),
  );

  // Task #2789 — Restaurant-options: bord-status + meny pr service.
  // Klienten sender ?startsAt&partySize&seatingMinutes for å få markert
  // hvilke bord som er reservert i det aktuelle tidsvinduet. Hvis
  // servicen ikke har bord registrert returnerer vi `tables: []` slik
  // at storefronten faller tilbake til standard (ikke-restaurant)-flyt.
  app.get(
    "/api/v1/services/:id/restaurant-options",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : "";
      if (!frontId) return res.status(400).json({ error: "frontId_required" });
      const [svc] = await db
        .select()
        .from(services)
        .where(eq(services.id, req.params.id))
        .limit(1);
      if (!svc || !svc.isActive) return res.status(404).json({ error: "not_found" });
      if (svc.frontId !== frontId) return res.status(404).json({ error: "not_found" });

      const startsAtRaw = typeof req.query.startsAt === "string" ? req.query.startsAt : "";
      const startsAt = startsAtRaw ? new Date(startsAtRaw) : null;
      const seatingMinutes = Number(req.query.seatingMinutes) || svc.durationMinutes;

      const allTables = await db
        .select()
        .from(restaurantTables)
        .where(
          and(eq(restaurantTables.serviceId, svc.id), eq(restaurantTables.isActive, true)),
        )
        .orderBy(asc(restaurantTables.name));

      let reservedIds = new Set<string>();
      if (startsAt && !Number.isNaN(startsAt.getTime()) && allTables.length > 0) {
        const endAt = new Date(startsAt.getTime() + seatingMinutes * 60 * 1000);
        const ids = allTables.map((t) => t.id);
        const conflicts = await db
          .select({ tableId: bookings.tableId })
          .from(bookings)
          .where(
            and(
              inArray(bookings.tableId, ids),
              sql`${bookings.status} IN ('pending', 'confirmed')`,
              lt(bookings.scheduledFor, endAt),
              gt(bookings.endAt, startsAt),
            ),
          );
        reservedIds = new Set(conflicts.map((c) => c.tableId).filter((x): x is string => !!x));
      }

      const menu = await db
        .select()
        .from(restaurantMenuItems)
        .where(
          and(
            eq(restaurantMenuItems.serviceId, svc.id),
            eq(restaurantMenuItems.isActive, true),
          ),
        )
        .orderBy(asc(restaurantMenuItems.sortOrder), asc(restaurantMenuItems.name));

      res.json({
        tables: allTables.map((t) => ({
          id: t.id,
          name: t.name,
          seats: t.seats,
          shape: t.shape,
          posX: t.posX,
          posY: t.posY,
          status: reservedIds.has(t.id) ? "reserved" : "available",
        })),
        menu: menu.map((m) => ({
          id: m.id,
          slug: m.slug,
          name: m.name,
          description: m.description,
          priceOre: m.priceOre,
          category: m.category,
          allergens: Array.isArray(m.allergens) ? m.allergens : [],
          sortOrder: m.sortOrder,
        })),
      });
    }),
  );

  // ----- Stripe-config for storefront (publishable key) -----
  // Storefront-pagene laster Stripe.js via CDN og trenger publishable
  // key. Public/anon-data, så ingen auth.
  app.get(
    "/api/v1/storefront/stripe-config",
    publicLimiter,
    asyncHandler(async (_req: Request, res: Response) => {
      res.json({
        publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || process.env.VITE_STRIPE_PUBLISHABLE_KEY || null,
      });
    }),
  );

  // ----- Booking-prepayment (Stripe PaymentIntent) -----
  const intentSchema = z.object({ serviceId: z.string().min(1), frontId: z.string().min(1) });
  app.post(
    "/api/v1/bookings/payment-intent",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const body = intentSchema.parse(req.body);
        const [svc] = await db.select().from(services).where(eq(services.id, body.serviceId)).limit(1);
        if (!svc || !svc.isActive) return res.status(404).json({ error: "not_found" });
        // Fail-closed cross-front: tjenesten må tilhøre den opplyste fronten.
        if (svc.frontId !== body.frontId) return res.status(404).json({ error: "not_found" });
        if (svc.paymentMode === "on_site") {
          return res.status(400).json({ error: "service_does_not_require_prepayment" });
        }
        const amount = svc.paymentMode === "full" ? svc.priceOre : (svc.depositOre || svc.priceOre);
        if (amount <= 0) return res.status(400).json({ error: "service_has_no_price" });
        // Task #2875 — Hvis tjenesten markerer `holdCardForNoShow` lager
        // vi en hold-intent (manual capture) i stedet for å belaste med
        // én gang. Beløpet fanges først ved no-show.
        const intent = await createBookingPaymentIntent({
          amountOre: amount,
          description: `Forhåndsbetaling: ${svc.name}`,
          metadata: { kind: "booking_prepayment", serviceId: svc.id, tenantId: svc.tenantId },
          holdOnly: !!svc.holdCardForNoShow,
        });
        res.json(intent);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  const createBookingSchema = z.object({
    serviceId: z.string().min(1),
    frontId: z.string().min(1),
    startsAt: z.string().min(1),
    contactName: z.string().min(1).max(200),
    contactEmail: z.string().email(),
    contactPhone: z.string().max(40).optional().nullable(),
    notes: z.string().max(2000).optional().nullable(),
    stripePaymentIntentId: z.string().optional().nullable(),
    // Task #2789 — Restaurant-tillegg (valgfritt). Når satt validerer
    // backend at bordet finnes, ikke er reservert og tilhører servicen,
    // og lagrer menyforhåndsbestillingen atomisk med bookingen.
    restaurant: restaurantBookingInput.optional(),
    // Task #2875 — Bransje-template intake-svar (frittstående objekt).
    intakeData: intakeDataSchema.optional(),
  });

  app.post(
    "/api/v1/bookings",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const body = createBookingSchema.parse(req.body);
        // Fail-closed cross-front: verifiser at tjenesten tilhører fronten
        // FØR vi forsøker å opprette booking (som ellers ville bundet
        // booking til feil front).
        const [svc] = await db.select({ frontId: services.frontId, tenantId: services.tenantId }).from(services).where(eq(services.id, body.serviceId)).limit(1);
        if (!svc || svc.frontId !== body.frontId) return res.status(404).json({ error: "not_found" });
        try {
          const created = await createBooking({
            serviceId: body.serviceId,
            startsAt: new Date(body.startsAt),
            contactName: body.contactName,
            contactEmail: body.contactEmail,
            contactPhone: body.contactPhone,
            notes: body.notes,
            stripePaymentIntentId: body.stripePaymentIntentId,
            restaurant: body.restaurant
              ? {
                  tableId: body.restaurant.tableId,
                  partySize: body.restaurant.partySize,
                  seatingMinutes: body.restaurant.seatingMinutes,
                  menuPreorders: body.restaurant.menuPreorders,
                }
              : undefined,
            intakeData: body.intakeData ?? null,
          });
          res.json({
            booking: {
              id: created.id,
              scheduledFor: created.scheduledFor,
              endAt: created.endAt,
              status: created.status,
              confirmToken: created.confirmToken,
              cancelToken: created.cancelToken,
              rescheduleToken: created.rescheduleToken,
            },
          });
        } catch (innerErr: unknown) {
          const msg = innerErr instanceof Error ? innerErr.message : String(innerErr);
          // Task #2544 — auto-refund hvis betaling lyktes men booking
          // feilet (validering, race, slot tatt etc.).
          if (body.stripePaymentIntentId && shouldAutoRefund(msg)) {
            const payload = await buildPostPaymentFailureResponse(
              body.stripePaymentIntentId,
              msg,
              {
                kind: "booking_prepayment",
                serviceId: body.serviceId,
                frontId: body.frontId,
                tenantId: svc.tenantId,
              },
              { email: body.contactEmail, name: body.contactName },
            );
            return res.status(409).json(payload);
          }
          throw innerErr;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(400).json({ error: msg });
      }
    }),
  );

  // 1-klikks bekreft/avbestill fra e-post — støtter både GET (lenke i
  // mail) og POST (programmatisk klient).
  const handleConfirm = asyncHandler(async (req: Request, res: Response) => {
    const token = String(req.query.token || req.body?.token || "");
    try {
      const updated = await confirmBooking(req.params.id, token);
      if (req.method === "GET") {
        res.type("html").send(
          `<html><body style="font-family:system-ui;padding:40px;text-align:center"><h2>Time bekreftet</h2><p>Vi sees ${updated.scheduledFor.toLocaleString("nb-NO")}.</p></body></html>`,
        );
      } else {
        res.json({ booking: updated });
      }
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.get("/api/v1/bookings/:id/confirm", publicLimiter, handleConfirm);
  app.post("/api/v1/bookings/:id/confirm", publicLimiter, handleConfirm);

  const handleCancel = asyncHandler(async (req: Request, res: Response) => {
    const rawToken = String(req.query.token || req.body?.token || "");
    const sig = String(req.query.sig || req.body?.sig || "");
    if (!rawToken && !sig) return res.status(400).json({ error: "missing_credential" });
    // Task #2875 — Aksepterer enten random `cancelToken` (legacy) eller
    // signert HMAC-token via `sig`. Hvis `sig` validerer for denne
    // bookingen henter vi `cancelToken` fra rad'en og bruker den.
    let token = rawToken;
    if (!token && sig) {
      const verified = verifyBookingLink(sig, "cancel");
      if (!verified.ok) return res.status(400).json({ error: `invalid_signature:${verified.reason}` });
      if (verified.payload.bookingId !== req.params.id) {
        return res.status(400).json({ error: "booking_mismatch" });
      }
      const [b] = await db
        .select({ cancelToken: bookings.cancelToken })
        .from(bookings)
        .where(eq(bookings.id, req.params.id))
        .limit(1);
      token = b?.cancelToken ?? "";
    }
    try {
      const updated = await cancelBooking(req.params.id, { byToken: token, reason: "customer_cancelled" });
      if (req.method === "GET") {
        res.type("html").send(
          `<html><body style="font-family:system-ui;padding:40px;text-align:center"><h2>Time avbestilt</h2><p>Velkommen tilbake en annen gang.</p></body></html>`,
        );
      } else {
        res.json({ booking: updated });
      }
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.get("/api/v1/bookings/:id/cancel", publicLimiter, handleCancel);
  app.post("/api/v1/bookings/:id/cancel", publicLimiter, handleCancel);

  // Task #2875 — Last ned .ics for booking. Krever enten random
  // `confirmToken`/`cancelToken` (begge regnes som "kjenner-til-
  // bookingen") eller signert HMAC-token. Vi vil ikke at hvem som helst
  // med UUID-en skal kunne laste ned kalender-svar med kontakt-info.
  app.get(
    "/api/v1/bookings/:id/ics",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const token = String(req.query.token || "");
      const sig = String(req.query.sig || "");
      const [b] = await db.select().from(bookings).where(eq(bookings.id, req.params.id)).limit(1);
      if (!b) return res.status(404).json({ error: "not_found" });
      let ok = false;
      if (token && (token === b.confirmToken || token === b.cancelToken || token === b.rescheduleToken)) {
        ok = true;
      } else if (sig) {
        for (const action of ["confirm", "cancel", "reschedule"] as const) {
          const v = verifyBookingLink(sig, action);
          if (v.ok && v.payload.bookingId === b.id) {
            ok = true;
            break;
          }
        }
      }
      if (!ok) return res.status(403).json({ error: "forbidden" });
      const [svc] = await db.select().from(services).where(eq(services.id, b.serviceId)).limit(1);
      if (!svc) return res.status(404).json({ error: "service_missing" });
      let tableName: string | null = null;
      if (b.tableId) {
        const [t] = await db
          .select({ name: restaurantTables.name })
          .from(restaurantTables)
          .where(eq(restaurantTables.id, b.tableId))
          .limit(1);
        tableName = t?.name ?? null;
      }
      const ics = buildBookingIcs({
        booking: b,
        service: svc,
        organizerEmail: process.env.SHIPPING_FROM_EMAIL || process.env.ADMIN_EMAIL || null,
        location: tableName,
      });
      res
        .type("text/calendar; charset=utf-8")
        .setHeader("Content-Disposition", `attachment; filename="booking-${b.id}.ics"`)
        .send(ics);
    }),
  );

  // Task #2875 — Public lookup som storefront (Reschedule.tsx) bruker for
  // å hente bookingens serviceId + nåværende tidspunkt før den viser
  // ledige tider. Krever token/sig som verifiserer at kalleren faktisk
  // har lenken — vi vil ikke eksponere serviceId for vilkårlige UUID-er.
  app.get(
    "/api/v1/bookings/:id/lookup",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const token = String(req.query.token || "");
      const sig = String(req.query.sig || "");
      const [b] = await db
        .select({
          id: bookings.id,
          serviceId: bookings.serviceId,
          scheduledFor: bookings.scheduledFor,
          endAt: bookings.endAt,
          confirmToken: bookings.confirmToken,
          cancelToken: bookings.cancelToken,
          rescheduleToken: bookings.rescheduleToken,
        })
        .from(bookings)
        .where(eq(bookings.id, req.params.id))
        .limit(1);
      if (!b) return res.status(404).json({ error: "not_found" });
      let ok = false;
      if (
        token &&
        (token === b.confirmToken ||
          token === b.cancelToken ||
          token === b.rescheduleToken)
      ) {
        ok = true;
      } else if (sig) {
        for (const action of ["confirm", "cancel", "reschedule"] as const) {
          const v = verifyBookingLink(sig, action);
          if (v.ok && v.payload.bookingId === b.id) {
            ok = true;
            break;
          }
        }
      }
      if (!ok) return res.status(403).json({ error: "forbidden" });
      res.json({
        booking: {
          id: b.id,
          serviceId: b.serviceId,
          scheduledFor: b.scheduledFor,
          endAt: b.endAt,
        },
      });
    }),
  );

  // Task #2875 — Endre/flytte tid. Storefront sender enten random
  // `rescheduleToken` (?token=) eller signert HMAC (?sig=). På POST
  // forventer vi `{ newStartsAt }` i body.
  const rescheduleSchema = z.object({ newStartsAt: z.string().min(1) });
  const handleReschedule = asyncHandler(async (req: Request, res: Response) => {
    const rawToken = String(req.query.token || req.body?.token || "");
    const sig = String(req.query.sig || req.body?.sig || "");
    if (!rawToken && !sig) return res.status(400).json({ error: "missing_credential" });
    if (req.method === "GET") {
      // GET = lenke fra e-post → redirect til storefront-side med tokens.
      const qs = new URLSearchParams();
      if (rawToken) qs.set("token", rawToken);
      if (sig) qs.set("sig", sig);
      qs.set("booking", req.params.id);
      return res.redirect(`/booking/endre?${qs.toString()}`);
    }
    let token = rawToken;
    if (!token && sig) {
      const verified = verifyBookingLink(sig, "reschedule");
      if (!verified.ok) return res.status(400).json({ error: `invalid_signature:${verified.reason}` });
      if (verified.payload.bookingId !== req.params.id) {
        return res.status(400).json({ error: "booking_mismatch" });
      }
      const [b] = await db
        .select({ rescheduleToken: bookings.rescheduleToken })
        .from(bookings)
        .where(eq(bookings.id, req.params.id))
        .limit(1);
      token = b?.rescheduleToken ?? "";
    }
    try {
      const parsed = rescheduleSchema.parse(req.body);
      const newDate = new Date(parsed.newStartsAt);
      if (Number.isNaN(newDate.getTime())) throw new Error("invalid_date");
      const updated = await rescheduleBooking({
        bookingId: req.params.id,
        newStartsAt: newDate,
        byToken: token,
      });
      res.json({
        booking: {
          id: updated.id,
          scheduledFor: updated.scheduledFor,
          endAt: updated.endAt,
          status: updated.status,
          rescheduledCount: updated.rescheduledCount,
        },
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.get("/api/v1/bookings/:id/reschedule", publicLimiter, handleReschedule);
  app.post("/api/v1/bookings/:id/reschedule", publicLimiter, handleReschedule);

  // ----- Events (frontId påkrevd for listings) -----
  app.get(
    "/api/v1/events",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : null;
      if (!frontId) return res.status(400).json({ error: "frontId_required" });
      const rows = await db
        .select()
        .from(events)
        .where(
          and(
            eq(events.status, "published"),
            gte(events.startsAt, new Date()),
            eq(events.frontId, frontId),
          ),
        )
        .orderBy(asc(events.startsAt));
      res.json({ events: rows });
    }),
  );

  app.get(
    "/api/v1/events/:id",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      // frontId-filter: fail-closed — påkrevd og MÅ matche eventets front.
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : "";
      if (!frontId) return res.status(400).json({ error: "frontId_required" });
      const [ev] = await db.select().from(events).where(eq(events.id, req.params.id)).limit(1);
      if (!ev || ev.status !== "published") return res.status(404).json({ error: "not_found" });
      if (ev.frontId !== frontId) return res.status(404).json({ error: "not_found" });
      const types = await db
        .select()
        .from(ticketTypes)
        .where(and(eq(ticketTypes.eventId, ev.id), eq(ticketTypes.isActive, true)))
        .orderBy(asc(ticketTypes.priceOre));
      res.json({
        event: ev,
        ticketTypes: types.map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          priceOre: t.priceOre,
          remaining: t.maxQuantity > 0 ? Math.max(0, t.maxQuantity - t.soldQuantity) : null,
        })),
      });
    }),
  );

  // ----- Ticket-prepayment (Stripe PaymentIntent) -----
  const ticketIntentSchema = z.object({
    ticketTypeId: z.string().min(1),
    frontId: z.string().min(1),
    quantity: z.number().int().min(1).max(10).default(1),
  });
  app.post(
    "/api/v1/events/:id/tickets/payment-intent",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const body = ticketIntentSchema.parse(req.body);
        const [tt] = await db.select().from(ticketTypes).where(eq(ticketTypes.id, body.ticketTypeId)).limit(1);
        if (!tt || tt.eventId !== req.params.id) return res.status(404).json({ error: "not_found" });
        if (!tt.isActive || tt.priceOre <= 0) {
          return res.status(400).json({ error: "ticket_type_not_payable" });
        }
        const [ev] = await db.select().from(events).where(eq(events.id, tt.eventId)).limit(1);
        if (!ev || ev.status !== "published") return res.status(404).json({ error: "not_found" });
        // Fail-closed cross-front: eventet må tilhøre den opplyste fronten.
        if (ev.frontId !== body.frontId) return res.status(404).json({ error: "not_found" });
        const intent = await createBookingPaymentIntent({
          amountOre: tt.priceOre * body.quantity,
          description: `${ev.name} (${body.quantity}x ${tt.name})`,
          metadata: {
            kind: "ticket_purchase",
            ticketTypeId: tt.id,
            eventId: ev.id,
            tenantId: ev.tenantId,
            quantity: String(body.quantity),
          },
        });
        res.json(intent);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  const buyTicketSchema = z.object({
    ticketTypeId: z.string().min(1),
    frontId: z.string().min(1),
    holderName: z.string().min(1).max(200),
    holderEmail: z.string().email(),
    quantity: z.number().int().min(1).max(10).default(1),
    stripePaymentIntentId: z.string().optional().nullable(),
  });

  // Task #2490 — Min-side ticket-oppslag. Klienten oppgir billett-id +
  // qrToken som "kvittering"; vi returnerer billett-detaljer slik at
  // /min-side/billetter/:id kan vise QR-koden i nettleser. qrToken er
  // hemmelig nok til å fungere som lese-token.
  // QR-PNG render — first-party slik at `qrToken` ikke sendes til
  // tredjeparts QR-tjenester. Kun synlig med riktig token.
  // PDF-billett download — first-party. Returnerer en A4-PDF med QR
  // for billetten. Kun synlig med riktig token.
  app.get(
    "/api/v1/tickets/:id/pdf",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const token = String(req.query.token || "");
      if (!token) return res.status(400).json({ error: "token_required" });
      const [t] = await db.select().from(tickets).where(eq(tickets.id, req.params.id)).limit(1);
      if (!t || t.qrToken !== token) return res.status(404).json({ error: "not_found" });
      const [ev] = await db.select().from(events).where(eq(events.id, t.eventId)).limit(1);
      const [tt] = await db.select().from(ticketTypes).where(eq(ticketTypes.id, t.ticketTypeId)).limit(1);
      if (!ev) return res.status(404).json({ error: "not_found" });
      const { renderTicketsPdf } = await import("../services/events/ticket-pdf");
      const pdf = await renderTicketsPdf([
        {
          eventName: ev.name,
          eventStartsAt: ev.startsAt,
          venueName: ev.venueName,
          ticketTypeName: tt?.name ?? "Billett",
          holderName: t.holderName,
          qrToken: t.qrToken,
          ticketId: t.id,
        },
      ]);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="billett-${t.id.slice(0, 8)}.pdf"`);
      res.setHeader("Cache-Control", "private, max-age=300");
      res.send(pdf);
    }),
  );

  app.get(
    "/api/v1/tickets/:id/qr.png",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const token = String(req.query.token || "");
      if (!token) return res.status(400).json({ error: "token_required" });
      const [t] = await db.select().from(tickets).where(eq(tickets.id, req.params.id)).limit(1);
      if (!t || t.qrToken !== token) return res.status(404).json({ error: "not_found" });
      const QR = await import("qrcode");
      const png = await QR.toBuffer(t.qrToken, { type: "png", width: 320, margin: 1 });
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "private, max-age=300");
      res.send(png);
    }),
  );

  app.get(
    "/api/v1/tickets/:id",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const token = String(req.query.token || "");
      if (!token) return res.status(400).json({ error: "token_required" });
      const [t] = await db.select().from(tickets).where(eq(tickets.id, req.params.id)).limit(1);
      if (!t || t.qrToken !== token) return res.status(404).json({ error: "not_found" });
      const [ev] = await db.select().from(events).where(eq(events.id, t.eventId)).limit(1);
      const [tt] = await db.select().from(ticketTypes).where(eq(ticketTypes.id, t.ticketTypeId)).limit(1);
      res.json({
        ticket: {
          id: t.id,
          qrToken: t.qrToken,
          status: t.status,
          holderName: t.holderName,
          holderEmail: t.holderEmail,
          eventName: ev?.name ?? "",
          eventStartsAt: ev?.startsAt ?? null,
          venueName: ev?.venueName ?? null,
          ticketTypeName: tt?.name ?? "",
        },
      });
    }),
  );

  app.post(
    "/api/v1/events/:id/tickets",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const body = buyTicketSchema.parse(req.body);
        // Verifiser at ticket-type tilhører event-id i URL (hindrer at
        // man bruker en intent for et annet event).
        const [tt] = await db.select().from(ticketTypes).where(eq(ticketTypes.id, body.ticketTypeId)).limit(1);
        if (!tt || tt.eventId !== req.params.id) return res.status(404).json({ error: "not_found" });
        // Fail-closed cross-front: eventet må tilhøre den opplyste fronten.
        const [evCheck] = await db.select({ frontId: events.frontId, tenantId: events.tenantId }).from(events).where(eq(events.id, tt.eventId)).limit(1);
        if (!evCheck || evCheck.frontId !== body.frontId) return res.status(404).json({ error: "not_found" });
        try {
          // Purchase-level utstedelse: verifiserer ÉN intent for
          // amount >= priceOre * quantity og hindrer at samme intent
          // gjenbrukes for å lage flere billetter.
          const issued = await issueTicketsForIntent({
            ticketTypeId: body.ticketTypeId,
            holderName: body.holderName,
            holderEmail: body.holderEmail,
            quantity: body.quantity,
            stripePaymentIntentId: body.stripePaymentIntentId ?? null,
          });
          // Task #2490 — fail-soft QR-bekreftelse på e-post.
          const [ev] = await db.select().from(events).where(eq(events.id, req.params.id)).limit(1);
          if (ev) {
            void sendTicketConfirmationEmail({
              to: body.holderEmail,
              holderName: body.holderName,
              eventName: ev.name,
              eventStartsAt: ev.startsAt,
              venueName: ev.venueName,
              tickets: issued.map((t) => ({ id: t.id, qrToken: t.qrToken })),
            });
          }
          res.json({
            tickets: issued.map((t) => ({ id: t.id, qrToken: t.qrToken, status: t.status })),
          });
        } catch (innerErr: unknown) {
          const msg = innerErr instanceof Error ? innerErr.message : String(innerErr);
          // Task #2544 — auto-refund hvis billett-utstedelsen feiler
          // etter vellykket Stripe-betaling (kapasitet, race, etc.).
          if (body.stripePaymentIntentId && shouldAutoRefund(msg)) {
            const payload = await buildPostPaymentFailureResponse(
              body.stripePaymentIntentId,
              msg,
              {
                kind: "ticket_purchase",
                ticketTypeId: body.ticketTypeId,
                eventId: req.params.id,
                frontId: body.frontId,
                tenantId: evCheck.tenantId,
                quantity: String(body.quantity),
              },
              { email: body.holderEmail, name: body.holderName },
            );
            return res.status(409).json(payload);
          }
          throw innerErr;
        }
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );
}
