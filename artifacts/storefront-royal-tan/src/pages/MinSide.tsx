// Task #615 — Min side med live frakt-sporing.
//
// Når kunden er innlogget (sesjon-cookie satt av /api/customer-portal/
// auth/verify-code) henter vi ordre-lista og rendrer en visuell
// tracking-tidslinje per ordre. Tidslinje-data kommer fra
// shipment_tracking_events-tabellen som backend-poller fyller hver
// halvtime fra PostNord/Bring.
//
// Innlogging er fortsatt under utvikling (SDK-en har 501 på portal-
// rutene), så ulogg-tilstand viser eksisterende stub. Dataflyten er
// klar slik at rotnatten login lander vil tidslinjen virke direkte.

import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { FeatureDisabledError, type FrontCapabilities } from "@matrixcore/storefront-sdk";
import { TrackingTimeline, type TrackingTimelineEvent } from "@/components/TrackingTimeline";

const ADMIN_BASE = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MATRIXCORE_BASE_URL ?? "";

interface PortalOrderSummary {
  id: string;
  ref: string | null;
  status: string;
  createdAt: string;
  total?: number;
}

interface PortalShipment {
  id: string;
  status: string;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  events: TrackingTimelineEvent[];
}

interface PortalOrderDetail {
  order: { id: string; ref: string | null; status: string; createdAt: string };
  shipments: PortalShipment[];
}

async function portalFetch<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  const url = `${ADMIN_BASE}${path}`;
  const res = await fetch(url, { credentials: "include", ...init });
  if (res.status === 401) return null; // ikke logget inn
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export default function MinSide() {
  const [caps, setCaps] = useState<FrontCapabilities | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    sdk.getCapabilities()
      .then((c) => {
        setCaps(c);
        if (!c.features.customer_portal) setDisabled(true);
      })
      .catch((e) => {
        if (e instanceof FeatureDisabledError) setDisabled(true);
        else setError(String(e));
      });
  }, []);

  if (error) return <div className="rt-error" data-testid="text-min-side-error">{error}</div>;
  if (!caps && !disabled) return <div className="rt-card">Laster …</div>;

  if (disabled) {
    return (
      <section data-testid="page-min-side-disabled">
        <h1>Min side</h1>
        <p>Kunde-portalen er ikke aktivert ennå. Sjekk e-posten din for ordrebekreftelser i mellomtiden.</p>
      </section>
    );
  }

  return (
    <section data-testid="page-min-side">
      <h1>Min side</h1>
      <PortalContent />
      <p className="rt-muted" style={{ marginTop: 24 }}>
        Aktive funksjoner: {Object.entries(caps?.features ?? {}).filter(([, v]) => v).map(([k]) => k).join(", ") || "ingen"}
      </p>
    </section>
  );
}

