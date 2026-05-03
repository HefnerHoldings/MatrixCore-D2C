// Task #787 — Verve-bilde-kort på Takk-side + Portal.
//
// Komponenten viser et server-rendret PNG-kort + delings-knapper. På
// mobil bruker vi `navigator.share` (native share-sheet); på desktop
// faller vi tilbake til kopier-link, e-post og WhatsApp-lenke.
//
// Vi henter share-payload fra `/api/storefront/v1/referral/share-payload`
// for å holde tekst-formuleringene serverstyrt — da kan markedsføring
// endre meldingen uten frontend-deploy.
//
// Task #806 — Hver delings-knapp fyrer en `referral_share_clicked`-
// hendelse mot `/tracking/event` med kanal (native|copy|whatsapp|sms|
// email|instagram). Tellerne lagres serverside og brukes i admin-
// rapporten for å se hvilke kanaler som faktisk konverterer.

import { useEffect, useState, useMemo, useCallback } from "react";

export interface ReferralShareCardProps {
  /** Verve-koden som skal vises og deles. */
  code: string;
  /** Kundens fornavn (vises i overskriften — valgfritt). */
  firstName?: string | null;
  /** Override for API-base, brukes kun i preview/mockup. */
  apiBase?: string;
  /** Compact mode (mindre margins) — brukes i Portal. */
  compact?: boolean;
}

interface SharePayload {
  code: string;
  url: string;
  title: string;
  body: string;
  imageUrl: string;
}

const NATIVE_SHARE_AVAILABLE =
  typeof navigator !== "undefined" &&
  typeof (navigator as Navigator & { share?: unknown }).share === "function";

