// Task #575 / Task #2266 — Admin-flate: "Storefront deployment-konfig"
// under MatrixCore → MULTI-FRONT.
//
// Orchestratoren under (StorefrontDeployPanel) eier query/mutation-laget og
// delegerer presentasjon til per-panel-komponenter under
// `./storefront-deploy/`.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  RotateCw,
  Zap,
} from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ACCENTS, NerveShell, matrixcoreNav } from "../shared/_shell";
import {
  EMPTY_STOREFRONT_DEPLOY_CONFIG,
  EMPTY_STOREFRONT_HEALTH_CONFIG,
} from "@shared/schema/fronts";
import type {
  DeployConfigResponse,
  FrontSummary,
  ProbeResult,
  RestartResult,
  SenderDomainsResponse,
  StorefrontDeployConfig,
  StorefrontEscalationContact,
  StorefrontHealthConfig,
  TestResult,
} from "./storefront-deploy/types";
import { RestartBanner } from "./storefront-deploy/RestartBanner";
import { ProbePanel } from "./storefront-deploy/ProbePanel";
import { HealthSettingsPanel } from "./storefront-deploy/HealthSettingsPanel";
import { EscalationPanel } from "./storefront-deploy/EscalationPanel";
import { ConfigPanel } from "./storefront-deploy/ConfigPanel";
import { TimelinePanel } from "./storefront-deploy/TimelinePanel";
import { LegacyForwardsPanel } from "./storefront-deploy/LegacyForwardsPanel";
import { LegacyForwardsRetentionPanel } from "./storefront-deploy/LegacyForwardsRetentionPanel";

const accent = ACCENTS.cyan;

