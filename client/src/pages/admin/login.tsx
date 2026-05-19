import { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Lock, User, AlertCircle, ArrowRight } from "lucide-react";
import { Link, useLocation } from "wouter";
import { queryClient } from "@/lib/queryClient";

interface AdminLoginProps {
  onLogin: () => void;
}

/**
 * Henter `?return=<encoded-path>` fra URL-en. Vi godtar kun interne
 * admin-paths (som starter med `/admin`) for å hindre open-redirect mot
 * eksterne mål.
 */
function readSafeReturnPath(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("return");
  if (!raw) return null;
  try {
    const decoded = decodeURIComponent(raw);
    if (!decoded.startsWith("/admin")) return null;
    if (decoded.startsWith("/admin/innlogging")) return null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * MatrixRain — lett kanvas-bakgrunn med fallende glyphs i slate-grønn.
 * Respekterer `prefers-reduced-motion` (renderer da ingenting), pauser
 * når dokumentet ikke er synlig, og bruker DPR-skalering for retina.
 * Holdes bevisst lav-kontrast slik at innloggingskortet alltid er lesbart.
 */
function MatrixRain() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let disposed = false;
    let drops: number[] = [];
    let columns = 0;
    const fontSize = 14;
    const glyphs = "01アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ";

    const resize = () => {
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      columns = Math.ceil(w / fontSize);
      drops = new Array(columns).fill(0).map(() => Math.random() * -50);
    };

    const draw = () => {
      if (disposed) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      // Trail-effekt: tegn en svak mørk overlay i stedet for å nullstille.
      ctx.fillStyle = "rgba(9, 9, 11, 0.08)";
      ctx.fillRect(0, 0, w, h);
      ctx.font = `${fontSize}px "JetBrains Mono", "Fira Code", monospace`;
      for (let i = 0; i < drops.length; i++) {
        const ch = glyphs[Math.floor(Math.random() * glyphs.length)];
        const x = i * fontSize;
        const y = drops[i] * fontSize;
        // Hode på dryppet er litt lysere/grønnere.
        const isHead = Math.random() > 0.975;
        ctx.fillStyle = isHead ? "rgba(148, 163, 184, 0.55)" : "rgba(71, 85, 105, 0.35)";
        ctx.fillText(ch, x, y);
        if (y > h && Math.random() > 0.97) {
          drops[i] = 0;
        } else {
          drops[i] += 1;
        }
      }
      raf = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      } else if (!raf && !disposed) {
        raf = requestAnimationFrame(draw);
      }
    };

    resize();
    raf = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 opacity-60"
    />
  );
}

/**
 * Leser `?sso_error=<kode>` fra URL og oversetter til en lesbar melding på
 * norsk. Brukes når ACS-callback eller initiate-redirect-en sender brukeren
 * tilbake hit etter en mislykket SSO-runde.
 */
function readSsoError(): string | null {
  if (typeof window === "undefined") return null;
  const code = new URLSearchParams(window.location.search).get("sso_error");
  if (!code) return null;
  const map: Record<string, string> = {
    invalid_email: "Ugyldig e-post for SSO.",
    not_configured: "Ingen SSO er konfigurert for dette domenet.",
    invalid_relay: "SSO-økten utløp eller var ugyldig. Prøv på nytt.",
    config_missing: "SSO-konfigurasjonen er fjernet eller deaktivert.",
    invalid_response: "IdP-svaret kunne ikke leses.",
    missing_response: "Mangler SAML-svar fra IdP.",
    no_signature: "SAML-svaret manglet signatur.",
    signature_invalid: "SAML-signaturen var ugyldig.",
    missing_email: "IdP returnerte ingen e-postadresse.",
    domain_mismatch: "E-posten fra IdP matcher ikke domenet i konfigurasjonen.",
    ip_not_allowed: "Påloggingen ble blokkert av IP-allowlist.",
    "2fa_required": "Denne kontoen krever 2FA — SSO uten 2FA er blokkert.",
    unknown_user: "Brukeren finnes ikke, og auto-provisjonering er av.",
    user_inactive: "Brukerkontoen er deaktivert.",
    server_error: "Det oppsto en feil på serveren. Prøv igjen.",
    verify_failed: "SAML-svaret kunne ikke verifiseres.",
    not_yet_valid: "SAML-svaret er ennå ikke gyldig.",
    expired: "SAML-svaret er utløpt.",
    encrypted_assertion_unsupported:
      "Krypterte SAML-assertions er ikke støttet ennå.",
  };
  return map[code] ?? `SSO-feil: ${code}`;
}

