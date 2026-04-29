// Task #225 — standalone customer-facing checkout facade.
//
// Rendres uavhengig av admin-shellet på `/c/:frontSlug/:orderDraftId`.
// Henter draft + policy fra serveren, rendrer riktig checkout-komponent
// (form_invoice / form_payment / cart), og snakker med
// /api/checkout/sms/* og /api/checkout/submit.
//
// Arkitektur-prinsipp: én side per fil, men de tre checkout-variantene
// er små nok til å bo sammen siden de deler 95 % UI.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRoute, useLocation } from "wouter";
import { fireOrPoll, type TrackingGateStatus } from "@/lib/trackingGuard";

type CheckoutType = "form_invoice" | "form_payment" | "cart";

interface ResolvedPolicy {
  checkoutType: CheckoutType;
  allowedPaymentMethods: string[];
  defaultPaymentMethod: string | null;
  currency: string;
  vatRate: number;
  invoiceDueDays: number;
  marketCode: string | null;
}

interface DraftItem {
  productId?: string | null;
  productName: string;
  productSlug?: string | null;
  sku?: string | null;
  quantity: number;
  unitPrice: number;
}

interface DraftDto {
  productId?: string | null;
  marketCode: string;
  frontId?: string | null;
  paymentMethod?: string;
  prefill?: Partial<{
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    address: string;
    zipCode: string;
    city: string;
  }>;
  items: DraftItem[];
  orderAmount: number;
}

interface FormState {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  zipCode: string;
  city: string;
  paymentMethod: string;
  acceptTerms: boolean;
  acceptMarketing: boolean;
  honeypot: string;
}

interface SubmitErrorPayload {
  ok: false;
  code?: string;
  message?: string;
  requirePsp?: boolean;
  providers?: string[];
}

const NOK = (cents: number): string => `${(cents / 100).toFixed(2).replace(".", ",")} kr`;

function maskPhoneDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `••• •• •${digits.slice(-3)}`;
}

// =====================================================================
// SMS-modal
// =====================================================================
function SmsVerifyModal(props: {
  phone: string;
  orderDraftId: string;
  onConfirmed: (token: string) => void;
  onCancel: () => void;
}) {
  const { phone, orderDraftId, onConfirmed, onCancel } = props;
  const [stage, setStage] = useState<"sending" | "entry" | "confirming">("sending");
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [phoneMasked, setPhoneMasked] = useState<string>(maskPhoneDisplay(phone));
  const [cooldownLeft, setCooldownLeft] = useState(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const r = await fetch("/api/checkout/sms/request", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, orderDraftId }),
        });
        const data = await r.json();
        if (!active) return;
        if (!r.ok || !data.ok) {
          setError(data.message ?? "Kunne ikke sende SMS-kode.");
          setStage("entry");
          return;
        }
        setVerificationId(data.verificationId);
        setPhoneMasked(data.phoneMasked || maskPhoneDisplay(phone));
        setStage("entry");
        setCooldownLeft(60);
      } catch {
        if (!active) return;
        setError("Nettverksfeil. Prøv igjen.");
        setStage("entry");
      }
    })();
    return () => {
      active = false;
    };
  }, [phone, orderDraftId]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = setTimeout(() => setCooldownLeft(cooldownLeft - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldownLeft]);

  async function submit() {
    if (!verificationId || code.length < 4) return;
    setStage("confirming");
    setError(null);
    try {
      const r = await fetch("/api/checkout/sms/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verificationId, code }),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) {
        setError("Feil eller utløpt kode. Prøv igjen.");
        setStage("entry");
        return;
      }
      onConfirmed(data.token);
    } catch {
      setError("Nettverksfeil. Prøv igjen.");
      setStage("entry");
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" data-testid="modal-sms-verify">
      <div className="bg-white rounded-lg shadow-xl max-w-sm w-full p-6 mx-4">
        <h2 className="text-lg font-semibold mb-2">Bekreft mobilnummer</h2>
        <p className="text-sm text-slate-600 mb-4">
          Vi har sendt en kode til <strong data-testid="text-phone-masked">{phoneMasked}</strong>. Skriv den inn for å fullføre bestillingen.
        </p>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          className="w-full text-center text-2xl tracking-[0.5em] font-mono border-2 border-slate-300 rounded px-3 py-2 mb-3"
          placeholder="••••••"
          data-testid="input-sms-code"
          disabled={stage !== "entry"}
        />
        {error && <div className="text-rose-700 text-sm mb-3" data-testid="text-sms-error">{error}</div>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 px-4 py-2 border border-slate-300 rounded text-sm"
            data-testid="button-sms-cancel"
          >
            Avbryt
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={code.length < 4 || stage !== "entry"}
            className="flex-1 px-4 py-2 bg-emerald-600 text-white rounded text-sm disabled:bg-slate-300"
            data-testid="button-sms-confirm"
          >
            {stage === "confirming" ? "Sjekker…" : "Bekreft"}
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setStage("sending");
            setError(null);
          }}
          disabled={cooldownLeft > 0 || stage === "confirming"}
          className="w-full mt-3 text-xs text-slate-500 hover:text-slate-800 disabled:text-slate-300"
          data-testid="button-sms-resend"
        >
          {cooldownLeft > 0 ? `Send ny kode om ${cooldownLeft}s` : "Send ny kode"}
        </button>
      </div>
    </div>
  );
}

