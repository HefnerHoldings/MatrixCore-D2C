// Frontend-panel for 2-stegs faktura-verifisering.
//
// Brukes i Checkout.tsx når front-feature `invoice_verification` er på OG
// kunden har valgt fakturakjøp. Stegene:
//
//   1. Kunden taster tlf og trykker "Send SMS-kode"
//   2. Vi POST-er parallelt:
//        - /api/checkout/sms/request          → starter SMS-koden
//        - /api/order/lookup-token + /lookup  → henter navn/adresse
//          (samme system som det eksisterende Ditt Produkt bestillingsskjema
//          bruker — signert engangs-token, 5 min TTL, rate-limit)
//   3. Vi viser steg 2: pre-fylte felt + 6-sifret kode-input
//   4. Kunden taster koden → POST /api/checkout/sms/confirm → vi får token
//   5. Token sendes med på den endelige /api/checkout/submit-kallet
//
// Komponenten holder ingen ordre-state — kun verifiseringen. Forelderen
// (Checkout.tsx) lytter på `onVerified({ token, phone, prefill })` og
// fletter prefill inn i sitt eget skjema.

import { useState } from "react";

export interface VerifiedPrefill {
  firstName: string | null;
  lastName: string | null;
  address: string | null;
  zipCode: string | null;
  city: string | null;
  email: string | null;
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

const EMPTY_PREFILL: VerifiedPrefill = {
  firstName: null,
  lastName: null,
  address: null,
  zipCode: null,
  city: null,
  email: null,
};

// Henter signert engangs-token fra eksisterende /api/order/lookup-token.
async function fetchLookupToken(): Promise<string | null> {
  try {
    const r = await fetch("/api/order/lookup-token", {
      method: "POST",
      credentials: "include",
    });
    if (!r.ok) return null;
    const data = (await r.json()) as { token?: string };
    return data?.token ?? null;
  } catch {
    return null;
  }
}

async function lookupPhoneViaOrderApi(phone: string): Promise<VerifiedPrefill | null> {
  const token = await fetchLookupToken();
  if (!token) return null;
  try {
    const r = await fetch("/api/order/lookup", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Lookup-Token": token,
      },
      body: JSON.stringify({ phone }),
    });
    const data = await r.json();
    if (!r.ok || !data?.found || !data?.customer) return null;
    const c = data.customer ?? {};
    return {
      firstName: c.firstName ?? null,
      lastName: c.lastName ?? null,
      address: c.address ?? null,
      zipCode: c.zipCode ?? null,
      city: c.city ?? null,
      email: c.email ?? null,
    };
  } catch {
    return null;
  }
}

export function PhoneVerificationPanel({ initialPhone = "", onVerified, title = "Verifiser tlf-nummer" }: Props) {
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState(initialPhone);
  const [code, setCode] = useState("");
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [phoneMasked, setPhoneMasked] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<VerifiedPrefill | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startVerification() {
    if (!phone || phone.length < 8) {
      setError("Skriv inn et gyldig tlf-nummer.");
      return;
    }
    setBusy(true);
    setError(null);

    // Parallell: SMS-koden og oppslaget skjer samtidig så brukeren får rask
    // feedback. Oppslaget bruker det eksisterende /api/order/lookup-systemet
    // (signert engangs-token + rate-limit) — vi dupliserer ikke den flyten.
    const [smsResSettled, lookupResult] = await Promise.allSettled([
      fetch("/api/checkout/sms/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      }).then((r) => r.json()),
      lookupPhoneViaOrderApi(phone),
    ]);

    setBusy(false);

    if (smsResSettled.status === "rejected" || !smsResSettled.value?.ok) {
      const msg =
        smsResSettled.status === "fulfilled"
          ? smsResSettled.value?.message ?? "Kunne ikke sende SMS-kode."
          : "Nettverksfeil — prøv igjen.";
      setError(msg);
      return;
    }

    setVerificationId(smsResSettled.value.verificationId);
    setPhoneMasked(smsResSettled.value.phoneMasked ?? null);

    if (lookupResult.status === "fulfilled" && lookupResult.value) {
      setPrefill(lookupResult.value);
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

      onVerified({
        token: data.token,
        phone: data.phone,
        prefill: prefill ?? EMPTY_PREFILL,
      });
    } catch {
      setError("Nettverksfeil — prøv igjen.");
      setBusy(false);
    }
  }

  const fullName = prefill
    ? [prefill.firstName, prefill.lastName].filter(Boolean).join(" ").trim()
    : "";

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
          {prefill && fullName ? (
            <div className="rounded bg-amber-50 p-3 text-sm" data-testid="text-verification-prefill">
              <p className="font-medium">Forhåndsutfylt fra oppslag:</p>
              <p>{fullName}</p>
              {prefill.address ? <p>{prefill.address}</p> : null}
              {prefill.zipCode || prefill.city ? (
                <p>
                  {prefill.zipCode ?? ""} {prefill.city ?? ""}
                </p>
              ) : null}
            </div>
          ) : null}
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
