// Customer-facing notifications (email + SMS) for subscription actions.
// Used by both the customer portal and the admin actions so every
// state-change touches the customer the same way regardless of who
// triggered it.

import { db } from "../db";
import { customers } from "@shared/schema";
import { eq } from "drizzle-orm";
import { sendCustomerPortalEmail } from "../email";
import { sendCustomerPortalActionSMS } from "../sms";
import { logger } from "../logger";
import * as subStorage from "../storage/subscriptions";

export type SubscriptionNotificationType =
  | "subscription_date_changed"
  | "subscription_skip_next"
  | "subscription_paused"
  | "subscription_resumed"
  | "subscription_cancelled"
  | "subscription_swapped"
  // Task #1867 — dunning-flyt + tilhørende livsløps-varsler.
  | "subscription_payment_failed_1"
  | "subscription_payment_failed_2"
  | "subscription_payment_failed_3"
  | "subscription_payment_recovered"
  | "subscription_card_expiring_30d"
  | "subscription_pause_ending_7d";

function buildSms(type: SubscriptionNotificationType, v: Record<string, string>): string | null {
  const firstName = v.firstName || "kunde";
  switch (type) {
    case "subscription_date_changed":
      return `Hei ${firstName}! Neste leveranse er flyttet til ${v.newDate}. — Ditt Produkt`;
    case "subscription_skip_next":
      return `Hei ${firstName}! Vi hopper over neste leveranse. Neste blir ${v.newDate}. — Ditt Produkt`;
    case "subscription_paused":
      return `Hei ${firstName}! Abonnementet ditt er pauset. ${v.untilLine ?? ""} — Ditt Produkt`;
    case "subscription_resumed":
      return `Hei ${firstName}! Abonnementet ditt er aktivt igjen. Neste leveranse: ${v.newDate}. — Ditt Produkt`;
    case "subscription_cancelled":
      return `Hei ${firstName}! Vi har registrert din oppsigelse. ${v.endingLine ?? ""} — Ditt Produkt`;
    case "subscription_swapped":
      return `Hei ${firstName}! Du har byttet til ${v.newPlanName}. Neste leveranse: ${v.newDate}. — Ditt Produkt`;
    case "subscription_payment_failed_1":
      return `Hei ${firstName}! Vi fikk ikke trukket betaling for abonnementet ditt. Vi prøver igjen ${v.newDate}. Sjekk gjerne kortet ditt på Min side. — Ditt Produkt`;
    case "subscription_payment_failed_2":
      return `Hei ${firstName}! Vi får fortsatt ikke trukket betaling. Nytt forsøk ${v.newDate}. Oppdater kortet på Min side. — Ditt Produkt`;
    case "subscription_payment_failed_3":
      return `Hei ${firstName}! Siste forsøk på å trekke betaling ${v.newDate}. Vi kansellerer abonnementet om det fortsatt feiler. — Ditt Produkt`;
    case "subscription_payment_recovered":
      return `Hei ${firstName}! Betalingen gikk i orden. Neste leveranse: ${v.newDate}. — Ditt Produkt`;
    case "subscription_card_expiring_30d":
      return `Hei ${firstName}! Kortet ditt utløper ${v.expiryMonth}/${v.expiryYear}. Oppdater det på Min side så du ikke mister leveranser. — Ditt Produkt`;
    case "subscription_pause_ending_7d":
      return `Hei ${firstName}! Pausen din avsluttes ${v.newDate} og leveransene starter igjen. — Ditt Produkt`;
  }
}

export async function notifySubscriptionAction(
  subscriptionId: string,
  type: SubscriptionNotificationType,
  variables: Record<string, string>,
): Promise<void> {
  const sub = await subStorage.getSubscription(subscriptionId);
  if (!sub || !sub.customerId) return;
  const [customer] = await db.select().from(customers).where(eq(customers.id, sub.customerId)).limit(1);
  if (!customer) return;
  const firstName = customer.firstName || variables.firstName || "kunde";
  const vars = { firstName, ...variables };

  if (customer.email) {
    sendCustomerPortalEmail({ to: customer.email, templateType: type, variables: vars }).catch((err) =>
      logger.error("SubscriptionNotifications", "Email failed", { type, error: String(err) }),
    );
  }
  const sms = buildSms(type, vars);
  if (sms && customer.phone) {
    sendCustomerPortalActionSMS(customer.phone, sms, type).catch((err) =>
      logger.error("SubscriptionNotifications", "SMS failed", { type, error: String(err) }),
    );
  }
}

export function formatNoDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString("no-NO", { day: "numeric", month: "long", year: "numeric" });
  } catch { return "—"; }
}
