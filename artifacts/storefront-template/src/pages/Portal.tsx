import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import {
  isFeatureDisabled,
  type FrontCapabilities,
} from "@matrixcore/storefront-sdk";

export default function Portal() {
  const [caps, setCaps] = useState<FrontCapabilities | null>(null);
  const [capsError, setCapsError] = useState<string | null>(null);
  const [forcedDisabled, setForcedDisabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    sdk.getCapabilities()
      .then((c) => { if (!cancelled) setCaps(c); })
      .catch((e) => {
        if (cancelled) return;
        if (isFeatureDisabled(e, "customer_portal")) setForcedDisabled(true);
        else setCapsError(String(e));
      });
    return () => { cancelled = true; };
  }, []);

  if (forcedDisabled) {
    return (
      <section>
        <h1>Min side</h1>
        <FeatureOffBanner feature="customer_portal" />
      </section>
    );
  }
  if (capsError) return <section><h1>Min side</h1><p data-testid="text-portal-error">Klarte ikke å laste fronten ({capsError}).</p></section>;
  if (!caps) return <div data-testid="text-portal-loading">Laster …</div>;

  const portalEnabled = caps.features.customer_portal !== false;
  const loyaltyEnabled = caps.features.loyalty !== false;

  // Task #551 — bruk butikkens egen disabled-melding hvis admin har satt en,
  // ellers default-banner. Trim for å beskytte mot tomme-streng-overrides.
  const portalCustomMessage = caps.disabledMessages?.customer_portal?.trim() || undefined;
  const loyaltyCustomMessage = caps.disabledMessages?.loyalty?.trim() || undefined;

  return (
    <section>
      <h1>Min side</h1>
      {!portalEnabled && (
        <FeatureOffBanner feature="customer_portal" title={portalCustomMessage} />
      )}
      {portalEnabled && (
        <>
          <p>Logg inn med mobilnummer eller e-post:</p>
          <PortalAuthForm portalCustomMessage={portalCustomMessage} />
        </>
      )}

      <h2>Mine poeng</h2>
      {loyaltyEnabled
        ? <p data-testid="text-loyalty-placeholder"><em>Lojalitets-saldo og ranger vises her når du er innlogget.</em></p>
        : <FeatureOffBanner feature="loyalty" title={loyaltyCustomMessage} />}
    </section>
  );
}

function PortalAuthForm({ portalCustomMessage }: { portalCustomMessage?: string }) {
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);
  async function send() {
    setBusy(true);
    setMsg(null);
    try {
      // SDK-en har ikke portal-metoder fordi /portal/* er 501 i v1 ennå.
      // Bruker fetch direkte mot legacy som fallback i template:
      const res = await fetch("/api/customer-portal/auth-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier }),
      });
      if (res.status === 404) {
        // Legacy svarer også med {error:"feature_disabled"} for konsistens.
        try {
          const body = await res.json();
          if (body?.error === "feature_disabled") {
            setDisabled(true);
            return;
          }
        } catch { /* fall through */ }
      }
      setMsg(res.ok ? "Sjekk innboksen din." : "Kunne ikke sende kode.");
    } catch (e) {
      if (isFeatureDisabled(e, "customer_portal")) {
        setDisabled(true);
      } else {
        setMsg(String(e));
      }
    } finally {
      setBusy(false);
    }
  }
  if (disabled) return <FeatureOffBanner feature="customer_portal" title={portalCustomMessage} />;
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(); }}>
      <input
        type="text"
        data-testid="input-portal-identifier"
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
        placeholder="Mobilnummer eller e-post"
      />
      <button type="submit" data-testid="button-portal-send-code" disabled={busy || identifier.length < 3}>Send kode</button>
      {msg && <p data-testid="text-portal-msg">{msg}</p>}
    </form>
  );
}
