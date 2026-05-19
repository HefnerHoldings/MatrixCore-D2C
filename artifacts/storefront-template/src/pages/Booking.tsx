// Task #2490 — Storefront booking-flyt: kunde velger tjeneste → tid →
// fyller ut kontakt-info → (ev. PSP-prepayment) → bestiller. Bruker
// /api/v1/services + /api/v1/bookings + Stripe-prepayment for tjenester
// med paymentMode 'deposit'/'full'.

import { useEffect, useMemo, useState } from "react";
import { StripePay, fetchStripeConfig } from "./StripePay";

interface Service {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  priceOre: number;
  depositOre: number | null;
  paymentMode: "on_site" | "deposit" | "full";
}

interface Slot {
  startsAt: string;
  endsAt: string;
}

function frontIdParam(): string {
  const url = new URL(window.location.href);
  return url.searchParams.get("frontId") || (window as { __FRONT_ID__?: string }).__FRONT_ID__ || "";
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function BookingPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState<string>("");
  const [date, setDate] = useState<string>(todayIso());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slot, setSlot] = useState<string>("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "ok" | "error">("idle");
  const [message, setMessage] = useState<string>("");
  const [clientSecret, setClientSecret] = useState<string>("");
  const [pubKey, setPubKey] = useState<string>("");
  const [paidOre, setPaidOre] = useState<number | null>(null);

  const frontId = frontIdParam();
  const selected = useMemo(() => services.find((s) => s.id === serviceId), [services, serviceId]);
  const requiresPrepay = selected?.paymentMode === "deposit" || selected?.paymentMode === "full";
  const prepayAmountOre = selected
    ? selected.paymentMode === "full"
      ? selected.priceOre
      : selected.paymentMode === "deposit"
        ? (selected.depositOre ?? selected.priceOre)
        : 0
    : 0;

  useEffect(() => {
    if (!frontId) return;
    fetch(`/api/v1/services?frontId=${encodeURIComponent(frontId)}`)
      .then((r) => r.json())
      .then((d) => setServices(d.services || []))
      .catch(() => setServices([]));
    fetchStripeConfig().then((k) => setPubKey(k || ""));
  }, [frontId]);

  useEffect(() => {
    if (!serviceId || !date) {
      setSlots([]);
      return;
    }
    fetch(
      `/api/v1/services/${encodeURIComponent(serviceId)}/availability?from=${date}&to=${date}&frontId=${encodeURIComponent(frontId)}`,
    )
      .then((r) => r.json())
      .then((d) => setSlots(d.slots || []))
      .catch(() => setSlots([]));
  }, [serviceId, date, frontId]);

  async function startPrepay() {
    // Hard gate: må ha alt på plass FØR vi lager payment intent — ellers
    // kan kunden bli belastet uten at vi får opprettet bookingen
    // etterpå (submit() bailer ut hvis name/email mangler).
    if (!serviceId || !slot || !name.trim() || !email.trim()) {
      setStatus("error");
      setMessage("Fyll inn navn, e-post og velg tid før du betaler.");
      return;
    }
    setMessage("");
    try {
      const r = await fetch("/api/v1/bookings/payment-intent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ serviceId, frontId }),
      });
      const d = await r.json();
      if (!r.ok || !d.clientSecret) throw new Error(d.error || "intent_feilet");
      setClientSecret(d.clientSecret);
    } catch (err: unknown) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  async function submit(stripePaymentIntentId: string | null) {
    if (!serviceId || !slot || !name || !email) {
      // Skal ikke skje pga gate i startPrepay/onFreeSubmit, men hvis
      // det skjer EFTER vellykket Stripe-confirm må kunden ikke
      // sitte igjen uten booking — vis hard feil med intent-id slik
      // at support kan refundere/opprette manuelt.
      setStatus("error");
      setMessage(
        stripePaymentIntentId
          ? `Mangler navn/e-post — kontakt oss med ref ${stripePaymentIntentId} for å fullføre eller refundere.`
          : "Fyll inn navn og e-post.",
      );
      return;
    }
    setStatus("saving");
    try {
      const res = await fetch("/api/v1/bookings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          serviceId,
          frontId,
          startsAt: slot,
          contactName: name,
          contactEmail: email,
          contactPhone: phone || null,
          stripePaymentIntentId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // Task #2544 — serveren auto-refunderer hvis betalingen lyktes
        // men bookingen feilet. Vis tydelig melding i stedet for
        // support-ref.
        if (data && typeof data === "object" && "refunded" in data) {
          setStatus("error");
          setMessage(
            data.refunded
              ? (data.message ||
                  "Vi kunne ikke fullføre bestillingen, så betalingen er refundert automatisk.")
              : (data.message ||
                  `Vi kunne ikke fullføre bestillingen. Kontakt oss med ref ${stripePaymentIntentId} for refundering.`),
          );
          return;
        }
        throw new Error(data.error || "feil");
      }
      setStatus("ok");
      if (stripePaymentIntentId) {
        setPaidOre(prepayAmountOre);
        const label = selected?.paymentMode === "deposit" ? "depositum" : "betalt";
        setMessage(
          `Time bestilt — ${label} ${prepayAmountOre / 100} kr. Bekreftelses-mail sendt til ${email}.`,
        );
      } else {
        setPaidOre(null);
        setMessage(`Time bestilt — bekreftelses-mail sendt til ${email}.`);
      }
    } catch (err: unknown) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  function onFreeSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submit(null);
  }

  if (!frontId) return <p data-testid="text-no-front">Mangler ?frontId i URL.</p>;

  return (
    <section style={{ display: "grid", gap: 16 }}>
      <h1 data-testid="text-page-title">Book time</h1>
      <label>
        Tjeneste
        <select
          data-testid="select-service"
          value={serviceId}
          onChange={(e) => { setServiceId(e.target.value); setSlot(""); setClientSecret(""); }}
        >
          <option value="">— velg —</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.durationMinutes} min)
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <p data-testid={`text-service-${selected.id}`}>
          {selected.description ?? ""} — {selected.priceOre / 100} kr
          {selected.paymentMode === "deposit" && selected.depositOre
            ? ` (depositum ${selected.depositOre / 100} kr)`
            : ""}
        </p>
      )}
      <label>
        Dato
        <input
          data-testid="input-date"
          type="date"
          value={date}
          min={todayIso()}
          onChange={(e) => { setDate(e.target.value); setSlot(""); }}
        />
      </label>
      {serviceId && (
        <div>
          <p>Ledige tider:</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {slots.length === 0 && <span data-testid="text-no-slots">Ingen ledige tider.</span>}
            {slots.map((s) => (
              <button
                key={s.startsAt}
                type="button"
                data-testid={`button-slot-${s.startsAt}`}
                onClick={() => setSlot(s.startsAt)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: slot === s.startsAt ? "2px solid #333" : "1px solid #ccc",
                  background: slot === s.startsAt ? "#eef" : "#fff",
                }}
              >
                {new Date(s.startsAt).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
              </button>
            ))}
          </div>
        </div>
      )}
      {slot && (
        <form onSubmit={requiresPrepay ? (e) => { e.preventDefault(); void startPrepay(); } : onFreeSubmit} style={{ display: "grid", gap: 8 }}>
          <input data-testid="input-name" placeholder="Navn" value={name} onChange={(e) => setName(e.target.value)} />
          <input data-testid="input-email" type="email" placeholder="E-post" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input data-testid="input-phone" placeholder="Mobil (for SMS-reminder)" value={phone} onChange={(e) => setPhone(e.target.value)} />
          {requiresPrepay && !clientSecret && (
            <button
              type="submit"
              data-testid="button-prepay-start"
              disabled={!name.trim() || !email.trim()}
            >
              Gå til betaling
            </button>
          )}
          {!requiresPrepay && (
            <button
              type="submit"
              data-testid="button-submit-booking"
              disabled={status === "saving" || !name.trim() || !email.trim()}
            >
              {status === "saving" ? "Bestiller…" : "Bestill time"}
            </button>
          )}
        </form>
      )}
      {requiresPrepay && clientSecret && pubKey && (
        <StripePay
          clientSecret={clientSecret}
          publishableKey={pubKey}
          buttonLabel={selected?.paymentMode === "deposit" ? "Betal depositum" : "Betal"}
          onPaid={(intentId) => submit(intentId)}
        />
      )}
      {requiresPrepay && clientSecret && !pubKey && (
        <p style={{ color: "crimson" }} data-testid="text-no-pubkey">Stripe-konfig mangler.</p>
      )}
      {status === "ok" && <p data-testid="text-booking-ok">{message}</p>}
      {status === "ok" && paidOre !== null && (
        <p data-testid="text-booking-paid">Betalt: {paidOre / 100} kr</p>
      )}
      {status === "error" && <p data-testid="text-booking-error" style={{ color: "crimson" }}>{message}</p>}
    </section>
  );
}
