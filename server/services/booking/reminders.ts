// Task #2298 — Reminder-flow for bookinger.
//
// Sender 24t og 2t reminder pr (booking, kanal). Idempotent via
// `booking_reminders_sent` (PK: booking_id, reminder_type, channel).
// Auto-avbestiller `pending`-bookinger 1 time før hvis ikke bekreftet.

import { db } from "../../db";
import { and, eq, gt, isNull, lt, lte, sql } from "drizzle-orm";
import {
  bookings,
  bookingRemindersSent,
  bookingNoShowPolicy,
  services,
  type Booking,
} from "@shared/schema";
import { logger } from "../../logger";
import { cancelBooking } from "./bookings";

// Task #2490 — Per-tenant on/off for reminder-kanaler. Cache pr tick;
// `processBookingTick` får ny instans av denne funksjonen kjørt fra
// scratch hver gang, så cache lever bare innenfor ett tick.
async function loadReminderToggles(): Promise<Map<string, { email: boolean; sms: boolean }>> {
  const rows = await db
    .select({
      tenantId: bookingNoShowPolicy.tenantId,
      email: bookingNoShowPolicy.remindersEmailEnabled,
      sms: bookingNoShowPolicy.remindersSmsEnabled,
    })
    .from(bookingNoShowPolicy);
  const map = new Map<string, { email: boolean; sms: boolean }>();
  for (const r of rows) map.set(r.tenantId, { email: r.email, sms: r.sms });
  return map;
}

function isChannelEnabled(
  toggles: Map<string, { email: boolean; sms: boolean }>,
  tenantId: string,
  channel: "email" | "sms",
): boolean {
  const t = toggles.get(tenantId);
  // Ingen policy-rad ⇒ default = på (matcher schema-default).
  if (!t) return true;
  return channel === "email" ? t.email : t.sms;
}

const TAG = "BookingReminders";

const REMINDER_WINDOW_24H_MS = 24 * 3600 * 1000;
const REMINDER_WINDOW_1H_MS = 60 * 60 * 1000;
const AUTO_CANCEL_WINDOW_MS = 60 * 60 * 1000; // 1 time før

function publicBaseUrl(): string {
  return (
    process.env.STOREFRONT_PUBLIC_URL ||
    process.env.STOREFRONT_ADMIN_BASE_URL ||
    "http://localhost:5000"
  ).replace(/\/$/, "");
}

function reminderLinks(b: Booking): { confirm: string; cancel: string } {
  const base = publicBaseUrl();
  return {
    confirm: `${base}/api/v1/bookings/${b.id}/confirm?token=${b.confirmToken ?? ""}`,
    cancel: `${base}/api/v1/bookings/${b.id}/cancel?token=${b.cancelToken ?? ""}`,
  };
}

async function alreadySent(bookingId: string, type: string, channel: string): Promise<boolean> {
  const [row] = await db
    .select({ id: bookingRemindersSent.id })
    .from(bookingRemindersSent)
    .where(
      and(
        eq(bookingRemindersSent.bookingId, bookingId),
        eq(bookingRemindersSent.reminderType, type),
        eq(bookingRemindersSent.channel, channel),
      ),
    )
    .limit(1);
  return Boolean(row);
}

async function recordSent(bookingId: string, type: string, channel: string): Promise<void> {
  try {
    await db.insert(bookingRemindersSent).values({ bookingId, reminderType: type, channel });
  } catch {
    // Unique-constraint = allerede sendt — trygt å ignorere.
  }
}

async function sendEmailReminder(b: Booking, type: "24h" | "2h", svcName: string): Promise<boolean> {
  try {
    const links = reminderLinks(b);
    const when = b.scheduledFor.toLocaleString("nb-NO", {
      timeZone: "Europe/Oslo",
      dateStyle: "full",
      timeStyle: "short",
    });
    const heading = type === "24h" ? "Påminnelse om timen din i morgen" : "Timen din starter snart";
    const html = `<p>Hei ${b.contactName},</p>
<p>${heading} (${svcName} — ${when}).</p>
<p>
  <a href="${links.confirm}">Bekreft</a> &nbsp;|&nbsp;
  <a href="${links.cancel}">Avbestill</a>
</p>`;

    // Resend brukes direkte fordi sendOrderEmail/sendCustomerEmail begge
    // krever ordre/kunde-id. Booking-reminder er en "kald" transaksjonell
    // melding på samme måte som referral-invitasjoner.
    const apiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.SHIPPING_FROM_EMAIL || process.env.ADMIN_EMAIL;
    if (!apiKey || !fromEmail) {
      logger.debug(TAG, "Resend ikke konfigurert — skipper e-post", { bookingId: b.id });
      return false;
    }
    const { Resend } = await import("resend");
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: fromEmail,
      to: b.contactEmail,
      subject: heading,
      html,
    });
    if (result.error) throw new Error(result.error.message ?? "resend_error");
    return true;
  } catch (err: unknown) {
    logger.warn(TAG, "E-post-reminder feilet", { bookingId: b.id, error: String(err) });
    return false;
  }
}

