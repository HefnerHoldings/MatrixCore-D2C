// Task #2490 — Minimal Stripe Elements-wrapper for booking + ticket
// PSP-flyt. Laster Stripe.js fra CDN, mounter Payment Element mot
// `clientSecret`, og kaller `onPaid(intentId)` etter `confirmPayment`.
//
// Holdes liten med vilje — full Stripe React-SDK er ikke installert i
// storefront-template og det er for stort scope-løft for denne MVP-en.

import { useEffect, useRef, useState } from "react";

declare global {
  // Vi laster Stripe.js dynamisk via <script>. Typer er minimale.
  interface Window {
    Stripe?: (key: string) => {
      elements(opts: { clientSecret: string }): {
        create(type: string): { mount(sel: string): void };
        getElement(type: string): unknown;
      };
      confirmPayment(args: {
        elements: unknown;
        confirmParams: Record<string, unknown>;
        redirect: "if_required";
      }): Promise<{ error?: { message?: string }; paymentIntent?: { id: string; status: string } }>;
    };
  }
}

let scriptPromise: Promise<void> | null = null;
function loadStripeJs(): Promise<void> {
  if (typeof window !== "undefined" && window.Stripe) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://js.stripe.com/v3/";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("stripe_js_load_failed"));
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export interface StripePayProps {
  clientSecret: string;
  publishableKey: string;
  onPaid: (paymentIntentId: string) => void | Promise<void>;
  buttonLabel?: string;
}

export function StripePay({ clientSecret, publishableKey, onPaid, buttonLabel = "Betal" }: StripePayProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [elements, setElements] = useState<{ getElement(type: string): unknown } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stripe, setStripe] = useState<ReturnType<NonNullable<typeof window.Stripe>> | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadStripeJs()
      .then(() => {
        if (cancelled || !window.Stripe) return;
        const s = window.Stripe(publishableKey);
        const els = s.elements({ clientSecret });
        const paymentEl = els.create("payment");
        if (mountRef.current) paymentEl.mount(`#${mountRef.current.id}`);
        setStripe(s);
        setElements(els);
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [clientSecret, publishableKey]);

  async function pay() {
    if (!stripe || !elements) return;
    setBusy(true);
    setError("");
    try {
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: window.location.href },
        redirect: "if_required",
      });
      if (result.error) {
        setError(result.error.message || "betaling_feilet");
      } else if (result.paymentIntent && (result.paymentIntent.status === "succeeded" || result.paymentIntent.status === "requires_capture")) {
        await onPaid(result.paymentIntent.id);
      } else {
        setError(`Status: ${result.paymentIntent?.status ?? "ukjent"}`);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="stripe-pay">
      <div id={`stripe-mount-${clientSecret.slice(-8)}`} ref={(el) => { mountRef.current = el; }} />
      <button type="button" onClick={pay} disabled={busy || !elements} data-testid="button-stripe-pay">
        {busy ? "Behandler…" : buttonLabel}
      </button>
      {error && <p style={{ color: "crimson" }} data-testid="text-stripe-error">{error}</p>}
    </div>
  );
}

export async function fetchStripeConfig(): Promise<string | null> {
  try {
    const r = await fetch("/api/v1/storefront/stripe-config");
    const d = await r.json();
    return d.publishableKey || null;
  } catch {
    return null;
  }
}
