// Task #2298 — Booking-fundament. Tjeneste-virksomheter (klinikker,
// frisører, restauranter, kursarrangører) får ressurser, tjenester,
// tilgjengelighetsmotor, booking-flyt, reminders og no-show-håndtering.
//
// Tabeller:
//   - resources                          → ressurs-definisjoner (rom/staff/utstyr)
//   - resource_schedules                 → ukentlig åpningstid pr ressurs
//   - resource_overrides                 → blackouts / overstyrte åpningstider
//   - services                           → tjeneste-katalog (varighet + buffer + pris)
//   - service_resource_requirements      → hvilke ressurs-typer trengs
//   - bookings                           → kunde-bookinger
//   - booking_resource_allocations       → hvilke konkrete ressurser allokert
//   - booking_reminders_sent             → idempotens for reminder-kanaler
//   - booking_no_show_policy             → tenant-default no-show-policy
//   - customer_no_show_stats             → opptelt no-show pr kunde
//
// Pris-felter er ØRE i DB (samme som orders.order_value).

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  boolean,
  jsonb,
  index,
  uniqueIndex,
  date,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// resources — én rad pr fysisk eller logisk ressurs.
// =====================================================================
export const resources = pgTable(
  "resources",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    frontId: varchar("front_id"),
    type: text("type").notNull(), // room | staff | equipment
    name: text("name").notNull(),
    capacity: integer("capacity").notNull().default(1),
    timezone: text("timezone").notNull().default("Europe/Oslo"),
    isActive: boolean("is_active").notNull().default(true),
    settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("resources_tenant_idx").on(t.tenantId),
    index("resources_front_idx").on(t.frontId),
    index("resources_type_idx").on(t.type),
  ],
);
export const insertResourceSchema = createInsertSchema(resources).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertResource = z.infer<typeof insertResourceSchema>;
export type Resource = typeof resources.$inferSelect;

// =====================================================================
// resource_schedules — ukentlig åpningstid (0=søndag, 6=lørdag).
// Klokkeslett som "HH:MM" i ressursens lokale tidssone.
// =====================================================================
export const resourceSchedules = pgTable(
  "resource_schedules",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    resourceId: varchar("resource_id")
      .notNull()
      .references(() => resources.id, { onDelete: "cascade" }),
    dayOfWeek: integer("day_of_week").notNull(), // 0..6
    opensAt: text("opens_at").notNull(), // "HH:MM"
    closesAt: text("closes_at").notNull(), // "HH:MM"
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("resource_schedules_resource_idx").on(t.resourceId),
    uniqueIndex("resource_schedules_uq").on(t.resourceId, t.dayOfWeek, t.opensAt),
  ],
);
export const insertResourceScheduleSchema = createInsertSchema(resourceSchedules).omit({
  id: true,
  createdAt: true,
});
export type InsertResourceSchedule = z.infer<typeof insertResourceScheduleSchema>;
export type ResourceSchedule = typeof resourceSchedules.$inferSelect;

// =====================================================================
// resource_overrides — engangs-overstyringer for en gitt dato.
// Hvis `blockedReason` er satt eller opens/closes er null ⇒ stengt.
// =====================================================================
export const resourceOverrides = pgTable(
  "resource_overrides",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    resourceId: varchar("resource_id")
      .notNull()
      .references(() => resources.id, { onDelete: "cascade" }),
    overrideDate: date("override_date").notNull(),
    opensAt: text("opens_at"),
    closesAt: text("closes_at"),
    blockedReason: text("blocked_reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("resource_overrides_resource_date_idx").on(t.resourceId, t.overrideDate),
    uniqueIndex("resource_overrides_uq").on(t.resourceId, t.overrideDate),
  ],
);
export const insertResourceOverrideSchema = createInsertSchema(resourceOverrides).omit({
  id: true,
  createdAt: true,
});
export type InsertResourceOverride = z.infer<typeof insertResourceOverrideSchema>;
export type ResourceOverride = typeof resourceOverrides.$inferSelect;

// =====================================================================
// services — tjeneste-katalog. Pris i ØRE.
// =====================================================================
export const services = pgTable(
  "services",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    frontId: varchar("front_id"),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    durationMinutes: integer("duration_minutes").notNull(),
    bufferBeforeMinutes: integer("buffer_before_minutes").notNull().default(0),
    bufferAfterMinutes: integer("buffer_after_minutes").notNull().default(0),
    priceOre: integer("price_ore").notNull().default(0),
    depositOre: integer("deposit_ore").notNull().default(0),
    paymentMode: text("payment_mode").notNull().default("on_site"), // full | deposit | on_site
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("services_tenant_slug_uq").on(t.tenantId, t.slug),
    index("services_tenant_idx").on(t.tenantId),
    index("services_front_idx").on(t.frontId),
    index("services_active_idx").on(t.isActive),
  ],
);
export const insertServiceSchema = createInsertSchema(services).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  // Backend håndhever kun disse tre verdiene (full = full forskudd via
  // Stripe, deposit = depositum, on_site = betaling ved oppmøte).
  paymentMode: z.enum(["full", "deposit", "on_site"]).default("on_site"),
});
export type InsertService = z.infer<typeof insertServiceSchema>;
export type Service = typeof services.$inferSelect;

