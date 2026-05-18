// Task #2490 — Storefront event-billett-kjøp. Lister publiserte events
// for en front og lar kunden kjøpe N billetter. Betalte billett-typer
// går via Stripe Payment Intent før utstedelse. Etter kjøp får kunden
// QR-kode på e-post + lenke til /min-side/billetter/:id.

import { useEffect, useState } from "react";
import { Link } from "wouter";
import { StripePay, fetchStripeConfig } from "./StripePay";

interface EventRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  venueName: string | null;
  startsAt: string;
}
interface TicketType {
  id: string;
  name: string;
  description: string | null;
  priceOre: number;
  remaining: number | null;
}
interface IssuedTicket {
  id: string;
  qrToken: string;
  status: string;
}

function frontIdParam(): string {
  const url = new URL(window.location.href);
  return url.searchParams.get("frontId") || (window as { __FRONT_ID__?: string }).__FRONT_ID__ || "";
}

export default function BilletterPage() {
  const frontId = frontIdParam();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [eventId, setEventId] = useState<string>("");
  const [types, setTypes] = useState<TicketType[]>([]);
  const [ttId, setTtId] = useState<string>("");
  const [qty, setQty] = useState(1);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [issued, setIssued] = useState<IssuedTicket[]>([]);
  const [error, setError] = useState<string>("");
  const [clientSecret, setClientSecret] = useState<string>("");
  const [pubKey, setPubKey] = useState<string>("");
  const [paidOre, setPaidOre] = useState<number | null>(null);

  const selectedType = types.find((t) => t.id === ttId);
  const requiresPay = !!selectedType && selectedType.priceOre > 0;

  useEffect(() => {
    if (!frontId) return;
    fetch(`/api/v1/events?frontId=${encodeURIComponent(frontId)}`)
      .then((r) => r.json())
      .then((d) => setEvents(d.events || []))
      .catch(() => setEvents([]));
    fetchStripeConfig().then((k) => setPubKey(k || ""));
  }, [frontId]);

  useEffect(() => {
    if (!eventId) {
      setTypes([]);
      return;
    }
    fetch(`/api/v1/events/${encodeURIComponent(eventId)}?frontId=${encodeURIComponent(frontId)}`)
      .then((r) => r.json())
      .then((d) => setTypes(d.ticketTypes || []))
      .catch(() => setTypes([]));
  }, [eventId, frontId]);

  async function startPay() {
    // Hard gate: navn + e-post MÅ være på plass før vi tar betaling,
    // ellers risikerer vi belastet kort uten utstedte billetter.
    if (!eventId || !ttId || !name.trim() || !email.trim()) {
      setError("Fyll inn navn og e-post før du betaler.");
      return;
    }
    setError("");
    try {
      const r = await fetch(`/api/v1/events/${encodeURIComponent(eventId)}/tickets/payment-intent`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ticketTypeId: ttId, frontId, quantity: qty }),
      });
      const d = await r.json();
      if (!r.ok || !d.clientSecret) throw new Error(d.error || "intent_feilet");
      setClientSecret(d.clientSecret);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function issue(stripePaymentIntentId: string | null) {
    if (!eventId || !ttId || !name || !email) {
      setError(
        stripePaymentIntentId
          ? `Mangler navn/e-post — kontakt oss med ref ${stripePaymentIntentId} for å fullføre eller refundere.`
          : "Fyll inn navn og e-post.",
      );
      return;
    }
    setError("");
    try {
      const res = await fetch(`/api/v1/events/${encodeURIComponent(eventId)}/tickets`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ticketTypeId: ttId,
          frontId,
          holderName: name,
          holderEmail: email,
          quantity: qty,
          stripePaymentIntentId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // Task #2544 — serveren auto-refunderer hvis betalingen lyktes
        // men billett-utstedelsen feilet. Vis tydelig melding i stedet
        // for support-ref.
        if (data && typeof data === "object" && "refunded" in data) {
          setError(
            data.refunded
              ? (data.message ||
                  "Vi kunne ikke fullføre billettkjøpet, så betalingen er refundert automatisk.")
              : (data.message ||
                  `Vi kunne ikke fullføre billettkjøpet. Kontakt oss med ref ${stripePaymentIntentId} for refundering.`),
          );
          return;
        }
        throw new Error(data.error || "feil");
      }
      setIssued(data.tickets || []);
      if (stripePaymentIntentId && selectedType) {
        setPaidOre(selectedType.priceOre * qty);
      } else {
        setPaidOre(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (requiresPay) {
      void startPay();
    } else {
      void issue(null);
    }
  }

  if (!frontId) return <p data-testid="text-no-front">Mangler ?frontId i URL.</p>;

  if (issued.length > 0) {
    return (
      <section>
        <h1 data-testid="text-tickets-issued-title">Billettene dine</h1>
        <p>Vi har sendt QR-kode på e-post til {email}.</p>
        {paidOre !== null && (
          <p data-testid="text-tickets-paid">Betalt: {paidOre / 100} kr</p>
        )}
        <ul style={{ display: "grid", gap: 8 }}>
          {issued.map((t) => (
            <li key={t.id} data-testid={`ticket-${t.id}`}>
              <Link href={`/min-side/billetter/${t.id}?token=${encodeURIComponent(t.qrToken)}`}>
                Vis QR for billett {t.id.slice(0, 8)}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section style={{ display: "grid", gap: 16 }}>
      <h1 data-testid="text-page-title">Kjøp billett</h1>
      <label>
        Event
        <select
          data-testid="select-event"
          value={eventId}
          onChange={(e) => { setEventId(e.target.value); setTtId(""); setClientSecret(""); }}
        >
          <option value="">— velg —</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.name} ({new Date(ev.startsAt).toLocaleDateString("nb-NO")})
            </option>
          ))}
        </select>
      </label>
      {types.length > 0 && (
        <label>
          Billettype
          <select data-testid="select-type" value={ttId} onChange={(e) => { setTtId(e.target.value); setClientSecret(""); }}>
            <option value="">— velg —</option>
            {types.map((t) => (
              <option key={t.id} value={t.id} disabled={t.remaining === 0}>
                {t.name} — {t.priceOre / 100} kr
                {t.remaining !== null ? ` (${t.remaining} igjen)` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {ttId && (
        <form onSubmit={submit} style={{ display: "grid", gap: 8 }}>
          <label>
            Antall
            <input data-testid="input-quantity" type="number" min={1} max={10} value={qty} onChange={(e) => { setQty(Math.max(1, Math.min(10, Number(e.target.value) || 1))); setClientSecret(""); }} />
          </label>
          <input data-testid="input-name" placeholder="Navn" value={name} onChange={(e) => setName(e.target.value)} />
          <input data-testid="input-email" type="email" placeholder="E-post" value={email} onChange={(e) => setEmail(e.target.value)} />
          {!clientSecret && (
            <button
              type="submit"
              data-testid="button-buy-ticket"
              disabled={!name.trim() || !email.trim()}
            >
              {requiresPay ? "Gå til betaling" : "Hent gratis billett"}
            </button>
          )}
        </form>
      )}
      {requiresPay && clientSecret && pubKey && (
        <StripePay
          clientSecret={clientSecret}
          publishableKey={pubKey}
          buttonLabel={`Betal ${(selectedType!.priceOre * qty) / 100} kr`}
          onPaid={(intentId) => issue(intentId)}
        />
      )}
      {requiresPay && clientSecret && !pubKey && (
        <p style={{ color: "crimson" }} data-testid="text-no-pubkey">Stripe-konfig mangler.</p>
      )}
      {error && <p data-testid="text-tickets-error" style={{ color: "crimson" }}>{error}</p>}
    </section>
  );
}