async function sendSmsReminder(b: Booking, type: "24h" | "1h" | "2h", svcName: string): Promise<boolean> {
  if (!b.contactPhone) return false;
  try {
    const { sendDirectSms } = await import("../sms/dispatcher");
    const links = reminderLinks(b);
    const when = b.scheduledFor.toLocaleString("nb-NO", {
      timeZone: "Europe/Oslo",
      dateStyle: "short",
      timeStyle: "short",
    });
    const prefix = type === "24h" ? "I morgen" : type === "1h" ? "Om 1 time" : "Snart";
    const result = await sendDirectSms({
      to: b.contactPhone,
      kind: "booking_reminder",
      body: `${prefix}: ${svcName} ${when}. Bekreft: ${links.confirm} Avbestill: ${links.cancel}`,
    });
    return result.status === "sent";
  } catch (err: unknown) {
    logger.warn(TAG, "SMS-reminder feilet", { bookingId: b.id, error: String(err) });
    return false;
  }
}

interface BookingWithService {
  booking: Booking;
  serviceName: string;
}

async function findBookingsInWindow(
  windowMs: number,
  toleranceMs: number,
): Promise<BookingWithService[]> {
  const now = Date.now();
  const lower = new Date(now + windowMs - toleranceMs);
  const upper = new Date(now + windowMs + toleranceMs);
  const rows = await db
    .select({ booking: bookings, serviceName: services.name })
    .from(bookings)
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .where(
      and(
        gt(bookings.scheduledFor, lower),
        lte(bookings.scheduledFor, upper),
        sql`${bookings.status} IN ('pending', 'confirmed')`,
      ),
    );
  return rows;
}

export async function processBookingReminders(): Promise<{
  sent24h: number;
  sent1h: number;
  autoCancelled: number;
}> {
  let sent24h = 0;
  let sent1h = 0;
  let autoCancelled = 0;

  // Task #2490 — Last per-tenant reminder-toggles én gang pr tick.
  const toggles = await loadReminderToggles();

  // 24-timers reminder (toleranse: ± 30 min så vi treffer selv om
  // schedulers tikker hvert 5/60 min). Task #2490: e-post 24t før.
  const due24 = await findBookingsInWindow(REMINDER_WINDOW_24H_MS, 30 * 60 * 1000);
  for (const { booking, serviceName } of due24) {
    if (
      isChannelEnabled(toggles, booking.tenantId, "email") &&
      !(await alreadySent(booking.id, "24h", "email"))
    ) {
      if (await sendEmailReminder(booking, "24h", serviceName)) {
        await recordSent(booking.id, "24h", "email");
        sent24h++;
      }
    }
  }

  // Task #2490 — SMS 1 time før (matcher tidligere 2h-vindu, men nå
  // 1t per MVP-1-spec). Toleranse ± 10 min.
  const due1h = await findBookingsInWindow(REMINDER_WINDOW_1H_MS, 10 * 60 * 1000);
  for (const { booking, serviceName } of due1h) {
    if (
      booking.contactPhone &&
      isChannelEnabled(toggles, booking.tenantId, "sms") &&
      !(await alreadySent(booking.id, "1h", "sms"))
    ) {
      if (await sendSmsReminder(booking, "1h", serviceName)) {
        await recordSent(booking.id, "1h", "sms");
        sent1h++;
      }
    }
  }

  // Auto-avbestill ubekreftede `pending`-bookinger 1 time før.
  const cutoff = new Date(Date.now() + AUTO_CANCEL_WINDOW_MS);
  const stale = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.status, "pending"), lt(bookings.scheduledFor, cutoff)));
  for (const b of stale) {
    try {
      await cancelBooking(b.id, { reason: "auto_cancelled_unconfirmed" });
      autoCancelled++;
    } catch (err: unknown) {
      logger.warn(TAG, "Auto-cancel feilet", { bookingId: b.id, error: String(err) });
    }
  }

  if (sent24h || sent1h || autoCancelled) {
    logger.info(TAG, `Reminders: 24h=${sent24h}, 1h=${sent1h}, auto-cancelled=${autoCancelled}`);
  }
  return { sent24h, sent1h, autoCancelled };
}
