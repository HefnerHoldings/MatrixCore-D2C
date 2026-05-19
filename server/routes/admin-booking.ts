// Task #2298 — Admin-API for booking-modulen.
//
// Endepunkter:
//   GET    /api/admin/booking/resources
//   POST   /api/admin/booking/resources
//   PUT    /api/admin/booking/resources/:id
//   DELETE /api/admin/booking/resources/:id
//   PUT    /api/admin/booking/resources/:id/schedule        (overskriv ukentlig)
//   POST   /api/admin/booking/resources/:id/overrides
//   DELETE /api/admin/booking/resources/:id/overrides/:oid
//
//   GET    /api/admin/booking/services
//   POST   /api/admin/booking/services
//   PUT    /api/admin/booking/services/:id
//   DELETE /api/admin/booking/services/:id
//   PUT    /api/admin/booking/services/:id/requirements
//
//   GET    /api/admin/booking/bookings?from=&to=
//   POST   /api/admin/booking/bookings                       (manuell/walk-in)
//   POST   /api/admin/booking/bookings/:id/cancel
//   POST   /api/admin/booking/bookings/:id/no-show
//
//   GET    /api/admin/booking/no-show/policy
//   PUT    /api/admin/booking/no-show/policy
//   GET    /api/admin/booking/no-show/customers              (statistikk)
//
// Tenant scope-filtrering: bruker `req.tenantContext.tenantId`. Faller
// tilbake på første tenant i DB hvis kontext mangler (admin-som-superadmin
// uten aktiv org). Dette matcher hvordan admin-multi-tenant.ts oppfører
// seg i dag.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  resources,
  resourceSchedules,
  resourceOverrides,
  services,
  serviceResourceRequirements,
  bookings,
  bookingResourceAllocations,
  bookingNoShowPolicy,
  customerNoShowStats,
  insertResourceSchema,
  insertResourceScheduleSchema,
  insertResourceOverrideSchema,
  insertServiceSchema,
  insertServiceResourceRequirementSchema,
  tenants,
} from "@shared/schema";
import { invalidateAvailabilityCache, computeAvailableSlots } from "../services/booking/availability";
import {
  createBooking,
  cancelBooking,
  markNoShow,
  confirmBooking,
  getOrCreateNoShowPolicy,
  updateNoShowPolicy,
  rescheduleBooking,
} from "../services/booking/bookings";
import { holdOrCancelPaymentIntent } from "../services/booking/payments";

// Tenant-scope-vakter — verifiserer at en ID hører til samme tenant som
// den innloggede admin-brukeren før vi tillater mutasjon. Returnerer
// `false` hvis raden ikke finnes ELLER tilhører en annen tenant.
async function assertResourceTenant(id: string, tenantId: string): Promise<boolean> {
  const [r] = await db.select({ id: resources.id }).from(resources)
    .where(and(eq(resources.id, id), eq(resources.tenantId, tenantId)));
  return !!r;
}
async function assertServiceTenant(id: string, tenantId: string): Promise<boolean> {
  const [r] = await db.select({ id: services.id }).from(services)
    .where(and(eq(services.id, id), eq(services.tenantId, tenantId)));
  return !!r;
}
async function assertBookingTenant(id: string, tenantId: string): Promise<boolean> {
  const [r] = await db.select({ id: bookings.id }).from(bookings)
    .where(and(eq(bookings.id, id), eq(bookings.tenantId, tenantId)));
  return !!r;
}

const TAG = "AdminBooking";

async function resolveTenantId(req: Request): Promise<string | null> {
  const fromCtx = req.tenantContext?.tenantId;
  if (fromCtx) return fromCtx;
  const [t] = await db.select({ id: tenants.id }).from(tenants).orderBy(asc(tenants.createdAt)).limit(1);
  return t?.id ?? null;
}

const HHMM_RE = /^[0-2][0-9]:[0-5][0-9]$/;

const scheduleEntrySchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  opensAt: z.string().regex(HHMM_RE),
  closesAt: z.string().regex(HHMM_RE),
});

