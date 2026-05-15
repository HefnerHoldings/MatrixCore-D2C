// Task #2301 — `PostCheckoutUpsellAdapter`-grensesnitt.
//
// Felles abstraksjon over hver PSP. Storefront-flyten ser én og samme
// oppsalg-skjerm; hver PSP velger riktig vei (samme faktura,
// off-session-charge, ny checkout, eller `extend authorized`).
//
// Adapter-implementasjonene ligger i `./adapters/<psp>.ts` og er bevisst
// tynne — de orkestrerer mellom checkout-sesjons-state og eksisterende
// PaymentProvider-konnektorer (`server/services/payments/*`). Real PSP-
// kall delegeres til konnektorene; adapterne her vet bare hvordan
// post-checkout-flyten ser ut for sin PSP.

import type { CheckoutSession, UpsellOffer } from "@shared/schema";

export interface UpsellChargeContext {
  session: CheckoutSession;
  offer: UpsellOffer;
  // PSP-spesifikk state (Stripe payment_method_id, Vipps agreement_id,
  // Klarna order_id, faktura-id). Adapter er ansvarlig for å lagre
  // tilbake oppdatert state via `PostCheckoutUpsellAdapter.persistState`.
  pspState: Record<string, unknown>;
}

export type UpsellChargeOutcomeKind =
  // Beløpet er belastet og kunden trenger ikke å gjøre noe mer.
  | "charged"
  // Krever brukerinteraksjon (Stripe 3DS, Vipps app-bekreftelse, ny
  // Klarna-session). `redirectUrl`/`htmlSnippet`/`requiresAction` settes.
  | "requires_action"
  // PSP avviste — vi viser feilmelding og fortsetter til neste tilbud.
  | "failed"
  // Ikke aktuelt for denne PSP-en (f.eks. Vipps uten agreement).
  | "unsupported";

export interface UpsellChargeOutcome {
  kind: UpsellChargeOutcomeKind;
  paymentId?: string;
  redirectUrl?: string;
  htmlSnippet?: string;
  // Stripe Elements-clientSecret for in-place 3DS-håndtering på fronten.
  clientSecret?: string;
  failureReason?: string;
  // Oppdatert state som adapter ønsker persistert tilbake til
  // `psp_adapter_state.raw_state`.
  updatedState?: Record<string, unknown>;
}

export interface PostCheckoutUpsellAdapter {
  /** PSP-navn (faktura | stripe | vipps | klarna). */
  readonly name: string;

  /** Kan ordren utvides etter første capture/utstedelse? */
  canExtendOrder(ctx: UpsellChargeContext): boolean;

  /**
   * Forsøk å belaste tilbudet. Returnerer en outcome som forteller
   * orchestrasjonen hva fronten skal gjøre videre.
   */
  chargeUpsell(ctx: UpsellChargeContext): Promise<UpsellChargeOutcome>;

  /**
   * Kalles når oppsalg-vinduet stenger. Faktura-adapter bruker dette til
   * å utstede fakturaen, Klarna til å capture authorized ordre, Stripe/
   * Vipps gjør typisk ingenting (ble allerede capture'd).
   */
  finalizeWindow(ctx: { session: CheckoutSession; pspState: Record<string, unknown> }): Promise<void>;
}
