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
