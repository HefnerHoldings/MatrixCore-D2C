// Task #2298 — Booking-jobber. Reminders + auto-cancel + no-show.
//
// Quick-tikken kaller `processBookingTick` hvert 5. min. Funksjonene
// har sine egne idempotens-mekanismer (booking_reminders_sent unique
// constraint, status-sjekk på no-show), så det er trygt å kalle dem
// hyppig — vi treffer 24t/2t-vinduene med ~30/10 min toleranse.

import { logger } from "../logger";
import { processBookingReminders } from "../services/booking/reminders";
import { processNoShowDetection } from "../services/booking/no-show";

const TAG = "BookingJobs";

export async function processBookingTick(): Promise<void> {
  try {
    await processBookingReminders();
  } catch (err: unknown) {
    logger.warn(TAG, "processBookingReminders feilet", { error: String(err) });
  }
  try {
    await processNoShowDetection();
  } catch (err: unknown) {
    logger.warn(TAG, "processNoShowDetection feilet", { error: String(err) });
  }
}
