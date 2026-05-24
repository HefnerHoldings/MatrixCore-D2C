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

import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { sdk } from "@/lib/sdk";
import { portalFetch, portalFetchRaw } from "@/lib/portalFetch";
import {
  FeatureDisabledError,
  type FrontCapabilities,
  createMembershipGiftsClient,
  createMembershipTransfersClient,
  type MembershipGiftView,
  type MembershipTransferView,
} from "@matrixcore/storefront-sdk";
import { TrackingTimeline, type TrackingTimelineEvent } from "@/components/TrackingTimeline";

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

// Subscription summary returned by /api/customer-portal/me.
interface PortalSubscription {
  id: string;
  engine: string;
  status: string;
  planId: string | null;
  planName: string | null;
  basePriceOre: number | null;
  recurringAmount: number | null;
  nextBillingAt: string | null;
  cycleFrequencyUnit: string | null;
  cycleFrequencyValue: number | null;
  quantityPerDelivery: number | null;
}

interface SwapCandidate {
  id: string;
  name: string;
  basePriceOre: number;
  cycleFrequencyUnit: string;
  cycleFrequencyValue: number;
  quantityPerDelivery: number;
}

interface SwapPreview {
  ok: true;
  newPlanName: string;
  immediateNextBillingAt: string;
  proration: {
    cycleDays: number;
    daysRemaining: number;
    unusedCreditOre: number;
    newChargeOre: number;
    netChargeOre: number;
    forfeitedCreditOre: number;
  };
}

function oreToKr(ore: number | null | undefined): string {
  if (ore == null) return "—";
  return `${Math.round(ore / 100).toLocaleString("nb-NO")} kr`;
}

function formatNoDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
  } catch { return "—"; }
}

function periodLabel(unit: string | null | undefined, value: number | null | undefined): string {
  if (!unit) return "—";
  const u = unit === "day" ? "dag" : unit === "week" ? "uke" : unit === "month" ? "mnd" : unit === "year" ? "år" : unit;
  if (value && value > 1) return `${value} ${u}`;
  return u;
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
      <KollegerSeksjon />
      <PortalContent caps={caps} />
      <p className="rt-muted" style={{ marginTop: 24 }}>
        Aktive funksjoner: {Object.entries(caps?.features ?? {}).filter(([, v]) => v).map(([k]) => k).join(", ") || "ingen"}
      </p>
    </section>
  );
}

// Task #1952 — eksponeres på /api/customer-portal/me når kunden har en
// aktiv prisliste-tildeling (via customer-id eller org.nr). Brukes til å
// vise et "Din avtalepris"-kort på Min side så B2B-kunder ser hvilken
// avtale som styrer prisene de får i butikken.
interface PortalPriceList {
  id: string;
  name: string;
}

interface PortalMeResponse {
  customer: { id: string; email?: string | null };
  subscriptions: PortalSubscription[];
  priceList?: PortalPriceList | null;
}

