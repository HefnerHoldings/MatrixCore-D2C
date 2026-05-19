// Task #2321 — Membership checkout-endpoint (Stripe + Vipps Recurring).
//
// Storefront-klienten kaller dette etter at /api/storefront/v1/membership/
// subscribe returnerte 402 for paid tier. Vi oppretter en incomplete
// membership-rad + PSP subscription/agreement, og returnerer client-secret
// (Stripe) eller redirect-URL (Vipps). Aktivering skjer i webhook-laget.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { customers } from "@shared/schema/orders";
import { asyncHandler } from "./shared";
import {
  startMembershipCheckout,
  type MembershipPspProvider,
} from "../services/membership/psp-binding";
import { startGiftCheckout } from "../services/membership/gifting";
import { PaymentProviderError } from "../services/payments/payment-provider";
import { logger } from "../logger";

const TAG = "CheckoutMembershipRoutes";

const bodySchema = z.object({
  tierId: z.string().min(1),
  provider: z.enum(["stripe", "vipps"]),
  merchantAgreementUrl: z.string().url().optional(),
  merchantRedirectUrl: z.string().url().optional(),
});

function tenantOf(req: Request): string | null {
  const t = req.front?.front.tenantId;
  return typeof t === "string" && t.length > 0 ? t : null;
}

function customerIdOf(req: Request): string | null {
  const sess = (req as Request & { session?: { customerId?: string } }).session;
  return sess?.customerId ?? null;
}

async function loadCustomer(customerId: string): Promise<{
  email: string | null; name: string | null; phone: string | null;
}> {
  const rows = await db.select({
    firstName: customers.firstName,
    lastName: customers.lastName,
    email: customers.email,
    phone: customers.phone,
  }).from(customers).where(eq(customers.id, customerId)).limit(1);
  const c = rows[0];
  if (!c) return { email: null, name: null, phone: null };
  const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || null;
  return { email: c.email ?? null, name, phone: c.phone ?? null };
}

export function registerCheckoutMembershipRoutes(app: Express): void {
  app.post("/api/checkout/membership", asyncHandler(async (req: Request, res: Response) => {
    const tenantId = tenantOf(req);
    if (!tenantId) {
      return res.status(503).json({ error: "tenant_unresolved" });
    }
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }

    const customer = await loadCustomer(customerId);

    try {
      const result = await startMembershipCheckout({
        tenantId,
        customerId,
        tierId: parsed.data.tierId,
        frontId: req.front?.front.id ?? null,
        brandId: req.front?.front.primaryBrandId ?? null,
        provider: parsed.data.provider as MembershipPspProvider,
        customer,
        merchantAgreementUrl: parsed.data.merchantAgreementUrl,
        merchantRedirectUrl: parsed.data.merchantRedirectUrl,
      });
      return res.status(201).json(result);
    } catch (err) {
      if (err instanceof PaymentProviderError) {
        return res.status(err.httpStatus).json({
          error: err.code,
          message: err.message,
        });
      }
      logger.error(TAG, "checkout/membership failed", {
        tenantId, customerId,
        error: err instanceof Error ? err.message : String(err),
      });
      return res.status(500).json({ error: "internal_error" });
    }
  }));

  // Task #2773 — Gave-checkout. Storefront kaller dette ETTER at
  // `/storefront/v1/membership/gift` returnerte en gave med
  // status='pending_payment'. Vi åpner en engangs-PaymentIntent
  // (Stripe) eller ePayment (Vipps) for `gift.amountOre`, og lagrer
  // metadata.giftId så webhook kan markere gaven betalt og frigi
  // claim. Returnerer client-secret eller redirect-URL.
  app.post("/api/checkout/membership/gift", asyncHandler(async (req: Request, res: Response) => {
    const tenantId = tenantOf(req);
    if (!tenantId) return res.status(503).json({ error: "tenant_unresolved" });
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });

    const giftSchema = z.object({
      giftId: z.string().min(1),
      provider: z.enum(["stripe", "vipps"]),
      returnUrl: z.string().url().optional(),
    });
    const parsed = giftSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }

    const customer = await loadCustomer(customerId);
    try {
      const result = await startGiftCheckout({
        tenantId,
        giftId: parsed.data.giftId,
        provider: parsed.data.provider,
        frontId: req.front?.front.id ?? null,
        requestingCustomerId: customerId,
        customer,
        returnUrl: parsed.data.returnUrl,
      });
      return res.status(201).json(result);
    } catch (err) {
      if (err instanceof PaymentProviderError) {
        return res.status(err.httpStatus).json({ error: err.code, message: err.message });
      }
      logger.error(TAG, "checkout/membership/gift failed", {
        tenantId, customerId,
        error: err instanceof Error ? err.message : String(err),
      });
      return res.status(500).json({ error: "internal_error" });
    }
  }));
}
