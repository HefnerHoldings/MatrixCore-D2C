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

interface StripeRefundLike {
  id: string;
  status: string;
  amount: number;
}

interface StripeClientLike {
  paymentIntents: {
    create: (a: Record<string, unknown>) => Promise<StripeIntentLike>;
    retrieve: (id: string) => Promise<StripeIntentLike>;
    cancel: (id: string, params?: Record<string, unknown>) => Promise<StripeIntentLike>;
  };
  refunds: {
    create: (a: Record<string, unknown>) => Promise<StripeRefundLike>;
  };
}

let cachedClient: StripeClientLike | null | undefined;

// Test-only helper: lar testene injisere et mocket Stripe-objekt slik
// at auto-refund-grenene i `refundPaymentIntentIfCharged` kan dekkes
// uten å treffe ekte Stripe. Send `null` for å simulere "stripe not
// configured", eller `undefined` for å nullstille cachen.
export function __setStripeClientForTests(
  client: StripeClientLike | null | undefined,
): void {
  cachedClient = client;
}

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
  // Task #2875 — Når true brukes `capture_method: 'manual'` slik at vi
  // kun «holder» beløpet på kortet og kan kapture det ved no-show eller
  // cancele uten belastning hvis kunden møter opp. Brukes av tjenester
  // med `holdCardForNoShow=true`.
  holdOnly?: boolean;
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
  const params: Record<string, unknown> = {
    amount: input.amountOre,
    currency: "nok",
    description: input.description,
    metadata: input.metadata,
    setup_future_usage: "off_session",
    automatic_payment_methods: { enabled: true },
  };
  if (input.holdOnly) {
    params.capture_method = "manual";
    // setup_future_usage er ikke gyldig sammen med manual capture på
    // alle metoder; trygt å droppe — vi har payment_method-ID lagret
    // i hold-modus uansett.
    delete params.setup_future_usage;
  }
  const intent = await stripe.paymentIntents.create(params);
  return {
    intentId: intent.id,
    clientSecret: intent.client_secret ?? null,
    amountOre: intent.amount,
  };
}

// Task #2875 — Kapture eller cancel et tidligere holdt beløp (no-show
// flow). `capture` belaster det fulle hold-beløpet (eller mindre via
// `amountOre`); `cancel` frigir hold-en uten belastning. Returnerer
// `{ ok: true }` ved suksess, ellers ufarlig respons med error-streng.
export interface HoldResult {
  ok: boolean;
  status: string;
  amountOre?: number;
  error?: string;
}

export async function holdOrCancelPaymentIntent(
  intentId: string,
  action: "capture" | "cancel",
  opts: { amountOre?: number; reason?: string } = {},
): Promise<HoldResult> {
  const stripe = await getStripe();
  if (!stripe) return { ok: false, status: "stripe_not_configured" };
  try {
    if (action === "capture") {
      const params: Record<string, unknown> = {};
      if (opts.amountOre) params.amount_to_capture = opts.amountOre;
      const i = await (stripe.paymentIntents as unknown as {
        capture: (id: string, p?: Record<string, unknown>) => Promise<StripeIntentLike>;
      }).capture(intentId, params);
      logger.info(TAG, "Captured hold", { intentId, amount: i.amount });
      return { ok: true, status: i.status, amountOre: i.amount };
    }
    const i = await stripe.paymentIntents.cancel(intentId, {
      cancellation_reason: opts.reason ?? "requested_by_customer",
    });
    return { ok: true, status: i.status, amountOre: i.amount };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.warn(TAG, "Hold-handling feilet", { intentId, action, error: msg });
    return { ok: false, status: "stripe_error", error: msg };
  }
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

// Task #2544 — Refund-helper for booking/billett-utstedelse som feiler
// ETTER vellykket Stripe-betaling. Sjekker intent-status først:
//   - `succeeded`           → opprett refusjon (full)
//   - `requires_capture`    → cancel intent (frigir hold, ingen capture)
//   - alt annet             → no-op (kunden ble aldri belastet)
// Returnerer en strukturert beskrivelse slik at kalleren kan logge og
// melde tilbake til kunden. Kaster ALDRI — for å unngå at en feil i
// refund-flyten maskerer den opprinnelige feilen kunden så.
export interface AutoRefundResult {
  refunded: boolean;
  reason:
    | "refunded"
    | "intent_cancelled"
    | "not_charged"
    | "stripe_not_configured"
    | "stripe_error";
  refundId?: string;
  amountOre?: number;
  intentStatus?: string;
  error?: string;
}

export async function refundPaymentIntentIfCharged(
  intentId: string,
  metadata: Record<string, string> = {},
): Promise<AutoRefundResult> {
  const stripe = await getStripe();
  if (!stripe) {
    return { refunded: false, reason: "stripe_not_configured" };
  }
  try {
    const intent = await stripe.paymentIntents.retrieve(intentId);
    if (intent.status === "succeeded") {
      const refund = await stripe.refunds.create({
        payment_intent: intent.id,
        reason: "requested_by_customer",
        metadata: { auto_refund: "true", ...metadata },
      });
      logger.info(TAG, "Auto-refund utført", {
        intentId,
        refundId: refund.id,
        amountOre: refund.amount,
        ...metadata,
      });
      return {
        refunded: true,
        reason: "refunded",
        refundId: refund.id,
        amountOre: refund.amount,
        intentStatus: intent.status,
      };
    }
    if (intent.status === "requires_capture") {
      await stripe.paymentIntents.cancel(intent.id, {
        cancellation_reason: "abandoned",
      });
      logger.info(TAG, "Auto-refund: intent cancelled (uncaptured)", {
        intentId,
        ...metadata,
      });
      return {
        refunded: true,
        reason: "intent_cancelled",
        amountOre: intent.amount,
        intentStatus: intent.status,
      };
    }
    logger.warn(TAG, "Auto-refund hoppet over — intent ikke belastet", {
      intentId,
      status: intent.status,
      ...metadata,
    });
    return { refunded: false, reason: "not_charged", intentStatus: intent.status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Auto-refund feilet", { intentId, error: msg, ...metadata });
    return { refunded: false, reason: "stripe_error", error: msg };
  }
}
