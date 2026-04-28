// BillingAdapter — thin interface so the renewal scheduler is decoupled from
// the actual payment mechanism. v1 ships the no-op adapter (the existing
// invoice/Woo flow handles payment after the renewal order is created),
// but a future Stripe / Vipps recurring-card adapter can be plugged in
// without touching the scheduler.

import type { Order } from "@shared/schema";

export interface BillingAdapterResult {
  ok: boolean;
  reference?: string;
  error?: string;
}

export interface BillingAdapter {
  readonly name: string;
  chargeRenewal(order: Order): Promise<BillingAdapterResult>;
}

class NoopBillingAdapter implements BillingAdapter {
  readonly name = "noop";
  async chargeRenewal(_order: Order): Promise<BillingAdapterResult> {
    return { ok: true, reference: "noop-invoice-flow" };
  }
}

let activeAdapter: BillingAdapter = new NoopBillingAdapter();

export function getBillingAdapter(): BillingAdapter {
  return activeAdapter;
}

export function setBillingAdapter(adapter: BillingAdapter): void {
  activeAdapter = adapter;
}
