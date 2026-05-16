// Task #2492 — Marketplace MVP-1: Stripe Connect Express-adapter (stub).
// I MVP-1 implementerer vi onboarding-link-generering og transfer-trigger
// med en mager wrapper som loggføres og returnerer en mock-respons hvis
// `STRIPE_SECRET_KEY` ikke er satt — slik at lokal-utvikling ikke trenger
// ekte Stripe-konto. Når key-en finnes brukes `stripe`-SDK for ekte kall.
//
// MVP-1 dekker KUN Stripe Connect (Adyen MarketPay og multi-currency er
// out of scope, jf. task-beskrivelsen).

import { logger } from "../../logger";

interface CreateExpressAccountInput {
  vendorId: string;
  email: string;
  countryCode: string;
  businessName: string;
}

interface CreateExpressAccountResult {
  stripeAccountId: string;
  onboardingUrl: string;
  mock: boolean;
}

interface TransferInput {
  /** Stripe Connect account-id (`acct_...`). */
  destinationAccountId: string;
  /** Beløp i øre (eller minste enhet for valutaen). */
  amount: number;
  currency: string;
  /** Idempotency-key for å unngå dobbel-utbetaling ved scheduler-retry. */
  idempotencyKey: string;
  /** Metadata som lagres på Stripe-transferen. */
  metadata?: Record<string, string>;
}

interface TransferResult {
  stripeTransferId: string;
  stripePayoutId: string | null;
  status: "paid" | "pending" | "failed";
  failureReason?: string;
  mock: boolean;
}

function getStripeSecret(): string | null {
  return process.env.STRIPE_SECRET_KEY || null;
}

async function loadStripe(): Promise<unknown | null> {
  const key = getStripeSecret();
  if (!key) return null;
  try {
    const mod = await import("stripe");
    const Stripe = (mod as unknown as { default: new (k: string) => unknown }).default;
    return new Stripe(key);
  } catch (err) {
    logger.warn("marketplace/stripe", "stripe-sdk ikke installert: " + (err as Error).message);
    return null;
  }
}

export async function createExpressAccount(
  input: CreateExpressAccountInput,
  returnUrl: string,
  refreshUrl: string,
): Promise<CreateExpressAccountResult> {
  const stripe = await loadStripe();
  if (!stripe) {
    const mockId = `acct_mock_${input.vendorId.slice(0, 8)}`;
    logger.info("marketplace/stripe", `mock createExpressAccount for vendor=${input.vendorId}`);
    return {
      stripeAccountId: mockId,
      onboardingUrl: `${refreshUrl}?mock=1&account=${mockId}`,
      mock: true,
    };
  }
  const s = stripe as { accounts: { create: (a: unknown) => Promise<{ id: string }> }; accountLinks: { create: (a: unknown) => Promise<{ url: string }> } };
  const account = await s.accounts.create({
    type: "express",
    country: input.countryCode,
    email: input.email,
    business_type: "company",
    company: { name: input.businessName },
    capabilities: { transfers: { requested: true } },
    metadata: { vendor_id: input.vendorId },
  });
  const link = await s.accountLinks.create({
    account: account.id,
    refresh_url: refreshUrl,
    return_url: returnUrl,
    type: "account_onboarding",
  });
  return { stripeAccountId: account.id, onboardingUrl: link.url, mock: false };
}

export async function fetchAccountStatus(
  stripeAccountId: string,
): Promise<{ chargesEnabled: boolean; payoutsEnabled: boolean; mock: boolean }> {
  const stripe = await loadStripe();
  if (!stripe || stripeAccountId.startsWith("acct_mock_")) {
    return { chargesEnabled: true, payoutsEnabled: true, mock: true };
  }
  const s = stripe as { accounts: { retrieve: (id: string) => Promise<{ charges_enabled: boolean; payouts_enabled: boolean }> } };
  const acct = await s.accounts.retrieve(stripeAccountId);
  return { chargesEnabled: !!acct.charges_enabled, payoutsEnabled: !!acct.payouts_enabled, mock: false };
}

export async function transferToVendor(input: TransferInput): Promise<TransferResult> {
  const stripe = await loadStripe();
  if (!stripe || input.destinationAccountId.startsWith("acct_mock_")) {
    logger.info("marketplace/stripe", `mock transferToVendor dest=${input.destinationAccountId} amount=${input.amount} idem=${input.idempotencyKey}`);
    return {
      stripeTransferId: `tr_mock_${input.idempotencyKey.slice(0, 12)}`,
      stripePayoutId: `po_mock_${input.idempotencyKey.slice(0, 12)}`,
      status: "paid",
      mock: true,
    };
  }
  try {
    const s = stripe as { transfers: { create: (a: unknown, opts: unknown) => Promise<{ id: string; destination_payment?: string }> } };
    const transfer = await s.transfers.create({
      amount: input.amount,
      currency: input.currency.toLowerCase(),
      destination: input.destinationAccountId,
      metadata: input.metadata,
    }, { idempotencyKey: input.idempotencyKey });
    return {
      stripeTransferId: transfer.id,
      stripePayoutId: transfer.destination_payment ?? null,
      status: "paid",
      mock: false,
    };
  } catch (err) {
    const msg = (err as Error).message;
    logger.error("marketplace/stripe", `transfer failed: ${msg}`);
    return {
      stripeTransferId: "",
      stripePayoutId: null,
      status: "failed",
      failureReason: msg,
      mock: false,
    };
  }
}
