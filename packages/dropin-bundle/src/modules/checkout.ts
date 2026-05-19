// Checkout-modul. Tynt wrapper rundt `/api/storefront/v1/checkout/*`.
// Hovedjobben er å koble cart-state til checkout-draft + å gjøre redirect
// til PSP (Vipps/Stripe/Klarna) eller åpne wallet-ark når tilgjengelig.

import type { ModuleContext } from "../core/module-loader";
import { loadModule } from "../core/module-loader";
import type { CartApi } from "./cart";

export interface CheckoutStartOpts {
  paymentMethod?: "vipps" | "stripe" | "klarna" | "apple_pay" | "google_pay";
  redirectUrl?: string;
  customer?: { email?: string; phone?: string };
}

export interface CheckoutDraft {
  draftId: string;
  total: number;
  currency: string;
}

export interface CheckoutApi {
  start(opts?: CheckoutStartOpts): Promise<{ redirectUrl?: string; draftId?: string }>;
  draft(opts?: CheckoutStartOpts): Promise<CheckoutDraft>;
}

export function install(ctx: ModuleContext): CheckoutApi {
  async function gatherLines() {
    const cart = await loadModule<CartApi>("cart", ctx);
    return cart.state().lines;
  }

  async function draft(opts: CheckoutStartOpts = {}): Promise<CheckoutDraft> {
    const lines = await gatherLines();
    return ctx.transport.post<CheckoutDraft>("/api/storefront/v1/checkout/draft", {
      lines, customer: opts.customer ?? {},
    });
  }

  async function start(opts: CheckoutStartOpts = {}) {
    const lines = await gatherLines();
    ctx.bus.emit("checkout:start", { lines, paymentMethod: opts.paymentMethod });
    const res = await ctx.transport.post<{ redirectUrl?: string; draftId?: string }>(
      "/api/storefront/v1/checkout/express/start",
      {
        lines,
        paymentMethod: opts.paymentMethod ?? "vipps",
        redirectUrl: opts.redirectUrl ?? (typeof location !== "undefined" ? location.href : undefined),
        customer: opts.customer ?? {},
      },
    );
    if (res.redirectUrl && typeof location !== "undefined") {
      location.href = res.redirectUrl;
    }
    return res;
  }

  return { start, draft };
}
