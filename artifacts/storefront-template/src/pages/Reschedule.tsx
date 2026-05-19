// Task #2875 — Endre booking-tidspunkt (self-service for kunde). Lenken
// kommer fra bekreftelses-e-posten (`/booking/endre?booking=...&token=...`
// eller `&sig=...`). Vi henter tjenestens ledige tider for valgt dato og
// POST-er det nye tidspunktet til `/api/v1/bookings/:id/reschedule`.

import { useEffect, useState } from "react";

interface Slot {
  startsAt: string;
  endsAt: string;
}

function param(name: string): string {
  return new URL(window.location.href).searchParams.get(name) || "";
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function ReschedulePage() {
  const bookingId = param("booking");
  const token = param("token");
  const sig = param("sig");
  const frontId =
    param("frontId") || (window as { __FRONT_ID__?: string }).__FRONT_ID__ || "";

  const [serviceId, setServiceId] = useState<string>("");
  const [date, setDate] = useState<string>(todayIso());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slot, setSlot] = useState<string>("");
  const [status, setStatus] = useState<"idle" | "saving" | "ok" | "error">("idle");
  const [message, setMessage] = useState<string>("");
  const [confirmed, setConfirmed] = useState<{
    scheduledFor: string;
    endAt: string;
  } | null>(null);

  // Henter bookingens faktiske serviceId via signert lookup — storefronten
  // har ikke direkte tilgang til booking-raden uten admin-auth, men
  // lookup-endepunktet aksepterer samme token/sig som reschedule-lenken.
  useEffect(() => {
    if (!bookingId || (!token && !sig)) return;
    const qs = new URLSearchParams();
    if (token) qs.set("token", token);
    if (sig) qs.set("sig", sig);
    fetch(
      `/api/v1/bookings/${encodeURIComponent(bookingId)}/lookup?${qs.toString()}`,
    )
      .then((r) => r.json())
      .then((d) => {
        if (d?.booking?.serviceId) setServiceId(d.booking.serviceId);
      })
      .catch(() => undefined);
  }, [bookingId, token, sig]);

  useEffect(() => {
    if (!serviceId || !date || !frontId) {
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

  async function submit() {
    if (!bookingId || !slot) return;
    setStatus("saving");
    setMessage("");
    try {
      const qs = new URLSearchParams();
      if (token) qs.set("token", token);
      if (sig) qs.set("sig", sig);
      const r = await fetch(
        `/api/v1/bookings/${encodeURIComponent(bookingId)}/reschedule?${qs.toString()}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ newStartsAt: slot }),
        },
      );
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "feil");
      setStatus("ok");
      setConfirmed({
        scheduledFor: data.booking.scheduledFor,
        endAt: data.booking.endAt,
      });
      setMessage("Tidspunktet er flyttet. Du får en oppdatert bekreftelses-e-post.");
    } catch (err: unknown) {
      setStatus("error");
      const msg = err instanceof Error ? err.message : String(err);
      setMessage(
        msg === "deadline_passed"
          ? "Det er for sent å endre tidspunktet — ta kontakt med oss direkte."
          : msg === "slot_unavailable" || msg === "table_reserved"
            ? "Det valgte tidspunktet er ikke ledig — velg et annet."
            : msg === "invalid_token" || msg.startsWith("invalid_signature")
              ? "Lenken er ikke gyldig lenger. Be om en ny endre-lenke."
              : `Kunne ikke flytte timen: ${msg}`,
      );
    }
  }

  if (!bookingId) {
    return <p data-testid="text-missing-booking">Mangler booking-referanse i lenken.</p>;
  }
  if (!token && !sig) {
    return <p data-testid="text-missing-token">Mangler gyldig endre-token.</p>;
  }

  return (
    <section style={{ display: "grid", gap: 16, maxWidth: 560 }}>
      <h1 data-testid="text-page-title">Endre tidspunkt</h1>
      <label>
        Dato
        <input
          data-testid="input-date"
          type="date"
          value={date}
          min={todayIso()}
          onChange={(e) => {
            setDate(e.target.value);
            setSlot("");
          }}
        />
      </label>
      <div>
        <p>Ledige tider:</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {slots.length === 0 && (
            <span data-testid="text-no-slots">Ingen ledige tider.</span>
          )}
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
              {new Date(s.startsAt).toLocaleTimeString("nb-NO", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        data-testid="button-submit-reschedule"
        disabled={!slot || status === "saving"}
        onClick={() => void submit()}
      >
        {status === "saving" ? "Lagrer…" : "Bekreft nytt tidspunkt"}
      </button>
      {status === "ok" && confirmed && (
        <p data-testid="text-reschedule-ok" style={{ color: "green" }}>
          {message} Ny tid: {new Date(confirmed.scheduledFor).toLocaleString("nb-NO")}.
        </p>
      )}
      {status === "error" && (
        <p data-testid="text-reschedule-error" style={{ color: "crimson" }}>
          {message}
        </p>
      )}
    </section>
  );
}
