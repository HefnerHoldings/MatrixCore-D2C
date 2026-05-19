// Task #2270 — Retention-editor for `storefront_legacy_forward_buckets`.
// Speiler `AiLatencyRetensjon` / `StorefrontEventsRetensjon` men er bygd
// inn ved siden av `LegacyForwardsPanel` siden tellerne lever her.
// Lese-mode for ikke-superadmin; superadmin (frontId IS NULL) får input
// + Lagre + Kjør prune nå. Backend gjør den autoritative authz-sjekken.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RotateCw, Save } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAdminMe } from "@/hooks/useAdminMe";
import { Card } from "../../shared/_shell";

const LEGACY_RETENTION_MIN = 7;
const LEGACY_RETENTION_MAX = 365;
const LEGACY_RETENTION_DEFAULT = 30;

interface LegacyRetentionSettings {
  retentionDays: number;
  updatedAt?: string;
  updatedBy?: string | null;
}
interface LegacyRetentionLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffAt: string | null;
  deleted: number | null;
}
interface LegacyRetentionResponse {
  settings: LegacyRetentionSettings;
  lastRun: LegacyRetentionLastRun | null;
  lastSuccessAt?: string | null;
  isStale?: boolean;
  staleThresholdHours?: number;
}
interface LegacyRetentionRunNowResponse {
  ok: boolean;
  result?: {
    status: "completed" | "failed";
    retentionDays: number;
    cutoffAt: string;
    deleted: number;
    reason?: string;
  };
  lastRun?: LegacyRetentionLastRun | null;
  error?: string;
}

