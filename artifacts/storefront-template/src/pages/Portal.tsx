import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { portalFetch } from "@/lib/portalFetch";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { ReferralShareCard } from "@/components/ReferralShareCard";
import {
  isFeatureDisabled,
  type FrontCapabilities,
} from "@matrixcore/storefront-sdk";

// Task #2865 — GDPR DSR-selvbetjening i Portal.
// Kunden kan be om eksport av egne data, be om sletting av konto (med
// 30-dagers grace-periode hvor det kan kanselleres), og laste ned ferdig-
// generert eksport-pakke. Bruker `portalFetch` så samme session/CSRF-
// håndtering som resten av portalen.
interface PortalDsrRequest {
  id: string;
  kind: "export" | "delete";
  status: "pending" | "in_progress" | "completed" | "cancelled" | "rejected";
  requestedAt: string;
  slaDeadline: string;
  scheduledDeleteAt: string | null;
  completedAt: string | null;
  exportDocumentId: string | null;
  rejectReason: string | null;
}

function PortalDsr() {
  const [reqs, setReqs] = useState<PortalDsrRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"export" | "delete" | string | null>(null);
  const [confirm, setConfirm] = useState<"delete" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const reload = () => {
    portalFetch("/api/customer-portal/dsar")
      .then(async (r) => {
        if (r.status === 401) { setError("not_logged_in"); return null; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => { if (data) setReqs(data.requests ?? []); })
      .catch((e) => setError(String(e)));
  };
  useEffect(() => { reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  if (error === "not_logged_in")
    return <p data-testid="text-dsr-need-login"><em>Logg inn for å håndtere dine personopplysninger.</em></p>;
  if (error)
    return <p data-testid="text-dsr-error">Klarte ikke å hente forespørsler ({error}).</p>;
  if (reqs === null)
    return <p data-testid="text-dsr-loading">Laster …</p>;

  const activeExport = reqs.find((r) => r.kind === "export" && (r.status === "pending" || r.status === "in_progress"));
  const activeDelete = reqs.find((r) => r.kind === "delete" && (r.status === "pending" || r.status === "in_progress"));
  const lastCompletedExport = reqs.find((r) => r.kind === "export" && r.status === "completed");

  const submit = async (kind: "export" | "delete") => {
    setBusy(kind); setMsg(null);
    try {
      const res = await portalFetch("/api/customer-portal/dsar", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setMsg(kind === "export"
        ? "Eksport-forespørsel registrert. Du får e-post når pakken er klar (vanligvis innen 24 timer)."
        : "Sletting registrert. Kontoen anonymiseres etter 30 dager — du kan trekke tilbake når som helst i denne perioden.");
      setConfirm(null);
      reload();
    } catch (e) {
      setMsg(`Kunne ikke sende forespørsel: ${(e as Error).message}`);
    } finally { setBusy(null); }
  };

  const cancel = async (id: string) => {
    setBusy(id); setMsg(null);
    try {
      const res = await portalFetch(`/api/customer-portal/dsar/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setMsg("Forespørselen er trukket tilbake.");
      reload();
    } catch (e) {
      setMsg(`Kunne ikke trekke tilbake: ${(e as Error).message}`);
    } finally { setBusy(null); }
  };

  const download = async (id: string) => {
    setBusy(id); setMsg(null);
    try {
      const res = await portalFetch(`/api/customer-portal/dsar/${encodeURIComponent(id)}/download`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      if (!body.downloadUrl) throw new Error("Mangler nedlastings-lenke");
      window.location.href = body.downloadUrl;
    } catch (e) {
      setMsg(`Nedlasting feilet: ${(e as Error).message}`);
    } finally { setBusy(null); }
  };

  const card: React.CSSProperties = { border: "1px solid #e5e5e5", borderRadius: 6, padding: 12, marginBottom: 8 };
  const btn: React.CSSProperties = { padding: "8px 14px", borderRadius: 6, fontSize: 13, cursor: "pointer", border: "1px solid #d6d2cb", background: "white" };
  const btnPrimary: React.CSSProperties = { ...btn, background: "#1c4f3a", color: "white", border: "1px solid #1c4f3a" };
  const btnDanger: React.CSSProperties = { ...btn, background: "#7a3a3a", color: "white", border: "1px solid #7a3a3a" };

  return (
    <div data-testid="panel-portal-dsr">
      <p style={{ fontSize: 13, color: "#444" }}>
        I tråd med personvernforordningen (GDPR) kan du når som helst be om en
        kopi av alle data vi har om deg, eller be om at vi sletter kontoen din.
      </p>

      <div style={card}>
        <strong>Last ned mine data</strong>
        <p style={{ fontSize: 12, color: "#666", margin: "4px 0 8px" }}>
          Du får en ZIP med JSON- og CSV-filer (profil, ordrer, kommunikasjon,
          samtykker, atferd). Lenken er gyldig i 7 dager.
        </p>
        {activeExport ? (
          <div data-testid="state-dsr-export-pending" style={{ fontSize: 13, color: "#1c4f3a" }}>
            Eksport-forespørsel registrert {new Date(activeExport.requestedAt).toLocaleDateString("nb-NO")} — under arbeid.
            <button type="button" onClick={() => cancel(activeExport.id)} disabled={busy === activeExport.id} style={{ ...btn, marginLeft: 8 }} data-testid="button-dsr-export-cancel">
              Trekk tilbake
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => submit("export")} disabled={busy === "export"} style={btnPrimary} data-testid="button-dsr-export">
            {busy === "export" ? "Sender …" : "Last ned mine data"}
          </button>
        )}
        {lastCompletedExport && (
          <div style={{ marginTop: 8, fontSize: 13 }}>
            Forrige eksport ferdig {lastCompletedExport.completedAt ? new Date(lastCompletedExport.completedAt).toLocaleDateString("nb-NO") : "—"}.{" "}
            <button type="button" onClick={() => download(lastCompletedExport.id)} disabled={busy === lastCompletedExport.id} style={{ ...btn, fontSize: 12 }} data-testid="button-dsr-download">
              Last ned ZIP
            </button>
          </div>
        )}
      </div>

      <div style={card}>
        <strong>Slett min konto</strong>
        <p style={{ fontSize: 12, color: "#666", margin: "4px 0 8px" }}>
          Vi anonymiserer alle dine personopplysninger 30 dager etter forespørselen.
          Ordre- og fakturaopplysninger beholdes anonymisert i 5 år som påkrevd av
          regnskapsloven. Du kan trekke tilbake forespørselen når som helst i grace-perioden.
        </p>
        {activeDelete ? (
          <div data-testid="state-dsr-delete-pending">
            <div style={{ fontSize: 13, color: "#7a3a3a" }}>
              Sletting er bestilt {new Date(activeDelete.requestedAt).toLocaleDateString("nb-NO")}.
              Kontoen anonymiseres {activeDelete.scheduledDeleteAt
                ? new Date(activeDelete.scheduledDeleteAt).toLocaleDateString("nb-NO")
                : "innen 30 dager"}.
            </div>
            <button type="button" onClick={() => cancel(activeDelete.id)} disabled={busy === activeDelete.id} style={{ ...btn, marginTop: 8 }} data-testid="button-dsr-delete-cancel">
              Trekk tilbake sletting
            </button>
          </div>
        ) : confirm === "delete" ? (
          <div data-testid="state-dsr-delete-confirm">
            <p style={{ fontSize: 13, color: "#7a3a3a", margin: "4px 0 8px" }}>
              Er du sikker? Etter 30 dager kan dette ikke reverseres.
            </p>
            <button type="button" onClick={() => submit("delete")} disabled={busy === "delete"} style={btnDanger} data-testid="button-dsr-delete-confirm">
              {busy === "delete" ? "Sender …" : "Ja, slett kontoen min"}
            </button>
            <button type="button" onClick={() => setConfirm(null)} style={{ ...btn, marginLeft: 8 }} data-testid="button-dsr-delete-back">
              Avbryt
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm("delete")} style={btn} data-testid="button-dsr-delete">
            Slett min konto …
          </button>
        )}
      </div>

      {msg && <div data-testid="text-dsr-msg" style={{ marginTop: 8, fontSize: 13, color: "#444" }}>{msg}</div>}

      {reqs.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: "pointer", fontSize: 12, color: "#666" }}>Historikk ({reqs.length})</summary>
          <ul data-testid="list-dsr-history" style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
            {reqs.map((r) => (
              <li key={r.id} data-testid={`item-dsr-${r.id}`} style={{ fontSize: 12, color: "#555", padding: "4px 0", borderBottom: "1px solid #f0f0f0" }}>
                {r.kind === "export" ? "Eksport" : "Sletting"} — {r.status} — {new Date(r.requestedAt).toLocaleDateString("nb-NO")}
                {r.rejectReason ? ` — ${r.rejectReason}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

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
  // Task #574 — under-tekst-overstyring per feature, samme mønster som
  // disabledMessages. undefined = la FeatureOffBanner falle tilbake til
  // default-fallback ("Butikken har slått av denne funksjonen.").
  const portalCustomDescription = caps.disabledDescriptions?.customer_portal?.trim() || undefined;
  const loyaltyCustomDescription = caps.disabledDescriptions?.loyalty?.trim() || undefined;

  return (
    <DesignSlotsProvider surface="page:portal">
    <section data-testid="page-portal">
      <h1>Min side</h1>
      <DesignSlot id="portal-auth" label="Innlogging" hint="Logg inn med SMS-kode eller e-post.">
        {!portalEnabled && (
          <FeatureOffBanner feature="customer_portal" title={portalCustomMessage} description={portalCustomDescription} />
        )}
        {portalEnabled && (
          <>
            <p>Logg inn med mobilnummer eller e-post:</p>
            <PortalAuthForm portalCustomMessage={portalCustomMessage} portalCustomDescription={portalCustomDescription} />
          </>
        )}
      </DesignSlot>

      <DesignSlot id="portal-orders" label="Ordrehistorikk" hint="Liste over kundens tidligere ordrer." />

      <DesignSlot id="portal-loyalty" label="Lojalitet" hint="Saldo og rangs-info når lojalitet er på.">
        <h2>Mine poeng</h2>
        {loyaltyEnabled
          ? <p data-testid="text-loyalty-placeholder"><em>Lojalitets-saldo og ranger vises her når du er innlogget.</em></p>
          : <FeatureOffBanner feature="loyalty" title={loyaltyCustomMessage} description={loyaltyCustomDescription} />}
      </DesignSlot>

      <DesignSlot id="portal-gift-cards" label="Mine gavekort" hint="Saldo og historikk for gavekort utstedt til denne kunden.">
        <h2>Mine gavekort</h2>
        <PortalGiftCards />
      </DesignSlot>

      <DesignSlot id="portal-subscription" label="Abonnement" hint="Pause/fortsett/oppsigelse av aktivt abonnement." />

      <DesignSlot id="portal-referral" label="Inviter en venn" hint="Personlig delbart bilde-kort med verve-kode.">
        <PortalReferralCard />
      </DesignSlot>

      <DesignSlot id="portal-survey-offers" label="Mine tilbud" hint="Åpne survey-tilbud (UGC + intervju) og status på innsendte.">
        <h2>Mine tilbud</h2>
        <PortalSurveyOffers />
      </DesignSlot>

      <DesignSlot id="portal-notifications" label="Varsler" hint="La kunden skru av proaktive sporings-e-poster (Task #1046).">
        <h2>Varsler</h2>
        <PortalNotificationPreferences />
      </DesignSlot>

      <DesignSlot id="portal-dsr" label="Mine data (GDPR)" hint="GDPR-selvbetjening: last ned alle dine data eller be om sletting av konto.">
        <h2>Mine data</h2>
        <PortalDsr />
      </DesignSlot>
    </section>
    </DesignSlotsProvider>
  );
}

interface PortalSurveyOffer {
  id: string;
  surveyTitle: string;
  offerType: "image" | "video" | "interview";
  rewardOre: number;
  status: "open" | "submitted" | "approved" | "rejected" | "expired" | "cancelled";
  moderationStatus: "pending" | "approved" | "rejected" | null;
  expiresAt: string;
  submittedAt: string | null;
  resumeToken: string | null;
}

function PortalSurveyOffers() {
  const [offers, setOffers] = useState<PortalSurveyOffer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    portalFetch("/api/account/survey-offers")
      .then(async (r) => {
        if (r.status === 401) { if (!cancelled) setError("not_logged_in"); return null; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => { if (!cancelled && data) setOffers(data.offers ?? []); })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, []);
  if (error === "not_logged_in") return <p data-testid="text-survey-offers-need-login"><em>Logg inn for å se tilbudene dine.</em></p>;
  if (error) return <p data-testid="text-survey-offers-error">Klarte ikke å hente tilbud.</p>;
  if (offers === null) return <p data-testid="text-survey-offers-loading">Laster …</p>;
  if (offers.length === 0) return <p data-testid="text-survey-offers-empty">Ingen åpne tilbud akkurat nå.</p>;
  return (
    <ul data-testid="list-survey-offers" style={{ listStyle: "none", padding: 0 }}>
      {offers.map((o) => {
        const typeLabel = o.offerType === "image" ? "Bilde" : o.offerType === "video" ? "Video" : "Intervju";
        const reward = o.rewardOre > 0 ? ` — ${Math.round(o.rewardOre / 100)} kr gavekort` : "";
        return (
          <li key={o.id} data-testid={`item-survey-offer-${o.id}`} style={{ border: "1px solid #ddd", padding: 12, marginBottom: 8, borderRadius: 6 }}>
            <strong>{o.surveyTitle} — {typeLabel}{reward}</strong>
            {o.status === "open" && o.resumeToken && (
              <div style={{ marginTop: 6 }}>
                <a href={`/undersokelse/opplasting/${encodeURIComponent(o.resumeToken)}`} data-testid={`link-survey-offer-${o.id}`}>Send inn</a>
                <span style={{ marginLeft: 8, color: "#666", fontSize: 12 }}>Gyldig til {new Date(o.expiresAt).toLocaleDateString("nb-NO")}</span>
              </div>
            )}
            {(o.status === "submitted" || o.status === "approved" || o.status === "rejected") && (
              <div data-testid={`text-survey-offer-status-${o.id}`} style={{ marginTop: 6, fontSize: 13, color: "#666" }}>
                {o.status === "approved" || o.moderationStatus === "approved" ? "Godkjent — gavekort utstedt." :
                 o.status === "rejected" || o.moderationStatus === "rejected" ? "Avvist — sjekk e-post for begrunnelse." :
                 "Innsendt — venter på godkjenning."}
              </div>
            )}
            {o.status === "expired" && <div style={{ marginTop: 6, fontSize: 13, color: "#999" }}>Utløpt</div>}
          </li>
        );
      })}
    </ul>
  );
}

interface PortalGiftCardTx {
  id: string;
  kind: string;
  amountOre: number;
  balanceAfterOre: number;
  note: string | null;
  createdAt: string;
}
interface PortalGiftCard {
  id: string;
  code: string;
  status: string;
  balanceOre: number;
  initialBalanceOre: number;
  expiresAt: string | null;
  issuedAt: string;
  transactions: PortalGiftCardTx[];
}

function formatKr(ore: number): string {
  return `kr ${(ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function PortalGiftCards() {
  const [cards, setCards] = useState<PortalGiftCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    portalFetch("/api/customer-portal/gift-cards")
      .then(async (r) => {
        if (r.status === 401) {
          if (!cancelled) setError("not_logged_in");
          return null;
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (cancelled || !data) return;
        setCards(data.cards ?? []);
      })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, []);
  if (error === "not_logged_in") {
    return <p data-testid="text-gift-cards-need-login"><em>Logg inn for å se dine gavekort.</em></p>;
  }
  if (error) return <p data-testid="text-gift-cards-error">Klarte ikke å hente gavekort ({error}).</p>;
  if (cards === null) return <p data-testid="text-gift-cards-loading">Laster gavekort …</p>;
  if (cards.length === 0) return <p data-testid="text-gift-cards-empty">Du har ingen gavekort enda.</p>;
  return (
    <ul data-testid="list-gift-cards" style={{ listStyle: "none", padding: 0 }}>
      {cards.map((c) => (
        <li key={c.id} data-testid={`item-gift-card-${c.id}`} style={{ border: "1px solid #ddd", padding: 12, marginBottom: 8, borderRadius: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <div>
              <code data-testid={`text-gift-card-code-${c.id}`}>{c.code}</code>
              <div data-testid={`text-gift-card-status-${c.id}`} style={{ fontSize: 11, color: "#666" }}>{c.status}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div data-testid={`text-gift-card-balance-${c.id}`}><strong>{formatKr(c.balanceOre)}</strong></div>
              {c.expiresAt && (
                <div data-testid={`text-gift-card-expires-${c.id}`} style={{ fontSize: 11, color: "#666" }}>
                  Utløper {new Date(c.expiresAt).toLocaleDateString("nb-NO")}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpenId(openId === c.id ? null : c.id)}
            data-testid={`button-toggle-gift-card-${c.id}`}
            style={{ marginTop: 6, fontSize: 12 }}
          >
            {openId === c.id ? "Skjul historikk" : "Vis historikk"}
          </button>
          {openId === c.id && (
            <table style={{ width: "100%", marginTop: 8, fontSize: 12 }} data-testid={`table-gift-card-tx-${c.id}`}>
              <thead><tr><th align="left">Tid</th><th align="left">Type</th><th align="right">Beløp</th><th align="right">Saldo etter</th></tr></thead>
              <tbody>
                {c.transactions.length === 0 ? (
                  <tr><td colSpan={4} style={{ color: "#888" }}>Ingen transaksjoner.</td></tr>
                ) : c.transactions.map((t) => (
                  <tr key={t.id} data-testid={`row-gift-card-tx-${t.id}`}>
                    <td>{new Date(t.createdAt).toLocaleString("nb-NO")}</td>
                    <td>{t.kind}</td>
                    <td align="right">{formatKr(t.amountOre)}</td>
                    <td align="right">{formatKr(t.balanceAfterOre)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </li>
      ))}
    </ul>
  );
}

interface NotificationPreferences {
  trackingNotificationsEnabled: boolean;
}

function PortalNotificationPreferences() {
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    portalFetch("/api/customer-portal/me/notification-preferences")
      .then(async (r) => {
        if (r.status === 401) { if (!cancelled) setError("not_logged_in"); return null; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => { if (!cancelled && data) setPrefs(data.preferences); })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, []);

  async function toggleTracking(next: boolean) {
    if (!prefs) return;
    setSaving(true);
    setError(null);
    const previous = prefs;
    setPrefs({ ...prefs, trackingNotificationsEnabled: next });
    try {
      const res = await portalFetch("/api/customer-portal/me/notification-preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackingNotificationsEnabled: next }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setPrefs(data.preferences);
      setSavedAt(Date.now());
    } catch (e) {
      setPrefs(previous);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  if (error === "not_logged_in") {
    return <p data-testid="text-notification-prefs-need-login"><em>Logg inn for å endre varsler.</em></p>;
  }
  if (error && !prefs) {
    return <p data-testid="text-notification-prefs-error">Klarte ikke å hente preferanser.</p>;
  }
  if (!prefs) {
    return <p data-testid="text-notification-prefs-loading">Laster …</p>;
  }
  return (
    <div data-testid="panel-notification-preferences" style={{ marginTop: 8 }}>
      <label
        style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}
      >
        <input
          type="checkbox"
          data-testid="toggle-tracking-notifications"
          checked={prefs.trackingNotificationsEnabled}
          disabled={saving}
          onChange={(e) => toggleTracking(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span>
          <strong>Sporings-varsler på e-post</strong>
          <div style={{ fontSize: 12, color: "#666", marginTop: 2 }}>
            Vi sender deg e-post når pakken er ute til levering, levert,
            eller returnert til lageret. Skru av hvis fraktselskapets app
            allerede holder deg oppdatert. Ordrebekreftelse, faktura og
            refusjon sender vi uansett.
          </div>
        </span>
      </label>
      {error && (
        <p data-testid="text-notification-prefs-save-error" style={{ fontSize: 12, color: "#a33", marginTop: 6 }}>
          Kunne ikke lagre: {error}
        </p>
      )}
      {savedAt && !error && (
        <p data-testid="text-notification-prefs-saved" style={{ fontSize: 12, color: "#1c4f3a", marginTop: 6 }}>
          Lagret.
        </p>
      )}
    </div>
  );
}

function PortalReferralCard() {
  const [code, setCode] = useState<string | null>(null);
  const [firstName, setFirstName] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  useEffect(() => {
    let cancelled = false;
    sdk.getMyReferralCode()
      .then((r) => { if (!cancelled) { setCode(r.code); setFirstName(r.firstName); } })
      .catch((e) => {
        if (cancelled) return;
        const msg = String(e);
        if (msg.includes("auth_required") || msg.includes("401")) setNeedsAuth(true);
      });
    return () => { cancelled = true; };
  }, []);
  if (needsAuth) {
    return <p data-testid="text-referral-needs-auth" style={{ fontSize: 13, color: "#666" }}>Logg inn over for å se og dele din personlige verve-kode.</p>;
  }
  if (!code) return <p data-testid="text-referral-loading" style={{ fontSize: 13, color: "#666" }}>Henter verve-kode …</p>;
  return <ReferralShareCard code={code} firstName={firstName} compact />;
}

function PortalAuthForm({ portalCustomMessage, portalCustomDescription }: { portalCustomMessage?: string; portalCustomDescription?: string }) {
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [code, setCode] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  async function verify() {
    setBusy(true);
    try {
      const res = await portalFetch("/api/customer-portal/auth-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, code }),
      });
      if (res.ok) {
        setAuthenticated(true);
        setMsg("Innlogget.");
      } else {
        setMsg("Feil kode.");
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    setBusy(true);
    setMsg(null);
    try {
      // SDK-en har ikke portal-metoder fordi /portal/* er 501 i v1 ennå.
      // Bruker portalFetch (Task #1560) som setter credentials + tenant-
      // header konsekvent — SMS/e-post-login ville ellers brytes.
      const res = await portalFetch("/api/customer-portal/auth-request", {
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
  if (disabled) return <FeatureOffBanner feature="customer_portal" title={portalCustomMessage} description={portalCustomDescription} />;
  return (
    <>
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
      {!authenticated && (
        <form onSubmit={(e) => { e.preventDefault(); verify(); }} style={{ marginTop: 8 }}>
          <input
            type="text"
            data-testid="input-portal-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Kode fra SMS/e-post"
          />
          <button type="submit" data-testid="button-portal-verify" disabled={busy || code.length < 4}>Logg inn</button>
        </form>
      )}
      {authenticated && <SubscriptionPanel />}
    </>
  );
}

// Task #746 — abonnement-panel med oppsigelses-flyt der "Pause i stedet"
// er primær-CTA og "Si opp" er sekundær. Pause-API finnes allerede
// (POST /api/admin/internal-subscriptions/:id/pause), her viser vi den
// kunde-vendte UI-flyten. Lister abonnement via
// GET /api/customer-portal/subscriptions; viser tom-state når listen er
// tom eller endepunktet ikke er tilgjengelig (HTTP 404/501).
type FlowState = "idle" | "choosing" | "pausing" | "paused" | "resuming" | "resumed" | "cancelling" | "cancelled" | "error";
type PortalSubscription = {
  id: string;
  name: string;
  nextBilling: string | null;
  price: string | null;
  status: string | null;
  pausedUntil: string | null;
};
function SubscriptionPanel() {
  const [state, setState] = useState<FlowState>("idle");
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [subscription, setSubscription] = useState<PortalSubscription | null>(null);
  const [available, setAvailable] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await portalFetch("/api/customer-portal/subscriptions");
        if (cancelled) return;
        if (res.status === 404 || res.status === 501) {
          setAvailable(false);
          return;
        }
        if (!res.ok) {
          setErrMsg(`Kunne ikke hente abonnement (HTTP ${res.status}).`);
          return;
        }
        const data = (await res.json().catch(() => null)) as { subscriptions?: PortalSubscription[] } | null;
        const first = data?.subscriptions?.[0] ?? null;
        setSubscription(first);
      } catch (e) {
        if (cancelled) return;
        setAvailable(false);
        setErrMsg(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div data-testid="state-sub-loading" style={{ marginTop: 16, padding: "12px 14px", fontSize: 13, color: "#666" }}>
        Henter abonnement…
      </div>
    );
  }
  if (!available || !subscription) {
    return (
      <div
        data-testid="state-sub-empty"
        style={{ marginTop: 16, padding: "12px 14px", border: "1px solid #e5e5e5", borderRadius: 8, background: "#fafaf8", fontSize: 13, color: "#666" }}
      >
        Du har ingen aktive abonnement.
      </div>
    );
  }
  const sub = subscription;
  async function callPortalAction(path: string): Promise<boolean> {
    try {
      const res = await portalFetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.ok) return true;
      const body = await res.text().catch(() => "");
      setErrMsg(`Server svarte ${res.status}: ${body.slice(0, 160) || "(ingen body)"}`);
      return false;
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
      return false;
    }
  }
  const isAlreadyPaused = sub.status === "paused" && state === "idle";

  async function pause() {
    setState("pausing");
    setErrMsg(null);
    const ok = await callPortalAction(`/api/customer-portal/subscription/${sub.id}/pause`);
    setState(ok ? "paused" : "error");
  }
  async function resume() {
    setState("resuming");
    setErrMsg(null);
    const ok = await callPortalAction(`/api/customer-portal/subscription/${sub.id}/resume`);
    setState(ok ? "resumed" : "error");
  }
  async function cancel() {
    setState("cancelling");
    setErrMsg(null);
    const ok = await callPortalAction(`/api/customer-portal/subscription/${sub.id}/cancel`);
    setState(ok ? "cancelled" : "error");
  }

  function formatPausedUntil(iso: string | null): string | null {
    if (!iso) return null;
    try {
      return new Date(iso).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
    } catch {
      return null;
    }
  }

  return (
    <div
      data-testid="panel-subscription"
      style={{
        marginTop: 16,
        padding: "12px 14px",
        border: "1px solid #e5e5e5",
        borderRadius: 8,
        background: "#fafaf8",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }} data-testid="text-sub-name">
            {sub.name}
            {isAlreadyPaused && (
              <span
                data-testid="badge-sub-paused"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  background: "#fef3c7",
                  color: "#92400e",
                  border: "1px solid #fde68a",
                  borderRadius: 4,
                  padding: "1px 7px",
                }}
              >
                {sub.pausedUntil
                  ? `Pauset til ${formatPausedUntil(sub.pausedUntil)}`
                  : "Pauset"}
              </span>
            )}
          </div>
          <div style={{ fontSize: 12, color: "#666" }} data-testid="text-sub-meta">
            {sub.price} · neste fornying {sub.nextBilling}
          </div>
        </div>
        {state === "idle" && (
          <div style={{ display: "flex", gap: 6 }}>
            {isAlreadyPaused && (
              <button
                type="button"
                onClick={resume}
                data-testid="button-sub-resume"
                style={{
                  border: 0,
                  background: "#1c4f3a",
                  color: "white",
                  padding: "6px 12px",
                  borderRadius: 6,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Gjenoppta
              </button>
            )}
            {!isAlreadyPaused && (
              <button
                type="button"
                onClick={() => setState("choosing")}
                data-testid="button-sub-cancel"
                style={{
                  border: "1px solid #c7c2bb",
                  background: "white",
                  padding: "6px 12px",
                  borderRadius: 6,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                Si opp
              </button>
            )}
          </div>
        )}
      </div>

      {state === "choosing" && (
        <div
          data-testid="panel-cancel-flow"
          style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #e5e5e5" }}
        >
          <div style={{ fontSize: 13, color: "#444", marginBottom: 10 }}>
            Vil du ta en pause i stedet? Da beholder du planen og leveringene
            dine, og du kan starte opp igjen når du selv vil.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={pause}
              data-testid="button-sub-pause-primary"
              style={{
                background: "#1c4f3a",
                color: "white",
                border: 0,
                padding: "8px 16px",
                borderRadius: 6,
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Sett på pause i stedet
            </button>
            <button
              type="button"
              onClick={cancel}
              data-testid="button-sub-cancel-confirm"
              style={{
                background: "white",
                color: "#666",
                border: "1px solid #d6d2cb",
                padding: "8px 16px",
                borderRadius: 6,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Si opp likevel
            </button>
            <button
              type="button"
              onClick={() => setState("idle")}
              data-testid="button-sub-cancel-back"
              style={{ background: "transparent", border: 0, color: "#888", fontSize: 12, cursor: "pointer" }}
            >
              Avbryt
            </button>
          </div>
        </div>
      )}

      {state === "error" && errMsg && (
        <div data-testid="state-sub-error" style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #e5e5e5", fontSize: 12, color: "#a33" }}>
          Kunne ikke fullføre: {errMsg}
        </div>
      )}

      {state === "paused" && (
        <div
          data-testid="state-sub-paused"
          style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #e5e5e5", fontSize: 13, color: "#1c4f3a" }}
        >
          Abonnementet er satt på pause. Vi tar ikke betalt før du selv starter
          opp igjen — alt er fortsatt på plass.
        </div>
      )}

      {state === "resumed" && (
        <div
          data-testid="state-sub-resumed"
          style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #e5e5e5", fontSize: 13, color: "#1c4f3a" }}
        >
          Abonnementet er gjenopptatt. Neste fornyelse kjøres til planlagt dato.
        </div>
      )}

      {state === "cancelled" && (
        <div
          data-testid="state-sub-cancelled"
          style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #e5e5e5", fontSize: 13, color: "#7a3a3a" }}
        >
          Abonnementet er sagt opp og avsluttes ved neste periode.
        </div>
      )}
    </div>
  );
}