const overrideSchema = insertResourceOverrideSchema
  .extend({
    overrideDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .omit({ resourceId: true });

const requirementSchema = z.object({
  resourceType: z.string().min(1),
  quantity: z.number().int().min(1).max(50),
});

export function registerAdminBookingRoutes(app: Express): void {
  // ---------------- Ressurser ----------------------------------------
  app.get(
    "/api/admin/booking/resources",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ resources: [] });
      const rows = await db
        .select()
        .from(resources)
        .where(eq(resources.tenantId, tenantId))
        .orderBy(asc(resources.name));
      const ids = rows.map((r) => r.id);
      const sch = ids.length
        ? await db.select().from(resourceSchedules).where(inArray(resourceSchedules.resourceId, ids))
        : [];
      const ovs = ids.length
        ? await db.select().from(resourceOverrides).where(inArray(resourceOverrides.resourceId, ids))
        : [];
      res.json({
        resources: rows.map((r) => ({
          ...r,
          schedule: sch.filter((s) => s.resourceId === r.id),
          overrides: ovs.filter((o) => o.resourceId === r.id),
        })),
      });
    }),
  );

  app.post(
    "/api/admin/booking/resources",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const parsed = insertResourceSchema
        .omit({ tenantId: true })
        .parse(req.body);
      const [created] = await db.insert(resources).values({ ...parsed, tenantId }).returning();
      invalidateAvailabilityCache();
      res.json({ resource: created });
    }),
  );

  app.put(
    "/api/admin/booking/resources/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertResourceTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const patch = insertResourceSchema.partial().omit({ tenantId: true }).parse(req.body);
      const [updated] = await db
        .update(resources)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(resources.id, req.params.id), eq(resources.tenantId, tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "not_found" });
      invalidateAvailabilityCache({ resourceId: req.params.id });
      res.json({ resource: updated });
    }),
  );

  app.delete(
    "/api/admin/booking/resources/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertResourceTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      await db.delete(resources)
        .where(and(eq(resources.id, req.params.id), eq(resources.tenantId, tenantId)));
      invalidateAvailabilityCache({ resourceId: req.params.id });
      res.json({ ok: true });
    }),
  );

  app.put(
    "/api/admin/booking/resources/:id/schedule",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertResourceTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const list = z.array(scheduleEntrySchema).parse(req.body?.schedule ?? []);
      await db.transaction(async (tx) => {
        await tx.delete(resourceSchedules).where(eq(resourceSchedules.resourceId, req.params.id));
        if (list.length > 0) {
          await tx.insert(resourceSchedules).values(
            list.map((e) => ({ resourceId: req.params.id, ...e })),
          );
        }
      });
      invalidateAvailabilityCache({ resourceId: req.params.id });
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/admin/booking/resources/:id/overrides",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertResourceTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const parsed = overrideSchema.parse(req.body);
      const [created] = await db
        .insert(resourceOverrides)
        .values({ ...parsed, resourceId: req.params.id })
        .returning();
      invalidateAvailabilityCache({ resourceId: req.params.id });
      res.json({ override: created });
    }),
  );

  app.delete(
    "/api/admin/booking/resources/:id/overrides/:oid",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertResourceTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      await db.delete(resourceOverrides).where(
        and(eq(resourceOverrides.id, req.params.oid), eq(resourceOverrides.resourceId, req.params.id)),
      );
      invalidateAvailabilityCache({ resourceId: req.params.id });
      res.json({ ok: true });
    }),
  );

  // ---------------- Tjenester ----------------------------------------
  app.get(
    "/api/admin/booking/services",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ services: [] });
      const rows = await db
        .select()
        .from(services)
        .where(eq(services.tenantId, tenantId))
        .orderBy(asc(services.name));
      const ids = rows.map((r) => r.id);
      const reqs = ids.length
        ? await db
            .select()
            .from(serviceResourceRequirements)
            .where(inArray(serviceResourceRequirements.serviceId, ids))
        : [];
      res.json({
        services: rows.map((s) => ({
          ...s,
          requirements: reqs.filter((r) => r.serviceId === s.id),
        })),
      });
    }),
  );

  app.post(
    "/api/admin/booking/services",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const parsed = insertServiceSchema.omit({ tenantId: true }).parse(req.body);
      const [created] = await db.insert(services).values({ ...parsed, tenantId }).returning();
      res.json({ service: created });
    }),
  );

  app.put(
    "/api/admin/booking/services/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertServiceTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const patch = insertServiceSchema.partial().omit({ tenantId: true }).parse(req.body);
      const [updated] = await db
        .update(services)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(services.id, req.params.id), eq(services.tenantId, tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "not_found" });
      invalidateAvailabilityCache({ serviceId: req.params.id });
      res.json({ service: updated });
    }),
  );

  app.delete(
    "/api/admin/booking/services/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertServiceTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      await db.delete(services)
        .where(and(eq(services.id, req.params.id), eq(services.tenantId, tenantId)));
      invalidateAvailabilityCache({ serviceId: req.params.id });
      res.json({ ok: true });
    }),
  );

  app.put(
    "/api/admin/booking/services/:id/requirements",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertServiceTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const list = z.array(requirementSchema).parse(req.body?.requirements ?? []);
      await db.transaction(async (tx) => {
        await tx
          .delete(serviceResourceRequirements)
          .where(eq(serviceResourceRequirements.serviceId, req.params.id));
        if (list.length > 0) {
          await tx
            .insert(serviceResourceRequirements)
            .values(list.map((e) => ({ serviceId: req.params.id, ...e })));
        }
      });
      invalidateAvailabilityCache({ serviceId: req.params.id });
      res.json({ ok: true });
    }),
  );

  // ---------------- Bookinger ----------------------------------------
  app.get(
    "/api/admin/booking/bookings",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ bookings: [] });
      const from = typeof req.query.from === "string" ? new Date(req.query.from) : new Date(Date.now() - 7 * 86400000);
      const to = typeof req.query.to === "string" ? new Date(req.query.to) : new Date(Date.now() + 30 * 86400000);
      const rows = await db
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            gte(bookings.scheduledFor, from),
            lte(bookings.scheduledFor, to),
          ),
        )
        .orderBy(asc(bookings.scheduledFor));
      res.json({ bookings: rows });
    }),
  );

  const manualBookingSchema = z.object({
    serviceId: z.string().min(1),
    startsAt: z.string().min(1),
    contactName: z.string().min(1),
    contactEmail: z.string().email(),
    contactPhone: z.string().optional().nullable(),
    customerId: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
  });

  app.post(
    "/api/admin/booking/bookings",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const parsed = manualBookingSchema.parse(req.body);
      // Tenant-scope-vakt: serviceId må tilhøre adminens tenant.
      if (!(await assertServiceTenant(parsed.serviceId, tenantId))) {
        return res.status(404).json({ error: "service_not_found" });
      }
      try {
        const created = await createBooking({
          ...parsed,
          startsAt: new Date(parsed.startsAt),
          enforceTenantId: tenantId,
          // Admin-flow tar betalt på stedet eller manuelt — krev ikke
          // Stripe-prepayment for walk-ins.
          bypassPaymentRequirement: true,
        });
        res.json({ booking: created });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn(TAG, "Manuell booking feilet", { error: msg });
        res.status(400).json({ error: msg });
      }
    }),
  );

  app.post(
    "/api/admin/booking/bookings/:id/confirm",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertBookingTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      try {
        // Admin-bekreftelse omgår token-sjekk i `confirmBooking`.
        const updated = await confirmBooking(req.params.id);
        res.json({ booking: updated });
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  app.post(
    "/api/admin/booking/bookings/:id/cancel",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertBookingTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      try {
        const updated = await cancelBooking(req.params.id, { reason: req.body?.reason ?? "admin_cancelled" });
        res.json({ booking: updated });
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  app.post(
    "/api/admin/booking/bookings/:id/no-show",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertBookingTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      try {
        // Task #2875 — Hvis bookingen er knyttet til en holdt
        // Stripe-intent (manual_capture), capture beløpet som
        // no-show-gebyr. Hvis det IKKE er en hold (vanlig betaling
        // eller ingen intent), hopper vi over og lar markNoShow gå
        // som før. `captureHold=false` lar admin manuelt overstyre.
        const [b] = await db
          .select({
            stripePaymentIntentId: bookings.stripePaymentIntentId,
            serviceId: bookings.serviceId,
          })
          .from(bookings)
          .where(eq(bookings.id, req.params.id))
          .limit(1);
        let holdResult: { ok: boolean; status: string; amountOre?: number; error?: string } | null = null;
        const captureHold = req.body?.captureHold !== false;
        if (captureHold && b?.stripePaymentIntentId && b.serviceId) {
          const [svc] = await db
            .select({ holdCardForNoShow: services.holdCardForNoShow })
            .from(services)
            .where(eq(services.id, b.serviceId))
            .limit(1);
          if (svc?.holdCardForNoShow) {
            holdResult = await holdOrCancelPaymentIntent(b.stripePaymentIntentId, "capture", {
              reason: "no_show",
            });
            logger.info(TAG, "No-show hold captured", {
              bookingId: req.params.id,
              result: holdResult,
            });
          }
        }
        const updated = await markNoShow(req.params.id);
        res.json({ booking: updated, hold: holdResult });
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  // Task #2875 — Admin reschedule: bypass kunde-frist.
  const adminRescheduleSchema = z.object({ newStartsAt: z.string().min(1) });
  app.post(
    "/api/admin/booking/bookings/:id/reschedule",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertBookingTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      try {
        const body = adminRescheduleSchema.parse(req.body);
        const newDate = new Date(body.newStartsAt);
        if (Number.isNaN(newDate.getTime())) throw new Error("invalid_date");
        const updated = await rescheduleBooking({
          bookingId: req.params.id,
          newStartsAt: newDate,
          enforceTenantId: tenantId,
          bypassDeadline: true,
        });
        res.json({ booking: updated });
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  // Task #2875 — Bransje-template-seed: scaffold tre eksempler så admin
  // ser hva slags konfigurasjon hver bransje innebærer (intake-felter,
  // hold-på-kort, frister osv.). Idempotent på slug pr tenant.
  app.post(
    "/api/admin/booking/templates/seed",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const frontId = String(req.body?.frontId || "").trim();
      if (!frontId) return res.status(400).json({ error: "frontId_required" });

      const templates = [
        {
          slug: "restaurant-bord",
          name: "Bord-reservasjon",
          description: "2-retters middag, 90 min.",
          category: "restaurant" as const,
          durationMinutes: 90,
          priceOre: 0,
          depositOre: 20000,
          paymentMode: "deposit" as const,
          cancelDeadlineHours: 4,
          holdCardForNoShow: true,
          memberDiscountPct: 10,
          intakeFields: [
            { id: "allergies", label: "Allergier/dietter", type: "textarea", required: false },
            { id: "occasion", label: "Anledning", type: "select", required: false,
              options: [
                { value: "ingen", label: "Ingen spesiell" },
                { value: "bursdag", label: "Bursdag" },
                { value: "jubileum", label: "Jubileum" },
                { value: "forretning", label: "Forretningsmiddag" },
              ] },
          ],
        },
        {
          slug: "salong-klipp",
          name: "Hårklipp & styling",
          description: "Klipp, vask og styling — 60 min.",
          category: "salon" as const,
          durationMinutes: 60,
          priceOre: 65000,
          depositOre: 0,
          paymentMode: "full" as const,
          cancelDeadlineHours: 24,
          holdCardForNoShow: false,
          memberDiscountPct: 15,
          intakeFields: [
            { id: "hair_length", label: "Hårlengde", type: "select", required: true,
              options: [
                { value: "kort", label: "Kort" },
                { value: "medium", label: "Medium" },
                { value: "lang", label: "Lang" },
              ] },
            { id: "color_treatment", label: "Ønsker farge-behandling i tillegg?", type: "checkbox", required: false },
            { id: "previous_stylist", label: "Stylist fra forrige besøk (valgfritt)", type: "text", required: false },
          ],
        },
        {
          slug: "klinikk-konsultasjon",
          name: "Lege-konsultasjon",
          description: "30 min konsultasjon, betaling på sted.",
          category: "clinic" as const,
          durationMinutes: 30,
          priceOre: 0,
          depositOre: 0,
          paymentMode: "on_site" as const,
          cancelDeadlineHours: 12,
          holdCardForNoShow: false,
          memberDiscountPct: 0,
          intakeFields: [
            { id: "reason", label: "Beskrivelse av plagene", type: "textarea", required: true,
              helpText: "Hjelper legen forberede konsultasjonen." },
            { id: "duration", label: "Hvor lenge har du hatt plagene?", type: "text", required: false },
            { id: "medication", label: "Tar du medisiner i dag?", type: "checkbox", required: false },
          ],
        },
      ];

      const seeded: Array<{ id: string; slug: string; created: boolean }> = [];
      for (const tpl of templates) {
        const [existing] = await db
          .select({ id: services.id })
          .from(services)
          .where(and(eq(services.tenantId, tenantId), eq(services.slug, tpl.slug)))
          .limit(1);
        if (existing) {
          seeded.push({ id: existing.id, slug: tpl.slug, created: false });
          continue;
        }
        const [row] = await db
          .insert(services)
          .values({
            tenantId,
            frontId,
            slug: tpl.slug,
            name: tpl.name,
            description: tpl.description,
            category: tpl.category,
            durationMinutes: tpl.durationMinutes,
            priceOre: tpl.priceOre,
            depositOre: tpl.depositOre,
            paymentMode: tpl.paymentMode,
            cancelDeadlineHours: tpl.cancelDeadlineHours,
            holdCardForNoShow: tpl.holdCardForNoShow,
            memberDiscountPct: tpl.memberDiscountPct,
            intakeFields: tpl.intakeFields,
            isActive: true,
          })
          .returning({ id: services.id });
        seeded.push({ id: row.id, slug: tpl.slug, created: true });
      }
      res.json({ seeded });
    }),
  );

  app.get(
    "/api/admin/booking/availability",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const serviceId = String(req.query.serviceId || "");
      const from = String(req.query.from || "");
      const to = String(req.query.to || from);
      if (!serviceId || !from) return res.status(400).json({ error: "serviceId+from required" });
      const slots = await computeAvailableSlots({
        serviceId,
        fromDateIso: from,
        toDateIso: to,
      });
      res.json({ slots });
    }),
  );

  // ---------------- No-show -----------------------------------------
  app.get(
    "/api/admin/booking/no-show/policy",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const policy = await getOrCreateNoShowPolicy(tenantId);
      res.json({ policy });
    }),
  );

  const policyPatchSchema = z.object({
    requireDepositAfterNoShows: z.number().int().min(0).max(20).optional(),
    autoBlacklistAfterNoShows: z.number().int().min(1).max(50).optional(),
    noShowFeePct: z.number().int().min(0).max(100).optional(),
    autoChargeOnNoShow: z.boolean().optional(),
    // Task #2490 — per-tenant on/off for reminder-flow.
    remindersEmailEnabled: z.boolean().optional(),
    remindersSmsEnabled: z.boolean().optional(),
  });

  app.put(
    "/api/admin/booking/no-show/policy",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const patch = policyPatchSchema.parse(req.body);
      const updated = await updateNoShowPolicy(tenantId, patch);
      res.json({ policy: updated });
    }),
  );

  app.get(
    "/api/admin/booking/no-show/customers",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ stats: [] });
      const rows = await db
        .select()
        .from(customerNoShowStats)
        .where(eq(customerNoShowStats.tenantId, tenantId))
        .orderBy(desc(customerNoShowStats.noShowCount));
      res.json({ stats: rows });
    }),
  );
}
