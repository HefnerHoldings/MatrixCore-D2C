// Task #2774 — Innløsning av medlemskaps-overføring.
//
// Mottakeren av en overføring lander her fra lenken eier delte. Vi
// krever innlogging med samme e-post som overføringen ble sendt til —
// server-en validerer det og kaster `recipient_email_mismatch` ellers.

import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { portalFetch, portalFetchRaw } from "@/lib/portalFetch";

type ClaimState =
  | { phase: "checking" }
  | { phase: "needs-login" }
  | { phase: "ready" }
  | { phase: "claiming" }
  | { phase: "claimed" }
  | { phase: "error"; code: string; message?: string };

const FRIENDLY: Record<string, string> = {
  transfer_not_found: "Vi finner ikke denne overføringen. Lenken kan være feil eller utløpt.",
  recipient_email_mismatch: "Du må være logget inn med e-posten overføringen ble sendt til.",
  transfer_claimed: "Denne overføringen er allerede gjennomført.",
  transfer_cancelled: "Avgiver har kansellert denne overføringen.",
  transfer_expired: "Denne overføringen har utløpt.",
  not_authenticated: "Du må logge inn for å ta over medlemskapet.",
};

function friendly(code: string): string {
  return FRIENDLY[code] ?? `Kunne ikke overta medlemskapet (${code}).`;
}

export default function MinSideOverforingClaim() {
  const [, params] = useRoute<{ token: string }>("/min-side/medlemskap/overforing/:token");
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
        `/api/storefront/v1/membership/transfer/claim/${encodeURIComponent(token)}`,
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
      setState({ phase: "claimed" });
    } catch (err) {
      setState({ phase: "error", code: "network_error", message: String((err as Error).message ?? err) });
    }
  }

  return (
    <section data-testid="page-min-side-overforing-claim">
      <h1>Overta medlemskap</h1>

      {!token && (
        <div className="rt-error" data-testid="text-no-token">Mangler innløsnings-token i lenken.</div>
      )}

      {state.phase === "checking" && <div className="rt-card">Sjekker innlogging …</div>}

      {state.phase === "needs-login" && (
        <div className="rt-card" data-testid="card-needs-login">
          <p>Du må være innlogget med e-posten overføringen ble sendt til.</p>
          <Link href="/min-side" data-testid="link-go-login">
            <a className="rt-button">Logg inn</a>
          </Link>
        </div>
      )}

      {state.phase === "ready" && (
        <div className="rt-card" data-testid="card-claim-ready">
          <p>Når du tar over medlemskapet flyttes det fra avgiver til deg. Avgiver mister tilgangen.</p>
          <button
            type="button"
            className="rt-button"
            data-testid="button-claim-transfer"
            onClick={claim}
          >
            Ta over medlemskapet
          </button>
        </div>
      )}

      {state.phase === "claiming" && <div className="rt-card">Overfører …</div>}

      {state.phase === "claimed" && (
        <div className="rt-card" data-testid="card-claim-success">
          <h2 style={{ marginTop: 0 }}>Medlemskapet er overført</h2>
          <p>Det er nå knyttet til kontoen din.</p>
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
