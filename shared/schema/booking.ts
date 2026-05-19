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
    // Task #2765 — Når `type='staff'` kan ressursen kobles til en admin-
    // bruker. Det er denne brukeren som kan koble sin Google/Outlook-
    // kalender og dytte bookinger inn der + få ekstern-events som
    // blokker tilbake i tilgjengelighets-motoren.
    userId: varchar("user_id"),
    settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("resources_tenant_idx").on(t.tenantId),
    index("resources_front_idx").on(t.frontId),
    index("resources_type_idx").on(t.type),
    index("resources_user_idx").on(t.userId),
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
    // Task #2875 — Bransje-template & sluttbruker-flyt-tillegg.
    //   category               → bransje-template: 'generic' | 'restaurant'
    //                            | 'salon' | 'clinic'. Storefront-widgeten
    //                            renderer intake-felter ut fra denne.
    //   intakeFields           → liste over ekstra spørsmål kunden må
    //                            besvare (label + key + required + type).
    //                            Lagret i bookings.intakeData.
    //   cancelDeadlineHours    → hvor mange timer før time kunden kan
    //                            avbestille/endre selv via signert lenke.
    //                            0 = alltid tillatt, null = bruker policy-default.
    //   holdCardForNoShow      → når true brukes Stripe manual_capture
    //                            slik at vi holder kortet uten å belaste
    //                            og kan trekke ved no-show / ellers cancele.
    //   memberDiscountPct      → prosent rabatt for medlemmer (0..100).
    //                            Storefront-widgeten viser begge priser når satt.
    category: text("category").notNull().default("generic"),
    intakeFields: jsonb("intake_fields").notNull().default(sql`'[]'::jsonb`),
    cancelDeadlineHours: integer("cancel_deadline_hours"),
    holdCardForNoShow: boolean("hold_card_for_no_show").notNull().default(false),
    memberDiscountPct: integer("member_discount_pct").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("services_tenant_slug_uq").on(t.tenantId, t.slug),
    index("services_tenant_idx").on(t.tenantId),
    index("services_front_idx").on(t.frontId),
    index("services_active_idx").on(t.isActive),
    index("services_category_idx").on(t.category),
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
  category: z.enum(["generic", "restaurant", "salon", "clinic"]).default("generic"),
  memberDiscountPct: z.number().int().min(0).max(100).default(0),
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
    // Task #2788 — Restaurant-bookinger kan reservere et spesifikt bord.
    // Når satt: tilgjengelighets-motoren håndhever at ingen andre
    // bookinger overlapper på samme bord-id (uavhengig av ressurs-
    // kapasitet på tjeneste-nivå).
    diningTableId: varchar("dining_table_id"),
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
    // Task #2875 — Egen reschedule-token slik at signert «endre tid»-lenke
    // i e-post ikke kan misbrukes til å avbestille. Genereres samtidig
    // som confirm/cancel-token.
    rescheduleToken: text("reschedule_token"),
    confirmedAt: timestamp("confirmed_at"),
    cancelledAt: timestamp("cancelled_at"),
    cancelReason: text("cancel_reason"),
    // Task #2875 — Antall ganger kunden har flyttet bookingen + siste
    // flytte-tidspunkt. Brukes til å begrense uendelig re-flyt og som
    // signal i admin-grensesnittet.
    rescheduledCount: integer("rescheduled_count").notNull().default(0),
    rescheduledAt: timestamp("rescheduled_at"),
    noShowAt: timestamp("no_show_at"),
    noShowFeeOre: integer("no_show_fee_ore"),
    noShowChargedAt: timestamp("no_show_charged_at"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    stripePaymentMethodId: text("stripe_payment_method_id"),
    // Task #2875 — Intake-svar fra kunden (salong: ønsket ansatt; klinikk:
    // grunn for besøk, journal-pasient-id; restaurant: allergier osv.).
    // Skjemaet styres av `services.intakeFields` på booking-tidspunkt.
    intakeData: jsonb("intake_data").notNull().default(sql`'{}'::jsonb`),
    // Task #2789 — Restaurant-booking: hvilket bord gjesten valgte,
    // antall gjester og ønsket sittetid (minutter). Alle nullable så
    // ikke-restaurant-bookinger (klipp/massasje/kurs) er uendret.
    tableId: varchar("table_id"),
    partySize: integer("party_size"),
    seatingMinutes: integer("seating_minutes"),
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
    index("bookings_table_scheduled_idx").on(t.tableId, t.scheduledFor),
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

// =====================================================================
// Task #2765 — staff_calendar_connections: én rad per (userId, provider).
// Lagrer OAuth-tokens for ansatte som har koblet sin Google Calendar
// eller Outlook (Microsoft Graph). `accessToken`/`refreshToken` lagres
// her direkte (ikke i `connector_secrets` siden disse er pr admin-bruker,
// ikke pr tenant-connector). Token-rotering oppdaterer raden i stedet
// for å sette inn ny.
//
// `status`:
//   - 'connected'    — gyldig kobling, sync aktiv
//   - 'disconnected' — bruker har koblet fra; vi beholder raden så
//                       historiske pushed-events ikke slettes utilsiktet
//   - 'error'        — token er ugyldig / revoked; sync er paused
// =====================================================================
export const staffCalendarConnections = pgTable(
  "staff_calendar_connections",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id").notNull(),
    provider: text("provider").notNull(), // 'google' | 'outlook'
    status: text("status").notNull().default("connected"),
    accountEmail: text("account_email"),
    calendarId: text("calendar_id"), // ekstern id (Google: 'primary' eller calendar-id; Outlook: id)
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    tokenExpiresAt: timestamp("token_expires_at"),
    scope: text("scope"),
    lastSyncAt: timestamp("last_sync_at"),
    lastSyncError: text("last_sync_error"),
    // Task #2800 — live-webhook (push) i stedet for polling.
    // Google: webhookChannelId = channel id (UUID vi velger),
    //         webhookResourceId = id Google returnerer (kreves for stop)
    // Outlook/Graph: webhookChannelId = subscription-id, resource-id ubrukt
    // webhookClientToken = delt secret vi sjekker på innkommende notifikasjoner.
    webhookChannelId: text("webhook_channel_id"),
    webhookResourceId: text("webhook_resource_id"),
    webhookClientToken: text("webhook_client_token"),
    webhookExpiresAt: timestamp("webhook_expires_at"),
    webhookError: text("webhook_error"),
    connectedAt: timestamp("connected_at").defaultNow().notNull(),
    disconnectedAt: timestamp("disconnected_at"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("staff_cal_conn_user_provider_uq").on(t.userId, t.provider),
    index("staff_cal_conn_status_idx").on(t.status),
    index("staff_cal_conn_webhook_channel_idx").on(t.webhookChannelId),
    index("staff_cal_conn_webhook_expires_idx").on(t.webhookExpiresAt),
  ],
);
export const insertStaffCalendarConnectionSchema = createInsertSchema(
  staffCalendarConnections,
).omit({ id: true, connectedAt: true, updatedAt: true });
export type InsertStaffCalendarConnection = z.infer<typeof insertStaffCalendarConnectionSchema>;
export type StaffCalendarConnection = typeof staffCalendarConnections.$inferSelect;

// =====================================================================
// Task #2765 — booking_calendar_events: idempotens-tabell for events vi
// har pushet ut til en ekstern kalender. Brukes for å unngå duplikater
// ved re-sync og for å kunne slette/oppdatere riktig event ved
// cancel/reschedule. Avkobling fjerner IKKE historiske rader (per
// task-krav: "Avkobling fjerner sync uten å slette historiske events").
// =====================================================================
export const bookingCalendarEvents = pgTable(
  "booking_calendar_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    bookingId: varchar("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    connectionId: varchar("connection_id").notNull(), // -> staff_calendar_connections.id
    provider: text("provider").notNull(), // 'google' | 'outlook'
    externalEventId: text("external_event_id").notNull(),
    status: text("status").notNull().default("active"), // 'active' | 'cancelled' | 'failed'
    lastPushedAt: timestamp("last_pushed_at").defaultNow().notNull(),
    lastError: text("last_error"),
  },
  (t) => [
    uniqueIndex("booking_cal_event_booking_connection_uq").on(t.bookingId, t.connectionId),
    index("booking_cal_event_connection_idx").on(t.connectionId),
  ],
);
export const insertBookingCalendarEventSchema = createInsertSchema(bookingCalendarEvents).omit({
  id: true,
  lastPushedAt: true,
});
export type InsertBookingCalendarEvent = z.infer<typeof insertBookingCalendarEventSchema>;
export type BookingCalendarEvent = typeof bookingCalendarEvents.$inferSelect;

