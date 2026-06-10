// Task #1939 — Public side for kunde-tilgjengelige tilbud (/tilbud/:token).
// Henter via /api/sales/offers/by-token/:token, viser kunde-info, linjer,
// totalbeløp, evt. utløpsdato og betalingslenke. "Aksepter"-knappen kaller
// POST /api/sales/offers/by-token/:token/accept og viser kvittering.
// Håndterer 404 (ikke funnet), 410 (utløpt) og accepted-tilstand.

import { useEffect, useState } from "react";
import { useRoute } from "wouter";

interface OfferLine {
  sku?: string | null;
  productName: string;
  qty: number;
  unitPriceExVat: number;
  vatRate?: number;
}

interface PublicOffer {
  token: string;
  kind: string;
  status: "draft" | "sent" | "viewed" | "accepted" | "declined" | "expired" | "cancelled";
  customerName: string;
  customerCompanyName?: string | null;
  customerOrgNumber?: string | null;
  customerCountryCode: string;
  currency: string;
  lines: OfferLine[];
  subtotalExVat: number;
  vatTotal: number;
  totalIncVat: number;
  vatTreatment: string;
  ossScheme?: string | null;
  paymentMethod?: string | null;
  paymentTerms?: string | null;
  paymentLinkUrl?: string | null;
  expiresAt?: string | null;
  notes?: string | null;
}

type LoadState =
  | { kind: "loading" }
  | { kind: "ok"; offer: PublicOffer }
  | { kind: "expired" }
  | { kind: "not_found" }
  | { kind: "error"; msg: string };

function formatMoney(amountOre: number, currency: string): string {
  const major = amountOre / 100;
  const formatted = new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);
  return `${currency.toUpperCase()} ${formatted}`;
}

