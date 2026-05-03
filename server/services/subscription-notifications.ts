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
  | "subscription_swapped";

function buildSms(type: SubscriptionNotificationType, v: Record<string, string>): string | null {
  const firstName = v.firstName || "kunde";
  switch (type) {
    case "subscription_date_changed":
      return `Hei ${firstName}! Neste leveranse er flyttet til ${v.newDate}. — Royal Tan`;
    case "subscription_skip_next":
      return `Hei ${firstName}! Vi hopper over neste leveranse. Neste blir ${v.newDate}. — Royal Tan`;
    case "subscription_paused":
      return `Hei ${firstName}! Abonnementet ditt er pauset. ${v.untilLine ?? ""} — Royal Tan`;
    case "subscription_resumed":
      return `Hei ${firstName}! Abonnementet ditt er aktivt igjen. Neste leveranse: ${v.newDate}. — Royal Tan`;
    case "subscription_cancelled":
      return `Hei ${firstName}! Vi har registrert din oppsigelse. ${v.endingLine ?? ""} — Royal Tan`;
    case "subscription_swapped":
      return `Hei ${firstName}! Du har byttet til ${v.newPlanName}. Neste leveranse: ${v.newDate}. — Royal Tan`;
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