function StorefrontDeployPanel() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { t } = useTranslation();

  // Task #2266 — auto-refresh hvert 30. sek så drift ser endringer uten å trykke.
  const { data, isLoading, error, refetch, isFetching } = useQuery<DeployConfigResponse>({
    queryKey: ["/api/admin/storefront-deploy"],
    queryFn: () => apiRequest<DeployConfigResponse>("/api/admin/storefront-deploy"),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  // Task #2266 — front-slug-header henter front-listen fra admin-API.
  const { data: fronts } = useQuery<FrontSummary[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => apiRequest<FrontSummary[]>("/api/admin/fronts"),
    staleTime: 60_000,
  });

  // Task #2266 — eskaleringsvalidering: hent verifiserte Resend-domener.
  const { data: senderDomains } = useQuery<SenderDomainsResponse>({
    queryKey: ["/api/admin/storefront-deploy/sender-domains"],
    queryFn: () =>
      apiRequest<SenderDomainsResponse>("/api/admin/storefront-deploy/sender-domains"),
    staleTime: 60_000,
  });
  const verifiedDomains = new Set(
    (senderDomains?.domains ?? []).map((d) => d.toLowerCase()),
  );

  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);
  const [restartResult, setRestartResult] = useState<RestartResult | null>(null);

  const saveMutation = useMutation({
    mutationFn: (payload: { adminBaseUrl: string; frontSlug: string; distDir: string }) =>
      apiRequest<{ config: StorefrontDeployConfig }>("/api/admin/storefront-deploy", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast({
        title: "Konfig lagret",
        description: "Storefront-prosessen må restartes før endringen får effekt.",
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
    },
    onError: (err: unknown) => {
      toast({
        title: "Kunne ikke lagre",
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
        toast({ title: "Tilkobling OK", description: `${result.status} på ${result.ms}ms` });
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

  // Task #900 / #909 — felles save for health-config og eskalerings-mottakere.
  const saveHealthMutation = useMutation({
    mutationFn: (
      payload: Partial<
        Pick<StorefrontHealthConfig, "enabled" | "intervalMinutes" | "failureThreshold">
      > & {
        escalationContacts?: StorefrontEscalationContact[];
      },
    ) =>
      apiRequest<{ health: StorefrontHealthConfig }>(
        "/api/admin/storefront-deploy/health-config",
        { method: "PATCH", body: JSON.stringify(payload) },
      ),
    onSuccess: () => {
      toast({ title: "Live-statussjekk oppdatert" });
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
    },
    onError: (err: unknown) => {
      toast({
        title: "Kunne ikke lagre",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  const runHealthNowMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ health: StorefrontHealthConfig | null }>(
        "/api/admin/storefront-deploy/health-run-now",
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: (result) => {
      if (result.health?.lastProbeOk) {
        toast({
          title: "Live-sjekk OK",
          description: `Storefront svarte (${result.health.lastProbeStatus ?? "?"}).`,
        });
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
        title: "Kunne ikke kjøre live-sjekk",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  // Task #2266 — rull tilbake til en tidligere konfig fra tidslinjen.
  const rollbackMutation = useMutation({
    mutationFn: (eventId: string) =>
      apiRequest<{ config: StorefrontDeployConfig }>(
        "/api/admin/storefront-deploy/rollback",
        { method: "POST", body: JSON.stringify({ eventId }) },
      ),
    onSuccess: () => {
      toast({ title: t("storefrontDeploy.rullTilbakeOk") });
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
    },
    onError: (err: unknown) => {
      toast({
        title: t("storefrontDeploy.rullTilbakeFeilet"),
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
      toast({ title: "Restart bekreftet", description: "Storefront kjører nå mot ny admin-URL." });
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

  // Task #901 — auto-restart via konfigurert deploy-hook.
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
          description: `Verifisert via /healthz etter ${result.poll?.attempts ?? "?"} forsøk.`,
        });
        setShowRestartConfirm(false);
        qc.invalidateQueries({ queryKey: ["/api/admin/storefront-deploy"] });
      } else if (result.phase === "poll") {
        toast({
          title: "Restart trigget — venter på fronten",
          description:
            result.poll?.lastError ?? "Storefront rakk ikke å speile ny config før timeout.",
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
          Kunne ikke laste storefront-deploy-konfig:{" "}
          {(error as Error | null)?.message ?? "Ukjent feil"}
        </div>
      </div>
    );
  }

  const cfg = data.config ?? EMPTY_STOREFRONT_DEPLOY_CONFIG;
  const health = data.health ?? EMPTY_STOREFRONT_HEALTH_CONFIG;
  const activeFront = (fronts ?? []).find((f) => f.slug === cfg.frontSlug);

  return (
    <div className="space-y-6" data-testid="container-storefront-deploy">
      {/* Task #2266 — front-slug-header viser hvilken front konfigen styrer. */}
      <div
        className="flex items-center gap-2 text-xs text-stone-600 border border-stone-200 bg-white px-3 py-2"
        data-testid="text-active-front"
      >
        <Info size={14} className="text-stone-400" />
        <span>
          {t("storefrontDeploy.duRedigerer", {
            name: activeFront?.name ?? cfg.frontSlug,
            slug: cfg.frontSlug,
          })}
        </span>
      </div>

      <RestartBanner
        data={data}
        restartResult={restartResult}
        restartPending={restartMutation.isPending}
        probePending={probeMutation.isPending}
        onRestart={() => {
          setRestartResult(null);
          restartMutation.mutate();
        }}
        onOpenConfirm={() => setShowRestartConfirm(true)}
        onProbe={() => probeMutation.mutate()}
      />

      <div data-testid="panel-probe">
        <ProbePanel data={data} refetch={refetch} isFetching={isFetching} />
      </div>

      <div data-testid="panel-legacy-forwards">
        <LegacyForwardsPanel />
      </div>

      <div data-testid="panel-legacy-forwards-retention">
        <LegacyForwardsRetentionPanel />
      </div>

      <div data-testid="panel-health-settings">
        <HealthSettingsPanel
          data={data}
          onSave={(payload) => saveHealthMutation.mutate(payload)}
          savePending={saveHealthMutation.isPending}
          onRunNow={() => runHealthNowMutation.mutate()}
          runNowPending={runHealthNowMutation.isPending}
        />
      </div>

      <div data-testid="panel-escalation">
        <EscalationPanel
          contacts={health.escalationContacts ?? []}
          onSave={(contacts) => saveHealthMutation.mutate({ escalationContacts: contacts })}
          savePending={saveHealthMutation.isPending}
          verifiedDomains={verifiedDomains}
        />
      </div>

      <div data-testid="panel-config">
        <ConfigPanel
          data={data}
          testResult={testResult}
          testPending={testMutation.isPending}
          savePending={saveMutation.isPending}
          onTest={(payload) => testMutation.mutate(payload)}
          onSave={(payload) => saveMutation.mutate(payload)}
          onResetTestResult={() => setTestResult(null)}
        />
      </div>

      <div data-testid="panel-timeline">
        <TimelinePanel
          events={data.events}
          restartEvents={data.restartEvents}
          onRollback={(id) => rollbackMutation.mutate(id)}
          rollbackPending={rollbackMutation.isPending}
        />
      </div>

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
                    ? "Trykk \u201cRestart n\u00e5\u201d for at admin skal kalle deploy-hooken og polle /healthz til den speiler ny config. Eller bekreft selv hvis du har restartet manuelt."
                    : "Restart-hook er ikke konfigurert p\u00e5 admin-serveren. Restart storefront-deploymenten manuelt og bekreft her n\u00e5r den er oppe igjen."}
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
                Trigger restart-hook og venter på at /healthz speiler ny config…
              </div>
            )}
            <div className="flex items-center justify-end gap-2 flex-wrap">
              <Button
                variant="ghost"
                onClick={() => setShowRestartConfirm(false)}
                disabled={confirmRestartMutation.isPending || restartMutation.isPending}
                data-testid="button-cancel-restart"
              >
                Avbryt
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
                  {restartMutation.isPending ? "Restarter…" : "Restart nå"}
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
                {data.restartHook.configured ? "Restart er utført manuelt" : "Ja, restart er utført"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StorefrontDeploy() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Multi-front", "Storefront-deploy"]}
      pageTitle="Storefront deployment-konfig"
      pageSubtitle="Endre storefrontens admin-URL og front-slug uten å SSH-e inn"
      nav={matrixcoreNav("storefront-deploy")}
      accent={accent}
    >
      <div className="bg-stone-50 -m-6 p-6 min-h-full">
        <StorefrontDeployPanel />
      </div>
    </NerveShell>
  );
}