function PortalContent({ caps }: { caps: FrontCapabilities | null }) {
  const [me, setMe] = useState<{ id: string; email?: string | null } | null>(null);
  const [orders, setOrders] = useState<PortalOrderSummary[] | null>(null);
  const [subs, setSubs] = useState<PortalSubscription[] | null>(null);
  const [priceList, setPriceList] = useState<PortalPriceList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  const reloadSubs = async () => {
    const meRes = await portalFetch<PortalMeResponse>("/api/customer-portal/me");
    if (meRes) {
      setSubs(meRes.subscriptions ?? []);
      setPriceList(meRes.priceList ?? null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const meRes = await portalFetch<PortalMeResponse>("/api/customer-portal/me");
        if (cancelled) return;
        if (!meRes) {
          setMe(null);
          setChecking(false);
          return;
        }
        setMe(meRes.customer);
        setSubs(meRes.subscriptions ?? []);
        setPriceList(meRes.priceList ?? null);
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
      {/* Task #1952 — Vis tildelt prisliste-avtale når kunden har en
          aktiv tildeling. Gjør det tydelig at "Din avtalepris"-merket
          som vises på produkt-sider er knyttet til denne avtalen. */}
      {priceList && (
        <div className="rt-card" style={{ marginTop: 16 }} data-testid="card-min-side-price-list">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span
              data-testid="badge-min-side-price-list"
              style={{ fontSize: "0.78em", fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#3f2a16", color: "#f5e9d6" }}
            >
              Din avtalepris
            </span>
            <strong data-testid="text-min-side-price-list-name">{priceList.name}</strong>
          </div>
          <p className="rt-muted" style={{ marginTop: 8, marginBottom: 0, fontSize: "0.9em" }}>
            Prisene du ser i butikken kommer fra denne prislisten. Kontakt oss
            hvis du trenger å endre avtalen.
          </p>
        </div>
      )}
      {subs && subs.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <h2>Mine abonnementer</h2>
          <ul className="rt-card-list" style={{ listStyle: "none", padding: 0 }}>
            {subs.map((s) => (
              <li key={s.id} style={{ marginBottom: 16 }}>
                <SubscriptionCard sub={s} onChanged={reloadSubs} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <MineTilbud />
      <MittMedlemskap />
      <MineMedlemskapsGaver />
      {caps?.features?.min_side_gift_cards && <MineGavekort />}
      <MineAutoRefusjoner />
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

// Task #2615 — "Mine refusjoner" seksjon. Når booking/billett-utstedelse
// feilet ETTER vellykket Stripe-betaling refunderer vi automatisk og
// persisterer raden. Her viser vi beløp, dato, årsak og referanse slik
// at kunden forstår hvorfor pengene kom tilbake — uten å måtte kontakte
// support eller huske checkout-skjermen.
interface PortalAutoRefund {
  id: string;
  kind: string;
  reason: string;
  amountOre: number;
  currency: string;
  originalError: string;
  stripePaymentIntentId: string;
  stripeRefundId: string | null;
  createdAt: string;
}

function autoRefundKindLabel(kind: string): string {
  if (kind === "ticket_purchase") return "Billettkjøp";
  if (kind === "booking_prepayment") return "Booking";
  return "Bestilling";
}

function autoRefundReasonLabel(r: PortalAutoRefund): string {
  if (r.reason === "intent_cancelled") {
    return "Avbrutt før belastning ble fullført";
  }
  // Oversett de vanligste tekniske feil-kodene til menneskelig norsk.
  const e = r.originalError;
  if (e.startsWith("slot_")) return "Tidspunktet ble tatt av en annen kunde";
  if (e.startsWith("ticket_capacity") || e === "sold_out") return "Eventet var utsolgt";
  if (e.startsWith("event_")) return "Eventet kunne ikke gjennomføres";
  if (e.startsWith("service_")) return "Tjenesten er ikke lenger tilgjengelig";
  return "Bestillingen kunne ikke fullføres";
}

function MineAutoRefusjoner() {
  const [refunds, setRefunds] = useState<PortalAutoRefund[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    portalFetch<{ autoRefunds: PortalAutoRefund[] }>("/api/customer-portal/auto-refunds")
      .then((r) => { if (!cancelled) setRefunds(r?.autoRefunds ?? []); })
      .catch((e) => { if (!cancelled) setErr(String(e)); });
    return () => { cancelled = true; };
  }, []);

  if (err) return <div className="rt-error" data-testid="text-auto-refunds-error">{err}</div>;
  if (!refunds || refunds.length === 0) return null;

  return (
    <div style={{ marginTop: 24 }} data-testid="section-mine-refusjoner">
      <h2>Mine refusjoner</h2>
      <p className="rt-muted" style={{ fontSize: "0.9em", marginTop: -4, marginBottom: 12 }}>
        Vi refunderer automatisk hvis en booking eller billett ikke kunne fullføres etter betaling.
      </p>
      <ul className="rt-card-list" style={{ listStyle: "none", padding: 0 }}>
        {refunds.map((r) => {
          const ref = r.stripePaymentIntentId.length > 18
            ? `${r.stripePaymentIntentId.slice(0, 14)}…${r.stripePaymentIntentId.slice(-4)}`
            : r.stripePaymentIntentId;
          return (
            <li key={r.id} style={{ marginBottom: 12 }}>
              <div className="rt-card" data-testid={`card-refusjon-${r.id}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong data-testid={`text-refusjon-kind-${r.id}`}>
                    {autoRefundKindLabel(r.kind)} — refundert
                  </strong>
                  <span data-testid={`text-refusjon-belop-${r.id}`} style={{ fontFamily: "Georgia, serif", fontSize: "1.1rem", color: "#C9A432" }}>
                    {oreToKr(r.amountOre)}
                  </span>
                </div>
                <div style={{ fontSize: "0.85rem", color: "#666", marginTop: 6 }} data-testid={`text-refusjon-arsak-${r.id}`}>
                  {autoRefundReasonLabel(r)}
                </div>
                <div style={{ fontSize: "0.78rem", color: "#888", marginTop: 4, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <span data-testid={`text-refusjon-dato-${r.id}`}>{formatNoDate(r.createdAt)}</span>
                  <span style={{ fontFamily: "monospace" }} data-testid={`text-refusjon-ref-${r.id}`}>Ref: {ref}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// "Mine tilbud" seksjon: åpne survey-tilbud (UGC + intervju) pluss
// historikk over innsendte/godkjente/avviste/utløpte.
interface PortalSurveyOffer {
  id: string;
  surveyTitle: string;
  offerType: "image" | "video" | "interview";
  rewardOre: number;
  status: "open" | "submitted" | "approved" | "rejected" | "expired" | "cancelled";
  moderationStatus: "pending" | "approved" | "rejected" | null;
  expiresAt: string;
  createdAt: string;
  submittedAt: string | null;
  resumeToken: string | null;
}

function MineTilbud() {
  const [offers, setOffers] = useState<PortalSurveyOffer[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    portalFetch<{ offers: PortalSurveyOffer[] }>("/api/account/survey-offers")
      .then((r) => { if (!cancelled) setOffers(r?.offers ?? []); })
      .catch((e) => { if (!cancelled) setErr(String(e)); });
    return () => { cancelled = true; };
  }, []);

  if (err) return <div className="rt-error" data-testid="text-mine-tilbud-error">{err}</div>;
  if (!offers) return null;
  if (offers.length === 0) return null;

  return (
    <div style={{ marginTop: 24 }} data-testid="section-mine-tilbud">
      <h2>Mine tilbud</h2>
      <ul className="rt-card-list" style={{ listStyle: "none", padding: 0 }}>
        {offers.map((o) => {
          const reward = o.rewardOre > 0 ? `${Math.round(o.rewardOre / 100)} kr gavekort` : "";
          const typeLabel = o.offerType === "image" ? "Bilde" : o.offerType === "video" ? "Video" : "Intervju";
          return (
            <li key={o.id} style={{ marginBottom: 12 }}>
              <div className="rt-card" data-testid={`card-tilbud-${o.id}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{o.surveyTitle} — {typeLabel}</strong>
                  <span className="rt-muted" style={{ fontSize: "0.85rem" }}>
                    {o.status === "open" ? "Åpen"
                     : o.status === "submitted" ? "Innsendt"
                     : o.status === "approved" ? "Godkjent"
                     : o.status === "rejected" ? "Avvist"
                     : o.status === "expired" ? "Utløpt" : "Avbrutt"}
                  </span>
                </div>
                {reward && <div style={{ fontSize: "0.85rem", color: "#666" }}>{reward}</div>}
                {o.status === "open" && (
                  <div style={{ marginTop: 8 }}>
                    <span style={{ fontSize: "0.8rem", color: "#666" }}>
                      Gyldig til {new Date(o.expiresAt).toLocaleDateString("nb-NO")}.
                    </span>
                    {o.resumeToken && (
                      <a
                        href={`/undersokelse/opplasting/${encodeURIComponent(o.resumeToken)}`}
                        className="rt-button"
                        style={{ marginLeft: 8 }}
                        data-testid={`link-resume-${o.id}`}
                      >
                        Send inn
                      </a>
                    )}
                  </div>
                )}
                {(o.status === "submitted" || o.status === "approved" || o.status === "rejected") && o.submittedAt && (
                  <div style={{ fontSize: "0.8rem", color: "#666", marginTop: 4 }} data-testid={`text-tilbud-status-${o.id}`}>
                    {o.status === "approved" || o.moderationStatus === "approved"
                      ? `Godkjent — gavekort utstedt ${new Date(o.submittedAt).toLocaleDateString("nb-NO")}.`
                      : o.status === "rejected" || o.moderationStatus === "rejected"
                      ? `Avvist — sjekk e-post for begrunnelse.`
                      : `Sendt ${new Date(o.submittedAt).toLocaleDateString("nb-NO")} — venter på godkjenning.`}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Task #945 — «Mine gavekort» på Min side. Kortene som er bundet til
// kunden (eller utstedt til verifisert e-post) hentes fra
// /api/customer-portal/gift-cards. Vi maskerer koden klient-side med
// samme regel som server-en (maskCode i gift-card-balance-service) og
// flagger kort som utløper innen 30/7 dager — samme tersklene som
// gift-card-expiry-reminders bruker for e-post — slik at varselet på
// Min side er konsistent med det kunden får i innboksen.
interface PortalGiftCardTransaction {
  id: string;
  kind: "issue" | "redeem" | "refund" | "adjust" | "void" | "expire";
  amountOre: number;
  balanceAfterOre: number;
  orderId: string | null;
  orderRef: string | null;
  note: string | null;
  createdAt: string;
}

interface PortalGiftCard {
  id: string;
  code: string;
  balanceOre: number;
  initialBalanceOre: number;
  status: "active" | "blocked" | "voided" | "exhausted" | "expired";
  expiresAt: string | null;
  issuedAt: string | null;
  transactions?: PortalGiftCardTransaction[];
}

// Task #1443 — gruppering for «Vis bruk»-listen. Vi viser utstedelse
// og refusjoner adskilt fra innløsninger slik at kunden lett ser hvor
// saldoen tok veien. amountOre er signert i ledger-en (issue/refund/adjust+
// = positive, redeem/expire/void/adjust- = negative), så grupperingen
// utledes fra fortegnet — ikke fra kind alene — for å være korrekt for
// `adjust` som kan gå begge veier.
const GIFT_CARD_TX_LABEL: Record<PortalGiftCardTransaction["kind"], string> = {
  issue: "Utstedt",
  redeem: "Brukt",
  refund: "Refundert",
  adjust: "Justert",
  void: "Annullert",
  expire: "Utløpt",
};

function giftCardTxGroup(t: PortalGiftCardTransaction): "credit" | "debit" {
  return t.amountOre >= 0 ? "credit" : "debit";
}

const GIFT_CARD_EXPIRY_THRESHOLDS_DAYS = [30, 7] as const;
const DAY_MS = 86_400_000;

function maskGiftCardCode(code: string): string {
  const n = (code ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (n.length <= 7) return "GC-****-****-****";
  return `${n.slice(0, 7)}-****-****`;
}

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  return Math.ceil(ms / DAY_MS);
}

// Task #1444 — Re-autentisert visning av full gavekort-kode.
// Knappen «Vis full kode» ber backend sende en frisk engangskode på
// SMS (eller e-post som fallback). Etter verifisering vises hele
// koden i maks 60 sekunder før vi maskerer den igjen automatisk.
type RevealState =
  | { phase: "idle" }
  | { phase: "requesting" }
  | { phase: "awaiting-code"; channel: "sms" | "email"; maskedDestination: string; expiresAt: string; error?: string; busy?: boolean }
  | { phase: "revealed"; code: string; revealExpiresAt: number };

function GiftCardRevealControl({ card }: { card: PortalGiftCard }) {
  const [state, setState] = useState<RevealState>({ phase: "idle" });
  const [code, setCode] = useState("");
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    if (state.phase !== "revealed") return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((state.revealExpiresAt - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) setState({ phase: "idle" });
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [state]);

  async function requestCode() {
    setState({ phase: "requesting" });
    setCode("");
    try {
      const r = await portalFetch<{ ok: true; channel: "sms" | "email"; maskedDestination: string; expiresAt: string }>(
        `/api/customer-portal/gift-cards/${card.id}/reveal/request`,
        { method: "POST", body: JSON.stringify({}) },
      );
      if (!r) throw new Error("Du må logge inn på nytt.");
      setState({ phase: "awaiting-code", channel: r.channel, maskedDestination: r.maskedDestination, expiresAt: r.expiresAt });
    } catch (e) {
      setState({ phase: "awaiting-code", channel: "sms", maskedDestination: "", expiresAt: "", error: String((e as Error).message || e) });
    }
  }

  async function verifyCode() {
    if (state.phase !== "awaiting-code") return;
    setState({ ...state, busy: true, error: undefined });
    try {
      const res = await portalFetchRaw(`/api/customer-portal/gift-cards/${card.id}/reveal/verify`, {
        method: "POST",
        body: JSON.stringify({ code: code.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ ...state, busy: false, error: body?.error || `HTTP ${res.status}` });
        return;
      }
      const revealExpiresAt = body?.revealExpiresAt ? new Date(body.revealExpiresAt).getTime() : Date.now() + 60_000;
      setState({ phase: "revealed", code: body.code as string, revealExpiresAt });
      setCode("");
    } catch (e) {
      setState({ ...state, busy: false, error: String((e as Error).message || e) });
    }
  }

  if (state.phase === "revealed") {
    return (
      <div style={{ marginTop: 6 }} data-testid={`reveal-state-revealed-${card.id}`}>
        <div style={{ fontFamily: "monospace", fontSize: "1rem", letterSpacing: 1 }} data-testid={`text-gavekort-fullcode-${card.id}`}>
          {state.code}
        </div>
        <div className="rt-muted" style={{ fontSize: "0.78rem", marginTop: 4 }}>
          Maskeres automatisk om {secondsLeft} sek. <button
            type="button"
            onClick={() => setState({ phase: "idle" })}
            data-testid={`button-skjul-kode-${card.id}`}
            style={{ background: "none", border: "none", color: "#0f4f88", textDecoration: "underline", cursor: "pointer", padding: 0, font: "inherit" }}
          >Skjul nå</button>
        </div>
      </div>
    );
  }

  if (state.phase === "awaiting-code") {
    return (
      <div style={{ marginTop: 8 }} data-testid={`reveal-state-awaiting-${card.id}`}>
        {state.maskedDestination && (
          <div className="rt-muted" style={{ fontSize: "0.78rem", marginBottom: 4 }}>
            Vi sendte en engangskode på {state.channel === "sms" ? "SMS" : "e-post"} til {state.maskedDestination}.
          </div>
        )}
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="6-sifret kode"
            data-testid={`input-reveal-code-${card.id}`}
            style={{ padding: "4px 8px", fontFamily: "monospace", width: 110 }}
          />
          <button
            type="button"
            disabled={code.length !== 6 || state.busy}
            onClick={verifyCode}
            data-testid={`button-bekreft-kode-${card.id}`}
          >Bekreft</button>
          <button
            type="button"
            onClick={requestCode}
            disabled={state.busy}
            data-testid={`button-send-ny-kode-${card.id}`}
            style={{ background: "none", border: "none", color: "#0f4f88", textDecoration: "underline", cursor: "pointer", padding: 0, font: "inherit" }}
          >Send ny kode</button>
          <button
            type="button"
            onClick={() => { setState({ phase: "idle" }); setCode(""); }}
            data-testid={`button-avbryt-reveal-${card.id}`}
            style={{ background: "none", border: "none", color: "#666", textDecoration: "underline", cursor: "pointer", padding: 0, font: "inherit" }}
          >Avbryt</button>
        </div>
        {state.error && (
          <div className="rt-error" style={{ fontSize: "0.78rem", marginTop: 4 }} data-testid={`text-reveal-error-${card.id}`}>
            {state.error}
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={requestCode}
      disabled={state.phase === "requesting"}
      data-testid={`button-vis-full-kode-${card.id}`}
      style={{ marginTop: 6, background: "none", border: "1px solid #ccc", padding: "4px 10px", cursor: "pointer", borderRadius: 4, fontSize: "0.82rem" }}
    >
      {state.phase === "requesting" ? "Sender kode…" : "Vis full kode"}
    </button>
  );
}

// Task #2442 — Membership self-service på /min-side. Viser nåværende
// tier + lenke til /medlemskap for bytte/kansellering.
function MittMedlemskap() {
  type Me = {
    membership: { id: string; tierId: string; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
    tier: { id: string; name: string; slug: string; priceMinor: number; currency: string; billingInterval: string } | null;
  };
  const [me, setMe] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    (async () => {
      const r = await portalFetch<Me>("/api/storefront/v1/membership/me");
      if (r) setMe(r);
      setLoaded(true);
    })();
  }, []);
  if (!loaded) return null;
  return (
    <div className="rt-card" style={{ marginTop: 24 }} data-testid="card-min-side-membership">
      <h2 style={{ marginTop: 0 }}>Mitt medlemskap</h2>
      {!me?.membership || !me?.tier ? (
        <p>
          Du har ikke et aktivt medlemskap.{" "}
          <Link href="/medlemskap" data-testid="link-medlemskap-cta"><a>Se pakker og bli medlem</a></Link>
        </p>
      ) : (
        <>
          <p>
            Du er <strong data-testid="text-min-side-tier">{me.tier.name}</strong>-medlem.{" "}
            Status: <span data-testid="text-min-side-status">{me.membership.status}</span>.
            {me.membership.currentPeriodEnd && (
              <> Neste fornyelse: {new Date(me.membership.currentPeriodEnd).toLocaleDateString("nb-NO")}.</>
            )}
            {me.membership.cancelAtPeriodEnd && <> <em>Kansellert ved periode-slutt.</em></>}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/min-side/medlemskap" data-testid="link-min-side-membership-content">
              <a className="rt-button">Se medlems-innhold</a>
            </Link>
            <Link href="/medlemskap" data-testid="link-min-side-membership-manage">
              <a className="rt-button">Bytt eller kanseller</a>
            </Link>
            <Link href="/min-side/gave" data-testid="link-min-side-membership-gift">
              <a className="rt-button">Send som gave</a>
            </Link>
            <OverforMedlemskapKnapp membershipId={me.membership.id} />
          </div>
        </>
      )}
    </div>
  );
}

// Task #2774 — CTA + skjema for å overføre eget medlemskap til en
// annen e-post. Eier av et aktivt medlemskap kan starte overføringen
// her; mottakeren får en lenke til `/min-side/medlemskap/overforing/:token`.
function OverforMedlemskapKnapp({ membershipId: _membershipId }: { membershipId: string }) {
  const [open, setOpen] = useState(false);
  const [toEmail, setToEmail] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<MembershipTransferView | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const client = createMembershipTransfersClient(portalFetch);
      const r = await client.create({
        toEmail: toEmail.trim(),
        reason: reason.trim() || undefined,
      });
      if (!r) {
        setError("Du må være innlogget for å overføre medlemskapet.");
      } else {
        setDone(r.transfer);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const url = `${typeof window !== "undefined" ? window.location.origin : ""}/min-side/medlemskap/overforing/${encodeURIComponent(done.claimToken)}`;
    return (
      <div data-testid="card-transfer-created" style={{ flexBasis: "100%", marginTop: 8 }} className="rt-card">
        <p>Overføring opprettet. Del denne lenken med mottakeren:</p>
        <div
          data-testid="text-transfer-claim-url"
          style={{ fontFamily: "monospace", background: "#f6f1e6", padding: 10, borderRadius: 6, wordBreak: "break-all", fontSize: "0.85rem" }}
        >
          {url}
        </div>
        <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
          <button
            type="button"
            className="rt-button"
            data-testid="button-copy-transfer-url"
            onClick={() => { void navigator.clipboard?.writeText(url); }}
          >
            Kopiér lenke
          </button>
          <button
            type="button"
            data-testid="button-close-transfer"
            onClick={() => { setDone(null); setOpen(false); setToEmail(""); setReason(""); }}
            style={{ background: "none", border: "1px solid #ccc", padding: "8px 14px", borderRadius: 4, cursor: "pointer" }}
          >
            Lukk
          </button>
        </div>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        className="rt-button"
        data-testid="button-open-transfer"
        onClick={() => setOpen(true)}
      >
        Overfør medlemskapet mitt
      </button>
    );
  }

  return (
    <form
      onSubmit={submit}
      data-testid="form-transfer-membership"
      style={{ flexBasis: "100%", marginTop: 8, display: "grid", gap: 8 }}
      className="rt-card"
    >
      <p className="rt-muted" style={{ marginTop: 0, fontSize: "0.85rem" }}>
        Vi sender en innløsnings-lenke. Mottakeren må logge inn med e-posten du fyller inn for å ta over.
      </p>
      <label>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Mottakerens e-post</div>
        <input
          type="email"
          required
          data-testid="input-transfer-to-email"
          value={toEmail}
          onChange={(e) => setToEmail(e.target.value)}
          style={{ padding: "8px 10px", width: "100%", maxWidth: 360 }}
        />
      </label>
      <label>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Begrunnelse (valgfritt)</div>
        <input
          type="text"
          maxLength={500}
          data-testid="input-transfer-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          style={{ padding: "8px 10px", width: "100%", maxWidth: 360 }}
        />
      </label>
      {error && <div className="rt-error" data-testid="text-transfer-error">{error}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="submit"
          className="rt-button"
          data-testid="button-submit-transfer"
          disabled={busy || !toEmail}
        >
          {busy ? "Sender …" : "Send overføring"}
        </button>
        <button
          type="button"
          data-testid="button-cancel-transfer-form"
          onClick={() => { setOpen(false); setError(null); setToEmail(""); setReason(""); }}
          style={{ background: "none", border: "1px solid #ccc", padding: "8px 14px", borderRadius: 4, cursor: "pointer" }}
        >
          Avbryt
        </button>
      </div>
    </form>
  );
}

// Task #2774 — Liste over sendte gaver/overføringer. Lar giveren se
// status (pending/claimed/cancelled/expired) og kansellere ventende
// gaver. Mottakeren har sin egen flyt (claim-sidene) — denne seksjonen
// er kun for giveren.
function MineMedlemskapsGaver() {
  const [gifts, setGifts] = useState<MembershipGiftView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);

  const reload = async () => {
    try {
      const client = createMembershipGiftsClient(portalFetch);
      const r = await client.listMine();
      setGifts(r?.gifts ?? []);
    } catch (e) {
      setError(String(e));
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const client = createMembershipGiftsClient(portalFetch);
        const r = await client.listMine();
        if (cancelled) return;
        setGifts(r?.gifts ?? []);
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function cancelGift(id: string) {
    setCancelling(id);
    try {
      const client = createMembershipGiftsClient(portalFetch);
      await client.cancel(id);
      await reload();
    } catch (e) {
      setError(String(e));
    } finally {
      setCancelling(null);
    }
  }

  if (error) return <div className="rt-error" data-testid="text-mine-gaver-error">{error}</div>;
  if (gifts === null) return null;

  return (
    <div style={{ marginTop: 24 }} data-testid="section-mine-medlemskaps-gaver">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>Mine sendte gaver</h2>
        <Link href="/min-side/gave" data-testid="link-send-new-gift">
          <a className="rt-button">Send ny gave</a>
        </Link>
      </div>

      {gifts.length === 0 ? (
        <p className="rt-muted" data-testid="text-no-gifts" style={{ marginTop: 8 }}>
          Du har ikke sendt noen medlemskaps-gaver ennå.
        </p>
      ) : (
        <ul className="rt-card-list" style={{ listStyle: "none", padding: 0, marginTop: 12 }}>
          {gifts.map((g) => {
            const url = `${typeof window !== "undefined" ? window.location.origin : ""}/min-side/medlemskap/gave/${encodeURIComponent(g.claimToken)}`;
            return (
              <li key={g.id} style={{ marginBottom: 12 }}>
                <div className="rt-card" data-testid={`card-gift-${g.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <strong data-testid={`text-gift-recipient-${g.id}`}>
                      {g.recipientName ? `${g.recipientName} — ` : ""}{g.recipientEmail}
                    </strong>
                    <span
                      data-testid={`badge-gift-status-${g.id}`}
                      style={{
                        fontSize: "0.72rem",
                        textTransform: "uppercase",
                        letterSpacing: 1,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background:
                          g.status === "claimed" ? "#2f7a3d"
                          : g.status === "pending" ? "#b48a4a"
                          : g.status === "cancelled" ? "#888"
                          : "#b91c1c",
                        color: "#fff",
                      }}
                    >
                      {g.status === "pending" ? "Venter"
                        : g.status === "claimed" ? "Løst inn"
                        : g.status === "cancelled" ? "Kansellert"
                        : "Utløpt"}
                    </span>
                  </div>
                  <div className="rt-muted" style={{ fontSize: "0.82rem", marginTop: 4 }} data-testid={`text-gift-meta-${g.id}`}>
                    {g.periodsGranted} periode{g.periodsGranted === 1 ? "" : "r"}
                    {g.amountOre > 0 && <> · {oreToKr(g.amountOre)} {g.currency !== "NOK" ? g.currency : ""}</>}
                    {" · "}Sendt {formatNoDate(g.createdAt)}
                    {g.expiresAt && <> · Utløper {formatNoDate(g.expiresAt)}</>}
                  </div>
                  {g.message && (
                    <div style={{ marginTop: 6, fontSize: "0.85rem", fontStyle: "italic" }} data-testid={`text-gift-message-${g.id}`}>
                      «{g.message}»
                    </div>
                  )}
                  {g.status === "pending" && (
                    <>
                      <div
                        data-testid={`text-gift-url-${g.id}`}
                        style={{ fontFamily: "monospace", background: "#f6f1e6", padding: 8, borderRadius: 4, wordBreak: "break-all", fontSize: "0.78rem", marginTop: 8 }}
                      >
                        {url}
                      </div>
                      <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          data-testid={`button-copy-gift-url-${g.id}`}
                          onClick={() => { void navigator.clipboard?.writeText(url); }}
                          style={{ background: "none", border: "1px solid #ccc", padding: "4px 10px", borderRadius: 4, cursor: "pointer", fontSize: "0.82rem" }}
                        >
                          Kopiér lenke
                        </button>
                        <button
                          type="button"
                          data-testid={`button-cancel-gift-${g.id}`}
                          onClick={() => cancelGift(g.id)}
                          disabled={cancelling === g.id}
                          style={{ background: "none", border: "1px solid #b91c1c", color: "#b91c1c", padding: "4px 10px", borderRadius: 4, cursor: "pointer", fontSize: "0.82rem" }}
                        >
                          {cancelling === g.id ? "Kansellerer …" : "Kanseller gave"}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function MineGavekort() {
  const [cards, setCards] = useState<PortalGiftCard[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    portalFetch<{ cards: PortalGiftCard[] }>("/api/customer-portal/gift-cards")
      .then((r) => { if (!cancelled) setCards(r?.cards ?? []); })
      .catch((e) => { if (!cancelled) setErr(String(e)); });
    return () => { cancelled = true; };
  }, []);

  if (err) return <div className="rt-error" data-testid="text-mine-gavekort-error">{err}</div>;
  if (!cards) return null;

  // Skjul utløpte/annullerte kort — kunden trenger bare se det de
  // fortsatt kan bruke. Sortér på utløpsdato slik at det som haster
  // mest kommer øverst.
  const visible = cards
    .filter((c) => (c.status === "active" || c.status === "blocked") && c.balanceOre > 0)
    .sort((a, b) => {
      const ax = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.POSITIVE_INFINITY;
      const bx = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.POSITIVE_INFINITY;
      return ax - bx;
    });

  if (visible.length === 0) return null;

  return (
    <div style={{ marginTop: 24 }} data-testid="section-mine-gavekort">
      <h2>Mine gavekort</h2>
      <ul className="rt-card-list" style={{ listStyle: "none", padding: 0 }}>
        {visible.map((c) => {
          const dLeft = daysUntil(c.expiresAt);
          const within7 = dLeft !== null && dLeft <= GIFT_CARD_EXPIRY_THRESHOLDS_DAYS[1];
          const within30 = dLeft !== null && dLeft <= GIFT_CARD_EXPIRY_THRESHOLDS_DAYS[0];
          const expiresSoon = within30 && dLeft! >= 0;
          const badgeText =
            dLeft !== null && dLeft < 0
              ? "Utløpt"
              : within7
                ? `Utløper om ${dLeft} ${dLeft === 1 ? "dag" : "dager"}`
                : within30
                  ? "Utløper snart"
                  : null;
          const badgeColor = within7 ? "#b91c1c" : "#b45309";
          return (
            <li key={c.id} style={{ marginBottom: 12 }}>
              <div className="rt-card" data-testid={`card-gavekort-${c.id}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <strong data-testid={`text-gavekort-balance-${c.id}`}>{oreToKr(c.balanceOre)}</strong>
                    <span className="rt-muted" style={{ fontSize: "0.8rem", marginLeft: 8 }}>
                      av {oreToKr(c.initialBalanceOre)}
                    </span>
                  </div>
                  {badgeText && (
                    <span
                      data-testid={`badge-gavekort-expiry-${c.id}`}
                      style={{
                        background: badgeColor,
                        color: "#fff",
                        fontSize: "0.72rem",
                        textTransform: "uppercase",
                        letterSpacing: 1,
                        padding: "2px 8px",
                        borderRadius: 999,
                      }}
                    >
                      {badgeText}
                    </span>
                  )}
                </div>
                <div style={{ marginTop: 6, fontFamily: "monospace", fontSize: "0.9rem" }} data-testid={`text-gavekort-code-${c.id}`}>
                  {maskGiftCardCode(c.code)}
                </div>
                <GiftCardRevealControl card={c} />
                <div className="rt-muted" style={{ fontSize: "0.8rem", marginTop: 4 }} data-testid={`text-gavekort-expiry-${c.id}`}>
                  {c.expiresAt
                    ? `Gyldig til ${formatNoDate(c.expiresAt)}${expiresSoon && dLeft !== null && dLeft >= 0 ? ` (${dLeft} ${dLeft === 1 ? "dag" : "dager"} igjen)` : ""}`
                    : "Ingen utløpsdato"}
                </div>
                <div className="rt-muted" style={{ fontSize: "0.78rem", marginTop: 6 }}>
                  Oppgi koden i kassen for å bruke kortet. Trykk «Vis full kode» for å få en engangskode på SMS eller e-post.
                </div>
                <GiftCardUsage
                  card={c}
                  open={!!expanded[c.id]}
                  onToggle={() => setExpanded((prev) => ({ ...prev, [c.id]: !prev[c.id] }))}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Task #1443 — «Vis bruk»-listen for et gavekort. Vi viser én rad pr.
// transaksjon med dato, beløp og ordre-referanse, og deler tydelig
// mellom utstedelse/refusjon (legges til saldo) og innløsning (trekkes
// fra saldo) slik at kunden forstår hvor saldoen tok veien.
function GiftCardUsage({ card, open, onToggle }: { card: PortalGiftCard; open: boolean; onToggle: () => void }) {
  const txs = (card.transactions ?? [])
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const credits = txs.filter((t) => giftCardTxGroup(t) === "credit");
  const debits = txs.filter((t) => giftCardTxGroup(t) === "debit");
  const usedOre = Math.max(0, card.initialBalanceOre - card.balanceOre);

  return (
    <div style={{ marginTop: 10 }}>
      <button
        type="button"
        onClick={onToggle}
        className="rt-link"
        data-testid={`button-toggle-gavekort-usage-${card.id}`}
        aria-expanded={open}
        style={{
          background: "none",
          border: 0,
          padding: 0,
          color: "inherit",
          textDecoration: "underline",
          cursor: "pointer",
          fontSize: "0.85rem",
        }}
      >
        {open ? "Skjul bruk" : `Vis bruk (${oreToKr(usedOre)} brukt)`}
      </button>
      {open && (
        <div style={{ marginTop: 10 }} data-testid={`region-gavekort-usage-${card.id}`}>
          {txs.length === 0 ? (
            <div className="rt-muted" style={{ fontSize: "0.85rem" }} data-testid={`text-gavekort-usage-empty-${card.id}`}>
              Ingen transaksjoner ennå.
            </div>
          ) : (
            <>
              <GiftCardUsageList
                cardId={card.id}
                title="Innløsninger"
                items={debits}
                emptyText="Ingen innløsninger ennå."
                section="debits"
              />
              <GiftCardUsageList
                cardId={card.id}
                title="Utstedelse og refusjoner"
                items={credits}
                emptyText="Ingen utstedelse eller refusjoner registrert."
                section="credits"
              />
              <GiftCardUsageDownload card={card} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function GiftCardUsageList({
  cardId,
  title,
  items,
  emptyText,
  section,
}: {
  cardId: string;
  title: string;
  items: PortalGiftCardTransaction[];
  emptyText: string;
  section: "debits" | "credits";
}) {
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: 1, opacity: 0.7 }}>
        {title}
      </div>
      {items.length === 0 ? (
        <div className="rt-muted" style={{ fontSize: "0.82rem", marginTop: 4 }} data-testid={`text-gavekort-usage-${section}-empty-${cardId}`}>
          {emptyText}
        </div>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: "4px 0 0 0" }}>
          {items.map((t) => {
            // amountOre er signert i ledger-en (negativ for innløsning/utløp,
            // positiv for utstedelse/refusjon, og adjust kan gå begge veier).
            // Vi tar absoluttverdien for visning og henter fortegnet direkte
            // fra tallet — å prependere '−' over en allerede negativ verdi
            // ville gitt «−-50 kr» for innløsninger.
            const isMinus = t.amountOre < 0;
            const color = isMinus ? "#b91c1c" : "#15803d";
            const prefix = isMinus ? "−" : "+";
            const absOre = Math.abs(t.amountOre);
            return (
              <li
                key={t.id}
                data-testid={`row-gavekort-tx-${t.id}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: 8,
                  padding: "4px 0",
                  borderBottom: "1px solid rgba(0,0,0,0.06)",
                  fontSize: "0.85rem",
                }}
              >
                <span>
                  <span data-testid={`text-gavekort-tx-date-${t.id}`}>{formatNoDate(t.createdAt)}</span>
                  <span className="rt-muted" style={{ marginLeft: 6 }}>
                    · {GIFT_CARD_TX_LABEL[t.kind] ?? t.kind}
                  </span>
                  {t.orderRef && (
                    <span className="rt-muted" style={{ marginLeft: 6 }} data-testid={`text-gavekort-tx-order-${t.id}`}>
                      · Ordre #{t.orderRef}
                    </span>
                  )}
                </span>
                <strong style={{ color }} data-testid={`text-gavekort-tx-amount-${t.id}`}>
                  {prefix}{oreToKr(absOre)}
                </strong>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Task #1599 — last ned bruk-historikk som kvittering. Vi lar
// backend bygge filen (PDF gjenbruker faktura-PDF-stilen) og
// streamer Blob-en gjennom en midlertidig <a download> slik at vi
// får riktig filnavn fra Content-Disposition uten å redirecte hele
// vinduet (som ville gått tapt sesjons-tilstand på Min side).
function GiftCardUsageDownload({ card }: { card: PortalGiftCard }) {
  const [busy, setBusy] = useState<"csv" | "pdf" | "email" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Task #1717 — bekreftelse på at PDF-kvitteringen er sendt på e-post.
  // Samme «inline»-stil som SubscriptionCard bruker for skip/cancel-msg.
  const [msg, setMsg] = useState<string | null>(null);

  async function download(format: "csv" | "pdf") {
    setBusy(format);
    setErr(null);
    setMsg(null);
    try {
      const res = await portalFetchRaw(`/api/customer-portal/gift-cards/${card.id}/usage.${format}`);
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(body || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      // Trekk filnavn fra Content-Disposition om mulig — backend
      // setter et datostemplet navn slik at gjentatte nedlastinger
      // ikke overskriver hverandre i nedlastingsmappen.
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="?([^"]+)"?/i.exec(disposition);
      const filename = match?.[1] ?? `gavekort-bruk.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // setTimeout for å gi nettleseren tid til å starte nedlastingen
      // før URL-en revokes — Safari kansellerer ellers nedlastingen.
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      setErr(String((e as Error).message || e));
    } finally {
      setBusy(null);
    }
  }

  // Task #1717 — be backend bygge samme PDF og sende den som vedlegg
  // til den registrerte e-posten på kunden. Vi tar ikke imot adresse
  // fra UI-en — backend bruker alltid `customers.email` slik at ingen
  // kan misbruke ruten til å spamme tredjeparter.
  async function emailReceipt() {
    setBusy("email");
    setErr(null);
    setMsg(null);
    try {
      const res = await portalFetchRaw(`/api/customer-portal/gift-cards/${card.id}/usage/email`, {
        method: "POST",
      });
      if (!res.ok) {
        let body = "";
        try {
          const json = await res.json();
          body = json?.error ?? "";
        } catch {
          body = await res.text().catch(() => "");
        }
        throw new Error(body || `HTTP ${res.status}`);
      }
      const data = (await res.json().catch(() => ({}))) as { sentTo?: string };
      setMsg(
        data.sentTo
          ? `Kvitteringen er sendt til ${data.sentTo}.`
          : "Kvitteringen er sendt til den registrerte e-posten din.",
      );
    } catch (e) {
      setErr(String((e as Error).message || e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div style={{ marginTop: 12 }} data-testid={`region-gavekort-usage-download-${card.id}`}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span className="rt-muted" style={{ fontSize: "0.78rem" }}>Last ned bruk:</span>
        <button
          type="button"
          onClick={() => download("csv")}
          disabled={busy !== null}
          data-testid={`button-gavekort-usage-download-csv-${card.id}`}
          style={{ background: "none", border: "1px solid #ccc", padding: "4px 10px", cursor: busy ? "wait" : "pointer", borderRadius: 4, fontSize: "0.82rem" }}
        >
          {busy === "csv" ? "Henter…" : "CSV"}
        </button>
        <button
          type="button"
          onClick={() => download("pdf")}
          disabled={busy !== null}
          data-testid={`button-gavekort-usage-download-pdf-${card.id}`}
          style={{ background: "none", border: "1px solid #ccc", padding: "4px 10px", cursor: busy ? "wait" : "pointer", borderRadius: 4, fontSize: "0.82rem" }}
        >
          {busy === "pdf" ? "Henter…" : "PDF"}
        </button>
        <button
          type="button"
          onClick={emailReceipt}
          disabled={busy !== null}
          data-testid={`button-gavekort-usage-email-${card.id}`}
          style={{ background: "none", border: "1px solid #ccc", padding: "4px 10px", cursor: busy ? "wait" : "pointer", borderRadius: 4, fontSize: "0.82rem" }}
        >
          {busy === "email" ? "Sender…" : "Send på e-post"}
        </button>
        {err && (
          <span className="rt-error" style={{ fontSize: "0.78rem" }} data-testid={`text-gavekort-usage-download-error-${card.id}`}>
            {err}
          </span>
        )}
      </div>
      {msg && (
        <div
          style={{ marginTop: 6, fontSize: "0.78rem", color: "#15803d" }}
          data-testid={`text-gavekort-usage-email-success-${card.id}`}
        >
          {msg}
        </div>
      )}
    </div>
  );
}

// Stripe.js typing — vi laster scriptet fra CDN ved behov, så vi
// holder en minimal type-fasade i stedet for å dra inn @stripe/stripe-js
// som dep. Bare metodene vi faktisk bruker er deklarert.
interface StripeElementsLike {
  create(type: string, options?: Record<string, unknown>): StripeElementLike;
  getElement(type: string): StripeElementLike | null;
}
interface StripeElementLike {
  mount(domNode: HTMLElement | string): void;
  unmount(): void;
  on(event: string, handler: (ev: { error?: { message?: string } }) => void): void;
}
interface StripeLike {
  elements(options?: Record<string, unknown>): StripeElementsLike;
  confirmCardSetup(
    clientSecret: string,
    data?: { payment_method?: { card: StripeElementLike } },
  ): Promise<{ setupIntent?: { id: string; status: string }; error?: { message?: string } }>;
}
declare global {
  interface Window {
    Stripe?: (key: string) => StripeLike;
  }
}

let stripeJsPromise: Promise<void> | null = null;
function loadStripeJs(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.Stripe) return Promise.resolve();
  if (stripeJsPromise) return stripeJsPromise;
  stripeJsPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-rt-stripe-js="1"]');
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Klarte ikke laste Stripe.js")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://js.stripe.com/v3/";
    script.async = true;
    script.dataset.rtStripeJs = "1";
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("Klarte ikke laste Stripe.js")));
    document.head.appendChild(script);
  });
  return stripeJsPromise;
}

interface SwapPaymentInit {
  clientSecret: string;
  setupIntentId: string;
  publishableKey: string | null;
}

interface CardSummary {
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
}

// ---------- Kansellerings-survey-modal (Task #3141) ----------
type CancelStep = "survey" | "save_offer" | "confirm" | "saved" | "done";
type CancelReason = "price" | "not_a_fit" | "not_using" | "missing_feature" | "support_experience" | "found_alternative";

const CANCEL_REASON_LABELS: Record<CancelReason, string> = {
  price: "Pris",
  not_a_fit: "Produktet passer ikke",
  not_using: "Bruker det ikke",
  missing_feature: "Mangler funksjonalitet",
  support_experience: "Støtteopplevelse",
  found_alternative: "Fant alternativ",
};

const SAVE_OFFER_TEXT: Partial<Record<CancelReason, { heading: string; body: string; cta: string; action: "pause" | "skip_next" }>> = {
  price: { heading: "Hopp over neste leveranse?", body: "Vi kan hoppe over neste leveranse slik at du slipper å betale til du er klar. Abonnementet forblir aktivt og fortsetter automatisk.", cta: "Hopp over neste leveranse", action: "skip_next" },
  not_using: { heading: "Pause i stedet?", body: "Ikke klar for neste leveranse? Du kan pause abonnementet og gjenoppta når du er klar.", cta: "Pause abonnementet", action: "pause" },
};

function CancellationModal({ sub, onClose, onCancelled }: {
  sub: PortalSubscription;
  onClose: () => void;
  onCancelled: () => Promise<void>;
}) {
  const [step, setStep] = useState<CancelStep>("survey");
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [freeText, setFreeText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Task #3141 — sporer om kunden aksepterte et save-tilbud (pause/skip_next) eller
  // avviste det (none). Settes FØR confirm-steget slik at
  // submitSurveyAndCancel vet hvilken verdi den skal sende til backend.
  const [pendingSavedBy, setPendingSavedBy] = useState<"pause" | "skip_next" | "none">("none");
  // Brukes i "saved"-steget for å vise riktig bekreftelsesmelding.
  const [appliedSaveAction, setAppliedSaveAction] = useState<"pause" | "skip_next" | null>(null);

  const saveOffer = reason ? SAVE_OFFER_TEXT[reason] : null;

  async function submitSurveyAndCancel(savedBy: "pause" | "skip_next" | "none") {
    if (!reason) return;
    setBusy(true);
    setErr(null);
    try {
      await portalFetch(`/api/customer-portal/subscription/${sub.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ atPeriodEnd: true }),
      });
      await portalFetch(`/api/customer-portal/subscription/${sub.id}/cancellation-survey`, {
        method: "POST",
        body: JSON.stringify({ reason, freeText: freeText.trim() || undefined, savedBy }),
      }).catch(() => undefined);
      setStep("done");
      await onCancelled();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid={`dialog-cancel-${sub.id}`}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}
      onClick={onClose}
    >
      <div
        className="rt-card"
        style={{ maxWidth: 480, width: "100%", background: "#fff", padding: 24 }}
        onClick={(e) => e.stopPropagation()}
      >
        {step === "survey" && (
          <>
            <h3 style={{ marginTop: 0 }}>Hva er grunnen til at du vil avslutte?</h3>
            <p className="rt-muted" style={{ fontSize: "0.85rem" }}>Tilbakemeldingen din hjelper oss å bli bedre.</p>
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {(Object.keys(CANCEL_REASON_LABELS) as CancelReason[]).map((r) => (
                <label key={r} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: `2px solid ${reason === r ? "#b08d57" : "#e8e4de"}`, borderRadius: 8, cursor: "pointer", fontSize: "0.9rem" }}>
                  <input
                    type="radio"
                    name="cancel-reason"
                    value={r}
                    checked={reason === r}
                    onChange={() => setReason(r)}
                    data-testid={`radio-cancel-reason-${r}`}
                  />
                  {CANCEL_REASON_LABELS[r]}
                </label>
              ))}
            </div>
            <div style={{ marginTop: 14 }}>
              <label style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: 1, color: "#666" }}>Utdyp gjerne (valgfritt)</label>
              <textarea
                value={freeText}
                onChange={(e) => setFreeText(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Hva kan vi gjøre bedre?"
                data-testid={`textarea-cancel-freetext-${sub.id}`}
                style={{ display: "block", width: "100%", marginTop: 6, padding: "8px 10px", border: "1px solid #ddd", borderRadius: 6, fontSize: "0.9rem", resize: "vertical", boxSizing: "border-box" }}
              />
            </div>
            {err && <div className="rt-error" style={{ marginTop: 8 }} data-testid={`text-cancel-err-${sub.id}`}>{err}</div>}
            <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="rt-btn rt-btn--ghost" onClick={onClose} data-testid={`btn-cancel-close-${sub.id}`}>Avbryt</button>
              <button
                type="button"
                className="rt-btn"
                disabled={!reason || busy}
                onClick={() => saveOffer ? setStep("save_offer") : setStep("confirm")}
                data-testid={`btn-cancel-next-${sub.id}`}
                style={{ background: "#c0392b", borderColor: "#c0392b" }}
              >
                Fortsett
              </button>
            </div>
          </>
        )}

        {step === "save_offer" && saveOffer && (
          <>
            <h3 style={{ marginTop: 0 }}>{saveOffer.heading}</h3>
            <p style={{ fontSize: "0.9rem", lineHeight: 1.5 }}>{saveOffer.body}</p>
            {err && <div className="rt-error" style={{ marginTop: 8 }}>{err}</div>}
            <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                className="rt-btn"
                disabled={busy}
                onClick={() => {
                  // Task #3141 — reelle save-aksjoner:
                  // "pause"     → kaller /pause (stopper leveranser midlertidig)
                  // "skip_next" → kaller /skip-next (hopper over neste leveranse)
                  // Begge lagrer survey med korrekt savedBy og avslutter uten kansellering.
                  const action = saveOffer.action;
                  const endpoint = action === "pause"
                    ? `/api/customer-portal/subscription/${sub.id}/pause`
                    : `/api/customer-portal/subscription/${sub.id}/skip-next`;
                  const body = action === "pause"
                    ? JSON.stringify({ until: null })
                    : JSON.stringify({});
                  setBusy(true);
                  setErr(null);
                  portalFetch(endpoint, { method: "POST", body })
                    .then(() => {
                      portalFetch(`/api/customer-portal/subscription/${sub.id}/cancellation-survey`, {
                        method: "POST",
                        body: JSON.stringify({ reason, freeText: freeText.trim() || undefined, savedBy: action }),
                      }).catch(() => undefined);
                      setAppliedSaveAction(action);
                      setStep("saved");
                      return onCancelled();
                    })
                    .catch((e) => setErr(String(e)))
                    .finally(() => setBusy(false));
                }}
                data-testid={`btn-save-offer-accept-${sub.id}`}
              >
                {busy ? "Behandler…" : saveOffer.cta}
              </button>
              <button
                type="button"
                className="rt-btn rt-btn--ghost"
                disabled={busy}
                onClick={() => { setPendingSavedBy("none"); setStep("confirm"); }}
                data-testid={`btn-save-offer-decline-${sub.id}`}
                style={{ color: "#c0392b" }}
              >
                Nei, jeg vil avslutte likevel
              </button>
            </div>
          </>
        )}

        {step === "confirm" && (
          <>
            <h3 style={{ marginTop: 0 }}>Er du sikker?</h3>
            <p style={{ fontSize: "0.9rem", lineHeight: 1.5 }}>
              Abonnementet vil bli avsluttet ved periodeslutt. Du kan gjenoppta når som helst.
            </p>
            {err && <div className="rt-error" style={{ marginTop: 8 }}>{err}</div>}
            <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="rt-btn rt-btn--ghost" onClick={onClose} disabled={busy} data-testid={`btn-confirm-cancel-back-${sub.id}`}>Avbryt</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => submitSurveyAndCancel(pendingSavedBy)}
                data-testid={`btn-confirm-cancel-${sub.id}`}
                style={{ padding: "8px 16px", background: "#c0392b", color: "#fff", border: "none", borderRadius: 6, cursor: busy ? "default" : "pointer", fontSize: "0.9rem" }}
              >
                {busy ? "Avslutter…" : "Bekreft avslutning"}
              </button>
            </div>
          </>
        )}

        {step === "saved" && (
          <div style={{ textAlign: "center", padding: "16px 0" }} data-testid={`text-cancel-saved-${sub.id}`}>
            <p style={{ fontSize: "1.1rem", fontWeight: 600 }}>
              {appliedSaveAction === "pause" ? "Abonnementet er satt på pause." : "Neste leveranse hoppes over."}
            </p>
            <p className="rt-muted" style={{ fontSize: "0.9rem" }}>
              {appliedSaveAction === "pause"
                ? "Du kan gjenoppta abonnementet naar som helst fra Min side."
                : "Abonnementet er aktivt og fortsetter automatisk etter neste planlagte leveranse."}
            </p>
            <button type="button" className="rt-btn rt-btn--ghost" onClick={onClose} style={{ marginTop: 12 }}>Lukk</button>
          </div>
        )}

        {step === "done" && (
          <div style={{ textAlign: "center", padding: "16px 0" }} data-testid={`text-cancel-done-${sub.id}`}>
            <p style={{ fontSize: "1.1rem", fontWeight: 600 }}>Abonnementet er avsluttet.</p>
            <p className="rt-muted" style={{ fontSize: "0.9rem" }}>Takk for tilbakemeldingen. Vi håper å se deg igjen!</p>
            <button type="button" className="rt-btn rt-btn--ghost" onClick={onClose} style={{ marginTop: 12 }}>Lukk</button>
          </div>
        )}
      </div>
    </div>
  );
}

// Customer-facing subscription card with skip + swap controls.
function SubscriptionCard({ sub, onChanged }: { sub: PortalSubscription; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [swapOpen, setSwapOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [paymentInit, setPaymentInit] = useState<SwapPaymentInit | null>(null);
  const [savedCard, setSavedCard] = useState<CardSummary | null>(null);

  const isInternal = sub.engine === "internal";
  const isCancelled = sub.status === "cancelled";

  async function skipNext() {
    setBusy("skip"); setErr(null); setMsg(null);
    try {
      await portalFetch(`/api/customer-portal/subscription/${sub.id}/skip-next`, { method: "POST" });
      setMsg("Vi hopper over neste leveranse.");
      await onChanged();
    } catch (e) { setErr(String(e)); }
    finally { setBusy(null); }
  }

  return (
    <div className="rt-card" data-testid={`subscription-card-${sub.id}`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <div>
          <strong data-testid={`text-sub-plan-${sub.id}`}>{sub.planName ?? "Abonnement"}</strong>
          <div className="rt-muted" style={{ fontSize: "0.85rem" }}>
            {oreToKr(sub.recurringAmount ?? sub.basePriceOre)} / {periodLabel(sub.cycleFrequencyUnit, sub.cycleFrequencyValue)}
            {sub.quantityPerDelivery && sub.quantityPerDelivery > 1 ? ` · ${sub.quantityPerDelivery} stk` : ""}
          </div>
        </div>
        <span className="rt-muted" style={{ fontSize: "0.8rem", textTransform: "uppercase", letterSpacing: 1 }} data-testid={`text-sub-status-${sub.id}`}>{sub.status}</span>
      </div>
      <div style={{ marginTop: 8, fontSize: "0.9rem" }} data-testid={`text-sub-next-${sub.id}`}>
        Neste leveranse: <strong>{formatNoDate(sub.nextBillingAt)}</strong>
      </div>
      {!isInternal && (
        <p className="rt-muted" style={{ marginTop: 8, fontSize: "0.85rem" }}>
          Dette abonnementet styres eksternt og kan ikke endres her.
        </p>
      )}
      {isInternal && !isCancelled && (
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={skipNext}
            disabled={!!busy}
            data-testid={`btn-skip-${sub.id}`}
            className="rt-btn rt-btn--ghost"
          >
            {busy === "skip" ? "Hopper over…" : "Hopp over neste"}
          </button>
          <button
            type="button"
            onClick={() => setSwapOpen(true)}
            disabled={!!busy}
            data-testid={`btn-swap-${sub.id}`}
            className="rt-btn rt-btn--ghost"
          >
            Bytt plan…
          </button>
          <button
            type="button"
            onClick={() => setCancelOpen(true)}
            disabled={!!busy}
            data-testid={`btn-cancel-sub-${sub.id}`}
            className="rt-btn rt-btn--ghost"
            style={{ color: "#c0392b" }}
          >
            Avslutt abonnement…
          </button>
          <button
            type="button"
            onClick={async () => {
              setBusy("payment"); setErr(null); setMsg(null);
              try {
                const r = await portalFetch<{
                  ok: boolean;
                  clientSecret: string;
                  setupIntentId: string;
                  publishableKey: string | null;
                }>(
                  `/api/customer-portal/subscription/${sub.id}/payment-method`,
                  { method: "POST" },
                );
                if (r?.clientSecret && r.publishableKey) {
                  setPaymentInit({
                    clientSecret: r.clientSecret,
                    setupIntentId: r.setupIntentId,
                    publishableKey: r.publishableKey,
                  });
                } else if (r?.clientSecret) {
                  setErr("Stripe er ikke fullkonfigurert (mangler publishable key). Kontakt kundeservice.");
                } else {
                  setErr("Klarte ikke å starte bytte av betalingsmetode.");
                }
              } catch (e) { setErr(String(e)); }
              finally { setBusy(null); }
            }}
            disabled={!!busy}
            data-testid={`btn-change-payment-${sub.id}`}
            className="rt-btn rt-btn--ghost"
          >
            {busy === "payment" ? "Starter…" : "Bytt betalingsmetode…"}
          </button>
        </div>
      )}
      {savedCard?.last4 && (
        <div
          style={{ marginTop: 8, fontSize: "0.85rem" }}
          data-testid={`text-sub-card-${sub.id}`}
        >
          Lagret kort: <strong>{savedCard.brand ?? "Kort"} •••• {savedCard.last4}</strong>
          {savedCard.expMonth && savedCard.expYear
            ? ` (utløper ${String(savedCard.expMonth).padStart(2, "0")}/${String(savedCard.expYear).slice(-2)})`
            : ""}
        </div>
      )}
      {msg && <div style={{ marginTop: 8, color: "#2e7d32", fontSize: "0.85rem" }} data-testid={`text-sub-msg-${sub.id}`}>{msg}</div>}
      {err && <div className="rt-error" style={{ marginTop: 8 }} data-testid={`text-sub-err-${sub.id}`}>{err}</div>}
      {paymentInit && (
        <ChangePaymentMethodDialog
          subscriptionId={sub.id}
          init={paymentInit}
          onClose={() => setPaymentInit(null)}
          onSuccess={(card) => {
            setPaymentInit(null);
            setSavedCard(card);
            setMsg(
              card.last4
                ? `Nytt kort lagret: ${card.brand ?? "kort"} •••• ${card.last4}. Neste fornying belaster dette kortet.`
                : "Nytt kort er lagret. Neste fornying belaster dette kortet.",
            );
          }}
        />
      )}
      {swapOpen && (
        <SwapPlanDialog
          sub={sub}
          onClose={() => setSwapOpen(false)}
          onSuccess={async (nextDate, planName, timing) => {
            setSwapOpen(false);
            setMsg(`Plan byttet til ${planName}${timing === "immediate" ? " (umiddelbart)" : " fra neste fornying"}. Neste leveranse: ${formatNoDate(nextDate)}.`);
            await onChanged();
          }}
        />
      )}
      {cancelOpen && (
        <CancellationModal
          sub={sub}
          onClose={() => setCancelOpen(false)}
          onCancelled={async () => {
            setCancelOpen(false);
            setMsg("Abonnementet er avsluttet ved periodeslutt. Takk for tilbakemeldingen.");
            await onChanged();
          }}
        />
      )}
    </div>
  );
}

// Modal som monterer Stripe Elements (kort-felt) og kjører
// `stripe.confirmCardSetup` mot SetupIntent-en backend opprettet. Når
// Stripe svarer succeeded kaller vi /payment-method/confirm slik at
// backend setter ny default på Stripe-customer + -subscription, og
// returnerer sist-4 for visning. Stripe.js lastes fra CDN ved første
// åpning så vi unngår en npm-dep i storefront-artifact-en.
function ChangePaymentMethodDialog({
  subscriptionId,
  init,
  onClose,
  onSuccess,
}: {
  subscriptionId: string;
  init: SwapPaymentInit;
  onClose: () => void;
  onSuccess: (card: CardSummary) => void;
}) {
  const cardMountRef = useRef<HTMLDivElement | null>(null);
  const stripeRef = useRef<StripeLike | null>(null);
  const cardElementRef = useRef<StripeElementLike | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!init.publishableKey) throw new Error("Mangler publishable key");
        await loadStripeJs();
        if (cancelled) return;
        if (!window.Stripe) throw new Error("Stripe.js lastet ikke");
        const stripe = window.Stripe(init.publishableKey);
        const elements = stripe.elements({ clientSecret: init.clientSecret });
        const card = elements.create("card", {
          style: {
            base: { fontSize: "16px", color: "#222" },
          },
        });
        // React rendrer mount-noden i samme render-pass; vent én tick før
        // vi spør etter ref-en så vi vet at noden er i DOM.
        await new Promise<void>((r) => setTimeout(r, 0));
        if (cancelled || !cardMountRef.current) return;
        card.mount(cardMountRef.current);
        card.on("change", (ev) => {
          setErr(ev.error?.message ?? null);
        });
        stripeRef.current = stripe;
        cardElementRef.current = card;
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setErr(String((e as Error).message || e));
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      try { cardElementRef.current?.unmount(); } catch { /* ignore */ }
      cardElementRef.current = null;
      stripeRef.current = null;
    };
    // init.clientSecret er stabil for én åpning av modalen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init.clientSecret, init.publishableKey]);

  async function submit() {
    if (!stripeRef.current || !cardElementRef.current) return;
    setSubmitting(true);
    setErr(null);
    try {
      const result = await stripeRef.current.confirmCardSetup(init.clientSecret, {
        payment_method: { card: cardElementRef.current },
      });
      if (result.error) {
        setErr(result.error.message ?? "Stripe avviste kortet.");
        setSubmitting(false);
        return;
      }
      if (!result.setupIntent || result.setupIntent.status !== "succeeded") {
        setErr(`Stripe returnerte uventet status: ${result.setupIntent?.status ?? "ukjent"}`);
        setSubmitting(false);
        return;
      }
      const confirmed = await portalFetch<{ ok: boolean; card: CardSummary }>(
        `/api/customer-portal/subscription/${subscriptionId}/payment-method/confirm`,
        {
          method: "POST",
          body: JSON.stringify({ setupIntentId: init.setupIntentId }),
        },
      );
      if (!confirmed?.ok) {
        setErr("Kortet er gyldig, men vi klarte ikke å oppdatere abonnementet. Kontakt kundeservice.");
        setSubmitting(false);
        return;
      }
      onSuccess(confirmed.card);
    } catch (e) {
      setErr(String((e as Error).message || e));
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid={`dialog-change-payment-${subscriptionId}`}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16 }}
      onClick={() => { if (!submitting) onClose(); }}
    >
      <div
        className="rt-card"
        style={{ maxWidth: 460, width: "100%", background: "#fff", padding: 24 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>Bytt betalingsmetode</h3>
        <p className="rt-muted" style={{ fontSize: "0.85rem" }}>
          Skriv inn et nytt kort. Vi belaster ikke noe nå — kortet blir lagret og brukt ved neste fornying.
        </p>
        <div style={{ marginTop: 12 }}>
          <label style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: 1, color: "#666" }}>
            Kortdetaljer
          </label>
          <div
            ref={cardMountRef}
            data-testid={`region-stripe-card-${subscriptionId}`}
            style={{ marginTop: 6, padding: "12px 10px", border: "1px solid #ddd", borderRadius: 6, background: "#fff", minHeight: 44 }}
          />
          {loading && (
            <p className="rt-muted" style={{ marginTop: 8, fontSize: "0.8rem" }} data-testid={`text-stripe-loading-${subscriptionId}`}>
              Laster sikkert kort-felt fra Stripe…
            </p>
          )}
        </div>
        {err && (
          <div className="rt-error" style={{ marginTop: 12 }} data-testid={`text-stripe-err-${subscriptionId}`}>
            {err}
          </div>
        )}
        <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button
            type="button"
            className="rt-btn rt-btn--ghost"
            onClick={onClose}
            disabled={submitting}
            data-testid={`btn-cancel-change-payment-${subscriptionId}`}
          >
            Avbryt
          </button>
          <button
            type="button"
            className="rt-btn"
            onClick={submit}
            disabled={submitting || loading}
            data-testid={`btn-confirm-change-payment-${subscriptionId}`}
          >
            {submitting ? "Lagrer kort…" : "Lagre nytt kort"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SwapPlanDialog({ sub, onClose, onSuccess }: {
  sub: PortalSubscription;
  onClose: () => void;
  onSuccess: (nextBillingAt: string | null, planName: string, timing: "immediate" | "at_next_renewal") => Promise<void>;
}) {
  const [candidates, setCandidates] = useState<SwapCandidate[] | null>(null);
  const [selected, setSelected] = useState<string>("");
  const [timing, setTiming] = useState<"immediate" | "at_next_renewal">("at_next_renewal");
  const [preview, setPreview] = useState<SwapPreview | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    portalFetch<{ candidates: SwapCandidate[] }>(`/api/customer-portal/subscription/${sub.id}/swap-candidates`)
      .then((r) => {
        if (cancelled) return;
        const list = r?.candidates ?? [];
        setCandidates(list);
        if (list.length > 0) setSelected(list[0].id);
      })
      .catch((e) => { if (!cancelled) setLoadErr(String(e)); });
    return () => { cancelled = true; };
  }, [sub.id]);

  useEffect(() => {
    if (!selected) { setPreview(null); return; }
    let cancelled = false;
    portalFetch<SwapPreview>(`/api/customer-portal/subscription/${sub.id}/swap-plan/preview`, {
      method: "POST",
      body: JSON.stringify({ newPlanId: selected }),
    })
      .then((r) => { if (!cancelled && r) setPreview(r); })
      .catch((e) => { if (!cancelled) setLoadErr(String(e)); });
    return () => { cancelled = true; };
  }, [sub.id, selected]);

  async function confirm() {
    if (!selected) return;
    setBusy(true);
    try {
      await portalFetch(`/api/customer-portal/subscription/${sub.id}/swap-plan`, {
        method: "POST",
        body: JSON.stringify({ newPlanId: selected, timing }),
      });
      const candidate = candidates?.find((c) => c.id === selected);
      await onSuccess(preview?.immediateNextBillingAt ?? sub.nextBillingAt, candidate?.name ?? "ny plan", timing);
    } catch (e) { setLoadErr(String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid={`dialog-swap-${sub.id}`}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}
      onClick={onClose}
    >
      <div
        className="rt-card"
        style={{ maxWidth: 460, width: "100%", background: "#fff", padding: 24 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>Bytt plan</h3>
        <p className="rt-muted" style={{ fontSize: "0.85rem" }}>Velg en ny variant. Vi viser hva endringen koster før du bekrefter.</p>
        {loadErr && <div className="rt-error" data-testid={`text-swap-err-${sub.id}`}>{loadErr}</div>}
        {!candidates && !loadErr && <p className="rt-muted">Henter alternativer…</p>}
        {candidates && candidates.length === 0 && (
          <p className="rt-muted" data-testid={`text-no-candidates-${sub.id}`}>Ingen andre planer tilgjengelig akkurat nå.</p>
        )}
        {candidates && candidates.length > 0 && (
          <>
            <div style={{ marginTop: 12 }}>
              <label style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: 1, color: "#666" }}>Ny plan</label>
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                data-testid={`select-swap-plan-${sub.id}`}
                style={{ display: "block", width: "100%", padding: "8px 10px", marginTop: 4, border: "1px solid #ddd", borderRadius: 6 }}
              >
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {oreToKr(c.basePriceOre)} / {periodLabel(c.cycleFrequencyUnit, c.cycleFrequencyValue)}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ marginTop: 12 }}>
              <label style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: 1, color: "#666" }}>Tidspunkt</label>
              <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: "0.9rem" }}>
                  <input type="radio" checked={timing === "at_next_renewal"} onChange={() => setTiming("at_next_renewal")} data-testid={`radio-swap-next-${sub.id}`} />
                  {" "}Fra neste leveranse
                </label>
                <label style={{ fontSize: "0.9rem" }}>
                  <input type="radio" checked={timing === "immediate"} onChange={() => setTiming("immediate")} data-testid={`radio-swap-now-${sub.id}`} />
                  {" "}Umiddelbart (vi trekker fra det du har til gode)
                </label>
              </div>
            </div>
            {preview && (
              <div style={{ marginTop: 12, padding: 12, background: "#FAF8F5", borderRadius: 6, fontSize: "0.85rem" }} data-testid={`text-swap-preview-${sub.id}`}>
                <div style={{ display: "flex", justifyContent: "space-between" }}><span>Til gode fra inneværende periode</span><strong>{oreToKr(preview.proration.unusedCreditOre)}</strong></div>
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}><span>Ny plan</span><strong>{oreToKr(preview.proration.newChargeOre)}</strong></div>
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, paddingTop: 6, borderTop: "1px solid #e8e4de" }}>
                  <span>{timing === "immediate" ? "Belastes ved neste fornying" : "Belastes ved neste fornying (vanlig pris)"}</span>
                  <strong>{oreToKr(timing === "immediate" ? preview.proration.netChargeOre : preview.proration.newChargeOre)}</strong>
                </div>
              </div>
            )}
            <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="rt-btn rt-btn--ghost" onClick={onClose} data-testid={`btn-cancel-swap-${sub.id}`}>Avbryt</button>
              <button type="button" className="rt-btn" onClick={confirm} disabled={busy || !selected} data-testid={`btn-confirm-swap-${sub.id}`}>
                {busy ? "Bytter…" : "Bekreft"}
              </button>
            </div>
          </>
        )}
      </div>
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

// Task #2698 — "Kolleger"-seksjon på Min side for B2B-admin.
//
// Backend-API (Task #2461) eksponerer self-service-endepunktene under
// /api/storefront/b2b/members og /invitations, men før denne tasken
// måtte admin kalle dem manuelt med curl. Vi henter B2B-sesjonen via
// /auth/me — den er separat fra B2C-portal-sesjonen — og rendrer
// seksjonen kun når den innloggede brukeren har rollen "admin" på den
// aktive bedriftskontoen. For viewer/purchaser (eller B2C-only) viser
// vi ingenting, slik at vanlige kunder ikke ser et tomt admin-skall.

type B2bRole = "admin" | "purchaser" | "viewer";

interface B2bMember {
  id: string;
  customerId: string;
  role: B2bRole;
  isActive: boolean;
  canApproveAboveOre: number | null;
  invitedAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
}

interface B2bPendingInvitation {
  id: string;
  email: string;
  phone: string | null;
  role: B2bRole;
  canApproveAboveOre: number | null;
  status: string;
  expiresAt: string;
  createdAt: string;
  lastResendAt: string | null;
  resendCount: number;
  // Task #2725 — leveringsstatus fra siste e-postforsøk så admin ser
  // når en invitasjon ikke nådde mottakeren og kan resende.
  lastEmailStatus: string | null;
  lastEmailError: string | null;
  lastEmailAttemptAt: string | null;
  emailAttempts: number | null;
}

interface B2bMembersResponse {
  members: B2bMember[];
  pendingInvitations: B2bPendingInvitation[];
  viewerRole: B2bRole;
}

// Task #2728 — audit-historikk for KollegerAdminPanel.
type B2bAuditAction =
  | "invitation_sent"
  | "invitation_resent"
  | "invitation_revoked"
  | "invitation_accepted"
  | "member_role_changed"
  | "member_limit_changed"
  | "member_deactivated";

interface B2bAuditEntry {
  id: string;
  action: B2bAuditAction | string;
  actorCustomerId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  targetUserId: string | null;
  targetInvitationId: string | null;
  targetEmail: string | null;
  targetName: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

interface B2bAuditResponse {
  total: number;
  limit: number;
  offset: number;
  entries: B2bAuditEntry[];
}

interface B2bAuthMembership {
  businessAccountId: string;
  name: string;
  orgNumber: string | null;
  role: B2bRole;
}

interface B2bAuthMeResponse {
  authenticated: boolean;
  customer?: { id: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null };
  memberships?: B2bAuthMembership[];
  activeBusinessAccount?: B2bAuthMembership | null;
  requiresAccountSelection?: boolean;
}

const B2B_ROLE_LABEL: Record<B2bRole, string> = {
  admin: "Admin",
  purchaser: "Innkjøper",
  viewer: "Lesetilgang",
};

function memberDisplayName(m: B2bMember): string {
  const name = `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim();
  if (name) return name;
  return m.email ?? "Ukjent bruker";
}

function approvalLimitLabel(ore: number | null | undefined): string {
  if (ore == null || ore <= 0) return "Ingen egen godkjenningsgrense";
  return `Kan godkjenne opptil ${oreToKr(ore)}`;
}

// Task #2725 — visuell representasjon av leveringsstatus.
// Backend skriver statusene `sent`, `failed` og `blocked_dev`
// (sistnevnte når Resend ikke er konfigurert i dev). Vi farger badge-en
// så admin raskt ser når noe må følges opp manuelt.
function invitationEmailStatusBadge(status: string | null): { label: string; bg: string; fg: string } | null {
  switch (status) {
    case "sent":
      return { label: "Sendt", bg: "#e6f4ea", fg: "#1e6b3a" };
    case "failed":
      return { label: "Feilet", bg: "#fde8e8", fg: "#9b1c1c" };
    case "blocked_dev":
      return { label: "Blokkert (dev)", bg: "#fef3c7", fg: "#92400e" };
    case null:
    case undefined:
      return null;
    default:
      return { label: status, bg: "#eee", fg: "#444" };
  }
}

function formatNoDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return String(iso);
  }
}

function KollegerSeksjon() {
  const [me, setMe] = useState<B2bAuthMeResponse | null>(null);
  const [meLoading, setMeLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    portalFetch<B2bAuthMeResponse>("/api/storefront/b2b/auth/me")
      .then((r) => { if (!cancelled) setMe(r ?? { authenticated: false }); })
      .catch(() => { if (!cancelled) setMe({ authenticated: false }); })
      .finally(() => { if (!cancelled) setMeLoading(false); });
    return () => { cancelled = true; };
  }, []);

  if (meLoading) return null;
  if (!me || !me.authenticated) return null;
  const active = me.activeBusinessAccount ?? null;
  if (!active || active.role !== "admin") return null;

  return <KollegerAdminPanel account={active} viewerCustomerId={me.customer?.id ?? null} />;
}

function KollegerAdminPanel({
  account,
  viewerCustomerId,
}: {
  account: B2bAuthMembership;
  viewerCustomerId: string | null;
}) {
  const [data, setData] = useState<B2bMembersResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Task #2725 — separat resend-busy så "Send på nytt"-knappen ikke
  // viser "Trekker tilbake…" når admin revokerer en annen rad samtidig.
  const [resendBusyId, setResendBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const reload = async () => {
    try {
      const r = await portalFetch<B2bMembersResponse>("/api/storefront/b2b/members");
      if (!r) {
        setErr("Sesjonen din er utløpt. Logg inn på nytt.");
        setData(null);
        return;
      }
      setData(r);
      setErr(null);
    } catch (e) {
      setErr(String((e as Error).message || e));
    } finally {
      setLoading(false);
    }
  };

  // Task #2728 — Aktivitets-historikk reloades sammen med medlemmer slik
  // at panelet er konsistent etter en handling.
  const [audit, setAudit] = useState<B2bAuditResponse | null>(null);
  const [auditErr, setAuditErr] = useState<string | null>(null);
  const reloadAudit = async () => {
    try {
      const r = await portalFetch<B2bAuditResponse>("/api/storefront/b2b/members/audit?limit=25");
      if (r) {
        setAudit(r);
        setAuditErr(null);
      }
    } catch (e) {
      setAuditErr(String((e as Error).message || e));
    }
  };
  const reloadAll = async () => { await reload(); await reloadAudit(); };
  useEffect(() => { void reloadAll(); }, []);

  async function deactivateMember(m: B2bMember) {
    if (!window.confirm(`Deaktivere ${memberDisplayName(m)}? Personen mister tilgang umiddelbart.`)) return;
    setBusyId(m.id);
    setActionError(null);
    try {
      const res = await portalFetchRaw(`/api/storefront/b2b/members/${encodeURIComponent(m.id)}/deactivate`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(body?.error || `Deaktivering feilet (HTTP ${res.status}).`);
        return;
      }
      await reloadAll();
    } catch (e) {
      setActionError(String((e as Error).message || e));
    } finally {
      setBusyId(null);
    }
  }

  async function resendInvitation(inv: B2bPendingInvitation) {
    setResendBusyId(inv.id);
    setActionError(null);
    try {
      const res = await portalFetchRaw(`/api/storefront/b2b/invitations/${encodeURIComponent(inv.id)}/resend`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(body?.error || `Kunne ikke sende invitasjon på nytt (HTTP ${res.status}).`);
        return;
      }
      await reload();
    } catch (e) {
      setActionError(String((e as Error).message || e));
    } finally {
      setResendBusyId(null);
    }
  }

  async function reactivateMember(m: B2bMember) {
    if (!window.confirm(`Reaktivere ${memberDisplayName(m)}? Personen får tilgang umiddelbart.`)) return;
    setBusyId(m.id);
    setActionError(null);
    try {
      const res = await portalFetchRaw(`/api/storefront/b2b/members/${encodeURIComponent(m.id)}/reactivate`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(body?.error || `Reaktivering feilet (HTTP ${res.status}).`);
        return;
      }
      await reload();
    } catch (e) {
      setActionError(String((e as Error).message || e));
    } finally {
      setBusyId(null);
    }
  }

  async function revokeInvitation(inv: B2bPendingInvitation) {
    if (!window.confirm(`Trekke tilbake invitasjonen til ${inv.email}?`)) return;
    setBusyId(inv.id);
    setActionError(null);
    try {
      const res = await portalFetchRaw(`/api/storefront/b2b/invitations/${encodeURIComponent(inv.id)}/revoke`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(body?.error || `Kunne ikke trekke tilbake invitasjon (HTTP ${res.status}).`);
        return;
      }
      await reloadAll();
    } catch (e) {
      setActionError(String((e as Error).message || e));
    } finally {
      setBusyId(null);
    }
  }

  const activeMembers = (data?.members ?? []).filter((m) => m.isActive);
  const inactiveMembers = (data?.members ?? []).filter((m) => !m.isActive);

  return (
    <div style={{ marginTop: 24 }} data-testid="section-kolleger">
      <h2>Kolleger</h2>
      <p className="rt-muted" style={{ marginTop: -4, marginBottom: 12 }}>
        Administrer brukere på bedriftskontoen <strong data-testid="text-kolleger-account-name">{account.name}</strong>
        {account.orgNumber ? <> (org.nr {account.orgNumber})</> : null}.
      </p>

      {err && <div className="rt-error" data-testid="text-kolleger-error">{err}</div>}
      {actionError && <div className="rt-error" style={{ marginBottom: 12 }} data-testid="text-kolleger-action-error">{actionError}</div>}

      {loading && !data && <div className="rt-card" data-testid="state-kolleger-loading">Laster medlemmer…</div>}

      {data && (
        <>
          <KollegerInviteForm
            onInvited={() => { void reloadAll(); }}
            onError={(msg) => setActionError(msg)}
          />

          <div className="rt-card" style={{ marginTop: 16 }} data-testid="card-kolleger-aktive">
            <h3 style={{ marginTop: 0 }}>Aktive medlemmer ({activeMembers.length})</h3>
            {activeMembers.length === 0 ? (
              <p className="rt-muted" data-testid="text-ingen-aktive-medlemmer">Ingen aktive medlemmer.</p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {activeMembers.map((m) => {
                  const isSelf = viewerCustomerId !== null && m.customerId === viewerCustomerId;
                  const isEditing = editingId === m.id;
                  return (
                    <li
                      key={m.id}
                      data-testid={`row-medlem-${m.id}`}
                      style={{ padding: "10px 0", borderBottom: "1px solid #eadfce", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 600 }} data-testid={`text-medlem-navn-${m.id}`}>
                          {memberDisplayName(m)}
                          {isSelf && <span className="rt-muted" style={{ fontWeight: 400, marginLeft: 6 }}>(deg)</span>}
                        </div>
                        <div className="rt-muted" style={{ fontSize: "0.85rem" }} data-testid={`text-medlem-epost-${m.id}`}>{m.email ?? "—"}</div>
                        {!isEditing && (
                          <div className="rt-muted" style={{ fontSize: "0.82rem" }}>
                            <span data-testid={`text-medlem-rolle-${m.id}`}>{B2B_ROLE_LABEL[m.role]}</span>
                            {" · "}
                            <span data-testid={`text-medlem-grense-${m.id}`}>{approvalLimitLabel(m.canApproveAboveOre)}</span>
                          </div>
                        )}
                        {isEditing && (
                          <KollegerEditForm
                            member={m}
                            busy={busyId === m.id}
                            onCancel={() => setEditingId(null)}
                            onSave={async (patch) => {
                              setBusyId(m.id);
                              setActionError(null);
                              try {
                                const res = await portalFetchRaw(`/api/storefront/b2b/members/${encodeURIComponent(m.id)}`, {
                                  method: "PATCH",
                                  body: JSON.stringify(patch),
                                });
                                const body = await res.json().catch(() => ({}));
                                if (!res.ok) {
                                  setActionError(body?.error || `Endring feilet (HTTP ${res.status}).`);
                                  return false;
                                }
                                setEditingId(null);
                                await reloadAll();
                                return true;
                              } catch (e) {
                                setActionError(String((e as Error).message || e));
                                return false;
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          />
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        {!isEditing && (
                          <button
                            type="button"
                            className="rt-button"
                            onClick={() => { setActionError(null); setEditingId(m.id); }}
                            disabled={busyId === m.id}
                            data-testid={`button-endre-medlem-${m.id}`}
                          >
                            Endre
                          </button>
                        )}
                        <button
                          type="button"
                          className="rt-button"
                          onClick={() => deactivateMember(m)}
                          disabled={isSelf || busyId === m.id || isEditing}
                          data-testid={`button-deaktiver-medlem-${m.id}`}
                          title={isSelf ? "Du kan ikke deaktivere deg selv" : ""}
                        >
                          {busyId === m.id && !isEditing ? "Deaktiverer…" : "Deaktiver"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rt-card" style={{ marginTop: 16 }} data-testid="card-kolleger-pending">
            <h3 style={{ marginTop: 0 }}>Pending invitasjoner ({data.pendingInvitations.length})</h3>
            {data.pendingInvitations.length === 0 ? (
              <p className="rt-muted" data-testid="text-ingen-pending-invitasjoner">Ingen utestående invitasjoner.</p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {data.pendingInvitations.map((inv) => {
                  const badge = invitationEmailStatusBadge(inv.lastEmailStatus);
                  const attempts = inv.emailAttempts ?? 0;
                  const tooltip = inv.lastEmailAttemptAt
                    ? `Sist forsøkt ${formatNoDateTime(inv.lastEmailAttemptAt)} · ${attempts} ${attempts === 1 ? "forsøk" : "forsøk"}`
                    : `Ingen leveringsforsøk registrert ennå`;
                  const canResend = inv.lastEmailStatus === "failed" || inv.lastEmailStatus === "blocked_dev";
                  return (
                    <li
                      key={inv.id}
                      data-testid={`row-invitasjon-${inv.id}`}
                      style={{ padding: "10px 0", borderBottom: "1px solid #eadfce", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}
                    >
                      <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                        <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span data-testid={`text-invitasjon-epost-${inv.id}`}>{inv.email}</span>
                          {badge && (
                            <span
                              title={tooltip}
                              data-testid={`badge-invitasjon-status-${inv.id}`}
                              style={{
                                display: "inline-block",
                                fontSize: "0.72rem",
                                fontWeight: 600,
                                padding: "2px 8px",
                                borderRadius: 999,
                                background: badge.bg,
                                color: badge.fg,
                              }}
                            >
                              {badge.label}
                            </span>
                          )}
                        </div>
                        <div className="rt-muted" style={{ fontSize: "0.82rem" }}>
                          <span data-testid={`text-invitasjon-rolle-${inv.id}`}>{B2B_ROLE_LABEL[inv.role]}</span>
                          {" · "}
                          <span data-testid={`text-invitasjon-grense-${inv.id}`}>{approvalLimitLabel(inv.canApproveAboveOre)}</span>
                          {" · "}
                          <span data-testid={`text-invitasjon-utlop-${inv.id}`}>Utløper {formatNoDate(inv.expiresAt)}</span>
                          {inv.lastResendAt && (
                            <>
                              {" · "}
                              <span data-testid={`text-invitasjon-sist-sendt-${inv.id}`}>
                                Sist sendt på nytt {formatNoDate(inv.lastResendAt)}
                                {inv.resendCount > 0 ? ` (${inv.resendCount})` : ""}
                              </span>
                            </>
                          )}
                        </div>
                        {inv.lastEmailAttemptAt && (
                          <div
                            className="rt-muted"
                            style={{ fontSize: "0.78rem", marginTop: 2 }}
                            data-testid={`text-invitasjon-leveringstidspunkt-${inv.id}`}
                            title={tooltip}
                          >
                            Sist forsøkt {formatNoDateTime(inv.lastEmailAttemptAt)} · {attempts} {attempts === 1 ? "forsøk" : "forsøk"}
                          </div>
                        )}
                        {inv.lastEmailStatus === "failed" && inv.lastEmailError && (
                          <div
                            style={{ fontSize: "0.78rem", marginTop: 4, color: "#9b1c1c" }}
                            data-testid={`text-invitasjon-feilmelding-${inv.id}`}
                          >
                            {inv.lastEmailError}
                          </div>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="rt-button"
                          onClick={() => resendInvitation(inv)}
                          disabled={resendBusyId === inv.id || busyId === inv.id}
                          data-testid={`button-resend-invitasjon-${inv.id}`}
                          title={canResend ? "Send invitasjonen på nytt" : "Send invitasjonen på nytt (forrige forsøk var vellykket)"}
                        >
                          {resendBusyId === inv.id ? "Sender…" : "Send på nytt"}
                        </button>
                        <button
                          type="button"
                          className="rt-button"
                          onClick={() => revokeInvitation(inv)}
                          disabled={busyId === inv.id || resendBusyId === inv.id}
                          data-testid={`button-revoker-invitasjon-${inv.id}`}
                        >
                          {busyId === inv.id ? "Trekker tilbake…" : "Trekk tilbake"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {inactiveMembers.length > 0 && (
            <details className="rt-card" style={{ marginTop: 16 }} data-testid="card-kolleger-deaktiverte">
              <summary>Deaktiverte medlemmer ({inactiveMembers.length})</summary>
              <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
                {inactiveMembers.map((m) => (
                  <li
                    key={m.id}
                    style={{ padding: "6px 0", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}
                    data-testid={`row-medlem-deaktivert-${m.id}`}
                  >
                    <div style={{ minWidth: 0 }}>
                      <span style={{ fontWeight: 600 }}>{memberDisplayName(m)}</span>
                      <span className="rt-muted" style={{ marginLeft: 8, fontSize: "0.85rem" }}>{m.email ?? "—"} · {B2B_ROLE_LABEL[m.role]}</span>
                    </div>
                    <button
                      type="button"
                      className="rt-button"
                      onClick={() => reactivateMember(m)}
                      disabled={busyId === m.id}
                      data-testid={`button-reaktiver-medlem-${m.id}`}
                    >
                      {busyId === m.id ? "Reaktiverer…" : "Reaktiver"}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className="rt-card" style={{ marginTop: 16 }} data-testid="card-kolleger-aktivitet">
            <h3 style={{ marginTop: 0 }}>Aktivitet</h3>
            <p className="rt-muted" style={{ marginTop: -4, marginBottom: 12, fontSize: "0.85rem" }}>
              Siste handlinger på kolleger og invitasjoner. Brukes for å se hvem som har endret rolle, godkjenningsgrense eller deaktivert noen.
            </p>
            {auditErr && <div className="rt-error" data-testid="text-kolleger-aktivitet-error">{auditErr}</div>}
            {!audit && !auditErr && <div className="rt-muted" data-testid="state-kolleger-aktivitet-loading">Laster aktivitet…</div>}
            {audit && audit.entries.length === 0 && (
              <p className="rt-muted" data-testid="text-kolleger-aktivitet-tom">Ingen registrert aktivitet enda.</p>
            )}
            {audit && audit.entries.length > 0 && (
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }} data-testid="list-kolleger-aktivitet">
                {audit.entries.map((entry) => (
                  <li
                    key={entry.id}
                    data-testid={`row-aktivitet-${entry.id}`}
                    style={{ padding: "8px 0", borderBottom: "1px solid #eadfce", fontSize: "0.88rem" }}
                  >
                    <div>
                      <strong data-testid={`text-aktivitet-handling-${entry.id}`}>{auditActionLabel(entry.action)}</strong>
                      {" — "}
                      <span data-testid={`text-aktivitet-mal-${entry.id}`}>{auditTargetLabel(entry)}</span>
                    </div>
                    <div className="rt-muted" style={{ fontSize: "0.82rem", marginTop: 2 }}>
                      <span data-testid={`text-aktivitet-aktor-${entry.id}`}>{auditActorLabel(entry)}</span>
                      {" · "}
                      <span data-testid={`text-aktivitet-tid-${entry.id}`}>{formatNoDateTime(entry.createdAt)}</span>
                    </div>
                    {auditChangeSummary(entry) && (
                      <div className="rt-muted" style={{ fontSize: "0.82rem", marginTop: 2 }} data-testid={`text-aktivitet-endring-${entry.id}`}>
                        {auditChangeSummary(entry)}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {audit && audit.total > audit.entries.length && (
              <p className="rt-muted" style={{ fontSize: "0.82rem", marginTop: 8 }} data-testid="text-aktivitet-mer">
                Viser {audit.entries.length} av {audit.total} hendelser.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const B2B_AUDIT_ACTION_LABEL: Record<string, string> = {
  invitation_sent: "Invitasjon sendt",
  invitation_resent: "Invitasjon re-sendt",
  invitation_revoked: "Invitasjon trukket tilbake",
  invitation_accepted: "Invitasjon akseptert",
  member_role_changed: "Rolle endret",
  member_limit_changed: "Godkjenningsgrense endret",
  member_deactivated: "Medlem deaktivert",
};

function auditActionLabel(action: string): string {
  return B2B_AUDIT_ACTION_LABEL[action] ?? action;
}

function auditActorLabel(entry: B2bAuditEntry): string {
  if (entry.actorName) return `Av ${entry.actorName}`;
  if (entry.actorEmail) return `Av ${entry.actorEmail}`;
  return "Av ukjent bruker";
}

function auditTargetLabel(entry: B2bAuditEntry): string {
  if (entry.targetName) return entry.targetName;
  if (entry.targetEmail) return entry.targetEmail;
  return "—";
}

function formatChangeValue(key: string, value: unknown): string {
  if (value == null) return "—";
  if (key === "canApproveAboveOre" && typeof value === "number") {
    return value > 0 ? oreToKr(value) : "ingen";
  }
  if (key === "role" && typeof value === "string") {
    return B2B_ROLE_LABEL[value as B2bRole] ?? value;
  }
  if (key === "isActive" && typeof value === "boolean") {
    return value ? "aktiv" : "deaktivert";
  }
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "ja" : "nei";
  try { return JSON.stringify(value); } catch { return String(value); }
}

const CHANGE_KEY_LABEL: Record<string, string> = {
  role: "Rolle",
  canApproveAboveOre: "Grense",
  isActive: "Status",
  status: "Status",
};

function auditChangeSummary(entry: B2bAuditEntry): string | null {
  const before = (entry.before ?? {}) as Record<string, unknown>;
  const after = (entry.after ?? {}) as Record<string, unknown>;
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));
  const parts: string[] = [];
  for (const k of keys) {
    if (!(k in CHANGE_KEY_LABEL)) continue;
    const b = before[k];
    const a = after[k];
    if (b === a) continue;
    if (b === undefined) {
      parts.push(`${CHANGE_KEY_LABEL[k]}: ${formatChangeValue(k, a)}`);
    } else if (a === undefined) {
      parts.push(`${CHANGE_KEY_LABEL[k]}: var ${formatChangeValue(k, b)}`);
    } else {
      parts.push(`${CHANGE_KEY_LABEL[k]}: ${formatChangeValue(k, b)} → ${formatChangeValue(k, a)}`);
    }
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function formatNoDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
}

function KollegerInviteForm({
  onInvited,
  onError,
}: {
  onInvited: () => void;
  onError: (msg: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<B2bRole>("purchaser");
  const [limitKr, setLimitKr] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setSuccess(null);
    onError("");
    try {
      const body: Record<string, unknown> = { email: email.trim(), role };
      if (phone.trim()) body.phone = phone.trim();
      const limitParsed = limitKr.trim() === "" ? 0 : Number(limitKr.replace(/\s+/g, "").replace(",", "."));
      if (!Number.isFinite(limitParsed) || limitParsed < 0) {
        onError("Godkjenningsgrense må være et positivt tall i kroner.");
        setBusy(false);
        return;
      }
      body.canApproveAboveOre = Math.round(limitParsed * 100);

      const res = await portalFetchRaw("/api/storefront/b2b/members/invite", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(json?.error || `Invitasjon feilet (HTTP ${res.status}).`);
        return;
      }
      setSuccess(`Invitasjon sendt til ${email.trim()}.`);
      setEmail("");
      setPhone("");
      setRole("purchaser");
      setLimitKr("");
      onInvited();
    } catch (e) {
      onError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rt-card" data-testid="form-inviter-kollega" style={{ marginTop: 16 }}>
      <h3 style={{ marginTop: 0 }}>Inviter ny kollega</h3>
      <div className="rt-form-row">
        <label htmlFor="kolleger-email">E-post</label>
        <input
          id="kolleger-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rt-input"
          data-testid="input-inviter-epost"
        />
      </div>
      <div className="rt-form-row">
        <label htmlFor="kolleger-phone">Telefon (valgfritt)</label>
        <input
          id="kolleger-phone"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="rt-input"
          data-testid="input-inviter-telefon"
        />
      </div>
      <div className="rt-form-row">
        <label htmlFor="kolleger-role">Rolle</label>
        <select
          id="kolleger-role"
          value={role}
          onChange={(e) => setRole(e.target.value as B2bRole)}
          className="rt-input"
          data-testid="select-inviter-rolle"
        >
          <option value="admin">Admin — kan invitere og fjerne kolleger</option>
          <option value="purchaser">Innkjøper — kan legge inn ordrer</option>
          <option value="viewer">Lesetilgang — kan kun se</option>
        </select>
      </div>
      <div className="rt-form-row">
        <label htmlFor="kolleger-limit">Godkjenningsgrense (kr, valgfritt)</label>
        <input
          id="kolleger-limit"
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          value={limitKr}
          onChange={(e) => setLimitKr(e.target.value)}
          className="rt-input"
          data-testid="input-inviter-grense"
          placeholder="0"
        />
      </div>
      <button
        type="submit"
        className="rt-button"
        disabled={busy || email.trim().length < 3}
        data-testid="button-send-invitasjon"
      >
        {busy ? "Sender invitasjon…" : "Send invitasjon"}
      </button>
      {success && <p className="rt-muted" style={{ marginTop: 12 }} data-testid="text-invitasjon-suksess">{success}</p>}
    </form>
  );
}

function KollegerEditForm({
  member,
  busy,
  onSave,
  onCancel,
}: {
  member: B2bMember;
  busy: boolean;
  onSave: (patch: { role?: B2bRole; canApproveAboveOre?: number | null }) => Promise<boolean>;
  onCancel: () => void;
}) {
  const initialLimitKr = member.canApproveAboveOre && member.canApproveAboveOre > 0
    ? String(Math.round(member.canApproveAboveOre / 100))
    : "";
  const [role, setRole] = useState<B2bRole>(member.role);
  const [limitKr, setLimitKr] = useState<string>(initialLimitKr);
  const [localError, setLocalError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setLocalError(null);
    const trimmed = limitKr.trim();
    let nextLimit: number | null;
    if (trimmed === "") {
      nextLimit = null;
    } else {
      const parsed = Number(trimmed.replace(/\s+/g, "").replace(",", "."));
      if (!Number.isFinite(parsed) || parsed < 0) {
        setLocalError("Godkjenningsgrense må være et positivt tall i kroner.");
        return;
      }
      nextLimit = Math.round(parsed * 100);
    }

    const patch: { role?: B2bRole; canApproveAboveOre?: number | null } = {};
    if (role !== member.role) patch.role = role;
    if (nextLimit !== (member.canApproveAboveOre ?? null)) patch.canApproveAboveOre = nextLimit;
    if (patch.role === undefined && patch.canApproveAboveOre === undefined) {
      onCancel();
      return;
    }
    await onSave(patch);
  }

  return (
    <form
      onSubmit={submit}
      data-testid={`form-endre-medlem-${member.id}`}
      style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8, padding: "8px 0" }}
    >
      <div className="rt-form-row">
        <label htmlFor={`endre-rolle-${member.id}`}>Rolle</label>
        <select
          id={`endre-rolle-${member.id}`}
          value={role}
          onChange={(e) => setRole(e.target.value as B2bRole)}
          className="rt-input"
          data-testid={`select-endre-rolle-${member.id}`}
          disabled={busy}
        >
          <option value="admin">Admin — kan invitere og fjerne kolleger</option>
          <option value="purchaser">Innkjøper — kan legge inn ordrer</option>
          <option value="viewer">Lesetilgang — kan kun se</option>
        </select>
      </div>
      <div className="rt-form-row">
        <label htmlFor={`endre-grense-${member.id}`}>Godkjenningsgrense (kr, tom = ingen)</label>
        <input
          id={`endre-grense-${member.id}`}
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          value={limitKr}
          onChange={(e) => setLimitKr(e.target.value)}
          className="rt-input"
          data-testid={`input-endre-grense-${member.id}`}
          placeholder="0"
          disabled={busy}
        />
      </div>
      {localError && (
        <div className="rt-error" data-testid={`text-endre-feil-${member.id}`}>{localError}</div>
      )}
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="submit"
          className="rt-button"
          disabled={busy}
          data-testid={`button-lagre-medlem-${member.id}`}
        >
          {busy ? "Lagrer…" : "Lagre"}
        </button>
        <button
          type="button"
          className="rt-button"
          onClick={onCancel}
          disabled={busy}
          data-testid={`button-avbryt-endre-medlem-${member.id}`}
        >
          Avbryt
        </button>
      </div>
    </form>
  );
}
