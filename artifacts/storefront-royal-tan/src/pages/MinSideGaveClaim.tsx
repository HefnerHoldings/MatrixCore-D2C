// Task #2774 — Innløsning av medlemskaps-gave.
//
// Mottaker lander her fra lenken giveren delte. Vi krever at de er
// innlogget med samme e-post som gaven ble sendt til (server-en gjør
// en `recipient_email_mismatch`-sjekk). Status-koder vi oversetter:
//   - 401 not_authenticated   → ber kunden logge inn
//   - 404 gift_not_found      → ugyldig/ukjent token
//   - 403 recipient_email_mismatch → må logge inn med riktig konto
//   - 409 gift_claimed/cancelled/expired → forklaring + lenke til Min side

import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { portalFetch, portalFetchRaw } from "@/lib/portalFetch";

type ClaimState =
  | { phase: "checking" }
  | { phase: "needs-login" }
  | { phase: "ready" }
  | { phase: "claiming" }
  | { phase: "claimed"; membership: unknown }
  | { phase: "error"; code: string; message?: string };

const FRIENDLY: Record<string, string> = {
  gift_not_found: "Vi finner ikke denne gaven. Lenken kan være feil eller utløpt.",
  recipient_email_mismatch: "Du må være logget inn med samme e-post som gaven ble sendt til.",
  gift_claimed: "Denne gaven er allerede løst inn.",
  gift_cancelled: "Giveren har kansellert denne gaven.",
  gift_expired: "Denne gaven har utløpt.",
  already_subscribed_to_tier: "Du har allerede et aktivt medlemskap på denne pakken.",
  not_authenticated: "Du må logge inn for å løse inn gaven.",
};

function friendly(code: string): string {
  return FRIENDLY[code] ?? `Kunne ikke løse inn gaven (${code}).`;
}

export default function MinSideGaveClaim() {
  const [, params] = useRoute<{ token: string }>("/min-side/medlemskap/gave/:token");
  const token = params?.token ?? "";
  const [state, setState] = useState<ClaimState>({ phase: "checking" });

  useEffect(() => {
    (async () => {
      const me = await portalFetch<{ customer: { id: string } }>("/api/customer-portal/me");
      if (!me) setState({ phase: "needs-login" });
      else setState({ phase: "ready" });
    })();
  }, []);

  async function claim() {
    if (!token) return;
    setState({ phase: "claiming" });
    try {
      const res = await portalFetchRaw(
        `/api/storefront/v1/membership/gift/claim/${encodeURIComponent(token)}`,
        { method: "POST", body: JSON.stringify({}) },
      );
      const body = await res.json().catch(() => ({} as Record<string, unknown>));
      if (res.status === 401) {
        setState({ phase: "needs-login" });
        return;
      }
      if (!res.ok) {
        const code = typeof (body as { error?: unknown }).error === "string"
          ? (body as { error: string }).error
          : `http_${res.status}`;
        setState({ phase: "error", code, message: friendly(code) });
        return;
      }
      setState({ phase: "claimed", membership: (body as { membership?: unknown }).membership });
    } catch (err) {
      setState({ phase: "error", code: "network_error", message: String((err as Error).message ?? err) });
    }
  }

  return (
    <section data-testid="page-min-side-gave-claim">
      <h1>Løs inn medlemskaps-gave</h1>

      {!token && (
        <div className="rt-error" data-testid="text-no-token">Mangler innløsnings-token i lenken.</div>
      )}

      {state.phase === "checking" && <div className="rt-card">Sjekker innlogging …</div>}

      {state.phase === "needs-login" && (
        <div className="rt-card" data-testid="card-needs-login">
          <p>Du må være innlogget med e-posten gaven ble sendt til.</p>
          <Link href="/min-side" data-testid="link-go-login">
            <a className="rt-button">Logg inn</a>
          </Link>
        </div>
      )}

      {state.phase === "ready" && (
        <div className="rt-card" data-testid="card-claim-ready">
          <p>Trykk under for å løse inn gaven og aktivere medlemskapet ditt.</p>
          <button
            type="button"
            className="rt-button"
            data-testid="button-claim-gift"
            onClick={claim}
          >
            Løs inn gaven
          </button>
        </div>
      )}

      {state.phase === "claiming" && <div className="rt-card">Løser inn …</div>}

      {state.phase === "claimed" && (
        <div className="rt-card" data-testid="card-claim-success">
          <h2 style={{ marginTop: 0 }}>Gaven er løst inn</h2>
          <p>Medlemskapet ditt er aktivert. Velkommen!</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/min-side/medlemskap" data-testid="link-go-membership">
              <a className="rt-button">Se medlems-innhold</a>
            </Link>
            <Link href="/min-side" data-testid="link-back-min-side">
              <a className="rt-button">Til Min side</a>
            </Link>
          </div>
        </div>
      )}

      {state.phase === "error" && (
        <div className="rt-error" data-testid={`text-claim-error-${state.code}`}>
          {state.message ?? friendly(state.code)}
        </div>
      )}
    </section>
  );
}
