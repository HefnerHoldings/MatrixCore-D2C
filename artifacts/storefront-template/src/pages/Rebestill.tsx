// Task #786 — Forhåndsutfylt re-bestilling fra e-post / SMS.
//
// Hent cart-payload via nonce, vis "Bestill X til [adresse], betal med
// [metode]" med små redigeringsknapper, og én "Bekreft og send"-knapp.
// Hvis nonce er brukt eller utgått: vis informativ feilmelding + lenke
// tilbake til vanlig produktside.

import { useEffect, useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import type {
  ReorderLookupResponse,
  ReorderConfirmRequest,
  ReorderConfirmResponse,
  ReorderAddress,
} from "@matrixcore/storefront-sdk";

interface FetchError {
  status: number;
  code: string;
}

function fmt(minor: number, currency = "NOK"): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

async function lookupNonce(nonce: string): Promise<ReorderLookupResponse> {
  const res = await fetch(`/api/storefront/v1/reorder/${encodeURIComponent(nonce)}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    const err: FetchError = { status: res.status, code: body.error ?? "unknown" };
    throw err;
  }
  return (await res.json()) as ReorderLookupResponse;
}

async function confirmNonce(
  nonce: string,
  payload: ReorderConfirmRequest,
): Promise<ReorderConfirmResponse> {
  const res = await fetch(`/api/storefront/v1/reorder/${encodeURIComponent(nonce)}/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    const err: FetchError = { status: res.status, code: body.error ?? "unknown" };
    throw err;
  }
  return (await res.json()) as ReorderConfirmResponse;
}

function ErrorState({ code }: { code: string }) {
  const text =
    code === "expired"
      ? "Lenken har gått ut. Gjør et nytt kjøp på vanlig måte."
      : code === "already_used" || code === "already_used_race"
        ? "Lenken er allerede brukt. Sjekk Min side for å se ordren din."
        : "Vi finner ikke denne lenken. Den kan ha utløpt eller blitt brukt.";
  return (
    <div data-testid="rebestill-error" style={{ padding: 24, border: "1px solid #eee" }}>
      <h2 style={{ marginTop: 0 }}>Re-bestilling kunne ikke fullføres</h2>
      <p>{text}</p>
      <p>
        <Link href="/" data-testid="link-back-to-shop">
          Til butikken
        </Link>
      </p>
    </div>
  );
}

export default function Rebestill() {
  const [, params] = useRoute<{ nonce: string }>("/rebestill/:nonce");
  const [, setLocation] = useLocation();
  const [data, setData] = useState<ReorderLookupResponse | null>(null);
  const [err, setErr] = useState<FetchError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);
  const [overrideAddress, setOverrideAddress] = useState<Partial<ReorderAddress>>({});
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const nonce = params?.nonce ?? "";

  useEffect(() => {
    if (!nonce) return;
    let cancelled = false;
    lookupNonce(nonce)
      .then((d) => !cancelled && setData(d))
      .catch((e: FetchError) => !cancelled && setErr(e));
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  async function handleConfirm() {
    if (!data) return;
    setSubmitting(true);
    setConfirmError(null);
    try {
      const result = await confirmNonce(nonce, {
        shippingTo: editingAddress ? overrideAddress : undefined,
      });
      setLocation(`/takk/${result.orderId}`);
    } catch (e: unknown) {
      const fe = e as FetchError;
      setConfirmError(fe.code ?? "ukjent_feil");
    } finally {
      setSubmitting(false);
    }
  }

  if (err) return <ErrorState code={err.code} />;
  if (!data) {
    return (
      <div data-testid="rebestill-loading" style={{ padding: 24 }}>
        Laster…
      </div>
    );
  }

  const ship = { ...data.shippingTo, ...overrideAddress };
  const fullName = ship.fullName ?? "—";
  const addressLine = [ship.address, ship.zipCode, ship.city].filter(Boolean).join(", ") || "—";
  const pmLabel = data.paymentMethod?.saved
    ? `lagret ${data.paymentMethod.label ?? data.paymentMethod.kind}`
    : "betalingsmetode du velger i kassen";

  return (
    <div data-testid="rebestill-root" style={{ padding: 24 }}>
      <h1 data-testid="text-rebestill-title" style={{ marginTop: 0 }}>
        Bestill {data.product.name} på nytt
      </h1>
      <p data-testid="text-rebestill-summary" style={{ color: "#555" }}>
        Det er ca. {data.intervalDays} dager siden ditt forrige kjøp. Vi sender én ny
        leveranse til adressen din og bruker {pmLabel}.
      </p>

      <section
        data-testid="section-rebestill-product"
        style={{ border: "1px solid #eee", padding: 16, marginBottom: 16 }}
      >
        <strong>{data.product.name}</strong>
        <div data-testid="text-rebestill-price">{fmt(data.product.priceMinor, data.product.currency)}</div>
      </section>

      <section
        data-testid="section-rebestill-address"
        style={{ border: "1px solid #eee", padding: 16, marginBottom: 16 }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong>Leveres til</strong>
          <button
            type="button"
            data-testid="button-edit-address"
            onClick={() => setEditingAddress((v) => !v)}
          >
            {editingAddress ? "Avbryt" : "Endre"}
          </button>
        </div>
        {!editingAddress ? (
          <div data-testid="text-rebestill-address">
            <div>{fullName}</div>
            <div>{addressLine}</div>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
            <input
              data-testid="input-address-fullname"
              placeholder="Fullt navn"
              value={overrideAddress.fullName ?? data.shippingTo.fullName ?? ""}
              onChange={(e) =>
                setOverrideAddress((p) => ({ ...p, fullName: e.target.value }))
              }
            />
            <input
              data-testid="input-address-street"
              placeholder="Adresse"
              value={overrideAddress.address ?? data.shippingTo.address ?? ""}
              onChange={(e) =>
                setOverrideAddress((p) => ({ ...p, address: e.target.value }))
              }
            />
            <input
              data-testid="input-address-zip"
              placeholder="Postnr."
              value={overrideAddress.zipCode ?? data.shippingTo.zipCode ?? ""}
              onChange={(e) =>
                setOverrideAddress((p) => ({ ...p, zipCode: e.target.value }))
              }
            />
            <input
              data-testid="input-address-city"
              placeholder="Sted"
              value={overrideAddress.city ?? data.shippingTo.city ?? ""}
              onChange={(e) =>
                setOverrideAddress((p) => ({ ...p, city: e.target.value }))
              }
            />
          </div>
        )}
      </section>

      <section
        data-testid="section-rebestill-payment"
        style={{ border: "1px solid #eee", padding: 16, marginBottom: 16 }}
      >
        <strong>Betaling</strong>
        <div data-testid="text-rebestill-payment">{pmLabel}</div>
      </section>

      {confirmError ? (
        <p data-testid="text-rebestill-error" style={{ color: "#a00" }}>
          Kunne ikke bekrefte: {confirmError}
        </p>
      ) : null}

      <button
        type="button"
        data-testid="button-confirm-reorder"
        disabled={submitting}
        onClick={handleConfirm}
        style={{
          background: "#1C1C1C",
          color: "#D4AF37",
          padding: "12px 24px",
          border: "none",
          fontWeight: 700,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          cursor: submitting ? "wait" : "pointer",
        }}
      >
        {submitting ? "Sender…" : "Bekreft og send"}
      </button>
    </div>
  );
}
