// Task #2765 — Ansatt kobler sin Google Calendar / Outlook til
// MatrixCORE-bookingen. Tovejs-sync: bookinger der ansatt er allokert
// dyttes ut som event, og eksterne events blokkerer
// tilgjengelighets-motoren.

import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("booking-kalender-sync");

type Provider = "google" | "outlook";

interface Connection {
  id: string;
  provider: Provider;
  status: "connected" | "disconnected" | "error";
  accountEmail: string | null;
  calendarId: string | null;
  scope: string | null;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  connectedAt: string;
  disconnectedAt: string | null;
}

interface ListResponse {
  connections: Connection[];
  configured: { google: boolean; outlook: boolean };
}

const PROVIDER_META: Record<Provider, { label: string; help: string }> = {
  google: {
    label: "Google Calendar",
    help: "Bruker Google OAuth 2.0. Admin må sette GOOGLE_CALENDAR_CLIENT_ID + SECRET i miljøet.",
  },
  outlook: {
    label: "Outlook (Microsoft 365)",
    help: "Bruker Microsoft Graph. Admin må sette MS_GRAPH_CLIENT_ID + SECRET i miljøet.",
  },
};

export default function BookingKalenderSync() {
  const { toast } = useToast();
  const [data, setData] = useState<ListResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [codeDraft, setCodeDraft] = useState<Record<Provider, string>>({
    google: "",
    outlook: "",
  });

  const redirectUri = useMemo(
    () =>
      typeof window !== "undefined"
        ? `${window.location.origin}/admin/nettbutikk/booking-kalender-sync`
        : "",
    [],
  );

  async function load() {
    const res = await fetch("/api/admin/me/calendar-sync", { credentials: "include" });
    if (!res.ok) {
      toast({ title: "Feil ved lasting", variant: "destructive" });
      return;
    }
    setData((await res.json()) as ListResponse);
  }

  useEffect(() => {
    void load();
    // Hvis brukeren ble redirected tilbake med ?code=…&state=provider:…
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (code && state?.startsWith("provider:")) {
      const provider = state.slice("provider:".length) as Provider;
      if (provider === "google" || provider === "outlook") {
        url.searchParams.delete("code");
        url.searchParams.delete("state");
        window.history.replaceState({}, "", url.toString());
        void connect(provider, code);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startAuthorize(provider: Provider) {
    setBusy(`authorize:${provider}`);
    try {
      const state = `provider:${provider}`;
      const params = new URLSearchParams({ redirectUri, state });
      const res = await fetch(
        `/api/admin/me/calendar-sync/${provider}/authorize?${params.toString()}`,
        { credentials: "include" },
      );
      const body = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !body.url) {
        toast({
          title: "Kan ikke starte tilkobling",
          description: body.error ?? "ukjent feil",
          variant: "destructive",
        });
        return;
      }
      window.location.href = body.url;
    } finally {
      setBusy(null);
    }
  }

  async function connect(provider: Provider, code: string) {
    setBusy(`connect:${provider}`);
    try {
      const res = await fetch(`/api/admin/me/calendar-sync/${provider}/connect`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, redirectUri }),
      });
      const body = (await res.json()) as { connection?: Connection; error?: string };
      if (!res.ok) {
        toast({
          title: "Tilkobling feilet",
          description: body.error ?? "ukjent feil",
          variant: "destructive",
        });
      } else {
        toast({ title: `${PROVIDER_META[provider].label} koblet til` });
        setCodeDraft((d) => ({ ...d, [provider]: "" }));
        await load();
      }
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(provider: Provider) {
    if (!confirm(`Koble fra ${PROVIDER_META[provider].label}?`)) return;
    setBusy(`disconnect:${provider}`);
    try {
      const res = await fetch(`/api/admin/me/calendar-sync/${provider}/disconnect`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        toast({ title: "Frakobling feilet", variant: "destructive" });
      } else {
        toast({ title: "Koblet fra" });
        await load();
      }
    } finally {
      setBusy(null);
    }
  }

  async function syncNow(provider: Provider) {
    setBusy(`sync:${provider}`);
    try {
      const res = await fetch(`/api/admin/me/calendar-sync/${provider}/sync`, {
        method: "POST",
        credentials: "include",
      });
      const body = (await res.json()) as { blocks?: number; resources?: number; error?: string };
      if (!res.ok) {
        toast({ title: "Sync feilet", description: body.error, variant: "destructive" });
      } else {
        toast({
          title: "Sync ferdig",
          description: `${body.blocks ?? 0} eksterne events lastet inn på ${body.resources ?? 0} ressurser`,
        });
        await load();
      }
    } finally {
      setBusy(null);
    }
  }

  function connectionFor(provider: Provider): Connection | undefined {
    return data?.connections.find((c) => c.provider === provider);
  }

  return (
    <NerveShell activeHub="nettbutikk" brand="Ditt Produkt" productName="MATRIX" pageCrumbs={["Nettbutikk", "Kalender-sync"]} pageTitle="Kalender-sync for ansatte" pageSubtitle="" accent={accent} nav={nav}>
      <Card
        title="Slik fungerer det"
        accent={accent}
        testId="card-kalender-sync-info"
      >
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
          Hver ansatt kobler sin egen Google- eller Outlook-konto her. Nye eller
          endrede bookinger der ansatt er allokert som ressurs dyttes inn som
          event i kalenderen. Eksterne events fra kalenderen din blokkerer
          tilsvarende slots i tilgjengelighets-motoren, så kunder ikke kan
          booke deg når du er opptatt.
        </p>
        <p style={{ margin: "8px 0 0 0", fontSize: 13, lineHeight: 1.5 }}>
          Kalenderen din hentes automatisk i bakgrunnen ca. hvert 10. minutt
          — du trenger ikke trykke "Synkroniser nå" for at nye eksterne
          avtaler skal blokkere booking-slots. Hvis tokenet ditt utløper og
          ikke kan fornyes settes status til <strong>error</strong>, og du
          må koble til på nytt.
        </p>
        <p style={{ margin: "8px 0 0 0", fontSize: 13, lineHeight: 1.5 }}>
          Avkobling stopper sync, fjerner blokker fra ekstern-kalender og
          tømmer tokens. Historiske kalender-events i din kalender beholdes.
        </p>
      </Card>

      {(["google", "outlook"] as const).map((provider) => {
        const conn = connectionFor(provider);
        const configured = data?.configured?.[provider] ?? false;
        const meta = PROVIDER_META[provider];
        const isConnected = conn?.status === "connected";
        return (
          <Card
            key={provider}
            title={meta.label}
            accent={accent}
            testId={`card-provider-${provider}`}
          >
            <div style={{ fontSize: 13, marginBottom: 12, opacity: 0.75 }}>{meta.help}</div>

            {!configured && (
              <div
                style={{
                  padding: 10,
                  border: "1px solid rgba(255,180,0,0.4)",
                  background: "rgba(255,180,0,0.08)",
                  borderRadius: 6,
                  fontSize: 13,
                  marginBottom: 12,
                }}
                data-testid={`text-not-configured-${provider}`}
              >
                Provider er ikke konfigurert i miljø-variablene. Be drift sette opp
                OAuth-credentials før du kan koble til.
              </div>
            )}

            {conn ? (
              <div style={{ fontSize: 13, marginBottom: 12 }} data-testid={`status-${provider}`}>
                <div>
                  Status: <strong>{conn.status}</strong>
                </div>
                {conn.accountEmail && (
                  <div>
                    Konto: <code>{conn.accountEmail}</code>
                  </div>
                )}
                {conn.lastSyncAt && (
                  <div>Sist synkronisert: {new Date(conn.lastSyncAt).toLocaleString("nb-NO")}</div>
                )}
                {conn.lastSyncError && (
                  <div style={{ color: "#c0392b" }}>Siste feil: {conn.lastSyncError}</div>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 13, marginBottom: 12, opacity: 0.7 }}>
                Ikke koblet til.
              </div>
            )}

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {!isConnected && (
                <button
                  type="button"
                  data-testid={`button-authorize-${provider}`}
                  disabled={!configured || !!busy}
                  onClick={() => void startAuthorize(provider)}
                  style={btnStyle(!configured || !!busy)}
                >
                  Koble til via OAuth
                </button>
              )}
              {isConnected && (
                <>
                  <button
                    type="button"
                    data-testid={`button-sync-${provider}`}
                    disabled={!!busy}
                    onClick={() => void syncNow(provider)}
                    style={btnStyle(!!busy)}
                  >
                    Synkroniser nå
                  </button>
                  <button
                    type="button"
                    data-testid={`button-disconnect-${provider}`}
                    disabled={!!busy}
                    onClick={() => void disconnect(provider)}
                    style={btnStyle(!!busy, true)}
                  >
                    Koble fra
                  </button>
                </>
              )}
            </div>

            {/* Manuell kode-innskriving som fallback hvis OAuth-redirect
                ikke kan brukes (f.eks. lokal utvikling uten registrert
                redirect-uri). */}
            {!isConnected && configured && (
              <div style={{ marginTop: 14, fontSize: 12, opacity: 0.8 }}>
                <div style={{ marginBottom: 6 }}>
                  Eller lim inn authorization-kode manuelt (avansert):
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    type="text"
                    placeholder="Authorization code"
                    value={codeDraft[provider]}
                    onChange={(e) =>
                      setCodeDraft((d) => ({ ...d, [provider]: e.target.value }))
                    }
                    data-testid={`input-code-${provider}`}
                    style={{ flex: 1, padding: 6, fontSize: 12 }}
                  />
                  <button
                    type="button"
                    data-testid={`button-connect-manual-${provider}`}
                    disabled={!codeDraft[provider] || !!busy}
                    onClick={() => void connect(provider, codeDraft[provider])}
                    style={btnStyle(!codeDraft[provider] || !!busy)}
                  >
                    Bytt kode mot tokens
                  </button>
                </div>
              </div>
            )}
          </Card>
        );
      })}
    </NerveShell>
  );
}

function btnStyle(disabled: boolean, danger = false): React.CSSProperties {
  return {
    padding: "6px 12px",
    fontSize: 13,
    borderRadius: 4,
    border: `1px solid ${danger ? "#c0392b" : "rgba(0,0,0,0.15)"}`,
    background: danger ? "rgba(192,57,43,0.08)" : "rgba(0,0,0,0.04)",
    color: danger ? "#c0392b" : "inherit",
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.5 : 1,
  };
}