// =====================================================================
// Felles checkout-form (alle tre varianter er småvarianter av denne)
// =====================================================================
function SharedCheckoutForm(props: {
  draft: DraftDto;
  policy: ResolvedPolicy;
  variant: CheckoutType;
}) {
  const { draft, policy, variant } = props;
  const [, setLocation] = useLocation();
  const startedAtRef = useRef<number>(Date.now());

  const [form, setForm] = useState<FormState>(() => ({
    firstName: draft.prefill?.firstName ?? "",
    lastName: draft.prefill?.lastName ?? "",
    email: draft.prefill?.email ?? "",
    phone: draft.prefill?.phone ?? "",
    address: draft.prefill?.address ?? "",
    zipCode: draft.prefill?.zipCode ?? "",
    city: draft.prefill?.city ?? "",
    paymentMethod: draft.paymentMethod ?? policy.defaultPaymentMethod ?? "invoice",
    acceptTerms: false,
    acceptMarketing: false,
    honeypot: "",
  }));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<SubmitErrorPayload | null>(null);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [showSms, setShowSms] = useState(false);

  function setField<K extends keyof FormState>(k: K, v: FormState[K]): void {
    setForm((prev) => ({ ...prev, [k]: v }));
  }

  async function doSubmit(tokenOverride?: string | null): Promise<void> {
    setSubmitting(true);
    setError(null);
    try {
      const submitTimeMs = Date.now() - startedAtRef.current;
      const fingerprint = {
        screenWidth: typeof window !== "undefined" ? window.screen.width : null,
        screenHeight: typeof window !== "undefined" ? window.screen.height : null,
        pixelRatio: typeof window !== "undefined" ? Math.round(window.devicePixelRatio || 1) : null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
        language: typeof navigator !== "undefined" ? navigator.language : null,
        doNotTrack: typeof navigator !== "undefined" && navigator.doNotTrack === "1",
      };
      const r = await fetch("/api/checkout/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          productId: draft.productId ?? null,
          marketCode: draft.marketCode,
          frontId: draft.frontId ?? null,
          orderAmount: draft.orderAmount,
          currency: policy.currency,
          items: draft.items,
          submitTimeMs,
          fingerprint,
          verificationToken: tokenOverride ?? verificationToken,
        }),
      });
      const data = await r.json();
      if (r.ok && data.ok) {
        // Tracking-guard: fyrer kun hvis approved
        await fireOrPoll(data.orderId as string, data.trackingGateStatus as TrackingGateStatus, () => {
          if (typeof window !== "undefined" && (window as unknown as { fbq?: (...args: unknown[]) => void }).fbq) {
            (window as unknown as { fbq: (...args: unknown[]) => void }).fbq(
              "track",
              "Purchase",
              { value: draft.orderAmount / 100, currency: policy.currency },
            );
          }
        });
        setLocation(`/c/takk/${data.orderId}`);
        return;
      }
      // Feil
      if (data.code === "verification_required") {
        setShowSms(true);
        return;
      }
      setError(data as SubmitErrorPayload);
    } catch {
      setError({ ok: false, message: "Nettverksfeil. Prøv igjen." });
    } finally {
      setSubmitting(false);
    }
  }

  const heading = useMemo(() => {
    if (variant === "form_invoice") return "Bestill med faktura";
    if (variant === "form_payment") return "Bestill og betal";
    return "Fullfør kjøpet";
  }, [variant]);

  return (
    <div className="max-w-2xl mx-auto px-4 py-8" data-testid={`checkout-${variant}`}>
      <h1 className="text-2xl font-bold mb-1">{heading}</h1>
      <p className="text-sm text-slate-600 mb-6">
        Beløp: <strong data-testid="text-order-total">{NOK(draft.orderAmount)}</strong>
        {policy.marketCode && <span className="text-slate-400"> ({policy.marketCode})</span>}
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void doSubmit();
        }}
        className="space-y-4"
      >
        {/* Honeypot */}
        <input
          type="text"
          name="company"
          tabIndex={-1}
          autoComplete="off"
          value={form.honeypot}
          onChange={(e) => setField("honeypot", e.target.value)}
          className="hidden"
          data-testid="input-honeypot"
        />

        <div className="grid grid-cols-2 gap-3">
          <Field label="Fornavn" testId="input-firstName" value={form.firstName} onChange={(v) => setField("firstName", v)} required />
          <Field label="Etternavn" testId="input-lastName" value={form.lastName} onChange={(v) => setField("lastName", v)} required />
        </div>
        <Field label="E-post" type="email" testId="input-email" value={form.email} onChange={(v) => setField("email", v)} required />
        <Field label="Mobilnummer" type="tel" testId="input-phone" value={form.phone} onChange={(v) => setField("phone", v)} required />
        <Field label="Adresse" testId="input-address" value={form.address} onChange={(v) => setField("address", v)} required />
        <div className="grid grid-cols-3 gap-3">
          <Field label="Postnr" testId="input-zipCode" value={form.zipCode} onChange={(v) => setField("zipCode", v)} required />
          <div className="col-span-2">
            <Field label="By" testId="input-city" value={form.city} onChange={(v) => setField("city", v)} required />
          </div>
        </div>

        {variant !== "form_invoice" && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Betalingsmetode</label>
            <select
              value={form.paymentMethod}
              onChange={(e) => setField("paymentMethod", e.target.value)}
              className="w-full border border-slate-300 rounded px-3 py-2"
              data-testid="select-payment-method"
            >
              {policy.allowedPaymentMethods.map((m) => (
                <option key={m} value={m}>{m === "invoice" ? "Faktura" : m === "vipps" ? "Vipps" : m === "card" ? "Kort" : m === "klarna" ? "Klarna" : m}</option>
              ))}
            </select>
          </div>
        )}

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={form.acceptTerms} onChange={(e) => setField("acceptTerms", e.target.checked)} required data-testid="checkbox-accept-terms" />
          <span>Jeg har lest og godtar vilkårene og personvernerklæringen.</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={form.acceptMarketing} onChange={(e) => setField("acceptMarketing", e.target.checked)} data-testid="checkbox-accept-marketing" />
          <span>Jeg vil motta e-post om tilbud og nyheter.</span>
        </label>

        {error && (
          <div className="border border-rose-300 bg-rose-50 text-rose-800 rounded p-3 text-sm" data-testid="text-error">
            {error.message ?? "En feil oppstod."}
            {error.requirePsp && error.providers && (
              <div className="mt-1">Velg: {error.providers.join(" / ")}</div>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !form.acceptTerms}
          className="w-full bg-emerald-600 text-white font-semibold py-3 rounded disabled:bg-slate-300"
          data-testid="button-submit"
        >
          {submitting ? "Sender…" : variant === "form_invoice" ? "Bestill — betal etterpå" : "Bestill og betal"}
        </button>
      </form>

      {showSms && (
        <SmsVerifyModal
          phone={form.phone}
          orderDraftId={draft.frontId ?? "anon"}
          onConfirmed={(token) => {
            setVerificationToken(token);
            setShowSms(false);
            void doSubmit(token);
          }}
          onCancel={() => setShowSms(false)}
        />
      )}
    </div>
  );
}

function Field(props: { label: string; testId: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean }) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-700 mb-1">{props.label}</label>
      <input
        type={props.type ?? "text"}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        required={props.required}
        className="w-full border border-slate-300 rounded px-3 py-2"
        data-testid={props.testId}
      />
    </div>
  );
}

