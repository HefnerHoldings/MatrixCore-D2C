import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BellOff, CheckCircle2, Clock, Loader2, Settings2 } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

// Task #666 — Vis varsel-historikk og status for kvalitets-overvåkeren
// (`scheduler/novelty-quality-alerts`). Lister de N siste varslene av
// typene `novelty_red_high` / `auto_regen_low` med observert verdi vs.
// terskel, viser cooldown-status (når neste varsel kan fyres) per type,
// og gir en "kvitter ut"-knapp som nullstiller cooldown for typen.

type AlertKind = "novelty_red_high" | "auto_regen_low";

interface AlertItem {
  id: string;
  type: AlertKind;
  title: string;
  message: string;
  severity: string;
  read: boolean;
  observed: number | null;
  threshold: number | null;
  createdAt: string | null;
  acknowledgedAt: string | null;
  // Task #983 — display name / e-post på admin-en som kvitterte ut
  // varselet, slik at hele teamet ser "kvittert ut av X kl Y".
  acknowledgedBy: string | null;
}

interface CooldownInfo {
  active: boolean;
  lastTriggeredAt: string | null;
  nextEligibleAt: string | null;
  cooldownHours: number;
}

interface QualityAlertsResponse {
  alerts: AlertItem[];
  cooldown: Record<AlertKind, CooldownInfo>;
  thresholds: {
    redAlertPct: number;
    autoRegenFloor: number;
    cooldownHours: number;
  };
}

const KIND_LABEL: Record<AlertKind, string> = {
  novelty_red_high: "For mange røde novelty-rapporter",
  auto_regen_low: "Auto-omskriving lykkes sjelden",
};

