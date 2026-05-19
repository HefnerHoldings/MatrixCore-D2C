// Task #2266 — HealthSettingsPanel: status, uptime-tidslinje, intervall-/terskel-form
// og "Sjekk nå"-knapp for live-statussjekken.
import { useState } from "react";
import { HeartPulse, Loader2, Save } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, StatusPill } from "../../shared/_shell";
import type { DeployConfigResponse, StorefrontHealthConfig } from "./types";
import { formatTime } from "./helpers";

interface Props {
  data: DeployConfigResponse;
  onSave: (
    payload: Partial<Pick<StorefrontHealthConfig, "enabled" | "intervalMinutes" | "failureThreshold">>,
  ) => void;
  savePending: boolean;
  onRunNow: () => void;
  runNowPending: boolean;
}

export function HealthSettingsPanel({
  data,
  onSave,
  savePending,
  onRunNow,
  runNowPending,
}: Props) {
  const health = data.health;
  const eff = data.healthEffective;
  const [healthEnabled, setHealthEnabled] = useState<boolean | null>(null);
  const [healthInterval, setHealthInterval] = useState<string | null>(null);
  const [healthThreshold, setHealthThreshold] = useState<string | null>(null);

  const formEnabled = healthEnabled ?? health.enabled;
  const formInterval = healthInterval ?? String(health.intervalMinutes);
  const formThreshold = healthThreshold ?? String(health.failureThreshold);
  const intervalNum = Number.parseInt(formInterval, 10);
  const thresholdNum = Number.parseInt(formThreshold, 10);
  const intervalValid = Number.isFinite(intervalNum) && intervalNum >= 1 && intervalNum <= 1440;
  const thresholdValid =
    Number.isFinite(thresholdNum) && thresholdNum >= 1 && thresholdNum <= 20;

  const dirty =
    formEnabled !== health.enabled ||
    (intervalValid && intervalNum !== health.intervalMinutes) ||
    (thresholdValid && thresholdNum !== health.failureThreshold);

  const failures = health.consecutiveFailures ?? 0;
  const isDown = failures >= eff.failureThreshold && eff.failureThreshold >= 1;
  const noUrl = !data.env.STOREFRONT_PUBLIC_URL;

  return (
    <Card
      title="Live-statussjekk"
      subtitle={
        noUrl
          ? "STOREFRONT_PUBLIC_URL er ikke satt — bakgrunnsjobben er deaktivert."
          : `Pinger ${data.env.STOREFRONT_PUBLIC_URL}/healthz hvert ${eff.intervalMinutes}. min. Varsler drift etter ${eff.failureThreshold} mislykkede sjekker på rad.`
      }
      action={
        <Button
          size="sm"
          variant="ghost"
          onClick={onRunNow}
          disabled={runNowPending || noUrl}
          data-testid="button-health-run-now"
        >
          {runNowPending ? (
            <Loader2 size={14} className="animate-spin mr-2" />
          ) : (
            <HeartPulse size={14} className="mr-2" />
          )}
          Sjekk nå
        </Button>
      }
    >
      <div className="space-y-4" data-testid="block-health">
        <div className="flex flex-wrap items-center gap-2">
          {!eff.enabled ? (
            <StatusPill tone="warn">Deaktivert</StatusPill>
          ) : isDown ? (
            <StatusPill tone="crit">Storefront nede ({failures} feil på rad)</StatusPill>
          ) : health.lastProbeAt == null ? (
            <StatusPill tone="warn">Ikke probet ennå</StatusPill>
          ) : health.lastProbeOk ? (
            <StatusPill tone="ok">OK</StatusPill>
          ) : (
            <StatusPill tone="warn">{failures} feil — under terskel</StatusPill>
          )}
          {eff.envOverrides.enabled && <StatusPill tone="warn">Av/på styrt av env</StatusPill>}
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
            {health.lastSuccessAt ? (
              formatTime(health.lastSuccessAt)
            ) : (
              <span className="text-stone-400">Aldri</span>
            )}
          </dd>

          <dt className="text-stone-500">Mislykkede sjekker på rad</dt>
          <dd className="text-stone-800 font-mono" data-testid="text-health-consecutive">
            {failures} / {eff.failureThreshold}
          </dd>

          <dt className="text-stone-500">Siste varsel sendt</dt>
          <dd className="text-stone-800" data-testid="text-health-last-alert">
            {health.lastAlertAt ? (
              formatTime(health.lastAlertAt)
            ) : (
              <span className="text-stone-400">—</span>
            )}
          </dd>
        </dl>

        <div className="border-t border-stone-100 pt-4 space-y-3" data-testid="block-health-history">
          <div className="text-xs font-medium text-stone-700">Utfalls-historikk</div>
          <div className="grid grid-cols-2 gap-3">
            {(["last24h", "last7d"] as const).map((key) => {
              const w = data.uptime[key];
              const label = key === "last24h" ? "Siste 24 timer" : "Siste 7 dager";
              const failed = Math.max(0, w.total - w.ok);
              const pctText =
                w.uptime == null
                  ? "—"
                  : `${(w.uptime * 100).toFixed(w.uptime >= 0.999 ? 2 : 1)}%`;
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
                  <div className="text-[10px] uppercase tracking-wide text-stone-500">{label}</div>
                  <div
                    className={`mt-0.5 font-mono text-lg font-semibold ${tone}`}
                    data-testid={`text-uptime-${key}`}
                  >
                    {pctText}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    {w.total === 0 ? (
                      "Ingen prober ennå"
                    ) : (
                      <>
                        {w.ok}/{w.total} OK
                        {failed > 0 && <span className="text-red-700"> · {failed} feil</span>}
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
              {data.probes.length === 0 && " (ingen historikk ennå)"}
            </div>
            <div
              className="flex items-end gap-[2px] h-6 border border-stone-200 bg-white px-1 py-0.5"
              data-testid="block-probe-timeline"
            >
              {data.probes.length === 0 ? (
                <div className="text-[10px] text-stone-400 self-center px-2">
                  Tidslinjen fylles etter hvert som bakgrunnsjobben kjører.
                </div>
              ) : (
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
                <table className="w-full text-[11px]" data-testid="table-probe-history">
                  <thead>
                    <tr className="text-left text-stone-500 border-b border-stone-200">
                      <th className="py-1 pr-3 font-medium">Når</th>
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
                        <td className="py-1 pr-3 text-stone-600 font-mono">{p.status ?? "—"}</td>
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
          <div className="text-xs font-medium text-stone-700">Innstillinger</div>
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
                Terskel (feil på rad)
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
              onClick={() => {
                onSave({
                  enabled: formEnabled,
                  intervalMinutes: intervalNum,
                  failureThreshold: thresholdNum,
                });
                setHealthEnabled(null);
                setHealthInterval(null);
                setHealthThreshold(null);
              }}
              disabled={!dirty || !intervalValid || !thresholdValid || savePending}
              className="bg-cyan-700 hover:bg-cyan-800 text-white"
              data-testid="button-save-health"
            >
              {savePending ? (
                <Loader2 size={14} className="animate-spin mr-2" />
              ) : (
                <Save size={14} className="mr-2" />
              )}
              Lagre
            </Button>
            {dirty && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setHealthEnabled(null);
                  setHealthInterval(null);
                  setHealthThreshold(null);
                }}
                disabled={savePending}
                className="text-stone-500"
                data-testid="button-discard-health"
              >
                Forkast
              </Button>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
