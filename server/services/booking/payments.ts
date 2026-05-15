// Task #2298 — Stripe-prepayment for booking + event-billett.
// Lager PaymentIntent med setup_future_usage='off_session' så vi kan
// gjenbruke betalingsmetoden ved no-show-debit. Verifiserer intent +
// pris-match før vi tillater å skape booking/ticket.

import { logger } from "../../logger";

const TAG = "BookingPayments";

interface StripeIntentLike {
  id: string;
  status: string;
  amount: number;
  currency: string;
  client_secret?: string | null;
  payment_method?: string | null;
}

interface StripeClientLike {
  paymentIntents: {
    create: (a: Record<string, unknown>) => Promise<StripeIntentLike>;
    retrieve: (id: string) => Promise<StripeIntentLike>;
  };
}

let cachedClient: StripeClientLike | null | undefined;

async function getStripe(): Promise<StripeClientLike | null> {
  if (cachedClient !== undefined) return cachedClient;
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) { cachedClient = null; return null; }
  const mod = await import("stripe").catch(() => null);
  const Ctor = (mod as { default?: new (k: string) => StripeClientLike } | null)?.default;
  if (!Ctor) { cachedClient = null; return null; }
  cachedClient = new Ctor(apiKey);
  return cachedClient;
}

export interface CreatePaymentIntentInput {
  amountOre: number;
  description: string;
  metadata: Record<string, string>;
}

export interface CreatePaymentIntentResult {
  intentId: string;
  clientSecret: string | null;
  amountOre: number;
}

export async function createBookingPaymentIntent(
  input: CreatePaymentIntentInput,
): Promise<CreatePaymentIntentResult> {
  const stripe = await getStripe();
  if (!stripe) throw new Error("stripe_not_configured");
  if (input.amountOre <= 0) throw new Error("amount_must_be_positive");
  const intent = await stripe.paymentIntents.create({
    amount: input.amountOre,
    currency: "nok",
    description: input.description,
    metadata: input.metadata,
    setup_future_usage: "off_session",
    automatic_payment_methods: { enabled: true },
  });
  return {
    intentId: intent.id,
    clientSecret: intent.client_secret ?? null,
    amountOre: intent.amount,
  };
}

export interface VerifiedIntent {
  intentId: string;
  amountOre: number;
  paymentMethodId: string | null;
}

// Sjekker at intent eksisterer, er bekreftet/captured og at metadataen
// matcher den ressursen vi er i ferd med å lage. Returnerer betalt
// beløp + lagret payment_method (for senere off-session-debit).
export async function verifyPaymentIntent(opts: {
  intentId: string;
  expectedMetadata: Record<string, string>;
  minAmountOre: number;
}): Promise<VerifiedIntent> {
  const stripe = await getStripe();
  if (!stripe) throw new Error("stripe_not_configured");
  let intent: StripeIntentLike;
  try {
    intent = await stripe.paymentIntents.retrieve(opts.intentId);
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente PaymentIntent", { intentId: opts.intentId, error: String(err) });
    throw new Error("invalid_payment_intent");
  }
  const okStatus = intent.status === "succeeded" || intent.status === "requires_capture";
  if (!okStatus) throw new Error(`payment_not_completed:${intent.status}`);
  if (intent.amount < opts.minAmountOre) throw new Error("payment_amount_too_low");
  // Metadata-match — hindrer at en intent for én ressurs gjenbrukes for
  // en annen ressurs (og at man kan smugle inn andres intent).
  const fullIntent = intent as StripeIntentLike & { metadata?: Record<string, string> };
  for (const [k, v] of Object.entries(opts.expectedMetadata)) {
    if (fullIntent.metadata?.[k] !== v) {
      throw new Error(`payment_metadata_mismatch:${k}`);
    }
  }
  return {
    intentId: intent.id,
    amountOre: intent.amount,
    paymentMethodId: intent.payment_method ?? null,
  };
}
