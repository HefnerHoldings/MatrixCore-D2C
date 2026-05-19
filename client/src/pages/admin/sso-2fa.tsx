import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import QRCode from "qrcode";
import { AlertCircle, ShieldCheck } from "lucide-react";
import { queryClient } from "@/lib/queryClient";

interface StatusResponse {
  email: string;
  displayName: string | null;
  provider: string | null;
  enrolled: boolean;
  enrolment: { otpauthUrl: string; secret: string } | null;
  expiresAt: number;
}

/**
 * Task #2695 — Side for 2FA-steg-opp etter SSO-pålogging.
 *
 * Forutsetter at `/api/auth/sso/callback` har satt `req.session.pendingSso`
 * fordi IdP-konfigurasjonen har `force2fa=true`. Her henter vi pending-
 * statusen, viser QR-kode for enrolment hvis brukeren ikke har TOTP fra
 * før, og sender koden tilbake til `/api/auth/sso/2fa/verify`. Ved
 * suksess redirecter vi til returnPath som ble bundet til pending-state-en.
 */
export default function SsoTwoFactorPage() {
  const [, setLocation] = useLocation();
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetch("/api/auth/sso/2fa/status", { credentials: "include" });
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          if (!alive) return;
          if (j?.error === "no_pending" || j?.error === "expired") {
            setLocation("/admin/innlogging?sso_error=invalid_relay");
            return;
          }
          setError(j?.error || "Kunne ikke laste 2FA-status.");
          return;
        }
        const j = (await r.json()) as StatusResponse;
        if (!alive) return;
        setStatus(j);
        if (j.enrolment) {
          try {
            const url = await QRCode.toDataURL(j.enrolment.otpauthUrl, { margin: 1, width: 220 });
            if (alive) setQrDataUrl(url);
          } catch {
            /* QR-rendring er ikke kritisk — secret vises også som tekst */
          }
        }
      } catch (err) {
        if (alive) setError("Kunne ikke kontakte serveren.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [setLocation]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleaned)) {
      setError("Koden må være 6 sifre.");
      return;
    }
    setSubmitting(true);
    try {
      const r = await fetch("/api/auth/sso/2fa/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cleaned }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.success) {
        const map: Record<string, string> = {
          invalid_code: "Feil kode. Prøv igjen.",
          invalid_code_format: "Koden må være 6 sifre.",
          expired: "Steg-opp utløp. Logg inn på nytt.",
          no_pending: "Steg-opp utløp. Logg inn på nytt.",
          not_enrolled: "Kontoen er ikke enrolled enda. Last siden på nytt.",
          user_missing: "Brukeren finnes ikke lenger.",
          server_error: "Serverfeil. Prøv igjen.",
        };
        setError(map[j?.error] ?? j?.error ?? "Verifisering feilet.");
        if (j?.error === "expired" || j?.error === "no_pending") {
          setTimeout(() => setLocation("/admin/innlogging?sso_error=invalid_relay"), 1500);
        }
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/me"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/session"] });
      const dest = typeof j.redirectTo === "string" && j.redirectTo.startsWith("/admin") ? j.redirectTo : "/admin";
      setLocation(dest);
    } catch (err) {
      setError("Kunne ikke kontakte serveren.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    try {
      await fetch("/api/auth/sso/2fa/cancel", { method: "POST", credentials: "include" });
    } catch {
      /* ignorer — vi navigerer uansett */
    }
    setLocation("/admin/innlogging");
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-200 font-sans flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <div className="w-9 h-9 rounded-md flex items-center justify-center border border-white/[0.08] bg-white/[0.02]">
            <ShieldCheck size={18} className="text-emerald-400" aria-hidden />
          </div>
          <div>
            <h1 className="font-mono text-[13px] tracking-[0.25em] uppercase text-zinc-300">
              MatrixCORE / 2FA-bekreftelse
            </h1>
            <p className="text-[11px] font-mono tracking-wide text-zinc-500 mt-0.5">
              SSO-pålogging krever ekstra steg
            </p>
          </div>
        </div>

        <div className="rounded-md border border-white/[0.08] bg-zinc-900/70 backdrop-blur-sm p-6 space-y-5">
          {loading && (
            <div className="text-[12.5px] font-mono text-zinc-400" data-testid="text-loading">
              Laster…
            </div>
          )}

          {error && (
            <div
              className="flex items-start gap-2.5 px-3 py-2.5 rounded-md border border-rose-500/30 bg-rose-500/5 text-rose-200 text-[12.5px]"
              role="alert"
              data-testid="text-2fa-error"
            >
              <AlertCircle size={14} className="mt-0.5 shrink-0 text-rose-400" aria-hidden />
              <span className="font-mono">{error}</span>
            </div>
          )}

          {status && (
            <>
              <div className="text-[12px] font-mono text-zinc-400" data-testid="text-2fa-account">
                Konto:{" "}
                <span className="text-zinc-200">{status.displayName || status.email}</span>
                {status.provider && (
                  <span className="text-zinc-600"> · via {status.provider}</span>
                )}
              </div>

              {status.enrolment && (
                <div className="space-y-3">
                  <p className="text-[12px] text-zinc-400 font-mono leading-relaxed">
                    Skann QR-koden i en autentisator-app (Google Authenticator,
                    1Password, Authy) og skriv inn 6-siffer-koden under. Du
                    aktiverer 2FA i samme steg.
                  </p>
                  {qrDataUrl ? (
                    <div className="flex justify-center bg-white p-3 rounded-md">
                      <img
                        src={qrDataUrl}
                        alt="TOTP QR-kode"
                        width={220}
                        height={220}
                        data-testid="img-totp-qr"
                      />
                    </div>
                  ) : (
                    <div className="text-[11px] font-mono text-zinc-500">
                      (Klarte ikke tegne QR — bruk secret-koden manuelt.)
                    </div>
                  )}
                  <div className="text-[10.5px] font-mono text-zinc-500 break-all">
                    Secret:{" "}
                    <span className="text-zinc-300" data-testid="text-totp-secret">
                      {status.enrolment.secret}
                    </span>
                  </div>
                </div>
              )}

              {status.enrolled && (
                <p className="text-[12px] text-zinc-400 font-mono">
                  Skriv inn 6-siffer-koden fra din autentisator-app.
                </p>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="totp-code"
                    className="block text-[10px] font-mono tracking-[0.2em] uppercase text-zinc-500 mb-2"
                  >
                    Kode
                  </label>
                  <input
                    id="totp-code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ""))}
                    className="w-full h-11 px-3 rounded-md bg-zinc-950/60 border border-white/[0.08] font-mono text-center text-[20px] tracking-[0.5em] text-zinc-100 focus:outline-none focus:border-emerald-400/40 focus:ring-2 focus:ring-emerald-400/10"
                    placeholder="123456"
                    required
                    data-testid="input-totp-code"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 disabled:cursor-not-allowed text-zinc-950 font-mono text-[12px] tracking-[0.2em] uppercase transition-colors"
                  data-testid="button-verify-totp"
                >
                  {submitting ? "Verifiserer…" : "Bekreft og logg inn"}
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="w-full text-[11px] font-mono text-zinc-500 hover:text-zinc-300"
                  data-testid="button-cancel-2fa"
                >
                  Avbryt og gå tilbake til innlogging
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