// =====================================================================
// Task #2765 — external_calendar_busy_blocks: pull-resultat fra ansattes
// eksterne kalendere (Google/Outlook). Hver rad er ett "opptatt"-vindu
// som tilgjengelighets-motoren behandler som blokkering for resursen
// som hører til brukeren. Vi pull-er ved manuell sync + bakgrunnsjobb.
//
// Vi sletter ALLE rader for en (connectionId) ved hvert pull og setter
// inn nye — det er enklere enn å diffe per externalEventId og er
// trygt fordi tabellen kun brukes til read-only blokk-sjekk.
// =====================================================================
export const externalCalendarBusyBlocks = pgTable(
  "external_calendar_busy_blocks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    connectionId: varchar("connection_id").notNull(),
    resourceId: varchar("resource_id")
      .notNull()
      .references(() => resources.id, { onDelete: "cascade" }),
    externalEventId: text("external_event_id").notNull(),
    summary: text("summary"),
    busyFrom: timestamp("busy_from").notNull(),
    busyTo: timestamp("busy_to").notNull(),
    fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  },
  (t) => [
    index("ext_cal_busy_resource_window_idx").on(t.resourceId, t.busyFrom, t.busyTo),
    index("ext_cal_busy_connection_idx").on(t.connectionId),
  ],
);
export const insertExternalCalendarBusyBlockSchema = createInsertSchema(
  externalCalendarBusyBlocks,
).omit({ id: true, fetchedAt: true });
export type InsertExternalCalendarBusyBlock = z.infer<
  typeof insertExternalCalendarBusyBlockSchema