export function ReferralShareCard({
  code,
  firstName,
  apiBase = "/api/storefront/v1",
  compact = false,
}: ReferralShareCardProps) {
  const trimmedCode = code.trim().toUpperCase();
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  // Task #806 — beacon-stil tracking-kall. Bruker `keepalive: true` så
  // requesten ikke kanselleres ved navigasjon (f.eks. når brukeren
  // åpner mailto:/sms:-link), og svelger feil — tracking skal aldri
  // blokkere selve delingen.
  const trackShareClicked = useCallback(
    (channel: "native" | "copy" | "whatsapp" | "sms" | "email" | "instagram") => {
      try {
        void fetch(`${apiBase}/tracking/event`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          keepalive: true,
          body: JSON.stringify({
            eventName: "referral_share_clicked",
            url: typeof window !== "undefined" ? window.location.pathname : null,
            payload: { code: trimmedCode, channel },
          }),
        }).catch(() => {});
      } catch {
        /* tracking er best-effort */
      }
    },
    [apiBase, trimmedCode],
  );

  const cardUrl = useMemo(() => {
    const qs = new URLSearchParams({ v: trimmedCode });
    if (firstName) qs.set("name", firstName);
    return `${apiBase}/referral/card/${encodeURIComponent(trimmedCode)}.png?${qs.toString()}`;
  }, [trimmedCode, firstName, apiBase]);

  useEffect(() => {
    if (!trimmedCode) return;
    const qs = new URLSearchParams({ code: trimmedCode });
    if (firstName) qs.set("name", firstName);
    let cancelled = false;
    fetch(`${apiBase}/referral/share-payload?${qs.toString()}`, {
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        if (!cancelled) setPayload(data as SharePayload);
      })
      .catch((e) => {
        if (!cancelled) setShareError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [trimmedCode, firstName, apiBase]);

  async function nativeShare() {
    if (!payload) return;
    const nav = navigator as Navigator & {
      share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
    };
    if (!nav.share) return;
    trackShareClicked("native");
    try {
      await nav.share({ title: payload.title, text: payload.body, url: payload.url });
    } catch (e) {
      // Bruker kan avbryte share-sheetet — ikke en faktisk feil.
      if ((e as { name?: string }).name !== "AbortError") {
        setShareError(e instanceof Error ? e.message : String(e));
      }
    }
  }

  async function copyLink() {
    if (!payload) return;
    trackShareClicked("copy");
    try {
      await navigator.clipboard.writeText(payload.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      setShareError(e instanceof Error ? e.message : String(e));
    }
  }

  function whatsappHref(): string {
    if (!payload) return "#";
    const text = `${payload.body}\n${payload.url}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  function emailHref(): string {
    if (!payload) return "#";
    const subject = encodeURIComponent(payload.title);
    const body = encodeURIComponent(`${payload.body}\n\n${payload.url}`);
    return `mailto:?subject=${subject}&body=${body}`;
  }

  function smsHref(): string {
    if (!payload) return "#";
    return `sms:?&body=${encodeURIComponent(`${payload.body} ${payload.url}`)}`;
  }

  // Instagram-Story har ingen Web Share Target på desktop. På mobil
  // prøver vi `instagram-stories://share`-deep-linken (åpner Instagram
  // Story-camera med media); hvis den ikke finnes (desktop / app
  // ikke installert), faller vi tilbake til å laste ned PNG-en så
  // brukeren kan poste manuelt.
  async function shareInstagramStory() {
    if (!payload) return;
    const a = document.createElement("a");
    a.href = payload.imageUrl;
    a.download = `verve-${trimmedCode}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    const isMobile = /iPhone|iPad|Android/i.test(
      typeof navigator !== "undefined" ? navigator.userAgent : "",
    );
    if (isMobile) {
      const t = setTimeout(() => {
        window.location.href = "instagram-stories://share?source_application=matrixcore";
      }, 250);
      window.addEventListener("blur", () => clearTimeout(t), { once: true });
    }
  }

  const padding = compact ? 12 : 18;

  return (
    <section
      data-testid="referral-share-card"
      data-code={trimmedCode}
      style={{
        marginTop: compact ? 8 : 16,
        padding,
        border: "1px solid #e5e5e5",
        borderRadius: 10,
        background: "#fafaf8",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <header style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <strong data-testid="text-referral-heading" style={{ fontSize: compact ? 14 : 16 }}>
          Inviter en venn — gi 100 kr, få 100 kr
        </strong>
        <span data-testid="text-referral-code" style={{ fontSize: 12, color: "#666", fontFamily: "monospace" }}>
          {trimmedCode}
        </span>
      </header>

      <img
        src={cardUrl}
        alt={`Verve-kort for ${trimmedCode}`}
        data-testid="img-referral-card"
        style={{
          width: "100%",
          maxWidth: 480,
          height: "auto",
          borderRadius: 8,
          background: "#ececec",
          display: "block",
        }}
        loading="lazy"
      />

      <div
        data-testid="referral-share-actions"
        style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
      >
        {NATIVE_SHARE_AVAILABLE && payload && (
          <button
            type="button"
            data-testid="button-share-native"
            onClick={nativeShare}
            style={primaryBtn}
          >
            Del med en venn
          </button>
        )}
        <button
          type="button"
          data-testid="button-share-copy"
          onClick={copyLink}
          disabled={!payload}
          style={secondaryBtn}
        >
          {copied ? "Kopiert ✓" : "Kopier link"}
        </button>
        <a
          data-testid="link-share-whatsapp"
          href={whatsappHref()}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackShareClicked("whatsapp")}
          style={secondaryBtn as React.CSSProperties}
        >
          WhatsApp
        </a>
        <a
          data-testid="link-share-sms"
          href={smsHref()}
          onClick={() => trackShareClicked("sms")}
          style={secondaryBtn as React.CSSProperties}
        >
          SMS
        </a>
        <a
          data-testid="link-share-email"
          href={emailHref()}
          onClick={() => trackShareClicked("email")}
          style={secondaryBtn as React.CSSProperties}
        >
          E-post
        </a>
        <button
          type="button"
          data-testid="button-share-instagram"
          onClick={() => {
            trackShareClicked("instagram");
            void shareInstagramStory();
          }}
          disabled={!payload}
          style={secondaryBtn}
        >
          Instagram Story
        </button>
      </div>

      {shareError && (
        <p data-testid="text-share-error" style={{ fontSize: 11, color: "#a33", margin: 0 }}>
          Kunne ikke dele: {shareError}
        </p>
      )}
      <p style={{ fontSize: 11, color: "#888", margin: 0 }}>
        Vennen får 100 kr i kreditt på sitt første kjøp. Du får 100 kr når
        ordren er fullført.
      </p>
    </section>
  );
}

const primaryBtn: React.CSSProperties = {
  background: "#1c4f3a",
  color: "white",
  border: 0,
  padding: "8px 14px",
  borderRadius: 6,
  fontWeight: 600,
  fontSize: 13,
  cursor: "pointer",
  textDecoration: "none",
};

const secondaryBtn: React.CSSProperties = {
  background: "white",
  color: "#1c4f3a",
  border: "1px solid #1c4f3a",
  padding: "8px 14px",
  borderRadius: 6,
  fontSize: 13,
  fontWeight: 500,
  cursor: "pointer",
  textDecoration: "none",
};
