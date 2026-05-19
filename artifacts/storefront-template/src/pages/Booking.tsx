// Task #2490 — Storefront booking-flyt: kunde velger tjeneste → tid →
// fyller ut kontakt-info → (ev. PSP-prepayment) → bestiller. Bruker
// /api/v1/services + /api/v1/bookings + Stripe-prepayment for tjenester
// med paymentMode 'deposit'/'full'.
//
// Task #2789 — Restaurant-modus: når tjenesten har bord registrert
// (returneres av /api/v1/services/:id/restaurant-options) viser vi
// bord-velger + meny-forhåndsbestilling. Ellers er flyten uendret.

import { useEffect, useMemo, useState } from "react";
import { StripePay, fetchStripeConfig } from "./StripePay";

interface IntakeFieldDef {
  id: string;
  label: string;
  type: "text" | "textarea" | "select" | "checkbox" | "number";
  required?: boolean;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  helpText?: string;
}

interface Service {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  priceOre: number;
  depositOre: number | null;
  paymentMode: "on_site" | "deposit" | "full";
  category?: "generic" | "restaurant" | "salon" | "clinic";
  intakeFields?: IntakeFieldDef[];
}

interface Slot {
  startsAt: string;
  endsAt: string;
}

interface RestaurantTable {
  id: string;
  name: string;
  seats: number;
  shape: "rund" | "rektangel" | "kvadrat";
  posX: number;
  posY: number;
  status: "available" | "reserved";
}

