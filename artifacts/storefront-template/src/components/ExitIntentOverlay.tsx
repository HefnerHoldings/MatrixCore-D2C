import { useState } from "react";
import { useExitIntent } from "@/hooks/useExitIntent";
import { useExitIntentConfig } from "@/hooks/useExitIntentConfig";
import { sdk } from "@/lib/sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { useAdminPreview } from "@/hooks/useAdminPreview";
import type { ExitIntentConfig, ConsentRequest } from "@matrixcore/storefront-sdk";

export type { ExitIntentConfig, ConsentRequest };

export const DEFAULT_EXIT_INTENT: ExitIntentConfig = {
  enabled: true,
  title: "Trenger du å tenke litt?",
  body: "Få 10 % rabatt-kode på e-post — eller la AI-assistenten svare på spørsmål.",
  kind: "discount",
  ctaLabel: "Send meg rabattkoden",
  discountCode: "TENK10",
  aiHandlerUrl: null,
  dismissLabel: "Nei takk",
};

export interface ExitIntentSubmitResult {
  /** Den admin-konfigurerte rabattkoden, returnert fra server. */
  code: string | null;
}

export interface ExitIntentOverlayProps {
  config?: ExitIntentConfig;
  forceOpen?: boolean;
  /**
   * Test-injeksjon for backend-kallet. Returnerer rabattkoden som server
   * bekreftet (eller null hvis ingen kode er konfigurert).
   */
  submitEmail?: (email: string, code: string | null) => Promise<ExitIntentSubmitResult>;
  /** Eksplisitt overstyring av admin-preview-modus. Default
   *  (undefined) leser `window.__MATRIXCORE__.adminPreview` via
   *  `useAdminPreview()`. Samme mønster som `CookieBanner`/`TrackingRoot`. */
  previewDisabled?: boolean;
}

async function defaultSubmitEmail(
  email: string,
  code: string | null,
): Promise<ExitIntentSubmitResult> {
  // Sender e-posten til /exit-intent/lead — server validerer, lagrer
  // marketing-samtykke i consent_log, og returnerer den admin-konfigurerte
  // rabattkoden tilbake. Vi lagrer bevisst INGEN PII (e-post/kode) i
  // localStorage; server-loggen er den autoritative kilden.
  const res = await sdk.submitExitIntentLead({ email, code });
  return { code: res.code };
}

export function ExitIntentOverlay({ config: configProp, forceOpen, submitEmail, previewDisabled }: ExitIntentOverlayProps = {}) {
  const fetched = useExitIntentConfig(
    configProp ? { loader: async () => configProp } : undefined,
  );
  const config = configProp ?? fetched.config;
  const adminPreview = useAdminPreview();
  const showDisabledBanner = previewDisabled ?? adminPreview;

  const [open, setOpen] = useState<boolean>(Boolean(forceOpen));
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useExitIntent(() => setOpen(true), { enabled: Boolean(config?.enabled) });

  // Når SDK-et returnerer `feature_disabled` for "exit_intent" viser vi
  // et FeatureOffBanner i admin-preview så pilot-redaktører ser at
  // funksjonen er av — sluttkunder får fortsatt ingenting.
  if (fetched.disabled && !configProp) {
    if (!showDisabledBanner) return null;
    return <FeatureOffBanner feature="exit_intent" />;
  }
  if (!config) return null;
  if (!config.enabled || !open) return null;

  const isDiscount = config.kind === "discount";

  async function onAccept() {
    setError(null);
    if (!config) return;
    if (config.kind === "ai" && config.aiHandlerUrl) {
      setAccepted("Tar deg til AI-assistenten …");
      try { window.location.assign(config.aiHandlerUrl); } catch { /* test-env */ }
      return;
    }
    if (isDiscount) {
      const trimmed = email.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
        setError("Vennligst skriv inn en gyldig e-postadresse.");
        return;
      }
      const requestCode = config.discountCode ?? null;
      setBusy(true);
      try {
        const result = await (submitEmail ?? defaultSubmitEmail)(trimmed, requestCode);
        const code = result.code ?? requestCode ?? "";
        setAccepted(
          code
            ? `Takk! Vi har sendt rabattkoden ${code} til ${trimmed}.`
            : `Takk! Vi sender deg en e-post med tilbudet snart.`,
        );
        if (code && navigator?.clipboard?.writeText) {
          void navigator.clipboard.writeText(code).catch(() => undefined);
        }
      } catch (e) {
        setError("Klarte ikke å registrere e-posten din. Prøv igjen om litt.");
        // eslint-disable-next-line no-console
        console.warn("ExitIntent submit failed", e);
      } finally {
        setBusy(false);
      }
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Exit-intent-tilbud"
      data-testid="overlay-exit-intent"
      style={{
        position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)",
        display: "grid", placeItems: "center", zIndex: 1100,
      }}
    >
      <div
        style={{
          background: "#fff", border: "1px solid #d9d9d9", borderRadius: 8,
          padding: "1.5rem", maxWidth: 420, width: "92%", boxShadow: "0 12px 32px rgba(0,0,0,0.18)",
        }}
      >
        <h2 data-testid="text-exit-intent-title" style={{ marginTop: 0 }}>{config.title}</h2>
        <p data-testid="text-exit-intent-body">{config.body}</p>
        {isDiscount && !accepted && (
          <input
            type="email"
            data-testid="input-exit-intent-email"
            placeholder="din@epost.no"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
            style={{ width: "100%", padding: "0.5rem", border: "1px solid #cbd5e1", borderRadius: 4, marginTop: 8 }}
          />
        )}
        {error && <p data-testid="text-exit-intent-error" style={{ color: "#b91c1c", margin: "8px 0 0" }}>{error}</p>}
        {accepted && <p data-testid="text-exit-intent-accepted" style={{ color: "#15803d" }}>{accepted}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
          <button type="button" data-testid="button-exit-intent-dismiss" onClick={() => setOpen(false)}>
            {config.dismissLabel ?? "Nei takk"}
          </button>
          <button type="button" data-testid="button-exit-intent-accept" onClick={onAccept} disabled={busy || Boolean(accepted)}>
            {busy ? "Sender …" : config.ctaLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
