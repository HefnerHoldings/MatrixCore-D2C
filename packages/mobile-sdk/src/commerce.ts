// Cart + checkout-binding mot storefront-API-et. SDK eier ikke cart-
// state — caller (appen) holder den. Vi tilbyr bare HTTP-wrappere.

import type { MobileClient } from "./client";

export interface CartLine {
  productId: string;
  quantity: number;
  variantId?: string | null;
}

export interface Cart {
  lines: CartLine[];
  subtotal_ore: number;
  currency: string;
}

export interface CheckoutDraft {
  cart: Cart;
  customer: {
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
  };
  shippingAddress?: Record<string, string>;
  notes?: string;
}

export async function getCart(client: MobileClient, cartId: string): Promise<Cart> {
  const res = await client.request<{ data: Cart }>(
    `/api/storefront/v1/cart/${encodeURIComponent(cartId)}`,
  );
  return res.data;
}

export async function addToCart(client: MobileClient, cartId: string, line: CartLine): Promise<Cart> {
  const res = await client.request<{ data: Cart }>(
    `/api/storefront/v1/cart/${encodeURIComponent(cartId)}/lines`,
    {
      method: "POST",
      body: JSON.stringify(line),
      idempotencyKey: `cart:${cartId}:line:${line.productId}:${line.variantId ?? "default"}`,
    },
  );
  return res.data;
}

export async function startCheckout(client: MobileClient, draft: CheckoutDraft): Promise<{ checkoutId: string; nextStep: string }> {
  return client.request("/api/storefront/v1/checkout/start", {
    method: "POST",
    body: JSON.stringify(draft),
    idempotencyKey: `checkout:${cryptoRandomId()}`,
  });
}

function cryptoRandomId(): string {
  // RN ≥ 0.73 har globalThis.crypto.randomUUID(). Fallback til
  // Math.random for eldre runtimes — gir ikke krypto-sikker UUID,
  // men holder for idempotency-nøkkel-bruk.
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