// =====================================================================
// Page wrapper — laster draft + policy fra serveren
// =====================================================================
export default function CheckoutFacadePage() {
  const [match, params] = useRoute<{ frontSlug: string; orderDraftId: string }>("/c/:frontSlug/:orderDraftId");
  const [draft, setDraft] = useState<DraftDto | null>(null);
  const [policy, setPolicy] = useState<ResolvedPolicy | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!match || !params) return;
    let active = true;
    void (async () => {
      try {
        const r = await fetch(`/api/checkout/draft/${encodeURIComponent(params.orderDraftId)}`, {
          credentials: "include",
        });
        const data = await r.json();
        if (!active) return;
        if (!r.ok || !data.ok) {
          setLoadError(data.message ?? "Fant ikke bestillingen.");
          return;
        }
        setDraft(data.draft as DraftDto);
        setPolicy(data.policy as ResolvedPolicy);
      } catch {
        if (active) setLoadError("Kunne ikke laste bestillingen. Prøv igjen.");
      }
    })();
    return () => {
      active = false;
    };
  }, [match, params?.orderDraftId]);

  if (!match) return <div className="p-8" data-testid="text-no-match">Ugyldig lenke.</div>;
  if (loadError) return <div className="p-8 text-rose-700" data-testid="text-load-error">{loadError}</div>;
  if (!draft || !policy) return <div className="p-8 text-slate-500" data-testid="text-loading">Laster bestillingen…</div>;

  return <SharedCheckoutForm draft={draft} policy={policy} variant={policy.checkoutType} />;
}
