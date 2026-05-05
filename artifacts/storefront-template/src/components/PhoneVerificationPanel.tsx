// Frontend-panel for 2-stegs faktura-verifisering.
//
// Brukes i Checkout.tsx når front-feature `invoice_verification` er på OG
// kunden har valgt fakturakjøp. Stegene:
//
//   1. Kunden taster tlf og trykker "Fortsett"
//   2. Vi POST-er parallelt:
//        - /api/checkout/sms/request  → starter SMS-koden
//        - /api/checkout/phone-lookup → henter navn/adresse til auto-fill
//   3. Vi viser steg 2: pre-fylte felt + 6-sifret kode-input
//   4. Kunden taster koden → POST /api/checkout/sms/confirm → vi får token
//   5. Token sendes med på den endelige /api/checkout/submit-kallet
//
// Komponenten holder ingen ordre-state — kun verifiseringen. Forelderen
// (Checkout.tsx) lytter på `onVerified({ token, phone, prefill })` og
// fletter prefill inn i sitt eget skjema.

import { useState } from "react";

export interface VerifiedPrefill {
  fullName: string | null;
  firstName: string | null;
  lastName: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  source: string;
  riskHint: "spoofed" | "blocked" | null;
}

export interface VerifiedResult {
  token: string;
  phone: string;
  prefill: VerifiedPrefill;
}

interface Props {
  initialPhone?: string;
  onVerified: (result: VerifiedResult) => void;
  // Vises som tittel; hvis null skjules den (Checkout.tsx kontrollerer header).
  title?: string | null;
}

type Step = "phone" | "code";

export function PhoneVerificationPanel({ initialPhone = "", onVerified, title = "Verifiser tlf-nummer" }: Props) {
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState(initialPhone);
  const [code, setCode] = useState("");
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [phoneMasked, setPhoneMasked] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<VerifiedPrefill | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function startVerification() {
    if (!phone || phone.length < 8) {
      setError("Skriv inn et gyldig tlf-nummer.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);

    // /sms/request returnerer både verificationId OG et redacted lookup-
    // resultat (kun fornavn, ingen adresse). Adressen henter vi etter at
    // koden er bekreftet — se confirmCode().
    let smsRes: { ok: boolean; verificationId?: string; phoneMasked?: string; message?: string; lookup?: VerifiedPrefill | null };
    try {
      const r = await fetch("/api/checkout/sms/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      smsRes = await r.json();
    } catch {
      setBusy(false);
      setError("Nettverksfeil — prøv igjen.");
      return;
    }
    setBusy(false);

    if (!smsRes?.ok || !smsRes.verificationId) {
      setError(smsRes?.message ?? "Kunne ikke sende SMS-kode.");
      return;
    }

    setVerificationId(smsRes.verificationId);
    setPhoneMasked(smsRes.phoneMasked ?? null);

    if (smsRes.lookup) {
      setPrefill(smsRes.lookup);
      if (smsRes.lookup.riskHint === "spoofed") {
        setInfo("Dette nummeret ser ut som et VOIP-/anonymt nummer. Vi krever derfor SMS-bekreftelse før ordren slipper gjennom.");
      }
    }

    setStep("code");
  }

  async function confirmCode() {
    if (!verificationId) return;
    if (!/^\d{6}$/.test(code)) {
      setError("Koden er 6 siffer.");
      return;
    }
    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/checkout/sms/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verificationId, code }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const codeMap: Record<string, string> = {
          wrong_code: "Feil kode — prøv igjen.",
          expired: "Koden er utløpt. Be om en ny.",
          max_attempts: "For mange forsøk. Be om en ny kode.",
          not_found: "Verifiseringen ble ikke funnet. Start på nytt.",
        };
        setError(codeMap[data.code] ?? "Klarte ikke å bekrefte koden.");
        setBusy(false);
        return;
      }

      // Hent FULL prefill nå som vi har en bekreftet verifisering. Dette
      // er det eneste tidspunktet adressen returneres fra serveren.
      let fullPrefill: VerifiedPrefill | null = prefill;
      try {
        const lookupRes = await fetch(
          `/api/checkout/phone-lookup?phone=${encodeURIComponent(phone)}&verificationId=${encodeURIComponent(verificationId)}`,
        );
        const lookupData = await lookupRes.json();
        if (lookupRes.ok && lookupData.ok && lookupData.lookup) {
          fullPrefill = lookupData.lookup as VerifiedPrefill;
          setPrefill(fullPrefill);
        }
      } catch {
        // Lookup-feil skal ikke blokkere — kunden kan fortsatt fylle ut selv.
      }

      onVerified({
        token: data.token,
        phone: data.phone,
        prefill: fullPrefill ?? {
          fullName: null,
          firstName: null,
          lastName: null,
          address: null,
          postalCode: null,
          city: null,
          country: null,
          source: "stub",
          riskHint: null,
        },
      });
    } catch {
      setError("Nettverksfeil — prøv igjen.");
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border bg-white p-4" data-testid="panel-phone-verification">
      {title ? <h3 className="mb-3 text-base font-semibold">{title}</h3> : null}

      {step === "phone" ? (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            For å fullføre fakturakjøp sender vi en SMS-kode til mobilen din. Vi henter også navn og adresse fra
            offentlige kilder så du slipper å fylle ut alt selv.
          </p>
          <input
            type="tel"
            inputMode="tel"
            placeholder="+47 ..."
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded border px-3 py-2"
            data-testid="input-verification-phone"
          />
          {error ? <p className="text-sm text-red-600" data-testid="text-verification-error">{error}</p> : null}
          <button
            type="button"
            onClick={startVerification}
            disabled={busy}
            className="rounded bg-amber-700 px-4 py-2 text-white disabled:opacity-50"
            data-testid="button-verification-start"
          >
            {busy ? "Sender kode ..." : "Send SMS-kode"}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-gray-600" data-testid="text-verification-phone-masked">
            Vi har sendt en 6-sifret kode til <strong>{phoneMasked ?? phone}</strong>.
          </p>
          {prefill && prefill.fullName ? (
            <div className="rounded bg-amber-50 p-3 text-sm" data-testid="text-verification-prefill">
              <p className="font-medium">Forhåndsutfylt fra oppslag ({prefill.source}):</p>
              <p>{prefill.fullName}</p>
              {prefill.address ? <p>{prefill.address}</p> : null}
              {prefill.postalCode || prefill.city ? (
                <p>
                  {prefill.postalCode ?? ""} {prefill.city ?? ""}
                </p>
              ) : null}
            </div>
          ) : null}
          {info ? <p className="text-sm text-amber-700" data-testid="text-verification-info">{info}</p> : null}
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="w-full rounded border px-3 py-2 text-center text-lg tracking-widest"
            data-testid="input-verification-code"
          />
          {error ? <p className="text-sm text-red-600" data-testid="text-verification-error">{error}</p> : null}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={confirmCode}
              disabled={busy}
              className="flex-1 rounded bg-amber-700 px-4 py-2 text-white disabled:opacity-50"
              data-testid="button-verification-confirm"
            >
              {busy ? "Bekrefter ..." : "Bekreft kode"}
            </button>
            <button
              type="button"
              onClick={() => {
                setStep("phone");
                setCode("");
                setError(null);
                setInfo(null);
              }}
              className="rounded border px-4 py-2"
              data-testid="button-verification-back"
            >
              Endre nummer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