const KIND_SHORT: Record<AlertKind, string> = {
  novelty_red_high: "Røde novelty",
  auto_regen_low: "Auto-omskriving",
};

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("nb-NO", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtPct(value: number | null | undefined, fractionDigits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(fractionDigits)} %`;
}

function fmtRelative(target: string | null, now: number): string {
  if (!target) return "—";
  const t = new Date(target).getTime();
  if (Number.isNaN(t)) return "—";
  const diffMs = t - now;
  const future = diffMs > 0;
  const abs = Math.abs(diffMs);
  const minutes = Math.round(abs / 60000);
  if (minutes < 60) {
    return future ? `om ${minutes} min` : `for ${minutes} min siden`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 48) {
    return future ? `om ${hours} t` : `for ${hours} t siden`;
  }
  const days = Math.round(hours / 24);
  return future ? `om ${days} dager` : `for ${days} dager siden`;
}

function CooldownBadge({ kind, info, now }: { kind: AlertKind; info: CooldownInfo; now: number }) {
  if (!info.active) {
    return (
      <div
        className="flex items-start gap-2 border border-emerald-200 bg-emerald-50/50 p-3"
        data-testid={`hub-cooldown-${kind}`}
      >
        <CheckCircle2 size={14} className="mt-0.5 text-emerald-600 shrink-0" />
        <div className="min-w-0">
          <div className="text-[11px] tracking-[0.12em] uppercase text-emerald-700 font-semibold">
            {KIND_SHORT[kind]}
          </div>
          <div className="text-[12px] text-emerald-800 mt-0.5">
            Klar — nytt varsel kan fyre umiddelbart hvis terskel passeres.
          </div>
          <div className="text-[11px] text-emerald-700/70 mt-0.5">
            Cooldown: {info.cooldownHours} t
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      className="flex items-start gap-2 border border-amber-200 bg-amber-50/50 p-3"
      data-testid={`hub-cooldown-${kind}`}
    >
      <Clock size={14} className="mt-0.5 text-amber-600 shrink-0" />
      <div className="min-w-0">
        <div className="text-[11px] tracking-[0.12em] uppercase text-amber-700 font-semibold">
          {KIND_SHORT[kind]}
        </div>
        <div className="text-[12px] text-amber-800 mt-0.5" data-testid={`hub-cooldown-${kind}-next`}>
          Neste varsel mulig {fmtRelative(info.nextEligibleAt, now)} ({fmtDateTime(info.nextEligibleAt)})
        </div>
        <div className="text-[11px] text-amber-700/70 mt-0.5">
          Sist utløst {fmtRelative(info.lastTriggeredAt, now)} · cooldown {info.cooldownHours} t
        </div>
      </div>
    </div>
  );
}

interface ThresholdFormState {
  redAlertPctPct: string;
  autoRegenFloorPct: string;
  cooldownHours: string;
}

interface ThresholdFormErrors {
  redAlertPctPct?: string;
  autoRegenFloorPct?: string;
  cooldownHours?: string;
}

function validateThresholdForm(form: ThresholdFormState): ThresholdFormErrors {
  const errors: ThresholdFormErrors = {};
  const red = Number(form.redAlertPctPct);
  if (!Number.isFinite(red) || red < 0 || red > 100) {
    errors.redAlertPctPct = "Må være 0–100 %";
  }
  const floor = Number(form.autoRegenFloorPct);
  if (!Number.isFinite(floor) || floor < 0 || floor > 100) {
    errors.autoRegenFloorPct = "Må være 0–100 %";
  }
  const hours = Number(form.cooldownHours);
  if (!Number.isFinite(hours) || !Number.isInteger(hours) || hours < 1 || hours > 720) {
    errors.cooldownHours = "Må være heltall 1–720";
  }
  return errors;
}

export function QualityAlertsWidget() {
  const queryClient = useQueryClient();
  const now = Date.now();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ThresholdFormState>({
    redAlertPctPct: "",
    autoRegenFloorPct: "",
    cooldownHours: "",
  });
  const [formErrors, setFormErrors] = useState<ThresholdFormErrors>({});

  const alertsQ = useQuery<QualityAlertsResponse>({
    queryKey: ["article-hub-quality-alerts"],
    queryFn: () => apiRequest<QualityAlertsResponse>("/api/admin/article-hub/quality-alerts"),
    refetchInterval: 60_000,
  });

  const thresholdsMutation = useMutation({
    mutationFn: (payload: {
      noveltyRedAlertPct: number;
      autoRegenSuccessFloor: number;
      noveltyAlertCooldownHours: number;
    }) =>
      apiRequest<{ success: boolean }>(
        "/api/admin/article-hub/quality-alerts/thresholds",
        { method: "PATCH", body: JSON.stringify(payload) },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["article-hub-quality-alerts"] });
      setEditing(false);
    },
  });

  const ackMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ success: boolean }>(
        `/api/admin/article-hub/quality-alerts/${id}/acknowledge`,
        { method: "POST" },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["article-hub-quality-alerts"] });
    },
  });

  const data = alertsQ.data;
  const sortedAlerts = useMemo(() => data?.alerts ?? [], [data]);

  return (
    <div className="border border-stone-200 bg-white p-4 space-y-4" data-testid="hub-quality-alerts-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-stone-900" data-testid="hub-quality-alerts-heading">
            Kvalitets-varsler
          </h3>
          <p className="text-[12px] text-stone-500 mt-0.5">
            Fra den daglige kvalitets-overvåkeren. Tersklene under settes i pipeline-innstillingene.
          </p>
        </div>
        {alertsQ.isFetching && (
          <Loader2 size={14} className="animate-spin text-stone-400" data-testid="hub-quality-alerts-loading" />
        )}
      </div>

      {alertsQ.isError && (
        <div
          className="border border-rose-200 bg-rose-50/60 p-3 text-[12px] text-rose-800 flex items-center gap-2"
          data-testid="hub-quality-alerts-error"
        >
          <AlertTriangle size={14} />
          Kunne ikke hente kvalitets-varsler: {(alertsQ.error as Error).message}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="hub-cooldown-grid">
            <CooldownBadge kind="novelty_red_high" info={data.cooldown.novelty_red_high} now={now} />
            <CooldownBadge kind="auto_regen_low" info={data.cooldown.auto_regen_low} now={now} />
          </div>

          <div className="border-t border-stone-100 pt-3">
            <div className="flex items-start justify-between gap-3">
              <div
                className="text-[11px] text-stone-500 flex flex-wrap gap-x-4 gap-y-1"
                data-testid="hub-quality-alerts-thresholds"
              >
                <span>
                  Terskel røde: <span className="text-stone-700 font-medium">{fmtPct(data.thresholds.redAlertPct)}</span>
                </span>
                <span>
                  Min auto-omskriving:{" "}
                  <span className="text-stone-700 font-medium">{fmtPct(data.thresholds.autoRegenFloor)}</span>
                </span>
                <span>
                  Cooldown:{" "}
                  <span className="text-stone-700 font-medium">{data.thresholds.cooldownHours} t</span>
                </span>
              </div>
              {!editing && (
                <button
                  type="button"
                  onClick={() => {
                    setForm({
                      redAlertPctPct: (data.thresholds.redAlertPct * 100).toFixed(1),
                      autoRegenFloorPct: (data.thresholds.autoRegenFloor * 100).toFixed(1),
                      cooldownHours: String(data.thresholds.cooldownHours),
                    });
                    setFormErrors({});
                    thresholdsMutation.reset();
                    setEditing(true);
                  }}
                  className="text-[11px] px-2.5 py-1 border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 flex items-center gap-1 shrink-0"
                  data-testid="button-edit-thresholds"
                >
                  <Settings2 size={12} />
                  Juster terskler
                </button>
              )}
            </div>

            {editing && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const errors = validateThresholdForm(form);
                  setFormErrors(errors);
                  if (Object.keys(errors).length > 0) return;
                  thresholdsMutation.mutate({
                    noveltyRedAlertPct: Number(form.redAlertPctPct) / 100,
                    autoRegenSuccessFloor: Number(form.autoRegenFloorPct) / 100,
                    noveltyAlertCooldownHours: Number(form.cooldownHours),
                  });
                }}
                className="mt-3 border border-stone-200 bg-stone-50/50 p-3 space-y-3"
                data-testid="form-edit-thresholds"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <label className="block text-[11px] text-stone-700">
                    <span className="block mb-1 font-medium">Terskel røde (%)</span>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={100}
                      value={form.redAlertPctPct}
                      onChange={(e) => setForm((f) => ({ ...f, redAlertPctPct: e.target.value }))}
                      className="w-full border border-stone-300 px-2 py-1 text-[12px] tabular-nums"
                      data-testid="input-threshold-red-pct"
                    />
                    {formErrors.redAlertPctPct && (
                      <span className="block mt-1 text-rose-700" data-testid="error-threshold-red-pct">
                        {formErrors.redAlertPctPct}
                      </span>
                    )}
                  </label>
                  <label className="block text-[11px] text-stone-700">
                    <span className="block mb-1 font-medium">Min auto-omskriving (%)</span>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={100}
                      value={form.autoRegenFloorPct}
                      onChange={(e) => setForm((f) => ({ ...f, autoRegenFloorPct: e.target.value }))}
                      className="w-full border border-stone-300 px-2 py-1 text-[12px] tabular-nums"
                      data-testid="input-threshold-auto-regen-pct"
                    />
                    {formErrors.autoRegenFloorPct && (
                      <span className="block mt-1 text-rose-700" data-testid="error-threshold-auto-regen-pct">
                        {formErrors.autoRegenFloorPct}
                      </span>
                    )}
                  </label>
                  <label className="block text-[11px] text-stone-700">
                    <span className="block mb-1 font-medium">Cooldown (timer)</span>
                    <input
                      type="number"
                      step="1"
                      min={1}
                      max={720}
                      value={form.cooldownHours}
                      onChange={(e) => setForm((f) => ({ ...f, cooldownHours: e.target.value }))}
                      className="w-full border border-stone-300 px-2 py-1 text-[12px] tabular-nums"
                      data-testid="input-threshold-cooldown-hours"
                    />
                    {formErrors.cooldownHours && (
                      <span className="block mt-1 text-rose-700" data-testid="error-threshold-cooldown-hours">
                        {formErrors.cooldownHours}
                      </span>
                    )}
                  </label>
                </div>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-[11px] text-stone-500">
                    Lagres til pipeline-innstillingene og påvirker scheduleren umiddelbart.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setFormErrors({});
                        thresholdsMutation.reset();
                      }}
                      disabled={thresholdsMutation.isPending}
                      className="text-[11px] px-3 py-1.5 border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                      data-testid="button-cancel-thresholds"
                    >
                      Avbryt
                    </button>
                    <button
                      type="submit"
                      disabled={thresholdsMutation.isPending}
                      className="text-[11px] px-3 py-1.5 border border-stone-900 bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-50 flex items-center gap-1"
                      data-testid="button-save-thresholds"
                    >
                      {thresholdsMutation.isPending && <Loader2 size={11} className="animate-spin" />}
                      Lagre
                    </button>
                  </div>
                </div>
                {thresholdsMutation.isError && (
                  <div
                    className="border border-rose-200 bg-rose-50/60 p-2 text-[11px] text-rose-800 flex items-center gap-2"
                    data-testid="error-thresholds-mutation"
                  >
                    <AlertTriangle size={12} />
                    {(thresholdsMutation.error as Error).message}
                  </div>
                )}
              </form>
            )}
          </div>

          {sortedAlerts.length === 0 ? (
            <div
              className="py-6 text-center border border-dashed border-stone-200"
              data-testid="hub-quality-alerts-empty"
            >
              <BellOff size={20} className="mx-auto text-stone-400" />
              <div className="text-sm text-stone-700 font-medium mt-2">Ingen varsler enda.</div>
              <div className="text-[12px] text-stone-500 mt-1">
                Overvåkeren kjører daglig og varsler bare når en terskel passeres i siste 7 dager.
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-stone-100 border border-stone-200" data-testid="hub-quality-alerts-list">
              {sortedAlerts.map((alert) => {
                const kindLabel = KIND_LABEL[alert.type] ?? alert.type;
                const acknowledged = !!alert.acknowledgedAt;
                const tone = acknowledged
                  ? "bg-stone-50/60"
                  : alert.severity === "error"
                    ? "bg-rose-50/30"
                    : "bg-amber-50/20";
                return (
                  <li
                    key={alert.id}
                    className={`p-3 ${tone}`}
                    data-testid={`hub-alert-row-${alert.id}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[10px] tracking-[0.12em] uppercase font-semibold px-1.5 py-0.5 border ${
                              alert.type === "novelty_red_high"
                                ? "border-rose-200 text-rose-700 bg-rose-50"
                                : "border-amber-200 text-amber-700 bg-amber-50"
                            }`}
                            data-testid={`hub-alert-kind-${alert.id}`}
                          >
                            {KIND_SHORT[alert.type] ?? alert.type}
                          </span>
                          <span
                            className="text-[11px] text-stone-500 tabular-nums"
                            data-testid={`hub-alert-date-${alert.id}`}
                          >
                            {fmtDateTime(alert.createdAt)}
                          </span>
                          {acknowledged && (
                            <span
                              className="text-[10px] tracking-[0.12em] uppercase font-semibold px-1.5 py-0.5 border border-emerald-200 text-emerald-700 bg-emerald-50"
                              data-testid={`hub-alert-ack-badge-${alert.id}`}
                            >
                              {alert.acknowledgedBy
                                ? `Kvittert ut av ${alert.acknowledgedBy}`
                                : "Kvittert ut"}
                            </span>
                          )}
                        </div>
                        <div
                          className="text-sm text-stone-900 font-medium mt-1"
                          data-testid={`hub-alert-title-${alert.id}`}
                        >
                          {kindLabel}
                        </div>
                        <div
                          className="text-[12px] text-stone-600 mt-1 leading-relaxed"
                          data-testid={`hub-alert-message-${alert.id}`}
                        >
                          {alert.message}
                        </div>
                        <div
                          className="text-[11px] text-stone-500 mt-2 flex flex-wrap gap-x-4 gap-y-1 tabular-nums"
                          data-testid={`hub-alert-meta-${alert.id}`}
                        >
                          <span>
                            Observert:{" "}
                            <span className="text-stone-800 font-medium">{fmtPct(alert.observed)}</span>
                          </span>
                          <span>
                            Terskel:{" "}
                            <span className="text-stone-800 font-medium">{fmtPct(alert.threshold)}</span>
                          </span>
                          <a
                            href="#hub-quality-heading"
                            className="text-stone-700 underline underline-offset-2 hover:text-stone-900"
                            data-testid={`hub-alert-link-stats-${alert.id}`}
                          >
                            Se kvalitets-statistikk →
                          </a>
                        </div>
                      </div>
                      <div className="shrink-0">
                        {!acknowledged ? (
                          <button
                            type="button"
                            onClick={() => ackMutation.mutate(alert.id)}
                            disabled={ackMutation.isPending}
                            className="text-[11px] px-3 py-1.5 border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                            data-testid={`button-ack-alert-${alert.id}`}
                            title="Marker som håndtert og nullstill cooldown for denne varsel-typen"
                          >
                            {ackMutation.isPending && ackMutation.variables === alert.id ? (
                              <span className="flex items-center gap-1">
                                <Loader2 size={11} className="animate-spin" />
                                Kvitterer…
                              </span>
                            ) : (
                              "Kvitter ut"
                            )}
                          </button>
                        ) : (
                          <span
                            className="text-[11px] text-stone-500"
                            data-testid={`text-ack-time-${alert.id}`}
                          >
                            {fmtRelative(alert.acknowledgedAt, now)}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {ackMutation.isError && (
            <div
              className="border border-rose-200 bg-rose-50/60 p-3 text-[12px] text-rose-800 flex items-center gap-2"
              data-testid="hub-ack-error"
            >
              <AlertTriangle size={14} />
              Kunne ikke kvittere ut varselet: {(ackMutation.error as Error).message}
            </div>
          )}
        </>
      )}
    </div>
  );
}
