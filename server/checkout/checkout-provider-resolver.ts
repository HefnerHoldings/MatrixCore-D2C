// Task #753 — Resolver for checkout-provider (Vipps Checkout vs Kustom).
import { db } from "../db";
import { eq } from "drizzle-orm";
import { fronts, type CheckoutProvider } from "@shared/schema/fronts";
import { resolveProvider } from "../services/payments/registry";
import type { PaymentProvider } from "../services/payments/payment-provider";

export interface ResolvedCheckoutProvider {
  frontId: string | null;
  configuredProvider: CheckoutProvider;
  provider: PaymentProvider;
}

export async function resolveCheckoutProvider(frontId: string | null): Promise<ResolvedCheckoutProvider> {
  let configured: CheckoutProvider = "vipps_checkout";
  if (frontId) {
    const rows = await db
      .select({ checkoutProvider: fronts.checkoutProvider })
      .from(fronts)
      .where(eq(fronts.id, frontId))
      .limit(1);
    const v = rows[0]?.checkoutProvider;
    if (v === "kustom" || v === "vipps_checkout") configured = v;
  }
  const provider = await resolveProvider(frontId, configured === "kustom" ? "kustom" : "vipps");
  return { frontId, configuredProvider: configured, provider };
}

export async function recordCheckoutSuccess(
  frontId: string | null,
  provider: CheckoutProvider,
): Promise<void> {
  if (!frontId) return;
  await db
    .update(fronts)
    .set({
      checkoutLastSuccessAt: new Date(),
      checkoutLastSuccessProvider: provider,
    })
    .where(eq(fronts.id, frontId));
}
