// Task #2442 — Membership MVP-1, storefront-side.
//
// Viser tier-pakker fra `/api/storefront/v1/membership/tiers` og lar
// innloggede kunder tegne / bytte / kansellere medlemskap. PSP-binding
// kommer i Sprint 1; for paid tiers viser vi en informasjonsmelding om
// at betaling håndteres separat når Stripe/Vipps er koblet på.

import { useEffect, useState } from "react";
import { Link } from "wouter";
import { sdk } from "@/lib/sdk";
import { portalFetch } from "@/lib/portalFetch";

interface Tier {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  priceMinor: number;
  currency: string;
  billingInterval: string;
  trialDays: number;
  sortOrder: number;
  // Task #2450 — entitlements-preview pr tier (key/value).
  features?: { key: string; value: string }[];
}

// Menneske-lesbare etiketter for de mest brukte feature-nøklene.
// Ukjente nøkler vises som-er slik at admin-definerte custom keys
// fortsatt rendres uten å kreve klient-oppdatering.
const FEATURE_LABEL: Record<string, string> = {
  members_only_articles: "Tilgang til medlems-artikler",
  course_access: "Tilgang til kurs",
  downloads: "Nedlastinger",
  community_access: "Tilgang til medlems-forum",
  certificates: "Sertifikater ved fullføring",
  early_access: "Tidlig tilgang til nytt innhold",
  ad_free: "Ingen annonser",
  priority_support: "Prioritert kundestøtte",
};

function featureLabel(key: string): string {
  return FEATURE_LABEL[key] ?? key.replace(/_/g, " ");
}

// Verdier som "true"/"yes"/"1" rendres som et enkelt avhukings-tegn
// foran etiketten; numeriske og tekstverdier rendres som suffiks.
function isBoolTrue(v: string): boolean {
  const n = v.trim().toLowerCase();
  return n === "true" || n === "yes" || n === "1" || n === "on";
}

