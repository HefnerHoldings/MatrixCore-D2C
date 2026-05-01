import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { FeatureDisabledError, type FrontCapabilities } from "@matrixcore/storefront-sdk";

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
      <p>Logg inn med mobilnummer eller e-post.</p>
      <PortalAuthForm />
      <p className="rt-muted" style={{ marginTop: 24 }}>
        Aktive funksjoner: {Object.entries(caps?.features ?? {}).filter(([, v]) => v).map(([k]) => k).join(", ") || "ingen"}
      </p>
    </section>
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
