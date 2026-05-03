// Task #822 — Vipps Senere stub-adapter.
//
// Vipps Senere ("Pay Later" / Vipps Faktura) er ikke offentlig tilgjengelig
// i Vipps' nye PSP-API ennå. Vi registrerer adapteren i registryen så vi kan
// gate funksjonen via per-front BNPL-konfig og admin-toggle, men alle
// PaymentProvider-metoder kaster `provider_not_implemented` (HTTP 501) inntil
// Vipps åpner produktet. Da byttes denne klassen ut med en ekte adapter.

import {
  type PaymentProvider,
  type PaymentProviderMode,
  type CreatePaymentIntentArgs,
  type CreatePaymentIntentResult,
  type CreateCheckoutSessionArgs,
  type CreateCheckoutSessionResult,
  type CreateSubscriptionArgs,
  type CreateSubscriptionResult,
  type RefundArgs,
  type RefundResult,
  type VerifyWebhookResult,
  PaymentProviderError,
} from "./payment-provider";

export interface VippsSenereAdapterDeps {
  frontId: string | null;
  providerAccountId: string;
  mode: PaymentProviderMode;
}

const NOT_IMPLEMENTED = (op: string): PaymentProviderError =>
  new PaymentProviderError(
    `Vipps Senere er foreløpig ikke koblet til (${op}). Konfigurasjonen er klar i admin, men Vipps har ikke åpnet produktet for vår merchant ennå.`,
    "vipps_senere_not_implemented",
    501,
  );

export class VippsSenereAdapter implements PaymentProvider {
  readonly name = "vipps_senere";
  readonly mode: PaymentProviderMode;
  private readonly frontId: string | null;
  private readonly providerAccountId: string;

  constructor(deps: VippsSenereAdapterDeps) {
    this.frontId = deps.frontId;
    this.providerAccountId = deps.providerAccountId;
    this.mode = deps.mode;
  }

  async createPaymentIntent(_args: CreatePaymentIntentArgs): Promise<CreatePaymentIntentResult> {
    throw NOT_IMPLEMENTED("createPaymentIntent");
  }

  async createCheckoutSession(_args: CreateCheckoutSessionArgs): Promise<CreateCheckoutSessionResult> {
    throw NOT_IMPLEMENTED("createCheckoutSession");
  }

  async createSubscription(_args: CreateSubscriptionArgs): Promise<CreateSubscriptionResult> {
    throw NOT_IMPLEMENTED("createSubscription");
  }

  async cancelSubscription(_providerSubscriptionId: string): Promise<void> {
    throw NOT_IMPLEMENTED("cancelSubscription");
  }

  async refund(_args: RefundArgs): Promise<RefundResult> {
    throw NOT_IMPLEMENTED("refund");
  }

  verifyWebhook(_rawBody: Buffer | string, _signature: string): VerifyWebhookResult {
    throw NOT_IMPLEMENTED("verifyWebhook");
  }

  describe(): { frontId: string | null; providerAccountId: string } {
    return { frontId: this.frontId, providerAccountId: this.providerAccountId };
  }
}