>;
export type ExternalCalendarBusyBlock = typeof externalCalendarBusyBlocks.$inferSelect;

// =====================================================================
// Task #2788 — Restaurant sal-plan.
//
// `dining_layouts` lagrer en sal/etasje pr restaurant-front. En layout
// kan være knyttet til en location-ressurs (rom/lokasjon) men trenger
// det ikke. `dining_tables` lagrer fysiske bord med form, plass-antall
// og x/y-koordinater (prosent 0..100 av canvas). Status er rent
// visuell-default — faktisk reservasjon kommer fra overlappende
// bookinger med `bookings.dining_table_id` satt.
//
// Tilgjengelighet pr bord: availability-motoren ser etter overlappende
// intervaller (scheduled_for .. end_at) for bookinger som peker på
// samme `dining_table_id` og status ikke er cancelled/no_show.
// =====================================================================
export const diningLayouts = pgTable(
  "dining_layouts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    frontId: varchar("front_id"),
    // Frivillig: knyttet til en location-ressurs (room) for å arve
    // åpningstider og overrides.
    locationResourceId: varchar("location_resource_id").references(() => resources.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    description: text("description"),
    isPublished: boolean("is_published").notNull().default(false),
    settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("dining_layouts_tenant_idx").on(t.tenantId),
    index("dining_layouts_front_idx").on(t.frontId),
    index("dining_layouts_location_idx").on(t.locationResourceId),
  ],
);
export const insertDiningLayoutSchema = createInsertSchema(diningLayouts).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertDiningLayout = z.infer<typeof insertDiningLayoutSchema>;
export type DiningLayout = typeof diningLayouts.$inferSelect;

// `shape` håndheves som "round" | "rectangle" | "square" på applikasjonslaget.
export const diningTables = pgTable(
  "dining_tables",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    layoutId: varchar("layout_id")
      .notNull()
      .references(() => diningLayouts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    shape: text("shape").notNull().default("round"),
    seats: integer("seats").notNull().default(2),
    // Prosent (0..100) — canvas-uavhengige koordinater.
    posX: integer("pos_x").notNull().default(0),
    posY: integer("pos_y").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("dining_tables_tenant_idx").on(t.tenantId),
    index("dining_tables_layout_idx").on(t.layoutId),
    uniqueIndex("dining_tables_layout_name_uq").on(t.layoutId, t.name),
  ],
);
export const insertDiningTableSchema = createInsertSchema(diningTables)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    shape: z.enum(["round", "rectangle", "square"]).default("round"),
    seats: z.number().int().min(1).max(50),
    posX: z.number().int().min(0).max(100),
    posY: z.number().int().min(0).max(100),
  });
export type InsertDiningTable = z.infer<typeof insertDiningTableSchema>;
export type DiningTable = typeof diningTables.$inferSelect;
