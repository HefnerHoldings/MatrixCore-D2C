import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { FeatureDisabledError, type FrontCapabilities } from "@matrixcore/storefront-sdk";

export default function Portal() {
  const [caps, setCaps] = useState<FrontCapabilities | null>(null);
  const [disabled, setDisabled] = useState(false);
  useEffect(() => {
    sdk.getCapabilities()
      .then((c) => {
        setCaps(c);
        if (!c.features.customer_portal) setDisabled(true);
      })
      .catch(() => setDisabled(true));
  }, []);
  if (disabled) {
    return <section><h1>Min side</h1><p>Kunde-portalen er ikke aktivert for denne fronten.</p></section>;
  }
  if (!caps) return <div>Laster …</div>;
  return (
    <section>
      <h1>Min side</h1>
      <p>Logg inn med mobilnummer eller e-post:</p>
      <PortalAuthForm />
    </section>
  );
}

function PortalAuthForm() {
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function send() {
    setBusy(true);
    setMsg(null);
    try {
      await sdk.routes && (await import("@matrixcore/storefront-sdk"));
      // SDK-en har ikke portal-metoder fordi /portal/* er 501 i v1 ennå.
      // Bruker fetch direkte mot legacy som fallback i template:
      const res = await fetch("/api/customer-portal/auth-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier }),
      });
      setMsg(res.ok ? "Sjekk innboksen din." : "Kunne ikke sende kode.");
    } catch (e) {
      if (e instanceof FeatureDisabledError) setMsg("Funksjonen er deaktivert.");
      else setMsg(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(); }}>
      <input
        type="text"
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
        placeholder="Mobilnummer eller e-post"
      />
      <button type="submit" disabled={busy || identifier.length < 3}>Send kode</button>
      {msg && <p>{msg}</p>}
    </form>
  );
}