function formatDate(value?: string | null): string {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat("nb-NO", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export default function PublicOffer() {
  const [, params] = useRoute<{ token: string }>("/tilbud/:token");
  const token = params?.token ?? "";

  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [accepting, setAccepting] = useState(false);
  const [acceptResult, setAcceptResult] = useState<
    | null
    | { kind: "ok"; orderId: string; invoiceId: string | null; alreadyAccepted?: boolean }
    | { kind: "err"; msg: string }
  >(null);

  useEffect(() => {
    if (!token) {
      setState({ kind: "error", msg: "Manglende token" });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(`/api/sales/offers/by-token/${encodeURIComponent(token)}`);
        if (cancelled) return;
        if (resp.status === 404) {
          setState({ kind: "not_found" });
          return;
        }
        if (resp.status === 410) {
          setState({ kind: "expired" });
          return;
        }
        if (!resp.ok) {
          setState({ kind: "error", msg: `Feil (${resp.status})` });
          return;
        }
        const data = await resp.json();
        setState({ kind: "ok", offer: data.offer });
      } catch (err) {
        if (!cancelled) setState({ kind: "error", msg: (err as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function accept() {
    setAccepting(true);
    setAcceptResult(null);
    try {
      const resp = await fetch(`/api/sales/offers/by-token/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAcceptResult({ kind: "err", msg: data.error || `Feil (${resp.status})` });
      } else if (data.alreadyAccepted) {
        setAcceptResult({ kind: "ok", orderId: "", invoiceId: null, alreadyAccepted: true });
      } else {
        setAcceptResult({ kind: "ok", orderId: data.orderId, invoiceId: data.invoiceId });
      }
    } catch (err) {
      setAcceptResult({ kind: "err", msg: (err as Error).message });
    } finally {
      setAccepting(false);
    }
  }

  if (state.kind === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-100" data-testid="page-public-offer-loading">
        <p className="text-stone-500">Laster tilbud …</p>
      </div>
    );
  }

  if (state.kind === "not_found") {
    return (
      <Centered testId="page-public-offer-notfound" title="Tilbudet finnes ikke">
        <p className="text-stone-600">
          Vi finner ikke et tilbud som matcher lenken. Sjekk at lenken er kopiert korrekt, eller kontakt oss på{" "}
          <a className="text-amber-700 underline" href="mailto:support@vitapura.com">support@vitapura.com</a>.
        </p>
      </Centered>
    );
  }

  if (state.kind === "expired") {
    return (
      <Centered testId="page-public-offer-expired" title="Tilbudet er utløpt">
        <p className="text-stone-600">
          Dette tilbudet er ikke lenger gyldig. Ta gjerne kontakt med oss på{" "}
          <a className="text-amber-700 underline" href="mailto:support@vitapura.com">support@vitapura.com</a> for et nytt tilbud.
        </p>
      </Centered>
    );
  }

  if (state.kind === "error") {
    return (
      <Centered testId="page-public-offer-error" title="Noe gikk galt">
        <p className="text-stone-600">{state.msg}</p>
      </Centered>
    );
  }

  const offer = state.offer;
  const isLocked =
    offer.status === "accepted" || offer.status === "cancelled" || offer.status === "declined" || offer.status === "expired";

  return (
    <div className="min-h-screen bg-stone-100 py-12 px-4" data-testid="page-public-offer">
      <div className="max-w-2xl mx-auto bg-white rounded-xl shadow-sm overflow-hidden border border-stone-200">
        <div className="bg-[#1C1C1C] px-8 py-6 text-center">
          <p className="text-xs uppercase tracking-[0.3em] text-stone-400 mb-1">by Ditt Selskap</p>
          <h1 className="text-2xl font-serif tracking-widest">
            <span className="text-[#D4AF37]">ROYAL</span>{" "}
            <span className="text-white">TAN</span>
          </h1>
        </div>

        <div className="px-8 py-6 border-b border-stone-200">
          <p className="text-xs uppercase tracking-widest text-amber-700 mb-1">Tilbud</p>
          <h2 className="text-xl font-serif text-stone-900" data-testid="text-customer-name">
            Til {offer.customerName}
          </h2>
          {offer.customerCompanyName ? (
            <p className="text-sm text-stone-600 mt-1" data-testid="text-customer-company">
              {offer.customerCompanyName}
              {offer.customerOrgNumber ? ` · org.nr ${offer.customerOrgNumber}` : ""}
            </p>
          ) : null}
        </div>

        {offer.status === "accepted" || acceptResult?.kind === "ok" ? (
          <div className="px-8 py-6 bg-emerald-50 border-b border-emerald-200" data-testid="status-accepted">
            <p className="text-sm font-medium text-emerald-900 mb-1">Tilbudet er akseptert</p>
            <p className="text-xs text-emerald-800">
              Takk! Vi har registrert din aksept og kontakter deg snart med neste steg.
              {acceptResult?.kind === "ok" && acceptResult.orderId
                ? ` Ordre-referanse: ${acceptResult.orderId.slice(0, 8)}.`
                : ""}
            </p>
          </div>
        ) : null}

        <div className="px-8 py-6">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-stone-500 text-xs uppercase tracking-wider border-b border-stone-200">
                <th className="text-left py-2">Beskrivelse</th>
                <th className="text-right py-2">Antall</th>
                <th className="text-right py-2">Pris eks. mva</th>
                <th className="text-right py-2">Mva</th>
              </tr>
            </thead>
            <tbody>
              {offer.lines.map((l, i) => (
                <tr key={i} className="border-b border-stone-100" data-testid={`row-offer-line-${i}`}>
                  <td className="py-3 text-stone-800">
                    {l.productName}
                    {l.sku ? <span className="block text-xs text-stone-400">SKU {l.sku}</span> : null}
                  </td>
                  <td className="py-3 text-right text-stone-700">{l.qty}</td>
                  <td className="py-3 text-right text-stone-700">{formatMoney(l.unitPriceExVat, offer.currency)}</td>
                  <td className="py-3 text-right text-stone-500">{l.vatRate ?? 25}%</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-5 space-y-1 text-sm">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal eks. mva</span>
              <span data-testid="text-subtotal">{formatMoney(offer.subtotalExVat, offer.currency)}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>MVA</span>
              <span data-testid="text-vat">{formatMoney(offer.vatTotal, offer.currency)}</span>
            </div>
            <div className="flex justify-between text-base font-semibold text-stone-900 pt-2 border-t border-stone-200">
              <span>Total inkl. mva</span>
              <span data-testid="text-total">{formatMoney(offer.totalIncVat, offer.currency)}</span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 text-xs text-stone-600">
            <div>
              <p className="uppercase tracking-wider text-stone-400 mb-1">Gyldig til</p>
              <p className="text-stone-800" data-testid="text-expires-at">{formatDate(offer.expiresAt)}</p>
            </div>
            <div>
              <p className="uppercase tracking-wider text-stone-400 mb-1">Betaling</p>
              <p className="text-stone-800" data-testid="text-payment-method">
                {offer.paymentMethod ?? "Faktura"}
                {offer.paymentTerms ? ` · ${offer.paymentTerms}` : ""}
              </p>
            </div>
          </div>

          {offer.notes ? (
            <div className="mt-6 p-4 bg-stone-50 border border-stone-200 rounded-lg">
              <p className="text-xs uppercase tracking-wider text-stone-400 mb-1">Notat</p>
              <p className="text-sm text-stone-700 whitespace-pre-wrap" data-testid="text-notes">{offer.notes}</p>
            </div>
          ) : null}
        </div>

        {!isLocked && acceptResult?.kind !== "ok" ? (
          <div className="px-8 pb-8">
            <div className="flex flex-col gap-3">
              {offer.paymentLinkUrl ? (
                <a
                  href={offer.paymentLinkUrl}
                  className="block text-center bg-amber-500 hover:bg-amber-600 text-white font-medium py-3 px-6 rounded-lg transition"
                  data-testid="link-pay"
                >
                  Betal nå
                </a>
              ) : null}
              <button
                onClick={accept}
                disabled={accepting}
                className="bg-[#1C1C1C] hover:bg-stone-800 text-[#D4AF37] font-medium py-3 px-6 rounded-lg transition disabled:opacity-50"
                data-testid="button-accept-offer"
              >
                {accepting ? "Aksepterer …" : "Aksepter tilbudet"}
              </button>
              {acceptResult?.kind === "err" ? (
                <p className="text-sm text-red-600" data-testid="text-accept-error">{acceptResult.msg}</p>
              ) : null}
            </div>
            <p className="text-xs text-stone-500 mt-4 text-center">
              Ved å trykke "Aksepter tilbudet" bekrefter du at du godtar betingelsene over.
            </p>
          </div>
        ) : null}

        {(offer.status === "cancelled" || offer.status === "declined") && acceptResult?.kind !== "ok" ? (
          <div className="px-8 pb-8" data-testid="status-locked">
            <p className="text-sm text-stone-600 bg-stone-50 border border-stone-200 rounded p-4">
              Dette tilbudet er ikke lenger aktivt.
            </p>
          </div>
        ) : null}
      </div>
      <p className="text-center text-xs text-stone-400 mt-6">© 2026 Ditt Produkt — Ditt Selskap AS</p>
    </div>
  );
}

function Centered({ testId, title, children }: { testId: string; title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-100 p-6" data-testid={testId}>
      <div className="max-w-md text-center bg-white p-8 rounded-xl border border-stone-200 shadow-sm">
        <h1 className="text-xl font-serif text-stone-900 mb-3">{title}</h1>
        {children}
      </div>
    </div>
  );
}