interface RestaurantMenuItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  priceOre: number;
  category: string;
  allergens: string[];
  sortOrder: number;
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

  // Restaurant-state (Task #2789). `tables.length > 0` = restaurant-modus.
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [menu, setMenu] = useState<RestaurantMenuItem[]>([]);
  const [tableId, setTableId] = useState<string>("");
  const [partySize, setPartySize] = useState<number>(2);
  const [preorders, setPreorders] = useState<Record<string, { qty: number; note: string }>>({});
  // Task #2875 — Intake-svar (bransje-template-felter).
  const [intake, setIntake] = useState<Record<string, string | number | boolean>>({});
  // Task #2875 — Tokens vi får tilbake fra POST /api/v1/bookings, brukes
  // til å bygge .ics- og endre-tid-lenker etter bestilling.
  const [bookingResult, setBookingResult] = useState<{
    id: string;
    confirmToken: string | null;
    rescheduleToken: string | null;
  } | null>(null);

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
  const isRestaurant = tables.length > 0;
  const selectedTable = tables.find((t) => t.id === tableId);
  const preorderTotalOre = useMemo(
    () =>
      Object.entries(preorders).reduce((acc, [id, line]) => {
        const item = menu.find((m) => m.id === id);
        return item && line.qty > 0 ? acc + item.priceOre * line.qty : acc;
      }, 0),
    [preorders, menu],
  );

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

  // Hent restaurant-options når service er valgt. Re-fetch når slot
  // endres slik at vi får oppdatert reservert-status pr tidsvindu.
  useEffect(() => {
    if (!serviceId || !frontId) {
      setTables([]);
      setMenu([]);
      return;
    }
    const qs = new URLSearchParams({ frontId });
    if (slot) qs.set("startsAt", slot);
    fetch(`/api/v1/services/${encodeURIComponent(serviceId)}/restaurant-options?${qs.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setTables(d.tables || []);
        setMenu(d.menu || []);
      })
      .catch(() => {
        setTables([]);
        setMenu([]);
      });
  }, [serviceId, slot, frontId]);

  function buildRestaurantPayload() {
    if (!isRestaurant || !tableId) return undefined;
    const lines = Object.entries(preorders)
      .filter(([, l]) => l.qty > 0)
      .map(([menuItemId, l]) => ({
        menuItemId,
        qty: l.qty,
        note: l.note.trim() ? l.note.trim() : null,
      }));
    return {
      tableId,
      partySize,
      menuPreorders: lines,
    };
  }

  async function startPrepay() {
    if (!serviceId || !slot || !name.trim() || !email.trim()) {
      setStatus("error");
      setMessage("Fyll inn navn, e-post og velg tid før du betaler.");
      return;
    }
    if (isRestaurant && !tableId) {
      setStatus("error");
      setMessage("Velg et bord før du betaler.");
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
      setStatus("error");
      setMessage(
        stripePaymentIntentId
          ? `Mangler navn/e-post — kontakt oss med ref ${stripePaymentIntentId} for å fullføre eller refundere.`
          : "Fyll inn navn og e-post.",
      );
      return;
    }
    if (isRestaurant && !tableId) {
      setStatus("error");
      setMessage(
        stripePaymentIntentId
          ? `Mangler bord-valg — kontakt oss med ref ${stripePaymentIntentId} for å fullføre eller refundere.`
          : "Velg et bord.",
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
          restaurant: buildRestaurantPayload(),
          intakeData: Object.keys(intake).length > 0 ? intake : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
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
      if (data?.booking?.id) {
        setBookingResult({
          id: data.booking.id,
          confirmToken: data.booking.confirmToken ?? null,
          rescheduleToken: data.booking.rescheduleToken ?? null,
        });
      }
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

  function updatePreorder(itemId: string, patch: Partial<{ qty: number; note: string }>) {
    setPreorders((prev) => {
      const cur = prev[itemId] ?? { qty: 0, note: "" };
      const next = { ...cur, ...patch };
      const copy = { ...prev };
      if (next.qty <= 0 && !next.note) {
        delete copy[itemId];
      } else {
        copy[itemId] = next;
      }
      return copy;
    });
  }

  if (!frontId) return <p data-testid="text-no-front">Mangler ?frontId i URL.</p>;

  const canSubmitBase = !!slot && !!name.trim() && !!email.trim();
  const canSubmit = isRestaurant ? canSubmitBase && !!tableId : canSubmitBase;

  return (
    <section style={{ display: "grid", gap: 16 }}>
      <h1 data-testid="text-page-title">Book time</h1>
      <label>
        Tjeneste
        <select
          data-testid="select-service"
          value={serviceId}
          onChange={(e) => {
            setServiceId(e.target.value);
            setSlot("");
            setTableId("");
            setPreorders({});
            setClientSecret("");
          }}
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
                onClick={() => { setSlot(s.startsAt); setTableId(""); }}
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

      {/* Restaurant-modus: bord + meny */}
      {isRestaurant && slot && (
        <div data-testid="section-restaurant" style={{ display: "grid", gap: 12 }}>
          <label>
            Antall gjester
            <input
              data-testid="input-party-size"
              type="number"
              min={1}
              max={40}
              value={partySize}
              onChange={(e) => setPartySize(Math.max(1, Number(e.target.value) || 1))}
              style={{ marginLeft: 8, width: 80 }}
            />
          </label>
          <div>
            <p>Velg bord:</p>
            <div
              data-testid="grid-tables"
              style={{
                position: "relative",
                width: "100%",
                aspectRatio: "2 / 1",
                background: "#fafafa",
                border: "1px solid #ddd",
                borderRadius: 8,
              }}
            >
              {tables.map((t) => {
                const tooSmall = t.seats < partySize;
                const reserved = t.status === "reserved";
                const disabled = reserved || tooSmall;
                const isSelected = tableId === t.id;
                const bg = isSelected
                  ? "#cfe8ff"
                  : reserved
                    ? "#f1d4d4"
                    : tooSmall
                      ? "#eee"
                      : "#e7f5e7";
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`button-table-${t.id}`}
                    disabled={disabled}
                    onClick={() => setTableId(t.id)}
                    title={
                      reserved
                        ? "Reservert"
                        : tooSmall
                          ? `Maks ${t.seats} gjester`
                          : `${t.name} (${t.seats} seter)`
                    }
                    style={{
                      position: "absolute",
                      left: `${t.posX}%`,
                      top: `${t.posY}%`,
                      width: 64,
                      height: 48,
                      borderRadius: t.shape === "rund" ? "50%" : t.shape === "kvadrat" ? 8 : 4,
                      border: isSelected ? "2px solid #333" : "1px solid #999",
                      background: bg,
                      cursor: disabled ? "not-allowed" : "pointer",
                      opacity: disabled ? 0.6 : 1,
                      fontSize: 12,
                      padding: 0,
                    }}
                  >
                    {t.name}
                    <br />
                    {t.seats}p
                  </button>
                );
              })}
            </div>
            {selectedTable && (
              <p data-testid="text-selected-table">
                Valgt bord: {selectedTable.name} ({selectedTable.seats} seter)
              </p>
            )}
          </div>
          {menu.length > 0 && (
            <div>
              <p>Forhåndsbestill mat (valgfritt):</p>
              <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
                {menu.map((m) => {
                  const line = preorders[m.id] ?? { qty: 0, note: "" };
                  return (
                    <li
                      key={m.id}
                      data-testid={`row-menu-${m.id}`}
                      style={{
                        border: "1px solid #eee",
                        padding: 8,
                        borderRadius: 6,
                        display: "grid",
                        gap: 4,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <div>
                          <strong>{m.name}</strong>{" "}
                          <span style={{ color: "#666", fontSize: 12 }}>· {m.category}</span>
                          {m.description && (
                            <div style={{ fontSize: 13, color: "#555" }}>{m.description}</div>
                          )}
                          {m.allergens.length > 0 && (
                            <div style={{ fontSize: 12, color: "#888" }}>
                              Allergener: {m.allergens.join(", ")}
                            </div>
                          )}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span>{(m.priceOre / 100).toFixed(0)} kr</span>
                          <button
                            type="button"
                            data-testid={`button-menu-dec-${m.id}`}
                            onClick={() => updatePreorder(m.id, { qty: Math.max(0, line.qty - 1) })}
                          >
                            −
                          </button>
                          <span data-testid={`text-menu-qty-${m.id}`} style={{ minWidth: 20, textAlign: "center" }}>
                            {line.qty}
                          </span>
                          <button
                            type="button"
                            data-testid={`button-menu-inc-${m.id}`}
                            onClick={() => updatePreorder(m.id, { qty: Math.min(50, line.qty + 1) })}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      {line.qty > 0 && (
                        <input
                          data-testid={`input-menu-note-${m.id}`}
                          placeholder="Notat (allergi, tilberedning…)"
                          value={line.note}
                          maxLength={500}
                          onChange={(e) => updatePreorder(m.id, { note: e.target.value })}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
              {preorderTotalOre > 0 && (
                <p data-testid="text-preorder-total">
                  Sum forhåndsbestilling: {(preorderTotalOre / 100).toFixed(2)} kr
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {slot && (!isRestaurant || tableId) && (
        <form onSubmit={requiresPrepay ? (e) => { e.preventDefault(); void startPrepay(); } : onFreeSubmit} style={{ display: "grid", gap: 8 }}>
          <input data-testid="input-name" placeholder="Navn" value={name} onChange={(e) => setName(e.target.value)} />
          <input data-testid="input-email" type="email" placeholder="E-post" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input data-testid="input-phone" placeholder="Mobil (for SMS-reminder)" value={phone} onChange={(e) => setPhone(e.target.value)} />
          {(selected?.intakeFields ?? []).map((f) => {
            const val = intake[f.id];
            const setVal = (v: string | number | boolean) =>
              setIntake((prev) => ({ ...prev, [f.id]: v }));
            if (f.type === "textarea") {
              return (
                <label key={f.id} style={{ display: "grid", gap: 4 }}>
                  <span>{f.label}{f.required ? " *" : ""}</span>
                  <textarea
                    data-testid={`input-intake-${f.id}`}
                    placeholder={f.placeholder}
                    required={f.required}
                    value={typeof val === "string" ? val : ""}
                    onChange={(e) => setVal(e.target.value)}
                    rows={3}
                  />
                  {f.helpText && <small style={{ color: "#666" }}>{f.helpText}</small>}
                </label>
              );
            }
            if (f.type === "select") {
              return (
                <label key={f.id} style={{ display: "grid", gap: 4 }}>
                  <span>{f.label}{f.required ? " *" : ""}</span>
                  <select
                    data-testid={`input-intake-${f.id}`}
                    required={f.required}
                    value={typeof val === "string" ? val : ""}
                    onChange={(e) => setVal(e.target.value)}
                  >
                    <option value="">— velg —</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                  {f.helpText && <small style={{ color: "#666" }}>{f.helpText}</small>}
                </label>
              );
            }
            if (f.type === "checkbox") {
              return (
                <label key={f.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    data-testid={`input-intake-${f.id}`}
                    type="checkbox"
                    checked={val === true}
                    onChange={(e) => setVal(e.target.checked)}
                  />
                  <span>{f.label}{f.required ? " *" : ""}</span>
                </label>
              );
            }
            if (f.type === "number") {
              return (
                <label key={f.id} style={{ display: "grid", gap: 4 }}>
                  <span>{f.label}{f.required ? " *" : ""}</span>
                  <input
                    data-testid={`input-intake-${f.id}`}
                    type="number"
                    placeholder={f.placeholder}
                    required={f.required}
                    value={typeof val === "number" ? val : ""}
                    onChange={(e) => setVal(Number(e.target.value))}
                  />
                  {f.helpText && <small style={{ color: "#666" }}>{f.helpText}</small>}
                </label>
              );
            }
            return (
              <label key={f.id} style={{ display: "grid", gap: 4 }}>
                <span>{f.label}{f.required ? " *" : ""}</span>
                <input
                  data-testid={`input-intake-${f.id}`}
                  type="text"
                  placeholder={f.placeholder}
                  required={f.required}
                  value={typeof val === "string" ? val : ""}
                  onChange={(e) => setVal(e.target.value)}
                />
                {f.helpText && <small style={{ color: "#666" }}>{f.helpText}</small>}
              </label>
            );
          })}
          {requiresPrepay && !clientSecret && (
            <button
              type="submit"
              data-testid="button-prepay-start"
              disabled={!canSubmit}
            >
              Gå til betaling
            </button>
          )}
          {!requiresPrepay && (
            <button
              type="submit"
              data-testid="button-submit-booking"
              disabled={status === "saving" || !canSubmit}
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
      {status === "ok" && bookingResult && (
        <p style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          {bookingResult.confirmToken && (
            <a
              data-testid="link-ics"
              href={`/api/v1/bookings/${bookingResult.id}/ics?token=${encodeURIComponent(bookingResult.confirmToken)}`}
            >
              Legg til i kalender (.ics)
            </a>
          )}
          {bookingResult.rescheduleToken && (
            <a
              data-testid="link-reschedule"
              href={`/booking/endre?booking=${encodeURIComponent(bookingResult.id)}&token=${encodeURIComponent(bookingResult.rescheduleToken)}`}
            >
              Endre tidspunkt
            </a>
          )}
        </p>
      )}
      {status === "error" && <p data-testid="text-booking-error" style={{ color: "crimson" }}>{message}</p>}
    </section>
  );
}