interface MyMembership {
  id: string;
  tierId: string;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

interface MeResponse {
  membership: MyMembership | null;
  tier: { id: string; name: string; slug: string; priceMinor: number; currency: string; billingInterval: string } | null;
}

function formatPrice(minor: number, currency: string, interval: string): string {
  if (minor === 0) return "Gratis";
  const kr = (minor / 100).toLocaleString("nb-NO");
  const i = interval === "year" ? "år" : interval === "month" ? "mnd" : interval;
  return `${kr} ${currency}/${i}`;
}

export default function Medlemskap() {
  const [tiers, setTiers] = useState<Tier[] | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const reload = async () => {
    try {
      const tRes = await sdk.fetch("/api/storefront/v1/membership/tiers");
      const tBody = await tRes.json() as { tiers: Tier[] };
      setTiers(tBody.tiers ?? []);
    } catch (e) { setError(String(e)); }
    const meRes = await portalFetch<MeResponse>("/api/storefront/v1/membership/me");
    if (meRes) {
      setAuthed(true);
      setMe(meRes);
    } else {
      setAuthed(false);
      setMe(null);
    }
  };

  useEffect(() => { void reload(); }, []);

  const subscribe = async (tierId: string) => {
    setError(null); setInfo(null); setBusy(tierId);
    try {
      const res = await portalFetch<{ membership: MyMembership; requiresPayment: boolean }>(
        "/api/storefront/v1/membership/subscribe",
        { method: "POST", body: JSON.stringify({ tierId }) },
      );
      if (!res) {
        setError("Du må være innlogget for å tegne medlemskap.");
      } else {
        setInfo(res.requiresPayment
          ? "Medlemskapet er reservert. Vi tar kontakt for å fullføre betaling."
          : "Medlemskapet er aktivert. Velkommen!");
        await reload();
      }
    } catch (e) { setError(String(e)); }
    finally { setBusy(null); }
  };

  const changeTier = async (toTierId: string) => {
    setError(null); setInfo(null); setBusy(toTierId);
    try {
      const res = await portalFetch<{ proration: { proratedAmountOre: number } }>(
        "/api/storefront/v1/membership/me/change-tier",
        { method: "POST", body: JSON.stringify({ toTierId }) },
      );
      if (res) {
        const ore = res.proration?.proratedAmountOre ?? 0;
        const label = ore > 0
          ? `Du belastes ${(ore / 100).toLocaleString("nb-NO")} kr ekstra for resten av perioden.`
          : ore < 0
            ? `Du får ${(Math.abs(ore) / 100).toLocaleString("nb-NO")} kr i kreditt mot neste faktura.`
            : "Bytte registrert uten ekstra kostnad.";
        setInfo(label);
        await reload();
      }
    } catch (e) { setError(String(e)); }
    finally { setBusy(null); }
  };

  const cancel = async () => {
    if (!window.confirm("Sikker på at du vil kansellere medlemskapet ved periode-slutt?")) return;
    setError(null); setInfo(null); setBusy("cancel");
    try {
      const res = await portalFetch("/api/storefront/v1/membership/me/cancel", {
        method: "POST", body: JSON.stringify({ atPeriodEnd: true }),
      });
      if (res) {
        setInfo("Kansellering registrert. Du beholder tilgangen ut perioden.");
        await reload();
      }
    } catch (e) { setError(String(e)); }
    finally { setBusy(null); }
  };

  return (
    <section data-testid="page-medlemskap">
      <h1>Medlemskap</h1>
      <p className="rt-muted">
        Velg pakken som passer deg. Du kan oppgradere, nedgradere eller kansellere når som helst.
      </p>

      {error && <div className="rt-error" data-testid="text-medlemskap-error">{error}</div>}
      {info && <div className="rt-card" data-testid="text-medlemskap-info" style={{ marginTop: 12 }}>{info}</div>}

      {authed && me?.membership && me.tier && (
        <div className="rt-card" style={{ marginTop: 16 }} data-testid="card-current-membership">
          <h3 style={{ marginTop: 0 }}>Ditt medlemskap</h3>
          <p>
            Du er <strong data-testid="text-current-tier-name">{me.tier.name}</strong>-medlem.{" "}
            Status: <span data-testid="text-current-status">{me.membership.status}</span>.
            {me.membership.currentPeriodEnd && (
              <> Neste fornyelse: {new Date(me.membership.currentPeriodEnd).toLocaleDateString("nb-NO")}.</>
            )}
            {me.membership.cancelAtPeriodEnd && (
              <> <em>Vil bli kansellert ved periode-slutt.</em></>
            )}
          </p>
          {!me.membership.cancelAtPeriodEnd && (
            <button
              data-testid="button-cancel-membership"
              className="rt-button"
              onClick={cancel}
              disabled={busy === "cancel"}
            >
              {busy === "cancel" ? "Avbestiller …" : "Kanseller medlemskap"}
            </button>
          )}
        </div>
      )}

      {!tiers ? (
        <div className="rt-card" style={{ marginTop: 16 }}>Laster …</div>
      ) : tiers.length === 0 ? (
        <div className="rt-card" style={{ marginTop: 16 }} data-testid="text-no-tiers">
          Vi har ikke åpnet for medlemskap her ennå.
        </div>
      ) : (
        <div className="rt-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 16, marginTop: 16 }}>
          {tiers.sort((a, b) => a.sortOrder - b.sortOrder).map((t) => {
            const isCurrent = me?.membership?.tierId === t.id;
            return (
              <div key={t.id} className="rt-card" data-testid={`card-tier-${t.slug}`}>
                <h3 style={{ marginTop: 0 }} data-testid={`text-tier-name-${t.slug}`}>{t.name}</h3>
                <div style={{ fontSize: "1.4em", fontWeight: 600 }} data-testid={`text-tier-price-${t.slug}`}>
                  {formatPrice(t.priceMinor, t.currency, t.billingInterval)}
                </div>
                {t.trialDays > 0 && (
                  <div className="rt-muted" style={{ fontSize: "0.9em", marginTop: 4 }}>
                    {t.trialDays} dagers gratis prøveperiode
                  </div>
                )}
                {t.description && <p style={{ marginTop: 8 }}>{t.description}</p>}
                {t.features && t.features.length > 0 && (
                  <ul
                    data-testid={`list-features-${t.slug}`}
                    style={{ listStyle: "none", padding: 0, marginTop: 10, fontSize: "0.9em" }}
                  >
                    {t.features.map((f) => {
                      const bool = isBoolTrue(f.value);
                      const label = featureLabel(f.key);
                      return (
                        <li
                          key={f.key}
                          data-testid={`feature-${t.slug}-${f.key}`}
                          style={{ display: "flex", alignItems: "baseline", gap: 6, padding: "2px 0" }}
                        >
                          <span aria-hidden="true" style={{ color: "#2f7a3d" }}>✓</span>
                          <span>
                            {label}
                            {!bool && <>: <strong>{f.value}</strong></>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div style={{ marginTop: 12 }}>
                  {authed === false ? (
                    <Link href="/min-side" data-testid={`link-login-${t.slug}`}>
                      <a className="rt-button">Logg inn for å tegne</a>
                    </Link>
                  ) : isCurrent ? (
                    <span className="rt-muted" data-testid={`text-current-${t.slug}`}>Ditt nåværende tier</span>
                  ) : me?.membership ? (
                    <button
                      data-testid={`button-change-tier-${t.slug}`}
                      className="rt-button"
                      onClick={() => changeTier(t.id)}
                      disabled={busy === t.id}
                    >
                      {busy === t.id ? "Bytter …" : "Bytt til dette"}
                    </button>
                  ) : (
                    <button
                      data-testid={`button-subscribe-${t.slug}`}
                      className="rt-button"
                      onClick={() => subscribe(t.id)}
                      disabled={busy === t.id}
                    >
                      {busy === t.id ? "Tegner …" : "Bli medlem"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
