// Task #1867 — BillingAdapter (utvidet).
//
// Dette interfacet er et tynt lag mellom fornyings-scheduleren og hvordan
// betalingen faktisk skjer. Implementasjonene er:
//
//   - `noop` (default): Ingen aktiv PSP-belasting. Kunden får faktura via
//     den vanlige invoice-flyten og betaler manuelt (`chargeMethod`
//     = "manual_invoice"). Renewal-jobben anser kallet som ferdig så
//     snart fornyings-ordren er opprettet — dunning kicker først inn
//     når fakturaen forfaller (egen mekanisme i invoice-service).
//   - `stripe` / `vipps` (kommende): Off-session belasting mot lagret
//     kort/agreement. `chargeMethod = "psp_charge"`. `chargeRenewal`
//     returnerer `{ ok: false, error }` ved 4xx/auth-fail —
//     dunning-state-machinen i `subscription-dunning.ts` plukker opp
//     dette og kjører retry-eskalering (1d / 3d / 7d).
//
// Det er VIKTIG at `chargeMethod` returneres slik at scheduleren kan
// avgjøre om en feil skal trigge dunning eller ikke. Manual invoice
// hopper over PSP-dunning (følges opp av invoice/inkasso-pipelinen),
// PSP-charge går rett inn i dunning-flyten ved feil.
//
// Task #3143 — BillingProviderAdapter er et rikt, provider-agnostisk
// interface for subscription-administrasjon på tvers av PSP-er. Det
// *utvider ikke* BillingAdapter (som er dedikert renewal-charger), men
// er et separat interface som PSP-adapterne (Stripe, Vipps, Klarna)
// implementerer der det er støttet.

import type { Order } from "@shared/schema";

export type BillingChargeMethod = "manual_invoice" | "psp_charge";

export interface BillingAdapterResult {
  ok: boolean;
  /** Hvordan betalingen skjer — styrer om dunning-state-machinen aktiveres ved feil. */
  chargeMethod: BillingChargeMethod;
  reference?: string;
  error?: string;
  /**
   * PSP-spesifikk avvisnings-kode (f.eks. Stripe `decline_code`).
   * Brukes av dunning-motoren til å klassifisere soft vs hard decline.
   */
  declineCode?: string;
}

export interface BillingAdapter {
  readonly name: string;
  chargeRenewal(order: Order): Promise<BillingAdapterResult>;
}

// =====================================================================
// Task #3143 — BillingProviderAdapter
// =====================================================================
// Rikt, provider-agnostisk interface for subscription-administrasjon.
// PSP-adapterne (Stripe, Vipps, Klarna) implementerer metodene der
// de er støttet. Metoder som ikke er tilgjengelig for en PSP kaster
// BillingProviderUnsupportedError.
// =====================================================================

export class BillingProviderUnsupportedError extends Error {
  constructor(provider: string, method: string) {
    super(`${provider}: ${method} er ikke støttet`);
    this.name = "BillingProviderUnsupportedError";
  }
}

export interface SubscriptionSummary {
  providerSubscriptionId: string;
  status: string;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  metadata: Record<string, unknown>;
}

export interface InvoiceSummary {
  providerInvoiceId: string;
  amount: number;
  currency: string;
  status: string;
  dueDate: Date | null;
  paidAt: Date | null;
  hostedUrl: string | null;
}

export interface EntitlementSyncResult {
  provider: string;
  subscriptionId: string;
  entitlements: Record<string, boolean | string | number>;
  syncedAt: Date;
}

export interface BillingProviderAdapter {
  readonly name: string;

  /** Hent én subscription direkte fra PSP. */
  getSubscription(providerSubscriptionId: string): Promise<SubscriptionSummary>;

  /** List alle subscriptions for en PSP-kunde. */
  listSubscriptions(providerCustomerId: string): Promise<SubscriptionSummary[]>;

  /** Sett subscription på pause (Stripe Pause Collection / custom impl). */
  pauseSubscription(providerSubscriptionId: string, until?: Date): Promise<void>;

  /** Gjenoppta en pauset subscription. */
  resumeSubscription(providerSubscriptionId: string): Promise<void>;

  /** Legg til en rabatt/coupon på subscription eller customer. */
  applyDiscount(providerSubscriptionId: string, couponOrPromotionCode: string): Promise<void>;

  /** Opprett en lenke der kunden kan oppdatere betalingsmetode. */
  createPaymentUpdateLink(
    providerSubscriptionId: string,
    returnUrl: string,
  ): Promise<{ url: string; expiresAt: Date | null }>;

  /** List fakturaer for en subscription. */
  listInvoices(providerSubscriptionId: string, limit?: number): Promise<InvoiceSummary[]>;

  /** Synk entitlementer fra PSP-abonnementet inn i intern modell. */
  syncEntitlements(providerSubscriptionId: string): Promise<EntitlementSyncResult>;
}

// =====================================================================
// Noop-implementasjon
// =====================================================================

class NoopBillingAdapter implements BillingAdapter {
  readonly name = "noop";
  async chargeRenewal(_order: Order): Promise<BillingAdapterResult> {
    // Manual-invoice-flyt: fornyings-ordren er opprettet, faktura sendes
    // via invoice-service. Vi returnerer ok=true fordi selve "charge"-
    // steget for denne adapteren bare betyr "ordre lagt — faktura går
    // sin gang". Eventuell betalings-svikt fanges av invoice/inkasso.
    return { ok: true, chargeMethod: "manual_invoice", reference: "noop-invoice-flow" };
  }
}

let activeAdapter: BillingAdapter = new NoopBillingAdapter();

export function getBillingAdapter(): BillingAdapter {
  return activeAdapter;
}

export function setBillingAdapter(adapter: BillingAdapter): void {
  activeAdapter = adapter;
}