export default function AdminLogin({ onLogin }: AdminLoginProps) {
  const { t } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(() => readSsoError() ?? "");
  const [isLoading, setIsLoading] = useState(false);
  const [, setLocation] = useLocation();

  // SSO-modus: viser bare e-post-felt og sender bruker til IdP.
  const [ssoMode, setSsoMode] = useState(false);
  const [ssoEmail, setSsoEmail] = useState("");
  const [ssoBusy, setSsoBusy] = useState(false);

  const handleSsoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!ssoEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ssoEmail)) {
      setError("Ugyldig e-postadresse.");
      return;
    }
    setSsoBusy(true);
    try {
      // Sjekk at SSO er konfigurert for domenet før vi sender bruker bort.
      const r = await fetch(
        `/api/auth/sso/lookup?email=${encodeURIComponent(ssoEmail)}`,
      );
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.available) {
        setError("Ingen SSO er konfigurert for dette domenet.");
        setSsoBusy(false);
        return;
      }
      const ret = readSafeReturnPath() ?? "/admin";
      const url =
        `/api/auth/sso/initiate?email=${encodeURIComponent(ssoEmail)}` +
        `&return=${encodeURIComponent(ret)}`;
      window.location.assign(url);
    } catch (err) {
      setError("Kunne ikke starte SSO-pålogging.");
      setSsoBusy(false);
    }
  };

  useEffect(() => {
    let meta = document.querySelector('meta[name="robots"]');
    const original = meta?.getAttribute("content") || null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "robots");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", "noindex, nofollow");
    return () => {
      if (original) {
        meta!.setAttribute("content", original);
      } else {
        meta!.remove();
      }
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        // Tving bort cachet "ikke-pålogget"-tilstand fra useAdminMe
        // før vi navigerer videre — ellers ser shellet en stund tilbake
        // på den gamle 401-svar.
        await queryClient.invalidateQueries({ queryKey: ["/api/admin/me"] });
        await queryClient.invalidateQueries({ queryKey: ["/api/admin/session"] });
        onLogin();
        const target = readSafeReturnPath() ?? "/admin";
        setLocation(target);
      } else {
        setError(data.error || t("auth.login.errorDefault"));
      }
    } catch (err) {
      setError(t("auth.login.errorGeneric"));
    } finally {
      setIsLoading(false);
    }
  };

  // MatrixCORE-hub-farge fra ACCENTS/HUBS i _shell.tsx
  const matrixSlate = "#94A3B8";
  const matrixEmerald = "#10B981";

  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-950 text-zinc-200 font-sans">
      {/* Bakgrunns-grid (alltid synlig) + kanvas-rain (skjules ved reduced-motion) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          backgroundImage:
            "linear-gradient(rgba(148,163,184,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.04) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />
      <MatrixRain />
      {/* Vignett rundt kortet for fokus */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            "radial-gradient(ellipse 60% 50% at 50% 50%, transparent 0%, rgba(9,9,11,0.85) 100%)",
        }}
      />

      {/* Topp-strip — etterlikner MatrixCORE-shellets statuslinje */}
      <div className="relative z-10 flex items-center justify-between px-4 sm:px-6 py-3 border-b border-white/[0.06] bg-zinc-950/60 backdrop-blur">
        <div className="flex items-center gap-2 text-[10px] font-mono tracking-[0.2em] uppercase text-zinc-500">
          <span
            aria-hidden
            className="inline-block w-1.5 h-1.5 rounded-full animate-pulse"
            style={{ background: matrixEmerald, boxShadow: `0 0 8px ${matrixEmerald}` }}
          />
          <span data-testid="text-terminal-status">{t("auth.login.terminalStatus")}</span>
          <span className="text-zinc-700">·</span>
          <span data-testid="text-terminal-ready" style={{ color: matrixEmerald }}>
            {t("auth.login.terminalReady")}
          </span>
        </div>
        <div className="text-[10px] font-mono tracking-[0.2em] uppercase text-zinc-500">
          <span data-testid="text-terminal-node">{t("auth.login.terminalNode")}</span>
        </div>
      </div>

      {/* Innholds-flate */}
      <div className="relative z-10 flex items-center justify-center px-4 py-12 min-h-[calc(100vh-49px)]">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          className="w-full max-w-md"
        >
          {/* Brand-hatt over kortet */}
          <div className="mb-6 flex items-center gap-3">
            <div
              aria-hidden
              className="w-9 h-9 rounded-md flex items-center justify-center border border-white/[0.08] bg-white/[0.02]"
              style={{ boxShadow: `inset 0 0 12px rgba(148,163,184,0.08)` }}
            >
              <span
                className="font-mono text-[15px] font-semibold"
                style={{ color: matrixSlate }}
              >
                M
              </span>
            </div>
            <div>
              <Link href="/">
                <h1 className="font-mono text-[13px] tracking-[0.25em] uppercase text-zinc-300 hover:text-white transition-colors cursor-pointer">
                  <span style={{ color: matrixSlate }}>{t("auth.login.brand")}</span>
                  <span className="text-zinc-600 mx-1.5">/</span>
                  <span>{t("auth.login.adminSuffix")}</span>
                </h1>
              </Link>
              <p className="text-[11px] font-mono tracking-wide text-zinc-500 mt-0.5">
                {t("auth.login.subtitle")}
              </p>
            </div>
          </div>

          {/* Selve terminalkortet */}
          <div
            className="relative rounded-md border border-white/[0.08] bg-zinc-900/70 backdrop-blur-sm overflow-hidden"
            style={{ boxShadow: "0 30px 60px -20px rgba(0,0,0,0.7), 0 0 0 1px rgba(148,163,184,0.04) inset" }}
          >
            {/* Hjørne-merke (kant-tegninger) */}
            <span aria-hidden className="absolute left-0 top-0 w-3 h-px bg-white/20" />
            <span aria-hidden className="absolute left-0 top-0 w-px h-3 bg-white/20" />
            <span aria-hidden className="absolute right-0 top-0 w-3 h-px bg-white/20" />
            <span aria-hidden className="absolute right-0 top-0 w-px h-3 bg-white/20" />
            <span aria-hidden className="absolute left-0 bottom-0 w-3 h-px bg-white/20" />
            <span aria-hidden className="absolute left-0 bottom-0 w-px h-3 bg-white/20" />
            <span aria-hidden className="absolute right-0 bottom-0 w-3 h-px bg-white/20" />
            <span aria-hidden className="absolute right-0 bottom-0 w-px h-3 bg-white/20" />

            {/* Tittel-strip i kortet */}
            <div className="flex items-center justify-between px-5 py-2.5 border-b border-white/[0.06] bg-white/[0.02]">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500/70" aria-hidden />
                <span className="w-2 h-2 rounded-full bg-amber-500/70" aria-hidden />
                <span className="w-2 h-2 rounded-full bg-emerald-500/70" aria-hidden />
              </div>
              <div className="text-[9px] font-mono tracking-[0.25em] uppercase text-zinc-600">
                auth.handshake
              </div>
            </div>

            <form
              onSubmit={ssoMode ? handleSsoSubmit : handleSubmit}
              action={ssoMode ? "/api/auth/sso/initiate" : "/api/admin/login"}
              method={ssoMode ? "GET" : "POST"}
              className="p-6 sm:p-7 space-y-5"
            >
              {error && (
                <div
                  className="flex items-start gap-2.5 px-3 py-2.5 rounded-md border border-rose-500/30 bg-rose-500/5 text-rose-200 text-[12.5px]"
                  data-testid="text-login-error"
                  role="alert"
                >
                  <AlertCircle size={14} aria-hidden="true" focusable="false" className="mt-0.5 shrink-0 text-rose-400" />
                  <span className="font-mono">{error}</span>
                </div>
              )}

              {ssoMode ? (
                <div>
                  <label
                    htmlFor="sso-email"
                    className="flex items-center gap-2 text-[10px] font-mono tracking-[0.2em] uppercase text-zinc-500 mb-2"
                  >
                    <span className="text-zinc-600">▸</span>
                    E-postadresse
                  </label>
                  <div className="relative group">
                    <User
                      size={14}
                      aria-hidden="true"
                      focusable="false"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 group-focus-within:text-slate-300 transition-colors"
                    />
                    <input
                      id="sso-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={ssoEmail}
                      onChange={(e) => setSsoEmail(e.target.value)}
                      className="w-full h-10 pl-9 pr-3 rounded-md bg-zinc-950/60 border border-white/[0.08] font-mono text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-slate-400/40 focus:bg-zinc-950/80 focus:ring-2 focus:ring-slate-400/10 transition-all"
                      placeholder="navn@firma.no"
                      required
                      data-testid="input-sso-email"
                    />
                  </div>
                  <p className="mt-2 text-[10.5px] font-mono text-zinc-500">
                    Vi finner riktig SSO-leverandør basert på e-post-domenet.
                  </p>
                </div>
              ) : (
              <>
              <div>
                <label
                  htmlFor="admin-username"
                  className="flex items-center gap-2 text-[10px] font-mono tracking-[0.2em] uppercase text-zinc-500 mb-2"
                >
                  <span className="text-zinc-600">▸</span>
                  {t("auth.login.username")}
                </label>
                <div className="relative group">
                  <User
                    size={14}
                    aria-hidden="true"
                    focusable="false"
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 group-focus-within:text-slate-300 transition-colors"
                  />
                  <input
                    id="admin-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full h-10 pl-9 pr-3 rounded-md bg-zinc-950/60 border border-white/[0.08] font-mono text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-slate-400/40 focus:bg-zinc-950/80 focus:ring-2 focus:ring-slate-400/10 transition-all"
                    placeholder={t("auth.login.usernamePlaceholder")}
                    required
                    data-testid="input-username"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="flex items-center gap-2 text-[10px] font-mono tracking-[0.2em] uppercase text-zinc-500 mb-2"
                >
                  <span className="text-zinc-600">▸</span>
                  {t("auth.login.password")}
                </label>
                <div className="relative group">
                  <Lock
                    size={14}
                    aria-hidden="true"
                    focusable="false"
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 group-focus-within:text-slate-300 transition-colors"
                  />
                  <input
                    id="admin-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-10 pl-9 pr-3 rounded-md bg-zinc-950/60 border border-white/[0.08] font-mono text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-slate-400/40 focus:bg-zinc-950/80 focus:ring-2 focus:ring-slate-400/10 transition-all"
                    placeholder={t("auth.login.passwordPlaceholder")}
                    required
                    data-testid="input-password"
                  />
                </div>
              </div>
              </>
              )}

              <button
                type="submit"
                disabled={ssoMode ? ssoBusy : isLoading}
                className="group relative w-full h-11 rounded-md font-mono text-[12px] tracking-[0.2em] uppercase text-zinc-950 transition-all disabled:opacity-60 disabled:cursor-not-allowed overflow-hidden"
                style={{
                  background: `linear-gradient(180deg, ${matrixSlate} 0%, #7e8a9a 100%)`,
                  boxShadow: `0 0 0 1px rgba(148,163,184,0.4), 0 8px 24px -8px ${matrixSlate}55`,
                }}
                data-testid="button-login"
              >
                <span className="relative z-10 flex items-center justify-center gap-2">
                  {ssoMode
                    ? ssoBusy
                      ? "Sender til IdP…"
                      : "Fortsett til IdP"
                    : isLoading
                      ? t("auth.login.loggingIn")
                      : t("auth.login.logIn")}
                  {!(ssoMode ? ssoBusy : isLoading) && (
                    <ArrowRight size={14} aria-hidden="true" focusable="false" className="transition-transform group-hover:translate-x-0.5" />
                  )}
                </span>
                <span
                  aria-hidden
                  className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  style={{
                    background: `linear-gradient(180deg, #a8b4c2 0%, ${matrixSlate} 100%)`,
                  }}
                />
              </button>

              {/* SSO-toggle */}
              <div className="pt-1">
                <div className="relative flex items-center my-1">
                  <span className="flex-1 h-px bg-white/[0.06]" />
                  <span className="px-2 text-[9px] font-mono tracking-[0.25em] uppercase text-zinc-600">
                    eller
                  </span>
                  <span className="flex-1 h-px bg-white/[0.06]" />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setSsoMode((v) => !v);
                  }}
                  className="w-full h-10 mt-2 rounded-md font-mono text-[11.5px] tracking-[0.2em] uppercase text-zinc-300 bg-white/[0.02] border border-white/[0.08] hover:bg-white/[0.05] hover:text-white transition-colors"
                  data-testid="button-toggle-sso"
                >
                  {ssoMode ? "Bruk brukernavn og passord" : "Logg inn med SSO"}
                </button>
              </div>

              {/* Status-fot under skjemaet */}
              <div className="pt-2 flex items-center justify-between text-[10px] font-mono tracking-wider text-zinc-600">
                <div className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="inline-block w-1 h-1 rounded-full"
                    style={{ background: matrixEmerald, boxShadow: `0 0 6px ${matrixEmerald}` }}
                  />
                  <span data-testid="text-session-encrypted">
                    {t("auth.login.sessionEncrypted")}
                  </span>
                </div>
                <span className="tabular-nums">TLS 1.3</span>
              </div>
            </form>
          </div>

          {/* Tilbake-til-forside lenke */}
          <div className="mt-6 text-center">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-[11px] font-mono tracking-[0.2em] uppercase text-zinc-500 hover:text-zinc-200 transition-colors"
              data-testid="link-back-to-front"
            >
              <span aria-hidden>←</span>
              {t("auth.login.backToFront")}
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
