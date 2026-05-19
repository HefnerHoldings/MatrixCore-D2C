// Task #2774 — "Send medlemskap som gave" på /min-side/gave.
//
// Innlogget kunde velger tier + periode, fyller inn mottaker og en
// hilsen, og oppretter en gave. POST /gift returnerer raden inkl.
// claimToken som vi viser tilbake (kunden kan kopiere lenken eller dele
// den direkte med mottakeren). For paid tiers er det meningen at admin
// senere binder PSP-betaling til giftId — her viser vi pris-preview
// slik at kunden vet hva det koster.

import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { sdk, FRONT_SLUG } from "@/lib/sdk";
import { portalFetch } from "@/lib/portalFetch";
import { createMembershipGiftsClient, type MembershipGiftView } from "@matrixcore/storefront-sdk";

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
}

interface PortalMe {
  customer: { id: string; email?: string | null };
}

function formatPrice(minor: number, currency: string): string {
  if (minor === 0) return "Gratis";
  const kr = (minor / 100).toLocaleString("nb-NO");
  return `${kr} ${currency}`;
}

function intervalLabel(interval: string): string {
  return interval === "year" ? "år" : interval === "month" ? "mnd" : interval;
}

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export default function MinSideGave() {
  const gifts = useMemo(() => createMembershipGiftsClient(portalFetch), []);
  const [tiers, setTiers] = useState<Tier[] | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tierId, setTierId] = useState("");
  const [periodsGranted, setPeriodsGranted] = useState(1);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<MembershipGiftView | null>(null);

  useEffect(() => {
    (async () => {
      const me = await portalFetch<PortalMe>("/api/customer-portal/me");
      setAuthed(Boolean(me));
      try {
        const tRes = await sdk.fetch("/api/storefront/v1/membership/tiers");
        const tBody = (await tRes.json()) as { tiers: Tier[] };
        const sorted = (tBody.tiers ?? []).slice().sort((a, b) => a.sortOrder - b.sortOrder);
        setTiers(sorted);
        if (sorted.length > 0 && !tierId) setTierId(sorted[0].id);
      } catch (e) {
        setError(String(e));
      }
    })();
    // tierId tilsiktet utelatt — vi setter den én gang etter første last.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tier = tiers?.find((t) => t.id === tierId) ?? null;
  const totalOre = tier ? tier.priceMinor * Math.max(1, periodsGranted) : 0;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await gifts.create({
        tierId,
        recipientEmail: recipientEmail.trim(),
        recipientName: recipientName.trim() || undefined,
        periodsGranted: Math.max(1, periodsGranted),
        message: message.trim() || undefined,
      });
      if (!r) {
        setError("Du må være innlogget for å sende en gave.");
        setAuthed(false);
      } else {
        setCreated(r.gift);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (authed === false) {
    return (
      <section data-testid="page-min-side-gave">
        <h1>Send medlemskap som gave</h1>
        <p data-testid="text-not-authed">
          Du må være innlogget for å sende en gave.{" "}
          <Link href="/min-side" data-testid="link-go-login"><a className="rt-button">Logg inn</a></Link>
        </p>
      </section>
    );
  }

  if (created) {
    const claimUrl = buildClaimUrl(created.claimToken);
    return (
      <section data-testid="page-min-side-gave">
        <h1>Gave opprettet</h1>
        <div className="rt-card" data-testid="card-gift-created">
          <p>
            Gaven er klar til {created.recipientName ? <strong>{created.recipientName}</strong> : "mottakeren"}{" "}
            (<span data-testid="text-gift-recipient">{created.recipientEmail}</span>).
          </p>
          {created.amountOre > 0 && (
            <p className="rt-muted" data-testid="text-gift-amount">
              Beløp: {formatPrice(created.amountOre, created.currency)}. Betaling fullføres separat — kontakt oss
              hvis du ikke har mottatt en PSP-lenke.
            </p>
          )}
          <p>
            Del denne lenken med mottakeren — den er bare gyldig så lenge gaven er ventende:
          </p>
          <div
            data-testid="text-gift-claim-url"
            style={{
              fontFamily: "monospace",
              background: "#f6f1e6",
              padding: 12,
              borderRadius: 6,
              wordBreak: "break-all",
              fontSize: "0.9rem",
            }}
          >
            {claimUrl}
          </div>
          <div style={{ marginTop: 16, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="rt-button"
              data-testid="button-copy-claim-url"
              onClick={() => { void navigator.clipboard?.writeText(claimUrl); }}
            >
              Kopiér lenke
            </button>
            <Link href="/min-side" data-testid="link-back-min-side">
              <a className="rt-button">Tilbake til Min side</a>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section data-testid="page-min-side-gave">
      <h1>Send medlemskap som gave</h1>
      <p className="rt-muted">
        Velg en pakke og hvor mange perioder du vil dekke, og vi sender mottakeren en innløsnings-lenke.{" "}
        <Link href="/min-side" data-testid="link-back-min-side">Tilbake til Min side</Link>.
      </p>

      {error && <div className="rt-error" data-testid="text-gift-error">{error}</div>}

      <form onSubmit={onSubmit} className="rt-card" style={{ marginTop: 16, display: "grid", gap: 12 }}>
        <label>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Pakke</div>
          {!tiers ? (
            <div className="rt-muted">Laster pakker …</div>
          ) : tiers.length === 0 ? (
            <div className="rt-muted" data-testid="text-no-tiers">Ingen pakker er tilgjengelige akkurat nå.</div>
          ) : (
            <select
              data-testid="select-gift-tier"
              value={tierId}
              onChange={(e) => setTierId(e.target.value)}
              required
              style={{ padding: "8px 10px", width: "100%" }}
            >
              {tiers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {formatPrice(t.priceMinor, t.currency)} / {intervalLabel(t.billingInterval)}
                </option>
              ))}
            </select>
          )}
        </label>

        <label>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Antall perioder</div>
          <input
            type="number"
            min={1}
            max={60}
            data-testid="input-gift-periods"
            value={periodsGranted}
            onChange={(e) => setPeriodsGranted(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
            style={{ padding: "8px 10px", width: 120 }}
            required
          />
          {tier && (
            <div className="rt-muted" style={{ fontSize: "0.85rem", marginTop: 4 }} data-testid="text-gift-price-preview">
              Pris: <strong>{formatPrice(totalOre, tier.currency)}</strong>
              {tier.priceMinor > 0 && periodsGranted > 1 && (
                <> ({periodsGranted} × {formatPrice(tier.priceMinor, tier.currency)})</>
              )}
            </div>
          )}
        </label>

        <label>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Mottakerens e-post</div>
          <input
            type="email"
            data-testid="input-gift-recipient-email"
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            required
            style={{ padding: "8px 10px", width: "100%", maxWidth: 360 }}
          />
        </label>

        <label>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Mottakerens navn (valgfritt)</div>
          <input
            type="text"
            data-testid="input-gift-recipient-name"
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            maxLength={200}
            style={{ padding: "8px 10px", width: "100%", maxWidth: 360 }}
          />
        </label>

        <label>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Hilsen (valgfritt)</div>
          <textarea
            data-testid="input-gift-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={1000}
            rows={4}
            style={{ padding: "8px 10px", width: "100%", maxWidth: 480 }}
          />
        </label>

        <div>
          <button
            type="submit"
            className="rt-button"
            data-testid="button-create-gift"
            disabled={busy || !tierId || !recipientEmail}
          >
            {busy ? "Oppretter …" : "Send gave"}
          </button>
        </div>
      </form>
    </section>
  );
}

function buildClaimUrl(token: string): string {
  const publicBase = env.VITE_STOREFRONT_PUBLIC_URL ?? "";
  const origin = publicBase || (typeof window !== "undefined" ? window.location.origin : "");
  const front = FRONT_SLUG ? `?front=${encodeURIComponent(FRONT_SLUG)}` : "";
  return `${origin}/min-side/medlemskap/gave/${encodeURIComponent(token)}${front}`;
}