// =====================================================================
// service_resource_requirements — hvilke ressurs-typer en tjeneste
// trenger og hvor mange. F.eks. "klipp" krever 1 stol + 1 stylist.
// =====================================================================
export const serviceResourceRequirements = pgTable(
  "service_resource_requirements",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    serviceId: varchar("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    resourceType: text("resource_type").notNull(),
    quantity: integer("quantity").notNull().default(1),
  },
  (t) => [
    index("service_req_service_idx").on(t.serviceId),
    uniqueIndex("service_req_uq").on(t.serviceId, t.resourceType),
  ],
);
export const insertServiceResourceRequirementSchema = createInsertSchema(
  serviceResourceRequirements,
).omit({ id: true });
export type InsertServiceResourceRequirement = z.infer<typeof insertServiceResourceRequirementSchema>;
export type ServiceResourceRequirement = typeof serviceResourceRequirements.$inferSelect;

// =====================================================================
// bookings — én kunde-booking. `scheduledFor`/`endAt` er UTC.
// Pris-felter er ØRE.
// =====================================================================
export const bookings = pgTable(
  "bookings",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    frontId: varchar("front_id"),
    customerId: varchar("customer_id"),
    serviceId: varchar("service_id")
      .notNull()
      .references(() => services.id),
    scheduledFor: timestamp("scheduled_for").notNull(),
    endAt: timestamp("end_at").notNull(),
    status: text("status").notNull().default("pending"),
    // pending | confirmed | cancelled | completed | no_show
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    contactPhone: text("contact_phone"),
    notes: text("notes"),
    depositPaidOre: integer("deposit_paid_ore").notNull().default(0),
    totalPaidOre: integer("total_paid_ore").notNull().default(0),
    confirmToken: text("confirm_token"),
    cancelToken: text("cancel_token"),
    confirmedAt: timestamp("confirmed_at"),
    cancelledAt: timestamp("cancelled_at"),
    cancelReason: text("cancel_reason"),
    noShowAt: timestamp("no_show_at"),
    noShowFeeOre: integer("no_show_fee_ore"),
    noShowChargedAt: timestamp("no_show_charged_at"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    stripePaymentMethodId: text("stripe_payment_method_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("bookings_tenant_idx").on(t.tenantId),
    index("bookings_service_idx").on(t.serviceId),
    index("bookings_customer_idx").on(t.customerId),
    index("bookings_status_idx").on(t.status),
    index("bookings_scheduled_idx").on(t.scheduledFor),
    index("bookings_confirm_token_idx").on(t.confirmToken),
    index("bookings_cancel_token_idx").on(t.cancelToken),
  ],
);
export const insertBookingSchema = createInsertSchema(bookings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  confirmedAt: true,
  cancelledAt: true,
  noShowAt: true,
  noShowChargedAt: true,
});
export type InsertBooking = z.infer<typeof insertBookingSchema>;
export type Booking = typeof bookings.$inferSelect;

// =====================================================================
// booking_resource_allocations — koblinger til ressursene som
// faktisk er holdt for en booking i et gitt tidsrom.
// =====================================================================
export const bookingResourceAllocations = pgTable(
  "booking_resource_allocations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    bookingId: varchar("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    resourceId: varchar("resource_id")
      .notNull()
      .references(() => resources.id),
    allocatedFrom: timestamp("allocated_from").notNull(),
    allocatedTo: timestamp("allocated_to").notNull(),
  },
  (t) => [
    index("booking_alloc_booking_idx").on(t.bookingId),
    index("booking_alloc_resource_window_idx").on(
      t.resourceId,
      t.allocatedFrom,
      t.allocatedTo,
    ),
  ],
);
export const insertBookingResourceAllocationSchema = createInsertSchema(
  bookingResourceAllocations,
).omit({ id: true });
export type InsertBookingResourceAllocation = z.infer<
  typeof insertBookingResourceAllocationSchema
>;
export type BookingResourceAllocation = typeof bookingResourceAllocations.$inferSelect;

// =====================================================================
// booking_reminders_sent — idempotens-logg for reminder-utsendelser.
// =====================================================================
export const bookingRemindersSent = pgTable(
  "booking_reminders_sent",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    bookingId: varchar("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    reminderType: text("reminder_type").notNull(), // "24h" | "2h"
    channel: text("channel").notNull(), // "email" | "sms"
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("booking_reminders_uq").on(t.bookingId, t.reminderType, t.channel),
    index("booking_reminders_booking_idx").on(t.bookingId),
  ],
);
export const insertBookingReminderSentSchema = createInsertSchema(bookingRemindersSent).omit({
  id: true,
  sentAt: true,
});
export type InsertBookingReminderSent = z.infer<typeof insertBookingReminderSentSchema>;
export type BookingReminderSent = typeof bookingRemindersSent.$inferSelect;