function PortalContent() {
  const [me, setMe] = useState<{ id: string; email?: string | null } | null>(null);
  const [orders, setOrders] = useState<PortalOrderSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const meRes = await portalFetch<{ customer: { id: string; email?: string | null } }>("/api/customer-portal/me");
        if (cancelled) return;
        if (!meRes) {
          setMe(null);
          setChecking(false);
          return;
        }
        setMe(meRes.customer);
        const ordersRes = await portalFetch<{ orders: PortalOrderSummary[] }>("/api/customer-portal/orders");
        if (cancelled) return;
        setOrders(ordersRes?.orders ?? []);
      } catch (err: unknown) {
        if (!cancelled) setLoadError(String(err));
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (checking) return <div className="rt-card" data-testid="state-portal-checking">Sjekker innlogging…</div>;
  if (loadError) return <div className="rt-error" data-testid="state-portal-error">{loadError}</div>;
  if (!me) {
    return (
      <>
        <p>Logg inn med mobilnummer eller e-post.</p>
        <PortalAuthForm />
        <div className="rt-card" style={{ marginTop: 24 }} data-testid="card-tracking-preview">
          <h3 style={{ marginTop: 0 }}>Live frakt-sporing</h3>
          <p className="rt-muted" style={{ marginBottom: 16 }}>
            Når du har logget inn ser du en levende sporings-tidslinje for hver av ordrene dine — vi henter status fra PostNord og Bring automatisk:
          </p>
          <TrackingTimeline
            testId="tracking-preview"
            events={[
              { type: "delivered",        occurredAt: new Date(Date.now() - 1 * 86400000).toISOString(), location: "Oslo",      description: "Levert til mottaker" },
              { type: "out_for_delivery", occurredAt: new Date(Date.now() - 2 * 86400000).toISOString(), location: "Alnabru",   description: "Pakke ute med bud" },
              { type: "in_transit",       occurredAt: new Date(Date.now() - 3 * 86400000).toISOString(), location: "Oslo",      description: "Pakke i transitt" },
              { type: "pickup",           occurredAt: new Date(Date.now() - 4 * 86400000).toISOString(), location: "Lager Oslo", description: "Innlevert til fraktselskap" },
            ]}
          />
        </div>
      </>
    );
  }

  return (
    <div data-testid="card-portal-orders">
      <p className="rt-muted">Logget inn{me.email ? ` som ${me.email}` : ""}.</p>
      <h2 style={{ marginTop: 24 }}>Mine ordrer</h2>
      {!orders || orders.length === 0 ? (
        <p data-testid="text-no-orders">Du har ingen ordrer ennå.</p>
      ) : (
        <ul className="rt-card-list" style={{ listStyle: "none", padding: 0 }}>
          {orders.map((o) => (
            <li key={o.id} style={{ marginBottom: 16 }}>
              <OrderCard orderId={o.id} fallbackRef={o.ref ?? o.id.slice(0, 8)} status={o.status} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OrderCard({ orderId, fallbackRef, status }: { orderId: string; fallbackRef: string; status: string }) {
  const [detail, setDetail] = useState<PortalOrderDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    portalFetch<PortalOrderDetail>(`/api/customer-portal/orders/${orderId}`)
      .then((r) => { if (!cancelled) setDetail(r); })
      .catch((e) => { if (!cancelled) setErr(String(e)); });
    return () => { cancelled = true; };
  }, [orderId]);

  return (
    <div className="rt-card" data-testid={`order-card-${orderId}`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <strong>Ordre #{detail?.order.ref ?? fallbackRef}</strong>
        <span className="rt-muted" style={{ fontSize: "0.85rem" }}>{status}</span>
      </div>
      {err && <div className="rt-error" data-testid={`order-card-error-${orderId}`}>{err}</div>}
      {!detail && !err && <p className="rt-muted">Henter sporing…</p>}
      {detail && detail.shipments.length === 0 && (
        <p className="rt-muted">Ordren er ikke sendt ennå.</p>
      )}
      {detail && detail.shipments.map((s) => (
        <div key={s.id} style={{ marginTop: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "baseline", marginBottom: 8 }}>
            <span className="rt-muted" style={{ textTransform: "uppercase", fontSize: "0.78rem", letterSpacing: 1 }}>{s.carrier ?? "frakt"}</span>
            {s.trackingNumber && <span style={{ fontFamily: "monospace" }}>{s.trackingNumber}</span>}
            {s.trackingUrl && <a href={s.trackingUrl} target="_blank" rel="noreferrer">Spor hos fraktselskap →</a>}
          </div>
          <TrackingTimeline events={s.events} testId={`order-${orderId}-shipment-${s.id}`} />
        </div>
      ))}
    </div>
  );
}

function PortalAuthForm() {
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMsg(null);
    // SDK-en eksponerer ikke portal-auth-rutene ennå (de er definert som
    // 501 i v1-kontrakten). Når de er klare i `shared/contracts/storefront-v1.ts`,
    // kalles de via `sdk.requestPortalAuth(...)`. Inntil da viser vi en
    // tydelig melding i stedet for å bryte SDK-only-prinsippet.
    setBusy(false);
    setMsg("Innlogging er under utvikling. Du får en e-post når funksjonen er aktiv.");
  }

  return (
    <form onSubmit={send} className="rt-card">
      <div className="rt-form-row">
        <label htmlFor="identifier">Mobilnummer eller e-post</label>
        <input
          id="identifier"
          type="text"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          className="rt-input"
          data-testid="input-identifier"
        />
      </div>
      <button type="submit" disabled={busy || identifier.length < 3} className="rt-button" data-testid="button-send-code">
        {busy ? "Sender …" : "Send kode"}
      </button>
      {msg && <p className="rt-muted" style={{ marginTop: 12 }}>{msg}</p>}
    </form>
  );
}
