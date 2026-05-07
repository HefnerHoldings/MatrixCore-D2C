// Task #575 — Admin-flate: "Storefront deployment-konfig" under
// MatrixCore → MULTI-FRONT.
//
// Lar drift bytte hvilken admin-URL Royal-Tan-fronten prater med, fra UI-en
// (uten å SSH-e inn i deployment-targetet). Viser:
//
//   1. Live-status fra storefront-prosessen (`/config.json` + `/healthz`)
//      hvis `STOREFRONT_PUBLIC_URL` er satt på server-en.
//   2. Form for ny `adminBaseUrl` + `frontSlug` (+ valgfri `distDir`).
//   3. "Test forbindelse" som server-side fetch-er
//      `<adminBaseUrl>/api/storefront/v1/capabilities`.
//   4. Sist endret av/når + audit-historikk.
//   5. Eksplisitt restart-bekreftelse — etter "Lagre" må drift bekrefte at
//      storefront-deploymenten er restartet før banneren forsvinner.
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Save,
  Wifi,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  RotateCw,
  AlertTriangle,
  Info,
  HeartPulse,
  Zap,
  Mail,
  Phone,
  Trash2,
  Plus,
  Bell,
} from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ACCENTS, NerveShell, matrixcoreNav, Card, StatusPill } from "./_shell";
import {
  EMPTY_STOREFRONT_DEPLOY_CONFIG,
  EMPTY_STOREFRONT_HEALTH_CONFIG,
  type StorefrontDeployConfig,
  type StorefrontHealthConfig,
  type StorefrontEscalationContact,
} from "@shared/schema/fronts";

import { useTranslation } from "react-i18next";
interface DraftEscalationContact {
  id: string;
  name: string;
  email: string;
  phone: string;
}