// =====================================================================
// booking_no_show_policy — tenant-defaults for når deposit kreves.
// =====================================================================
export const bookingNoShowPolicy = pgTable(
  "booking_no_show_policy",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    requireDepositAfterNoShows: integer("require_deposit_after_no_shows")
      .notNull()
      .default(1),
    autoBlacklistAfterNoShows: integer("auto_blacklist_after_no_shows")
      .notNull()
      .default(3),
    noShowFeePct: integer("no_show_fee_pct").notNull().default(100), // % av tjenestepris
    autoChargeOnNoShow: boolean("auto_charge_on_no_show").notNull().default(false),
    // Task #2490 — Per-tenant on/off for reminder-flow. Skrur av e-post
    // 24t-reminderen og/eller SMS-1t-reminderen for hele tenanten. Brukes
    // av `processBookingReminders()` som idempotent gating.
    remindersEmailEnabled: boolean("reminders_email_enabled").notNull().default(true),
    remindersSmsEnabled: boolean("reminders_sms_enabled").notNull().default(true),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("booking_no_show_policy_tenant_uq").on(t.tenantId)],
);
export const insertBookingNoShowPolicySchema = createInsertSchema(bookingNoShowPolicy).omit({
  id: true,
  updatedAt: true,
});
export type InsertBookingNoShowPolicy = z.infer<typeof insertBookingNoShowPolicySchema>;
export type BookingNoShowPolicy = typeof bookingNoShowPolicy.$inferSelect;

// =====================================================================
// customer_no_show_stats — opptelt antall no-shows pr kunde pr tenant.
// =====================================================================
export const customerNoShowStats = pgTable(
  "customer_no_show_stats",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    customerId: varchar("customer_id").notNull(),
    noShowCount: integer("no_show_count").notNull().default(0),
    blacklisted: boolean("blacklisted").notNull().default(false),
    blacklistedAt: timestamp("blacklisted_at"),
    lastNoShowAt: timestamp("last_no_show_at"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("customer_no_show_uq").on(t.tenantId, t.customerId),
    index("customer_no_show_tenant_idx").on(t.tenantId),
  ],
);
export const insertCustomerNoShowStatsSchema = createInsertSchema(customerNoShowStats).omit({
  id: true,
  updatedAt: true,
});
export type InsertCustomerNoShowStats = z.infer<typeof insertCustomerNoShowStatsSchema>;
export type CustomerNoShowStats = typeof customerNoShowStats.$inferSelect;

// =====================================================================
// Task #2616 — booking_auto_refunds: revisjons-logg for auto-refusjoner
// som trigges når booking/billett-utstedelse feiler ETTER vellykket
// Stripe-betaling. Drift bruker dette til å se hvor ofte det skjer,
// hvilke tjenester/events som feiler mest, og hvilke refusjoner som
// selv feilet og krever manuell oppfølging.
// =====================================================================
export const bookingAutoRefunds = pgTable(
  "booking_auto_refunds",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id"),
    frontId: varchar("front_id"),
    // "booking" | "ticket" — hvilken funksjonell tjeneste som feilet.
    service: text("service").notNull(),
    // metadata.kind fra payment-intent ("booking_prepayment" | "ticket_purchase").
    eventKind: text("event_kind").notNull(),
    // serviceId (booking) eller eventId (ticket) — for å gruppere "hvilke
    // events feiler oftest".
    resourceId: varchar("resource_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id").notNull(),
    // result.reason fra refundPaymentIntentIfCharged:
    // "refunded" | "intent_cancelled" | "not_charged" | "stripe_error" | "stripe_not_configured"
    refundStatus: text("refund_status").notNull(),
    refunded: boolean("refunded").notNull(),
    refundId: text("refund_id"),
    amountOre: integer("amount_ore"),
    intentStatus: text("intent_status"),
    originalError: text("original_error"),
    refundError: text("refund_error"),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("booking_auto_refunds_tenant_idx").on(t.tenantId),
    index("booking_auto_refunds_front_idx").on(t.frontId),
    index("booking_auto_refunds_created_idx").on(t.createdAt),
    index("booking_auto_refunds_status_idx").on(t.refundStatus),
    index("booking_auto_refunds_service_idx").on(t.service),
  ],
);
export const insertBookingAutoRefundSchema = createInsertSchema(bookingAutoRefunds).omit({
  id: true,
  createdAt: true,
});
export type InsertBookingAutoRefund = z.infer<typeof insertBookingAutoRefundSchema>;
export type BookingAutoRefund = typeof bookingAutoRefunds.$inferSelect;