export function LegacyForwardsRetentionPanel() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const adminMe = useAdminMe();
  const isSuperadmin = adminMe.user?.frontId === null;

  const cfgQ = useQuery<LegacyRetentionResponse>({
    queryKey: ["/api/admin/storefront-legacy-forwards/retention"],
    queryFn: () =>
      apiRequest<LegacyRetentionResponse>("/api/admin/storefront-legacy-forwards/retention"),
  });

  const saveMutation = useMutation<LegacyRetentionResponse, Error, { retentionDays: number }>({
    mutationFn: (patch) =>
      apiRequest<LegacyRetentionResponse>("/api/admin/storefront-legacy-forwards/retention", {
        method: "PUT",
        body: JSON.stringify(patch),
      }),
    onSuccess: (next) => {
      qc.setQueryData(["/api/admin/storefront-legacy-forwards/retention"], next);
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-legacy-forwards/retention"] });
      toast({ title: "Lagret", description: `Ny retention: ${next.settings.retentionDays} dager.` });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke lagre",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const runNowMutation = useMutation<LegacyRetentionRunNowResponse, Error, void>({
    mutationFn: () =>
      apiRequest<LegacyRetentionRunNowResponse>(
        "/api/admin/storefront-legacy-forwards/retention/run-now",
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: (next) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/storefront-legacy-forwards/retention"] });
      if (next.ok && next.result) {
        toast({
          title: "Prune kjørt",
          description: `Slettet ${next.result.deleted} bucket(s) eldre enn ${
            next.result.cutoffAt ? new Date(next.result.cutoffAt).toLocaleString("nb-NO") : "—"
          }.`,
        });
      } else {
        toast({
          title: "Prune feilet",
          description: next.error ?? "Ukjent feil",
          variant: "destructive",
        });
      }
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke kjøre prune",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const settings = cfgQ.data?.settings ?? null;
  const lastRun = cfgQ.data?.lastRun ?? null;
  const lastSuccessAt = cfgQ.data?.lastSuccessAt ?? null;
  const isStale = cfgQ.data?.isStale ?? false;
  const staleThresholdHours = cfgQ.data?.staleThresholdHours ?? 26;
  const isLoading = cfgQ.isLoading;
  const isError = cfgQ.isError;

  const [draft, setDraft] = useState<string>("");
  useEffect(() => {
    if (settings) setDraft(String(settings.retentionDays));
  }, [settings?.retentionDays]);

  const parsed = Number(draft);
  const validNumber =
    Number.isFinite(parsed) &&
    Number.isInteger(parsed) &&
    parsed >= LEGACY_RETENTION_MIN &&
    parsed <= LEGACY_RETENTION_MAX;
  const isDirty = settings ? validNumber && parsed !== settings.retentionDays : false;

  const updatedAtLabel = settings?.updatedAt
    ? new Date(settings.updatedAt).toLocaleString("nb-NO")
    : "Aldri (bruker default)";

  return (
    <Card
      title="Retention for legacy-forward-tellere"
      subtitle={`Den nattlige prune-jobben sletter buckets eldre enn denne grensen. Min ${LEGACY_RETENTION_MIN}, maks ${LEGACY_RETENTION_MAX}, default ${LEGACY_RETENTION_DEFAULT} dager.`}
    >
      {!isLoading && !isError && isStale && (
        <div
          className="mb-3 text-[12px] text-rose-800 bg-rose-50 border border-rose-300 rounded px-3 py-2"
          role="alert"
          data-testid="banner-legacy-retention-stale"
        >
          <div className="font-semibold">
            {`Prune-jobben har ikke kjørt vellykket på over ${staleThresholdHours} timer.`}
          </div>
          <div className="text-[11px] text-rose-700 mt-0.5">
            {lastSuccessAt
              ? `Siste vellykkede kjøring: ${new Date(lastSuccessAt).toLocaleString("nb-NO")}.`
              : "Ingen vellykkede kjøringer er registrert ennå."}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="text-xs text-stone-500" data-testid="text-legacy-retention-loading">
          Laster…
        </div>
      ) : isError || !settings ? (
        <div
          className="text-xs text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1"
          data-testid="text-legacy-retention-error"
        >
          Klarte ikke å hente konfig.
        </div>
      ) : (
        <>
          {!isSuperadmin && (
            <div
              className="mb-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1"
              data-testid="banner-legacy-retention-readonly"
            >
              Bare superadmin kan endre retention. Du ser nåværende verdi i lese-modus.
            </div>
          )}
          <div className="flex items-center gap-2 max-w-md">
            <Input
              type="number"
              inputMode="numeric"
              min={LEGACY_RETENTION_MIN}
              max={LEGACY_RETENTION_MAX}
              step={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!isSuperadmin || saveMutation.isPending}
              className="w-28 tabular-nums"
              data-testid="input-legacy-retention-days"
            />
            <span className="text-xs text-stone-600">dager</span>
            {isSuperadmin && (
              <>
                <Button
                  size="sm"
                  onClick={() => validNumber && saveMutation.mutate({ retentionDays: parsed })}
                  disabled={!isDirty || saveMutation.isPending}
                  data-testid="button-save-legacy-retention"
                >
                  {saveMutation.isPending ? (
                    <Loader2 size={14} className="animate-spin mr-2" />
                  ) : (
                    <Save size={14} className="mr-2" />
                  )}
                  Lagre
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => runNowMutation.mutate()}
                  disabled={runNowMutation.isPending}
                  data-testid="button-run-now-legacy-retention"
                >
                  {runNowMutation.isPending ? (
                    <Loader2 size={14} className="animate-spin mr-2" />
                  ) : (
                    <RotateCw size={14} className="mr-2" />
                  )}
                  Kjør prune nå
                </Button>
              </>
            )}
          </div>
          {!validNumber && (
            <div
              className="mt-1 text-[11px] text-rose-600"
              data-testid="text-legacy-retention-invalid"
            >
              {`Må være et heltall mellom ${LEGACY_RETENTION_MIN} og ${LEGACY_RETENTION_MAX}.`}
            </div>
          )}
          <div className="mt-2 text-[11px] text-stone-500" data-testid="text-legacy-retention-meta">
            Sist endret: {updatedAtLabel}
            {settings.updatedBy ? ` av ${settings.updatedBy}` : ""}
          </div>
          {lastRun && (
            <dl
              className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-[11px] max-w-md"
              data-testid="panel-legacy-retention-last-run"
            >
              <dt className="text-stone-500">Siste kjøring</dt>
              <dd className="text-stone-800" data-testid="text-legacy-retention-last-status">
                {lastRun.status ?? "—"}
              </dd>
              <dt className="text-stone-500">Slettet rader</dt>
              <dd
                className="text-stone-800 tabular-nums"
                data-testid="text-legacy-retention-last-deleted"
              >
                {lastRun.deleted ?? "—"}
              </dd>
              <dt className="text-stone-500">Cutoff</dt>
              <dd className="text-stone-800" data-testid="text-legacy-retention-last-cutoff">
                {lastRun.cutoffAt ? new Date(lastRun.cutoffAt).toLocaleString("nb-NO") : "—"}
              </dd>
              {lastRun.errorMessage && (
                <>
                  <dt className="text-rose-700">Feil</dt>
                  <dd
                    className="text-rose-700 col-span-1"
                    data-testid="text-legacy-retention-last-error"
                  >
                    {lastRun.errorMessage}
                  </dd>
                </>
              )}
            </dl>
          )}
        </>
      )}
    </Card>
  );
}
