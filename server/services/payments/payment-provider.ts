// Task #226 (T5) — `PaymentProvider`-interface.
//
// Felles API for alle PSP-konnektorer. CheckoutPipeline, faktura-tjeneste,
// abonnement-motoren og admin-API jobber utelukkende mot dette interfacet.
// Konkrete implementasjoner: `stripe-adapter.ts` (T5),
// `vipps-adapter.ts` / `klarna-adapter.ts` (T8).

export type PaymentProviderMode = "test" | "live";

export interface CustomerArgs {
  customerId?: string | null;
  email?: string | null;
  name?: string | null;
  phone?: string | null;
}

export interface CreatePaymentIntentArgs {
  orderId: string;
  amount: number;        // i øre, > 0
  currency: string;      // 'NOK' | 'SEK' | …
  description?: string;
  customer?: CustomerArgs;
  metadata?: Record<string, string | undefined>;
  // Hvis satt: bruk denne som `idempotencyKey` mot PSP.
  idempotencyKey?: string;
  // Off-session belasting (recurring renewal). Krever `customerId` og
  // `paymentMethodId` på samme PSP-konto.
  offSession?: boolean;
  customerId?: string;
  paymentMethodId?: string;
}

export interface CreatePaymentIntentResult {
  paymentId: string;                 // vår intern `payments.id`
  providerPaymentIntentId: string;   // Stripe `pi_…`
  clientSecret: string | null;       // for Stripe Elements
  status: PaymentStatus;
  amount: number;
  currency: string;
}

export interface CreateCheckoutSessionArgs {
  orderId: string;
  amount: number;
  currency: string;
  customer?: CustomerArgs;
  successUrl: string;
  cancelUrl: string;
  description?: string;
  metadata?: Record<string, string>;
}

export interface CreateCheckoutSessionResult {
  paymentId: string;
  providerCheckoutSessionId: string;
  redirectUrl: string;
  // Klarna Checkout v3 returnerer en `html_snippet` som rendres som
  // widget på siden vår (ikke en redirect). Andre PSP-er lar dette være
  // udefinert. Klienten bruker dette feltet til å velge mellom redirect
  // (vipps/stripe) og inline-widget (klarna).
  htmlSnippet?: string;
}

export interface CreateSubscriptionArgs {
  subscriptionId: string;       // vår intern `subscriptions.id`
  planRef: string;              // PSP-side product/price-id (Stripe `price_…`)
  customer: CustomerArgs;
  metadata?: Record<string, string>;
}

export interface CreateSubscriptionResult {
  paymentId: string | null;            // første invoice/payment hvis lagt
  providerSubscriptionId: string;
  providerCustomerId: string;
  status: string;                       // PSP-status (active, trialing, …)
}

export interface RefundArgs {
  paymentId: string;            // `payments.id`
  amount?: number;              // null = full refusjon
  reason?: "duplicate" | "fraudulent" | "requested_by_customer" | "other";
}

export interface RefundResult {
  refundId: string;
  amountRefunded: number;
  status: "succeeded" | "pending" | "failed";
}

export interface VerifyWebhookResult {
  eventId: string;              // vendor `event.id` for idempotens
  eventType: string;            // f.eks. `payment_intent.succeeded`
  occurredAt: Date;
  data: unknown;                // hele event-en (vendor-spesifikk)
}

export type PaymentStatus =
  | "pending"
  | "requires_action"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "refunded"
  | "partially_refunded";

export interface CapturePaymentArgs {
  paymentId: string;
  amount?: number; // i øre. Tom = capture hele autoriserte beløpet.
}

export interface CapturePaymentResult {
  paymentId: string;
  amountCaptured: number;
  status: "succeeded";
}

export interface PaymentProvider {
  readonly name: string;        // 'stripe' | 'vipps' | 'klarna'
  readonly mode: PaymentProviderMode;

  createPaymentIntent(args: CreatePaymentIntentArgs): Promise<CreatePaymentIntentResult>;
  createCheckoutSession(args: CreateCheckoutSessionArgs): Promise<CreateCheckoutSessionResult>;
  createSubscription(args: CreateSubscriptionArgs): Promise<CreateSubscriptionResult>;
  cancelSubscription(providerSubscriptionId: string): Promise<void>;
  refund(args: RefundArgs): Promise<RefundResult>;
  verifyWebhook(rawBody: Buffer | string, signature: string): VerifyWebhookResult;
  // Task #262: manuell capture av en autorisert betaling. Vipps krever
  // dette eksplisitt etter AUTHORIZED-eventet; Stripe/Klarna har egne
  // adapter-implementasjoner ved behov.
  capturePayment?(args: CapturePaymentArgs): Promise<CapturePaymentResult>;
}

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    public code: string,
    public httpStatus: number = 400,
    public cause?: unknown,
  ) {
    super(message);
    this.name = "PaymentProviderError";
  }
}