function makeContactId(): string {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const accent = ACCENTS.cyan;

interface AuditEvent {
  id: string;
  action: string;
  adminUser: string | number | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

interface ProbeResult {
  ok: boolean;
  url: string;
  config: { baseUrl: string | null; frontSlug: string | null } | null;
  health: Record<string, unknown> | null;
  error: string | null;
}

interface TestResult {
  ok: boolean;
  url: string;
  status: number | null;
  ms: number | null;
  body: unknown;
  error: string | null;
}

interface HealthEffective {
  enabled: boolean;
  intervalMinutes: number;
  failureThreshold: number;
  envOverrides: {
    intervalMinutes: boolean;
    failureThreshold: boolean;
    enabled: boolean;
  };
}

interface RestartResult {
  ok: boolean;
  phase: "verified" | "hook" | "poll";
  hook: { status: number | null; ms: number; error?: string | null; body?: unknown } | null;
  poll: {
    matched: boolean;
    attempts: number;
    totalMs: number;
    lastHealth: Record<string, unknown> | null;
    lastError: string | null;
  } | null;
  config: StorefrontDeployConfig;
}

// Task #910 — én rad i probe-historikken (storefront_health_probes).
interface ProbeRow {
  id: string;
  probedAt: string;
  ok: boolean;
  status: number | null;
  error: string | null;
  durationMs: number | null;
  url: string | null;
}

// Task #910 — uptime-prosent siste 24t/7d, regnet ut i SQL.
interface UptimeWindow {
  total: number;
  ok: number;
  uptime: number | null;
}

interface DeployConfigResponse {
  config: StorefrontDeployConfig;
  events: AuditEvent[];
  // Task #913 — egne restart-events (siste 10) for dedikert tidslinje.
  restartEvents: AuditEvent[];
  // ISO-tidspunkt for nyeste verifiserte restart, eller null hvis aldri.
  lastVerifiedRestartAt: string | null;
  live: ProbeResult | null;
  // Task #900 — siste live-statussjekk-snapshot fra bakgrunnsjobben.
  health: StorefrontHealthConfig;
  // Task #900 — effektive verdier inkl. eventuelle env-overrides.
  healthEffective: HealthEffective;
  // Task #910 — historikk + uptime-aggregat fra storefront_health_probes.
  probes: ProbeRow[];
  uptime: { last24h: UptimeWindow; last7d: UptimeWindow };
  env: {
    STOREFRONT_PUBLIC_URL: string | null;
    STOREFRONT_ADMIN_BASE_URL: string | null;
    STOREFRONT_FRONT_SLUG: string | null;
    STOREFRONT_BOOTSTRAP_ADMIN_URL: string | null;
    STOREFRONT_HEALTH_INTERVAL_MIN: string | null;
    STOREFRONT_HEALTH_FAILURE_THRESHOLD: string | null;
    STOREFRONT_HEALTH_ENABLED: string | null;
  };
  // Task #901 — eksponerer om STOREFRONT_RESTART_HOOK_URL er satt slik at
  // UI-en kan aktivere/disable "Restart nå"-knappen og forklare hvorfor.
  restartHook: {
    configured: boolean;
    method: string | null;
    hasToken: boolean;
  };
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO");
  } catch {
    return iso;
  }
}

// Task #913 — relativ tid på norsk for "Sist verifisert restart: 2 timer siden".
function formatRelative(iso: string | null): string {
  if (!iso) return "aldri";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "—";
  const diff = Date.now() - then;
  if (diff < 0) return t("storefrontDeploy:naa");
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec} sek siden`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} ${min === 1 ? "minutt" : "minutter"} siden`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} ${hr === 1 ? "time" : "timer"} siden`;
  const d = Math.floor(hr / 24);
  if (d < 30) return `${d} ${d === 1 ? "dag" : "dager"} siden`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return t("storefrontDeploy:moMaanedSiden", { count: mo });
  const yr = Math.floor(mo / 12);
  return t("storefrontDeploy:yrAarSiden", { count: yr });
}

// Task #913 — labels + ikon-tone for restart-events i tidslinjen.
type RestartActionMeta = {
  label: string;
  tone: "ok" | "fail" | "manual" | "trigger";
};

function restartActionMeta(action: string): RestartActionMeta {
  const a = action.replace(/^storefront_deploy\./, "");
  switch (a) {
    case "restart_completed":
      return { label: "Restart verifisert", tone: "ok" };
    case "restart_failed":
      return { label: "Restart feilet", tone: "fail" };
    case "restart_triggered":
      return { label: "Restart trigget", tone: "trigger" };
    case "confirm_restart":
      return { label: "Manuelt bekreftet", tone: "manual" };
    default:
      return { label: a, tone: "trigger" };
  }
}

// Task #1382 — Pakk ut hook-status, polling-utfall og feilmelding fra
// `details`-blobben slik at hver rad i restart-historikken kan vise
// strukturerte felter i stedet for en JSON-streng.
interface RestartEventDetails {
  hookStatus: number | null;
  hookMethod: string | null;
  pollOutcome: string | null;
  pollAttempts: number | null;
  pollMs: number | null;
  errorMessage: string | null;
  phase: string | null;
}

function pickNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function pickString(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value;
  return null;
}

function extractRestartDetails(
  action: string,
  details: Record<string, unknown> | null,
): RestartEventDetails {
  const d = (details ?? {}) as Record<string, unknown>;
  const a = action.replace(/^storefront_deploy\./, "");
  const phase = pickString(d.phase);
  // hookStatus ligger på toppnivå for både RESTART_FAILED(phase=hook) og
  // RESTART_COMPLETED (lagret som `hookStatus`).
  const hookStatus =
    pickNumber(d.hookStatus) ??
    (phase === "hook" ? pickNumber(d.status) : null);
  const hookMethod = pickString(d.hookMethod);
  const pollAttempts = pickNumber(d.attempts);
  const pollMs = pickNumber(d.totalMs);
  const errorMessage = pickString(d.error);

  let pollOutcome: string | null = null;
  if (a === "restart_completed") {
    pollOutcome =
      pollAttempts != null
        ? t("storefrontDeploy:verifisertPollattemptsForsoekPollmsnullpollmsMs", { pollMsnullpollMs: pollMs != null ? `, ${pollMs }) : ""})`
        : "Verifisert";
  } else if (a === "restart_failed") {
    if (phase === "hook") {
      pollOutcome = t("storefrontDeploy:avbruttFoerPolling");
    } else if (phase === "poll") {
      pollOutcome =
        pollAttempts != null
          ? t("storefrontDeploy:timeoutEtterPollattemptsForsoekPollmsnullpollms", { pollMsnullpollMs: pollMs != null ? ` (${pollMs }) : ""}`
          : "Timeout";
    } else {
      pollOutcome = "Feilet";
    }
  } else if (a === "restart_triggered") {
    pollOutcome = t("storefrontDeploy:venterPaaHealthz");
  } else if (a === "confirm_restart") {
    pollOutcome = "Bekreftet manuelt";
  }

  return {
    hookStatus,
    hookMethod,
    pollOutcome,
    pollAttempts,
    pollMs,
    errorMessage,
    phase,
  };
}

function StorefrontDeployPanel() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data, isLoading, error, refetch, isFetching } = useQuery<DeployConfigResponse>({
    queryKey: ["/api/admin/storefront-deploy"],
    queryFn: () => apiRequest<DeployConfigResponse>("/api/admin/storefront-deploy"),
  });

  const initial = data?.config ?? EMPTY_STOREFRONT_DEPLOY_CONFIG;
  const initialHealth = data?.health ?? EMPTY_STOREFRONT_HEALTH_CONFIG;
  const [adminBaseUrl, setAdminBaseUrl] = useState<string | null>(null);
  const [frontSlug, setFrontSlug] = useState<string | null>(null);
  const [distDir, setDistDir] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);
  // Task #900 — Lokal redigerings-state for health-config-formen.
  // `null` betyr "ikke endret av bruker, bruk verdien fra serveren".
  const [healthEnabled, setHealthEnabled] = useState<boolean | null>(null);
  const [healthInterval, setHealthInterval] = useState<string | null>(null);
  const [healthThreshold, setHealthThreshold] = useState<string | null>(null);
  // Task #909 — Lokal redigering av eskalerings-mottakere. `null` = uendret.
  const [escalationDraft, setEscalationDraft] = useState<DraftEscalationContact[] | null>(null);
  const [restartResult, setRestartResult] = useState<RestartResult | null>(null);

  const formAdminBaseUrl = adminBaseUrl ?? initial.adminBaseUrl ?? "";
  const formFrontSlug = frontSlug ?? initial.frontSlug ?? "royal-tan";
  const formDistDir = distDir ?? initial.distDir ?? "";

  const dirty = useMemo(
    () =>
      formAdminBaseUrl.trim() !== (initial.adminBaseUrl ?? "").trim() ||
      formFrontSlug.trim() !== (initial.frontSlug ?? "").trim() ||
      formDistDir.trim() !== (initial.distDir ?? "").trim(),
    [formAdminBaseUrl, formFrontSlug, formDistDir, initial],
  );

  const saveMutation = useMutation({
    mutationFn: (payload: { adminBaseUrl: string; frontSlug: string; distDir: string }) =>
      apiRequest<{ config: StorefrontDeployConfig }>("/api/admin/storefront-deploy", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast({
        title: "Konfig lagret",
        description: t("storefrontDeploy:storefrontProsessenMaaRestartesFoer"),
      });
      setAdminBaseUrl(null);
      setFrontSlug(null);
      setDistDir(null);
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
    },
    onError: (err: unknown) => {
      toast({
        title: t("storefrontDeploy:kunneIkkeLagre"),
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  const testMutation = useMutation({
    mutationFn: (payload: { adminBaseUrl: string; frontSlug: string }) =>
      apiRequest<TestResult>("/api/admin/storefront-deploy/test", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (result) => {
      setTestResult(result);
      if (result.ok) {
        toast({ title: "Tilkobling OK", description: t("storefrontDeploy:resultStatusPaaResultmsMs", { resultms: result.ms }) });
      } else {
        toast({
          title: "Test feilet",
          description: result.error ?? `HTTP ${result.status ?? "?"}`,
          variant: "destructive",
        });
      }
    },
    onError: (err: unknown) => {
      toast({
        title: "Test feilet",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  const probeMutation = useMutation({
    mutationFn: () =>
      apiRequest<ProbeResult>("/api/admin/storefront-deploy/probe", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
    },
    onError: (err: unknown) => {
      toast({
        title: "Probe feilet",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  // Task #900 — Lagrer health-config (intervall, terskel, av/på).
  // Task #909 — `escalationContacts` lagres samtidig: drift redigerer
  // mottakerlisten i samme kort og trykker "Lagre".
  const saveHealthMutation = useMutation({
    mutationFn: (
      payload: Partial<Pick<StorefrontHealthConfig, "enabled" | "intervalMinutes" | "failureThreshold">> & {
        escalationContacts?: StorefrontEscalationContact[];
      },
    ) =>
      apiRequest<{ health: StorefrontHealthConfig }>(
        "/api/admin/storefront-deploy/health-config",
        { method: "PATCH", body: JSON.stringify(payload) },
      ),
    onSuccess: () => {
      toast({ title: "Live-statussjekk oppdatert" });
      setHealthEnabled(null);
      setHealthInterval(null);
      setHealthThreshold(null);
      setEscalationDraft(null);
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
    },
    onError: (err: unknown) => {
      toast({
        title: t("storefrontDeploy:kunneIkkeLagre"),
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  // Task #900 — Kjører live-statussjekken her og nå (uten å vente på
  // neste scheduler-tikk). Brukes av "Sjekk nå"-knappen.
  const runHealthNowMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ health: StorefrontHealthConfig | null }>(
        "/api/admin/storefront-deploy/health-run-now",
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: (result) => {
      if (result.health?.lastProbeOk) {
        toast({ title: "Live-sjekk OK", description: `Storefront svarte (${result.health.lastProbeStatus ?? "?"}).` });
      } else {
        toast({
          title: "Live-sjekk feilet",
          description: result.health?.lastProbeError ?? "Storefront svarte ikke.",
          variant: "destructive",
        });
      }
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
    },
    onError: (err: unknown) => {
      toast({
        title: t("storefrontDeploy:kunneIkkeKjoereLiveSjekk"),
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  const confirmRestartMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ config: StorefrontDeployConfig }>(
        "/api/admin/storefront-deploy/confirm-restart",
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: () => {
      toast({ title: "Restart bekreftet", description: t("storefrontDeploy:storefrontKjoererNaaMotNy") });
      setShowRestartConfirm(false);
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
    },
    onError: (err: unknown) => {
      toast({
        title: "Kunne ikke bekrefte",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  // Task #901 — auto-restart via konfigurert deploy-hook. Kall trigger på
  // serveren, server poller deretter /healthz og returnerer endelig status.
  const restartMutation = useMutation({
    mutationFn: () =>
      apiRequest<RestartResult>("/api/admin/storefront-deploy/restart", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: (result) => {
      setRestartResult(result);
      if (result.ok) {
        toast({
          title: "Storefront restartet",
          description: t("storefrontDeploy:verifisertViaHealthzEtterResultpollattempts", { resultpollattempts: result.poll?.attempts ?? "?" }),
        });
        setShowRestartConfirm(false);
        qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
      } else if (result.phase === "poll") {
        toast({
          title: t("storefrontDeploy:restartTriggetVenterPaaFronten"),
          description:
            result.poll?.lastError ?? t("storefrontDeploy:storefrontRakkIkkeAaSpeile"),
          variant: "destructive",
        });
        qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
      } else {
        toast({
          title: "Restart-hook feilet",
          description: result.hook?.error ?? "Ukjent feil ved kall til deploy-hook.",
          variant: "destructive",
        });
      }
    },
    onError: (err: unknown) => {
      toast({
        title: "Kunne ikke restarte",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16" data-testid="loading-storefront-deploy">
        <Loader2 size={20} className="animate-spin text-stone-400" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        className="flex items-start gap-3 border border-red-200 bg-red-50 p-4"
        data-testid="error-storefront-deploy"
      >
        <AlertCircle size={16} className="text-red-600 mt-0.5" />
        <div className="text-sm text-red-700">
          Kunne ikke laste storefront-deploy-konfig: {(error as Error | null)?.message ?? "Ukjent feil"}
        </div>
      </div>
    );
  }

  const cfg = data.config;
  const live = data.live;
  const liveBaseUrlMatches =
    live?.config?.baseUrl && cfg.adminBaseUrl
      ? live.config.baseUrl.replace(/\/+$/, "") === cfg.adminBaseUrl.replace(/\/+$/, "")
      : null;

  return (
    <div className="space-y-6" data-testid="container-storefront-deploy">
      {cfg.restartPending && (
        <div
          className="flex items-start gap-3 border border-amber-300 bg-amber-50 p-4"
          data-testid="banner-restart-pending"
        >
          <AlertTriangle size={18} className="text-amber-700 mt-0.5 flex-shrink-0" />
          <div className="flex-1">
            <div className="text-sm font-semibold text-amber-900">Restart kreves</div>
            <p className="text-xs text-amber-800 mt-1">
              {t("storefrontDeploy:duHarLagretEnNy")}
              {t("storefrontDeploy:nyttFoerEndringenFaarEffekt")}
              {data.restartHook.configured
                ? t("storefrontDeploy:trykkU201crestartNU00e5U201d")
                : t("storefrontDeploy:restartDeploymentenManueltOgBekreft")}
            </p>
            <div className="flex items-center gap-2 mt-3 flex-wrap">
              {data.restartHook.configured && (
                <Button
                  size="sm"
                  onClick={() => {
                    setRestartResult(null);
                    restartMutation.mutate();
                  }}
                  disabled={restartMutation.isPending}
                  className="bg-amber-700 hover:bg-amber-800 text-white"
                  data-testid="button-restart-now"
                >
                  {restartMutation.isPending ? (
                    <Loader2 size={14} className="animate-spin mr-2" />
                  ) : (
                    <Zap size={14} className="mr-2" />
                  )}
                  {restartMutation.isPending ? "Restarter…" : t("storefrontDeploy:restartNaa")}
                </Button>
              )}
              <Button
                size="sm"
                variant={data.restartHook.configured ? "outline" : "default"}
                onClick={() => setShowRestartConfirm(true)}
                className={
                  data.restartHook.configured
                    ? "border-amber-300 text-amber-900 hover:bg-amber-100"
                    : "bg-amber-600 hover:bg-amber-700 text-white"
                }
                data-testid="button-open-restart-confirm"
              >
                {t("storefrontDeploy:bekreftRestartUtfoert")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => probeMutation.mutate()}
                disabled={probeMutation.isPending}
                data-testid="button-reprobe-storefront"
              >
                {probeMutation.isPending ? (
                  <Loader2 size={14} className="animate-spin mr-2" />
                ) : (
                  <RefreshCw size={14} className="mr-2" />
                )}
                {t("storefrontDeploy:sjekkLiveStatusPaaNytt")}
              </Button>
            </div>
            {!data.restartHook.configured && (
              <div
                className="flex items-start gap-2 text-[11px] text-amber-800 mt-3 pt-2 border-t border-amber-200"
                data-testid="text-restart-hook-missing"
              >
                <Info size={12} className="text-amber-700 mt-0.5" />
                <div>
                  Sett <code className="font-mono">STOREFRONT_RESTART_HOOK_URL</code> (og evt.{" "}
                  <code className="font-mono">STOREFRONT_RESTART_HOOK_TOKEN</code>) {t("storefrontDeploy:paaAdminServeren")}
                  {t("storefrontDeploy:serverenForAaAktivereRestart")}
                  storefront-deploymenten manuelt og bekrefte her. Se drift-guiden{" "}
                  <a
                    href="/docs/architecture/15-storefront-restart-hook.md"
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono underline font-medium text-amber-900 hover:text-amber-950"
                    data-testid="link-restart-hook-guide"
                  >
                    docs/architecture/15-storefront-restart-hook.md
                  </a>{" "}
                  for payload-format (<code className="font-mono">{`{ reason, adminUser, adminBaseUrl, frontSlug, requestedAt }`}</code>),
                  Replit Deployments-oppsett, end-to-end-test og sikkerhetsanbefalinger.
                </div>
              </div>
            )}
            {restartResult && (
              <div
                className={`mt-3 border p-3 text-[11px] ${
                  restartResult.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-red-200 bg-red-50 text-red-900"
                }`}
                data-testid="block-restart-result"
              >
                <div className="flex items-center gap-2 font-semibold">
                  {restartResult.ok ? (
                    <CheckCircle2 size={14} className="text-emerald-700" />
                  ) : (
                    <AlertCircle size={14} className="text-red-700" />
                  )}
                  {restartResult.ok
                    ? t("storefrontDeploy:storefrontRestartetOgVerifisertRestartresult", { restartResultpolltot: restartResult.poll?.totalMs ?? 0 })
                    : restartResult.phase === "poll"
                      ? t("storefrontDeploy:restartHookOkMenHealthz")
                      : "Restart-hook feilet"}
                </div>
                {restartResult.hook && (
                  <div className="mt-1">
                    Hook: HTTP {restartResult.hook.status ?? "—"} ({restartResult.hook.ms}ms)
                    {restartResult.hook.error && <> — {restartResult.hook.error}</>}
                  </div>
                )}
                {restartResult.poll && !restartResult.ok && restartResult.poll.lastError && (
                  <div className="mt-1" data-testid="text-restart-poll-error">
                    Polling: {restartResult.poll.lastError}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <Card
        title="Live-status fra storefront"
        subtitle={
          data.env.STOREFRONT_PUBLIC_URL
            ? `Probet ${data.env.STOREFRONT_PUBLIC_URL}`
            : t("storefrontDeploy:sTOREFRONTPublicUrlErIkke")
        }
        action={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => refetch()}
            disabled={isFetching}
            data-testid="button-refresh-live"
          >
            {isFetching ? (
              <Loader2 size={14} className="animate-spin mr-2" />
            ) : (
              <RefreshCw size={14} className="mr-2" />
            )}
            Oppdater
          </Button>
        }
      >
        {!data.env.STOREFRONT_PUBLIC_URL ? (
          <div className="flex items-start gap-2 text-xs text-stone-500" data-testid="text-live-noenv">
            <Info size={14} className="text-stone-400 mt-0.5" />
            <div>
              Sett env-variabelen <code className="font-mono text-stone-700">STOREFRONT_PUBLIC_URL</code>{" "}
              {t("storefrontDeploy:paaAdminServerenForAa")}
            </div>
          </div>
        ) : !live ? (
          <div className="text-xs text-stone-500">Ingen live-data.</div>
        ) : (
          <div className="space-y-3" data-testid="block-live-status">
            <div className="flex items-center gap-2">
              {live.ok ? (
                <StatusPill tone="ok">Storefront svarer</StatusPill>
              ) : (
                <StatusPill tone="crit">Storefront utilgjengelig</StatusPill>
              )}
              {liveBaseUrlMatches === true && (
                <StatusPill tone="ok">Matcher lagret konfig</StatusPill>
              )}
              {liveBaseUrlMatches === false && (
                <StatusPill tone="warn">Avviker fra lagret konfig</StatusPill>
              )}
            </div>
            {live.ok ? (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
                <dt className="text-stone-500">Storefront URL</dt>
                <dd className="font-mono text-stone-800" data-testid="text-live-storefront-url">
                  {live.url}
                </dd>
                <dt className="text-stone-500">Aktiv adminBaseUrl</dt>
                <dd className="font-mono text-stone-800" data-testid="text-live-admin-base-url">
                  {live.config?.baseUrl ?? "—"}
                </dd>
                <dt className="text-stone-500">Aktiv frontSlug</dt>
                <dd className="font-mono text-stone-800" data-testid="text-live-front-slug">
                  {live.config?.frontSlug ?? "—"}
                </dd>
                {live.health && (
                  <>
                    <dt className="text-stone-500">Healthz</dt>
                    <dd className="font-mono text-stone-700 text-[11px]" data-testid="text-live-healthz">
                      {JSON.stringify(live.health)}
                    </dd>
                  </>
                )}
              </dl>
            ) : (
              <div className="text-xs text-red-700" data-testid="text-live-error">
                {live.error ?? "Ukjent feil ved probing av storefront."}
              </div>
            )}
          </div>
        )}
      </Card>

      <LegacyForwardsPanel />

      {(() => {
        // Task #900 — Live-statussjekk-kort: viser siste mislykkede sjekk,
        // teller på "siste utfall på rad", konfig-form for intervall/terskel/
        // av-på, og en "Sjekk nå"-knapp som tvinger probe umiddelbart.
        const health = data.health;
        const eff = data.healthEffective;
        const formEnabled = healthEnabled ?? health.enabled;
        const formInterval = healthInterval ?? String(health.intervalMinutes);
        const formThreshold = healthThreshold ?? String(health.failureThreshold);
        const intervalNum = Number.parseInt(formInterval, 10);
        const thresholdNum = Number.parseInt(formThreshold, 10);
        const intervalValid = Number.isFinite(intervalNum) && intervalNum >= 1 && intervalNum <= 1440;
        const thresholdValid = Number.isFinite(thresholdNum) && thresholdNum >= 1 && thresholdNum <= 20;
        // Task #909 — eskalerings-kontakter draft + dirty-sjekk.
        const savedContacts: DraftEscalationContact[] = (health.escalationContacts ?? []).map((c) => ({
          id: c.id,
          name: c.name ?? "",
          email: c.email ?? "",
          phone: c.phone ?? "",
        }));
        const formContacts: DraftEscalationContact[] = escalationDraft ?? savedContacts;
        const escalationDirty =
          escalationDraft !== null &&
          (formContacts.length !== savedContacts.length ||
            formContacts.some((c, i) => {
              const s = savedContacts[i];
              return !s || s.id !== c.id || s.name !== c.name || s.email !== c.email || s.phone !== c.phone;
            }));
        const escalationValid = formContacts.every(
          (c) => (c.email ?? "").trim() !== "" || (c.phone ?? "").trim() !== "",
        );
        const dirtyHealth =
          formEnabled !== health.enabled ||
          (intervalValid && intervalNum !== health.intervalMinutes) ||
          (thresholdValid && thresholdNum !== health.failureThreshold) ||
          escalationDirty;
        const failures = health.consecutiveFailures ?? 0;
        const isDown = failures >= eff.failureThreshold && eff.failureThreshold >= 1;
        const noUrl = !data.env.STOREFRONT_PUBLIC_URL;
        return (
          <Card
            title="Live-statussjekk"
            subtitle={
              noUrl
                ? "STOREFRONT_PUBLIC_URL er ikke satt — bakgrunnsjobben er deaktivert."
                : t("storefrontDeploy:pingerDataenvstorefrontPuHealthzHvert", { dataenvSTOREFRONT_PU: data.env.STOREFRONT_PUBLIC_URL, effintervalMinutes: eff.intervalMinutes, efffailureThreshold: eff.failureThreshold })
            }
            action={
              <Button
                size="sm"
                variant="ghost"
                onClick={() => runHealthNowMutation.mutate()}
                disabled={runHealthNowMutation.isPending || noUrl}
                data-testid="button-health-run-now"
              >
                {runHealthNowMutation.isPending ? (
                  <Loader2 size={14} className="animate-spin mr-2" />
                ) : (
                  <HeartPulse size={14} className="mr-2" />
                )}
                {t("storefrontDeploy:sjekkNaa")}
              </Button>
            }
          >
            <div className="space-y-4" data-testid="block-health">
              <div className="flex flex-wrap items-center gap-2">
                {!eff.enabled ? (
                  <StatusPill tone="warn">Deaktivert</StatusPill>
                ) : isDown ? (
                  <StatusPill tone="crit">{t("storefrontDeploy:storefrontNede", { failures })}</StatusPill>
                ) : health.lastProbeAt == null ? (
                  <StatusPill tone="warn">{t("storefrontDeploy:ikkeProbetEnnaa")}</StatusPill>
                ) : health.lastProbeOk ? (
                  <StatusPill tone="ok">OK</StatusPill>
                ) : (
                  <StatusPill tone="warn">{failures} feil — under terskel</StatusPill>
                )}
                {eff.envOverrides.enabled && (
                  <StatusPill tone="warn">{t("storefrontDeploy:avPaaStyrtAvEnv")}</StatusPill>
                )}
              </div>

              <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-xs">
                <dt className="text-stone-500">Sist sjekket</dt>
                <dd className="text-stone-800" data-testid="text-health-last-probe">
                  {formatTime(health.lastProbeAt)}
                  {health.lastProbeAt && (
                    <span className="text-stone-500">
                      {" "}— {health.lastProbeOk ? "OK" : "feilet"}
                      {health.lastProbeStatus != null && ` (HTTP ${health.lastProbeStatus})`}
                    </span>
                  )}
                </dd>

                <dt className="text-stone-500">Siste mislykkede sjekk</dt>
                <dd className="text-stone-800" data-testid="text-health-last-failure">
                  {health.lastFailureAt ? (
                    <>
                      {formatTime(health.lastFailureAt)}
                      {health.lastProbeError && !health.lastProbeOk && (
                        <span className="block font-mono text-[11px] text-red-700 mt-0.5">
                          {health.lastProbeError}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-stone-400">Aldri</span>
                  )}
                </dd>

                <dt className="text-stone-500">Siste vellykkede sjekk</dt>
                <dd className="text-stone-800" data-testid="text-health-last-success">
                  {health.lastSuccessAt ? formatTime(health.lastSuccessAt) : <span className="text-stone-400">Aldri</span>}
                </dd>

                <dt className="text-stone-500">{t("storefrontDeploy:mislykkedeSjekkerPaaRad")}</dt>
                <dd className="text-stone-800 font-mono" data-testid="text-health-consecutive">
                  {failures} / {eff.failureThreshold}
                </dd>

                <dt className="text-stone-500">Siste varsel sendt</dt>
                <dd className="text-stone-800" data-testid="text-health-last-alert">
                  {health.lastAlertAt ? formatTime(health.lastAlertAt) : <span className="text-stone-400">—</span>}
                </dd>
              </dl>

              {/* Task #910 — uptime-prosent siste 24t/7d + tidslinje med
                  siste 50 prober. Gir drift mønster-kontekst (hver natt?
                  akutt?) når de åpner panelet etter et utfall. */}
              <div
                className="border-t border-stone-100 pt-4 space-y-3"
                data-testid="block-health-history"
              >
                <div className="text-xs font-medium text-stone-700">
                  Utfalls-historikk
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {(["last24h", "last7d"] as const).map((key) => {
                    const w = data.uptime[key];
                    const label = key === "last24h" ? "Siste 24 timer" : "Siste 7 dager";
                    const failed = Math.max(0, w.total - w.ok);
                    const pctText =
                      w.uptime == null ? "—" : `${(w.uptime * 100).toFixed(w.uptime >= 0.999 ? 2 : 1)}%`;
                    const tone =
                      w.uptime == null
                        ? "text-stone-500"
                        : w.uptime >= 0.999
                          ? "text-emerald-700"
                          : w.uptime >= 0.95
                            ? "text-amber-700"
                            : "text-red-700";
                    return (
                      <div
                        key={key}
                        className="border border-stone-200 bg-stone-50 px-3 py-2"
                        data-testid={`block-uptime-${key}`}
                      >
                        <div className="text-[10px] uppercase tracking-wide text-stone-500">
                          {label}
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-lg font-semibold ${tone}`}
                          data-testid={`text-uptime-${key}`}
                        >
                          {pctText}
                        </div>
                        <div className="text-[11px] text-stone-500 mt-0.5">
                          {w.total === 0 ? (
                            t("storefrontDeploy:ingenProberEnnaa")
                          ) : (
                            <>
                              {w.ok}/{w.total} OK
                              {failed > 0 && (
                                <span className="text-red-700"> · {failed} feil</span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div>
                  <div className="text-[11px] text-stone-500 mb-1">
                    Tidslinje — siste {data.probes.length} prober
                    {data.probes.length === 0 && t("storefrontDeploy:ingenHistorikkEnnaa")}
                  </div>
                  <div
                    className="flex items-end gap-[2px] h-6 border border-stone-200 bg-white px-1 py-0.5"
                    data-testid="block-probe-timeline"
                  >
                    {data.probes.length === 0 ? (
                      <div className="text-[10px] text-stone-400 self-center px-2">
                        {t("storefrontDeploy:tidslinjenFyllesEtterHvertSom")}
                      </div>
                    ) : (
                      // Eldste til venstre, nyeste til høyre — derfor reversert.
                      [...data.probes].reverse().map((p) => (
                        <div
                          key={p.id}
                          className={`flex-1 min-w-[3px] max-w-[8px] h-full ${
                            p.ok ? "bg-emerald-500" : "bg-red-500"
                          }`}
                          title={`${formatTime(p.probedAt)} — ${p.ok ? "OK" : "FEIL"}${
                            p.status != null ? ` (HTTP ${p.status})` : ""
                          }${p.durationMs != null ? `, ${p.durationMs}ms` : ""}${
                            p.error ? ` — ${p.error}` : ""
                          }`}
                          data-testid={`probe-bar-${p.id}`}
                        />
                      ))
                    )}
                  </div>
                  <div className="flex justify-between text-[10px] text-stone-400 mt-1">
                    <span>Eldst</span>
                    <span>Nyest</span>
                  </div>
                </div>

                {data.probes.length > 0 && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-[11px] text-stone-600 hover:text-stone-800">
                      Vis detaljert historikk
                    </summary>
                    <div className="overflow-x-auto mt-2">
                      <table
                        className="w-full text-[11px]"
                        data-testid="table-probe-history"
                      >
                        <thead>
                          <tr className="text-left text-stone-500 border-b border-stone-200">
                            <th className="py-1 pr-3 font-medium">{t("storefrontDeploy:naar")}</th>
                            <th className="py-1 pr-3 font-medium">Status</th>
                            <th className="py-1 pr-3 font-medium">HTTP</th>
                            <th className="py-1 pr-3 font-medium">ms</th>
                            <th className="py-1 font-medium">Feil</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.probes.map((p) => (
                            <tr
                              key={p.id}
                              className="border-b border-stone-100 align-top"
                              data-testid={`row-probe-${p.id}`}
                            >
                              <td className="py-1 pr-3 text-stone-700 whitespace-nowrap font-mono">
                                {formatTime(p.probedAt)}
                              </td>
                              <td className="py-1 pr-3 whitespace-nowrap">
                                {p.ok ? (
                                  <span className="text-emerald-700">OK</span>
                                ) : (
                                  <span className="text-red-700">FEIL</span>
                                )}
                              </td>
                              <td className="py-1 pr-3 text-stone-600 font-mono">
                                {p.status ?? "—"}
                              </td>
                              <td className="py-1 pr-3 text-stone-600 font-mono">
                                {p.durationMs ?? "—"}
                              </td>
                              <td className="py-1 text-stone-600 break-all">
                                {p.error ?? <span className="text-stone-400">—</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
              </div>

              <div className="border-t border-stone-100 pt-4 space-y-3">
                <div className="text-xs font-medium text-stone-700">{t("storefrontDeploy:innstillinger")}</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex items-center gap-2 text-xs text-stone-700">
                    <input
                      type="checkbox"
                      checked={formEnabled}
                      onChange={(e) => setHealthEnabled(e.target.checked)}
                      disabled={eff.envOverrides.enabled}
                      data-testid="input-health-enabled"
                    />
                    Aktiv
                  </label>
                  <div>
                    <label
                      htmlFor="healthInterval"
                      className="block text-[11px] font-medium text-stone-700 mb-1"
                    >
                      Intervall (minutter)
                      {eff.envOverrides.intervalMinutes && (
                        <span className="ml-1 text-amber-700">(env overstyrer)</span>
                      )}
                    </label>
                    <Input
                      id="healthInterval"
                      type="number"
                      min={1}
                      max={1440}
                      value={formInterval}
                      onChange={(e) => setHealthInterval(e.target.value)}
                      className="font-mono text-xs"
                      data-testid="input-health-interval"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="healthThreshold"
                      className="block text-[11px] font-medium text-stone-700 mb-1"
                    >
                      {t("storefrontDeploy:terskelFeilPaaRad")}
                      {eff.envOverrides.failureThreshold && (
                        <span className="ml-1 text-amber-700">(env overstyrer)</span>
                      )}
                    </label>
                    <Input
                      id="healthThreshold"
                      type="number"
                      min={1}
                      max={20}
                      value={formThreshold}
                      onChange={(e) => setHealthThreshold(e.target.value)}
                      className="font-mono text-xs"
                      data-testid="input-health-threshold"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      saveHealthMutation.mutate({
                        enabled: formEnabled,
                        intervalMinutes: intervalNum,
                        failureThreshold: thresholdNum,
                        ...(escalationDirty
                          ? {
                              escalationContacts: formContacts.map((c) => ({
                                id: c.id,
                                name: c.name.trim(),
                                email: c.email.trim(),
                                phone: c.phone.trim(),
                              })),
                            }
                          : {}),
                      })
                    }
                    disabled={
                      !dirtyHealth ||
                      !intervalValid ||
                      !thresholdValid ||
                      !escalationValid ||
                      saveHealthMutation.isPending
                    }
                    className="bg-cyan-700 hover:bg-cyan-800 text-white"
                    data-testid="button-save-health"
                  >
                    {saveHealthMutation.isPending ? (
                      <Loader2 size={14} className="animate-spin mr-2" />
                    ) : (
                      <Save size={14} className="mr-2" />
                    )}
                    {t("storefrontDeploy:lagre")}
                  </Button>
                  {dirtyHealth && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setHealthEnabled(null);
                        setHealthInterval(null);
                        setHealthThreshold(null);
                        setEscalationDraft(null);
                      }}
                      disabled={saveHealthMutation.isPending}
                      className="text-stone-500"
                      data-testid="button-discard-health"
                    >
                      Forkast
                    </Button>
                  )}
                </div>
              </div>

              {/* Task #909 — Eskalerings-mottakere: SMS + e-post på utfall/recovery */}
              <div className="border-t border-stone-100 pt-4 space-y-3">
                <div className="flex items-start gap-2">
                  <Bell size={14} className="text-stone-500 mt-0.5" />
                  <div>
                    <div className="text-xs font-medium text-stone-700">
                      Eskalerings-mottakere
                    </div>
                    <p className="text-[11px] text-stone-500 mt-0.5">
                      {t("storefrontDeploy:faarSmsOgEllerE")}
                      {t("storefrontDeploy:closingMeldingNaarDenSvarer")}
                      telefon. Logges i kommunikasjons-historikken.
                    </p>
                  </div>
                </div>

                {formContacts.length === 0 ? (
                  <div
                    className="text-[11px] text-stone-500 border border-dashed border-stone-200 p-3 bg-stone-50"
                    data-testid="text-no-escalation-contacts"
                  >
                    {t("storefrontDeploy:ingenMottakereKonfigurertDriftFaar")}
                    admin-innboksen.
                  </div>
                ) : (
                  <div className="space-y-2" data-testid="list-escalation-contacts">
                    {formContacts.map((contact, idx) => {
                      const rowInvalid =
                        contact.email.trim() === "" && contact.phone.trim() === "";
                      const updateField = (field: keyof DraftEscalationContact, value: string) => {
                        const next = [...formContacts];
                        next[idx] = { ...next[idx]!, [field]: value };
                        setEscalationDraft(next);
                      };
                      return (
                        <div
                          key={contact.id}
                          className={`grid grid-cols-1 md:grid-cols-[1fr_1.2fr_1fr_auto] gap-2 items-start border p-2 ${
                            rowInvalid ? "border-red-200 bg-red-50" : "border-stone-200 bg-white"
                          }`}
                          data-testid={`row-escalation-contact-${contact.id}`}
                        >
                          <Input
                            value={contact.name}
                            onChange={(e) => updateField("name", e.target.value)}
                            placeholder="Navn (valgfri)"
                            className="text-xs"
                            data-testid={`input-contact-name-${contact.id}`}
                          />
                          <div className="relative">
                            <Mail
                              size={12}
                              className="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                            />
                            <Input
                              type="email"
                              value={contact.email}
                              onChange={(e) => updateField("email", e.target.value)}
                              placeholder="navn@firma.no"
                              className="text-xs font-mono pl-7"
                              data-testid={`input-contact-email-${contact.id}`}
                            />
                          </div>
                          <div className="relative">
                            <Phone
                              size={12}
                              className="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                            />
                            <Input
                              type="tel"
                              value={contact.phone}
                              onChange={(e) => updateField("phone", e.target.value)}
                              placeholder="+47 …"
                              className="text-xs font-mono pl-7"
                              data-testid={`input-contact-phone-${contact.id}`}
                            />
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              const next = formContacts.filter((_, i) => i !== idx);
                              setEscalationDraft(next);
                            }}
                            className="text-red-700 hover:bg-red-50"
                            data-testid={`button-remove-contact-${contact.id}`}
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const next = [
                        ...formContacts,
                        { id: makeContactId(), name: "", email: "", phone: "" },
                      ];
                      setEscalationDraft(next);
                    }}
                    disabled={formContacts.length >= 20 || saveHealthMutation.isPending}
                    data-testid="button-add-escalation-contact"
                  >
                    <Plus size={14} className="mr-2" />
                    Legg til mottaker
                  </Button>
                  {!escalationValid && (
                    <span className="text-[11px] text-red-700" data-testid="text-escalation-invalid">
                      {t("storefrontDeploy:hverMottakerMaaHaMinst")}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </Card>
        );
      })()}

      <Card
        title="Lagret konfig"
        subtitle="Sannheten i databasen — det storefront-prosessen vil prate med etter neste restart."
      >
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
          <dt className="text-stone-500">adminBaseUrl</dt>
          <dd className="font-mono text-stone-800" data-testid="text-saved-admin-base-url">
            {cfg.adminBaseUrl || <span className="text-stone-400">— ikke satt —</span>}
          </dd>
          <dt className="text-stone-500">frontSlug</dt>
          <dd className="font-mono text-stone-800" data-testid="text-saved-front-slug">
            {cfg.frontSlug}
          </dd>
          <dt className="text-stone-500">distDir override</dt>
          <dd className="font-mono text-stone-800" data-testid="text-saved-dist-dir">
            {cfg.distDir || <span className="text-stone-400">— bruker default —</span>}
          </dd>
          <dt className="text-stone-500">Sist endret</dt>
          <dd className="text-stone-800" data-testid="text-saved-updated">
            {formatTime(cfg.updatedAt)}
            {cfg.updatedBy && <span className="text-stone-500"> av {cfg.updatedBy}</span>}
          </dd>
          <dt className="text-stone-500">Sist restart bekreftet</dt>
          <dd className="text-stone-800" data-testid="text-saved-last-restart">
            {formatTime(cfg.lastRestartAt)}
            {cfg.lastRestartBy && <span className="text-stone-500"> av {cfg.lastRestartBy}</span>}
          </dd>
        </div>

        {(data.env.STOREFRONT_ADMIN_BASE_URL || data.env.STOREFRONT_FRONT_SLUG) && (
          <div
            className="mt-4 pt-3 border-t border-stone-100 flex items-start gap-2 text-[11px] text-stone-500"
            data-testid="text-env-overrides"
          >
            <Info size={12} className="text-stone-400 mt-0.5" />
            <div>
              {t("storefrontDeploy:envVariablerErSattPaa")}
              {data.env.STOREFRONT_ADMIN_BASE_URL && (
                <code className="font-mono">STOREFRONT_ADMIN_BASE_URL</code>
              )}
              {data.env.STOREFRONT_ADMIN_BASE_URL && data.env.STOREFRONT_FRONT_SLUG && ", "}
              {data.env.STOREFRONT_FRONT_SLUG && (
                <code className="font-mono">STOREFRONT_FRONT_SLUG</code>
              )}
              ) og vil overstyre det som lagres her ved oppstart.
            </div>
          </div>
        )}
      </Card>

      <Card
        title="Endre konfig"
        subtitle={t("storefrontDeploy:lagreNyAdminUrlEller")}
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="adminBaseUrl"
              className="block text-xs font-medium text-stone-700 mb-1"
            >
              Admin-base-URL
            </label>
            <p className="text-[11px] text-stone-500 mb-2">
              Full https-URL til admin-deploymenten storefront skal prate med. Eks:{" "}
              <code className="font-mono">https://admin.matrixcore.no</code>
            </p>
            <Input
              id="adminBaseUrl"
              type="url"
              value={formAdminBaseUrl}
              onChange={(e) => setAdminBaseUrl(e.target.value)}
              placeholder="https://admin.example.no"
              className="font-mono text-xs"
              data-testid="input-admin-base-url"
            />
          </div>
          <div>
            <label htmlFor="frontSlug" className="block text-xs font-medium text-stone-700 mb-1">
              Front-slug
            </label>
            <p className="text-[11px] text-stone-500 mb-2">
              Hvilken front denne storefront-instansen serverer (sendes som{" "}
              <code className="font-mono">X-Front-Slug</code>). Eks:{" "}
              <code className="font-mono">royal-tan</code>
            </p>
            <Input
              id="frontSlug"
              value={formFrontSlug}
              onChange={(e) => setFrontSlug(e.target.value)}
              placeholder="royal-tan"
              className="font-mono text-xs"
              data-testid="input-front-slug"
            />
          </div>
          <div>
            <label htmlFor="distDir" className="block text-xs font-medium text-stone-700 mb-1">
              Dist-dir override <span className="text-stone-400">(valgfri)</span>
            </label>
            <p className="text-[11px] text-stone-500 mb-2">
              {t("storefrontDeploy:overrideAvStorefrontDistDir")}
            </p>
            <Input
              id="distDir"
              value={formDistDir}
              onChange={(e) => setDistDir(e.target.value)}
              placeholder="dist/storefront-royal-tan"
              className="font-mono text-xs"
              data-testid="input-dist-dir"
            />
          </div>

          {testResult && (
            <div
              className={`text-xs border p-3 ${
                testResult.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-red-200 bg-red-50 text-red-800"
              }`}
              data-testid="block-test-result"
            >
              <div className="flex items-center gap-2 font-semibold">
                {testResult.ok ? (
                  <CheckCircle2 size={14} className="text-emerald-700" />
                ) : (
                  <AlertCircle size={14} className="text-red-700" />
                )}
                {testResult.ok
                  ? `Tilkobling OK — HTTP ${testResult.status} (${testResult.ms}ms)`
                  : `Test feilet${testResult.status ? ` — HTTP ${testResult.status}` : ""}`}
              </div>
              <div className="mt-1 font-mono text-[10px] break-all">{testResult.url}</div>
              {testResult.error && (
                <div className="mt-1 text-[11px]" data-testid="text-test-error">
                  {testResult.error}
                </div>
              )}
              {testResult.ok && testResult.body !== null && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[10px] uppercase tracking-wide">
                    Vis svar-body
                  </summary>
                  <pre className="mt-1 text-[10px] whitespace-pre-wrap font-mono bg-white/60 p-2">
                    {JSON.stringify(testResult.body, null, 2)}
                  </pre>
                </details>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 pt-3 border-t border-stone-100">
            <Button
              variant="outline"
              onClick={() =>
                testMutation.mutate({
                  adminBaseUrl: formAdminBaseUrl.trim(),
                  frontSlug: formFrontSlug.trim(),
                })
              }
              disabled={!formAdminBaseUrl.trim() || testMutation.isPending}
              data-testid="button-test-connection"
            >
              {testMutation.isPending ? (
                <Loader2 size={14} className="animate-spin mr-2" />
              ) : (
                <Wifi size={14} className="mr-2" />
              )}
              Test forbindelse
            </Button>
            <Button
              onClick={() =>
                saveMutation.mutate({
                  adminBaseUrl: formAdminBaseUrl.trim(),
                  frontSlug: formFrontSlug.trim(),
                  distDir: formDistDir.trim(),
                })
              }
              disabled={!dirty || !formAdminBaseUrl.trim() || saveMutation.isPending}
              className="bg-cyan-700 hover:bg-cyan-800 text-white"
              data-testid="button-save-config"
            >
              {saveMutation.isPending ? (
                <Loader2 size={14} className="animate-spin mr-2" />
              ) : (
                <Save size={14} className="mr-2" />
              )}
              {t("storefrontDeploy:lagreKonfig")}
            </Button>
            {dirty && (
              <Button
                variant="ghost"
                onClick={() => {
                  setAdminBaseUrl(null);
                  setFrontSlug(null);
                  setDistDir(null);
                  setTestResult(null);
                }}
                disabled={saveMutation.isPending}
                className="text-stone-500"
                data-testid="button-discard-changes"
              >
                Forkast
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Task #913 — Dedikert "Restart-historikk"-tidslinje. Filtrerer
          eventene som handler om selve restart-flyten slik at drift raskt
          kan se sekvens (trigget → completed/failed → manuell bekreft)
          uten å scrolle gjennom alle update/test-rader nedenfor. */}
      <Card
        title="Restart-historikk"
        subtitle="Siste 10 restart-relaterte hendelser (trigger, verifisert, feilet, manuell bekreftet)."
        action={
          <div
            className="text-[11px] text-stone-600 border border-stone-200 bg-stone-50 px-2.5 py-1"
            data-testid="text-last-verified-restart"
          >
            <span className="text-stone-500">Sist verifisert restart:</span>{" "}
            <span className="font-mono text-stone-800">
              {formatRelative(data.lastVerifiedRestartAt)}
            </span>
            {data.lastVerifiedRestartAt && (
              <span className="text-stone-400 ml-1">
                ({formatTime(data.lastVerifiedRestartAt)})
              </span>
            )}
          </div>
        }
      >
        {data.restartEvents.length === 0 ? (
          <div className="text-xs text-stone-500" data-testid="text-no-restart-events">
            {t("storefrontDeploy:ingenRestartHendelserLoggetEnnaa")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table
              className="w-full text-xs border-collapse"
              data-testid="table-restart-events"
            >
              <thead>
                <tr className="text-left text-stone-500 border-b border-stone-200">
                  <th className="py-2 pr-3 font-medium">{t("storefrontDeploy:naar")}</th>
                  <th className="py-2 pr-3 font-medium">Hendelse</th>
                  <th className="py-2 pr-3 font-medium">Av</th>
                  <th className="py-2 pr-3 font-medium">Hook</th>
                  <th className="py-2 pr-3 font-medium">Polling</th>
                  <th className="py-2 font-medium">Feilmelding</th>
                </tr>
              </thead>
              <tbody data-testid="list-restart-events">
                {data.restartEvents.map((ev) => {
                  const meta = restartActionMeta(ev.action);
                  const det = extractRestartDetails(ev.action, ev.details);
                  const labelTone =
                    meta.tone === "ok"
                      ? "text-emerald-700"
                      : meta.tone === "fail"
                        ? "text-red-700"
                        : meta.tone === "manual"
                          ? "text-stone-700"
                          : "text-amber-700";
                  const Icon =
                    meta.tone === "ok"
                      ? CheckCircle2
                      : meta.tone === "fail"
                        ? AlertCircle
                        : meta.tone === "manual"
                          ? Info
                          : Zap;
                  const hookCell =
                    det.hookStatus != null
                      ? `HTTP ${det.hookStatus}`
                      : meta.tone === "manual"
                        ? "—"
                        : det.hookMethod
                          ? det.hookMethod
                          : "—";
                  return (
                    <tr
                      key={ev.id}
                      className="border-b border-stone-100 align-top hover:bg-stone-50"
                      data-testid={`row-restart-event-${ev.id}`}
                    >
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <div
                          className="font-mono text-[11px] text-stone-700"
                          data-testid={`text-restart-time-${ev.id}`}
                        >
                          {formatTime(ev.createdAt)}
                        </div>
                        <div className="text-[10px] text-stone-500">
                          {formatRelative(ev.createdAt)}
                        </div>
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${labelTone}`}
                          data-testid={`label-restart-${ev.id}`}
                        >
                          <Icon size={12} />
                          {meta.label}
                        </span>
                      </td>
                      <td
                        className="py-2 pr-3 text-stone-700 whitespace-nowrap"
                        data-testid={`text-restart-user-${ev.id}`}
                      >
                        {ev.adminUser ?? <span className="text-stone-400">—</span>}
                      </td>
                      <td
                        className="py-2 pr-3 text-stone-700 whitespace-nowrap font-mono text-[11px]"
                        data-testid={`text-restart-hook-${ev.id}`}
                      >
                        {hookCell}
                      </td>
                      <td
                        className="py-2 pr-3 text-stone-700"
                        data-testid={`text-restart-poll-${ev.id}`}
                      >
                        {det.pollOutcome ?? <span className="text-stone-400">—</span>}
                      </td>
                      <td
                        className="py-2 text-stone-600 break-words max-w-xs"
                        data-testid={`text-restart-error-${ev.id}`}
                      >
                        {det.errorMessage ? (
                          <span className="font-mono text-[10px] text-red-700">
                            {det.errorMessage}
                          </span>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Endrings-historikk"
        subtitle="Siste 20 endringer av storefront-deploy-konfig (audit-logg)."
      >
        {data.events.length === 0 ? (
          <div className="text-xs text-stone-500" data-testid="text-no-events">
            {t("storefrontDeploy:ingenEndringerLoggetEnnaa")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="table-events">
              <thead>
                <tr className="text-left text-stone-500 border-b border-stone-200">
                  <th className="py-2 pr-3 font-medium">{t("storefrontDeploy:naar")}</th>
                  <th className="py-2 pr-3 font-medium">Av</th>
                  <th className="py-2 pr-3 font-medium">Handling</th>
                  <th className="py-2 font-medium">Detaljer</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((ev) => (
                  <tr
                    key={ev.id}
                    className="border-b border-stone-100 align-top"
                    data-testid={`row-event-${ev.id}`}
                  >
                    <td className="py-2 pr-3 text-stone-700 whitespace-nowrap font-mono text-[11px]">
                      {formatTime(ev.createdAt)}
                    </td>
                    <td className="py-2 pr-3 text-stone-700 whitespace-nowrap">
                      {ev.adminUser ?? "—"}
                    </td>
                    <td className="py-2 pr-3 text-stone-700 whitespace-nowrap font-mono text-[11px]">
                      {ev.action.replace(/^storefront_deploy\./, "")}
                    </td>
                    <td className="py-2 text-stone-600 font-mono text-[10px]">
                      {ev.details ? JSON.stringify(ev.details) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {showRestartConfirm && (
        <div
          className="fixed inset-0 bg-stone-900/50 flex items-center justify-center z-50 p-4"
          onClick={() =>
            !confirmRestartMutation.isPending &&
            !restartMutation.isPending &&
            setShowRestartConfirm(false)
          }
          data-testid="modal-restart-confirm"
        >
          <div
            className="bg-white border border-stone-200 max-w-md w-full p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 mb-3">
              <RotateCw size={18} className="text-amber-700 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-stone-900">Restart storefront</h3>
                <p className="text-xs text-stone-600 mt-1">
                  {data.restartHook.configured
                    ? t("storefrontDeploy:trykkU201crestartNU00e5U201d2")
                    : t("storefrontDeploy:restartHookErIkkeKonfigurert")}
                </p>
              </div>
            </div>
            <div className="bg-stone-50 border border-stone-200 p-3 text-[11px] text-stone-700 mb-4">
              <div>
                <span className="text-stone-500">adminBaseUrl:</span>{" "}
                <span className="font-mono">{cfg.adminBaseUrl || "—"}</span>
              </div>
              <div>
                <span className="text-stone-500">frontSlug:</span>{" "}
                <span className="font-mono">{cfg.frontSlug}</span>
              </div>
              {data.restartHook.configured && (
                <div className="mt-1 text-stone-500">
                  Hook: {data.restartHook.method}
                  {data.restartHook.hasToken ? " (Bearer)" : ""}
                </div>
              )}
            </div>
            {restartMutation.isPending && (
              <div
                className="border border-amber-200 bg-amber-50 text-amber-900 text-[11px] p-2 mb-3 flex items-center gap-2"
                data-testid="text-restart-progress"
              >
                <Loader2 size={12} className="animate-spin" />
                {t("storefrontDeploy:triggerRestartHookOgVenter")}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 flex-wrap">
              <Button
                variant="ghost"
                onClick={() => setShowRestartConfirm(false)}
                disabled={confirmRestartMutation.isPending || restartMutation.isPending}
                data-testid="button-cancel-restart"
              >
                {t("storefrontDeploy:avbryt")}
              </Button>
              {data.restartHook.configured && (
                <Button
                  onClick={() => {
                    setRestartResult(null);
                    restartMutation.mutate();
                  }}
                  disabled={restartMutation.isPending || confirmRestartMutation.isPending}
                  className="bg-amber-700 hover:bg-amber-800 text-white"
                  data-testid="button-restart-now-modal"
                >
                  {restartMutation.isPending ? (
                    <Loader2 size={14} className="animate-spin mr-2" />
                  ) : (
                    <Zap size={14} className="mr-2" />
                  )}
                  {restartMutation.isPending ? "Restarter…" : t("storefrontDeploy:restartNaa")}
                </Button>
              )}
              <Button
                variant={data.restartHook.configured ? "outline" : "default"}
                onClick={() => confirmRestartMutation.mutate()}
                disabled={confirmRestartMutation.isPending || restartMutation.isPending}
                className={
                  data.restartHook.configured
                    ? ""
                    : "bg-amber-600 hover:bg-amber-700 text-white"
                }
                data-testid="button-confirm-restart"
              >
                {confirmRestartMutation.isPending ? (
                  <Loader2 size={14} className="animate-spin mr-2" />
                ) : (
                  <CheckCircle2 size={14} className="mr-2" />
                )}
                {data.restartHook.configured ? t("storefrontDeploy:restartErUtfoertManuelt") : t("storefrontDeploy:jaRestartErUtfoert")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Task #585 — Panel som viser hvilke v1-endepunkter som fortsatt
// round-tripper gjennom legacy-koden. Drift bruker tabellen til å
// vurdere hvilke endepunkter som trygt kan løftes ut av legacy-stien
// (når sparkline trender mot 0 over 24t).
interface LegacyForwardEndpoint {
  endpoint: string;
  lastHour: number;
  last24h: number;
  total: number;
  hourly: number[];
}
interface LegacyForwardSnapshot {
  startedAt: string;
  hours: number;
  endpoints: LegacyForwardEndpoint[];
}

function Sparkline({ values }: { values: number[] }) {
  const w = 96;
  const h = 22;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const points = values
    .map((v, i) => `${(i * step).toFixed(2)},${(h - (v / max) * (h - 2) - 1).toFixed(2)}`)
    .join(" ");
  return (
    <svg width={w} height={h} className="block" aria-hidden="true">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function trendIndicator(hourly: number[]): { label: string; tone: "down" | "up" | "flat" } {
  if (hourly.length < 4) return { label: "—", tone: "flat" };
  const half = Math.floor(hourly.length / 2);
  const first = hourly.slice(0, half).reduce((a, b) => a + b, 0);
  const second = hourly.slice(half).reduce((a, b) => a + b, 0);
  if (first === 0 && second === 0) return { label: t("storefrontDeploy:ingenTrafikk"), tone: "flat" };
  if (second < first) return { label: "trender ned ↓", tone: "down" };
  if (second > first) return { label: "trender opp ↑", tone: "up" };
  return { label: "stabil →", tone: "flat" };
}

function LegacyForwardsPanel() {
  const { data, isLoading, error, refetch, isFetching } = useQuery<LegacyForwardSnapshot>({
    queryKey: ["/api/admin/storefront-legacy-forwards"],
    queryFn: () => apiRequest<LegacyForwardSnapshot>("/api/admin/storefront-legacy-forwards"),
    refetchInterval: 30_000,
  });

  return (
    <Card
      title="V1-endepunkter som fortsatt bruker legacy-kode"
      subtitle={
        data
          ? `Tellere siden ${formatTime(data.startedAt)} (in-memory, nullstilles ved restart). Rullerende ${data.hours}t-vindu.`
          : "Telemetri for callLegacy-forwarding."
      }
      action={
        <Button
          size="sm"
          variant="ghost"
          onClick={() => refetch()}
          disabled={isFetching}
          data-testid="button-refresh-legacy-forwards"
        >
          {isFetching ? (
            <Loader2 size={14} className="animate-spin mr-2" />
          ) : (
            <RefreshCw size={14} className="mr-2" />
          )}
          Oppdater
        </Button>
      }
    >
      {isLoading ? (
        <div className="text-xs text-stone-500" data-testid="text-legacy-forwards-loading">
          Laster…
        </div>
      ) : error ? (
        <div className="text-xs text-red-700" data-testid="text-legacy-forwards-error">
          Kunne ikke hente telemetri: {error instanceof Error ? error.message : "ukjent feil"}
        </div>
      ) : !data || data.endpoints.length === 0 ? (
        <div
          className="flex items-start gap-2 text-xs text-stone-500"
          data-testid="text-legacy-forwards-empty"
        >
          <Info size={14} className="text-stone-400 mt-0.5" />
          <div>
            {t("storefrontDeploy:ingenV1KallHarGaatt")}
            et godt tegn — sunset av legacy-stien kan vurderes.
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto" data-testid="block-legacy-forwards">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-stone-500 border-b border-stone-200">
                <th className="py-2 pr-3 font-medium">V1-endepunkt</th>
                <th className="py-2 px-3 font-medium text-right">Siste time</th>
                <th className="py-2 px-3 font-medium text-right">Siste 24t</th>
                <th className="py-2 px-3 font-medium text-right">Totalt</th>
                <th className="py-2 px-3 font-medium">Trend (24t)</th>
                <th className="py-2 pl-3 font-medium">Indikator</th>
              </tr>
            </thead>
            <tbody>
              {data.endpoints.map((ep) => {
                const trend = trendIndicator(ep.hourly);
                const toneClass =
                  trend.tone === "down"
                    ? "text-emerald-700"
                    : trend.tone === "up"
                      ? "text-red-700"
                      : "text-stone-500";
                return (
                  <tr
                    key={ep.endpoint}
                    className="border-b border-stone-100 last:border-b-0"
                    data-testid={`row-legacy-forward-${ep.endpoint.replace(/[^a-z0-9]+/gi, "_")}`}
                  >
                    <td className="py-2 pr-3 font-mono text-stone-800">{ep.endpoint}</td>
                    <td
                      className="py-2 px-3 text-right font-mono"
                      data-testid={`text-legacy-last-hour-${ep.endpoint.replace(/[^a-z0-9]+/gi, "_")}`}
                    >
                      {ep.lastHour}
                    </td>
                    <td
                      className="py-2 px-3 text-right font-mono"
                      data-testid={`text-legacy-last-24h-${ep.endpoint.replace(/[^a-z0-9]+/gi, "_")}`}
                    >
                      {ep.last24h}
                    </td>
                    <td
                      className="py-2 px-3 text-right font-mono"
                      data-testid={`text-legacy-total-${ep.endpoint.replace(/[^a-z0-9]+/gi, "_")}`}
                    >
                      {ep.total}
                    </td>
                    <td className={`py-2 px-3 ${toneClass}`}>
                      <Sparkline values={ep.hourly} />
                    </td>
                    <td className={`py-2 pl-3 ${toneClass}`}>{trend.label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function StorefrontDeploy() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Multi-front", "Storefront-deploy"]}
      pageTitle="Storefront deployment-konfig"
      pageSubtitle={t("storefrontDeploy:endreStorefrontensAdminUrlOg")}
      nav={matrixcoreNav("storefront-deploy")}
      accent={accent}
    >
      <div className="bg-stone-50 -m-6 p-6 min-h-full">
        <StorefrontDeployPanel />
      </div>
    </NerveShell>
  );
}
