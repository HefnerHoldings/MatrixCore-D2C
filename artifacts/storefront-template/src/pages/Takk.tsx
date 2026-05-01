import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
import type { OrderConfirmationResponse } from "@matrixcore/storefront-sdk";

export default function Takk() {
  const [, params] = useRoute<{ orderId: string }>("/takk/:orderId");
  const orderId = params?.orderId;
  const [order, setOrder] = useState<OrderConfirmationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!orderId) return;
    sdk.getOrderConfirmation(orderId).then(setOrder).catch((e) => setError(String(e)));
  }, [orderId]);
  if (error) return <div>Fant ikke ordren.</div>;
  if (!order) return <div>Laster ordrebekreftelse …</div>;
  return (
    <section>
      <h1>Takk for bestillingen!</h1>
      <p>Ordrenummer: <strong>{order.orderNumber}</strong></p>
      <p>Status: {order.status}</p>
      <p>Total: {(order.totalMinor / 100).toFixed(2)} {order.currency}</p>
    </section>
  );
}
