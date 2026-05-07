// Task #1014 — Konfig + status for ukentlig "topp gjentakende mappinger"-
// rapport på e-post. Viser av/på-toggle, mottakerliste, valg for tom-uke-
// oppførsel, last-run-status og en "Kjør nå"-knapp. Drift bruker dette
// kortet til å verifisere at mandagens utsending faktisk har gått, og
// til å justere mottakere uten å redigere database-rader manuelt.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "./ui";
import { api } from "./types";
import { formatTriggeredAt } from "./formatters";

import { useTranslation } from "react-i18next";
interface WeeklyReportSettings {
  enabled: boolean;
  recipients: string[];
  emptyBehavior: "skip" | "send_empty";
  days: number;
  limit: number;
  updatedAt?: string;
  updatedBy?: string | null;
}

interface WeeklyReportLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "skipped" | "running" | null;
  errorMessage: string | null;
  weekKey: string | null;
  itemsCount: number | null;
  totalAlerts: number | null;
  recipients: number | null;
  sent: number | null;
  failed: number | null;
  trigger: string | null;
  reason: string | null;
}

const REASON_LABEL: Record<string, string> = {
  outside_window: "utenfor mandags-vinduet",
  disabled: t("weeklyReportSettingsCard:rapportDeaktivert"),
  no_recipients: "ingen mottakere konfigurert",
  already_ran_this_week: "allerede sendt denne uken",
  empty_skip: "ingen alarmer denne uken (hoppet over)",
};

export function WeeklyReportSettingsCard() {
  const qc = useQueryClient();
  const settingsQ = useQuery<{ settings: WeeklyReportSettings; lastRun: WeeklyReportLastRun | null }>({
    queryKey: ["/api/admin/connectors/weekly-report/settings"],
    queryFn: () => api("/api/admin/connectors/weekly-report/settings"),
    refetchInterval: 60_000,
  });

  const [enabled, setEnabled] = useState(false);
  const [recipientsText, setRecipientsText] = useState("");
  const [emptyBehavior, setEmptyBehavior] = useState<"skip" | "send_empty">("skip");
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [runFeedback, setRunFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Sync local state med server-state når settings lastes — men ikke
  // overskrive brukerens upublisert input (`dirty`).
  useEffect(() => {
    if (!settingsQ.data || dirty) return;
    setEnabled(settingsQ.data.settings.enabled);
    setRecipientsText(settingsQ.data.settings.recipients.join("\n"));
    setEmptyBehavior(settingsQ.data.settings.emptyBehavior);
  }, [settingsQ.data, dirty]);

  const recipientsParsed = useMemo(() => {
    return recipientsText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [recipientsText]);

  const recipientsInvalid = recipientsParsed.filter((r) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r));

  const saveM = useMutation({
    mutationFn: (body: Partial<WeeklyReportSettings>) =>
      api<{ settings: WeeklyReportSettings }>("/api/admin/connectors/weekly-report/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      setDirty(false);
      setSaveError(null);
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/weekly-report/settings"] });
    },
    onError: (err) => {
      setSaveError(String((err as Error)?.message ?? err));
    },
  });

  const runNowM = useMutation({
    mutationFn: () => api<{ ok: boolean; result?: { status: string; reason?: string; sent: number; failed: number; itemsCount: number; totalAlerts: number }; error?: string }>(
      "/api/admin/connectors/weekly-report/run-now",
      { method: "POST" },
    ),
    onSuccess: (r) => {
      if (r.ok && r.result) {
        const result = r.result;
        const reasonLabel = result.reason ? (REASON_LABEL[result.reason] ?? result.reason) : null;
        const message = result.status === "completed"
          ? t("weeklyReportSettingsCard:rapportSendtResultitemscountMappingEr", { resultitemsCount: result.itemsCount, resulttotalAlerts: result.totalAlerts, resultsent: result.sent, resultsentresultfail: result.sent + result.failed })
          : result.status === "skipped"
            ? `Hoppet over: ${reasonLabel ?? "ukjent grunn"}`
            : t("weeklyReportSettingsCard:feiletReasonlabelUkjentf", { reasonLabel__ukjentf: reasonLabel ?? "ukjent feil" });
        setRunFeedback({ ok: result.status === "completed", message });
      } else {
        setRunFeedback({ ok: false, message: r.error ?? "ukjent feil" });
      }
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/weekly-report/settings"] });
    },
    onError: (err) => {
      setRunFeedback({ ok: false, message: String((err as Error)?.message ?? err) });
    },
  });

  const lastRun = settingsQ.data?.lastRun ?? null;
  const canSave = !recipientsInvalid.length && dirty && !saveM.isPending;
  const canRunNow = enabled && recipientsParsed.length > 0 && !runNowM.isPending;

  const handleSave = () => {
    setSaveError(null);
    saveM.mutate({
      enabled,
      recipients: recipientsParsed,
      emptyBehavior,
    });
  };

  return (
    <Card title="Ukerapport · mapping-helse (mandag 07:00)">
      <div data-testid="panel-weekly-report-settings" style={{ display: "grid", gap: 12, fontSize: 12 }}>
        <div style={{ opacity: 0.8 }}>
          Sender CSV med samme topp-liste som UI-en eksporterer
          (med kvitterte alarmer inkludert) til mottakerne under hver
          mandag morgen. Skipper helt hvis lista er tom — med mindre
          {t("weeklyReportSettingsCard:duVelgerSendTomRapport")}
        </div>

        <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <input
            type="checkbox"
            data-testid="toggle-weekly-report-enabled"
            checked={enabled}
            onChange={(e) => { setEnabled(e.target.checked); setDirty(true); }}
          />
          <span>Aktiver automatisk ukerapport</span>
        </label>

        <div style={{ display: "grid", gap: 4 }}>
          <label style={{ fontSize: 11, opacity: 0.8 }}>
            Mottakere (én e-post pr. linje, eller komma-separert)
          </label>
          <textarea
            data-testid="textarea-weekly-report-recipients"
            value={recipientsText}
            onChange={(e) => { setRecipientsText(e.target.value); setDirty(true); }}
            rows={3}
            placeholder="drift@firma.no&#10;leverandor@firma.no"
            style={{
              padding: 8, background: "#0a1218", border: "1px solid #1f2d3d",
              color: "#cde3ee", borderRadius: 3, fontSize: 12, fontFamily: "monospace",
              resize: "vertical",
            }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.7 }}>
            <span data-testid="text-weekly-report-recipient-count">
              {recipientsParsed.length} mottaker{recipientsParsed.length === 1 ? "" : "e"}
            </span>
            {recipientsInvalid.length > 0 ? (
              <span data-testid="text-weekly-report-recipient-error" style={{ color: "#e0a3a3" }}>
                Ugyldig: {recipientsInvalid.join(", ")}
              </span>
            ) : null}
          </div>
        </div>

        <div style={{ display: "grid", gap: 4 }}>
          <label style={{ fontSize: 11, opacity: 0.8 }}>{t("weeklyReportSettingsCard:hvaGjoerViIEn")}</label>
          <select
            data-testid="select-weekly-report-empty-behavior"
            value={emptyBehavior}
            onChange={(e) => { setEmptyBehavior(e.target.value as "skip" | "send_empty"); setDirty(true); }}
            style={{
              padding: 6, background: "#0a1218", border: "1px solid #1f2d3d",
              color: "#cde3ee", borderRadius: 3, fontSize: 12,
            }}
          >
            <option value="skip">Hopp over — ikke send e-post</option>
            <option value="send_empty">{t("weeklyReportSettingsCard:sendRapportMedTomCsv")}</option>
          </select>
        </div>

        {saveError ? (
          <div data-testid="text-weekly-report-save-error" style={{ color: "#e0a3a3", fontSize: 11 }}>
            Lagring feilet: {saveError}
          </div>
        ) : null}

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            data-testid="button-weekly-report-save"
            disabled={!canSave}
            onClick={handleSave}
            style={{
              padding: "6px 14px", borderRadius: 4, fontSize: 12,
              border: "1px solid #2d5e4a",
              background: canSave ? "#143a2e" : "#0a1218",
              color: canSave ? "#a3e0c7" : "#5a6c7a",
              cursor: canSave ? "pointer" : "not-allowed",
            }}
          >{saveM.isPending ? t("weeklyReportSettingsCard:lagrer") : t("weeklyReportSettingsCard:lagre")}</button>
          <button
            type="button"
            data-testid="button-weekly-report-run-now"
            disabled={!canRunNow}
            onClick={() => { setRunFeedback(null); runNowM.mutate(); }}
            title={!enabled
              ? t("weeklyReportSettingsCard:aktiverRapportenFoerst")
              : recipientsParsed.length === 0
                ? "Legg til minst én mottaker"
                : t("weeklyReportSettingsCard:kjoerJobbenNaaUavhengigAv")}
            style={{
              padding: "6px 14px", borderRadius: 4, fontSize: 12,
              border: "1px solid #2d4a5e",
              background: canRunNow ? "#143047" : "#0a1218",
              color: canRunNow ? "#cde3ee" : "#5a6c7a",
              cursor: canRunNow ? "pointer" : "not-allowed",
            }}
          >{runNowM.isPending ? t("weeklyReportSettingsCard:kjoerer") : t("weeklyReportSettingsCard:kjoerNaa")}</button>
          <a
            data-testid="link-weekly-report-preview"
            href="/api/admin/connectors/weekly-report/preview.csv"
            target="_blank"
            rel="noreferrer"
            style={{
              padding: "6px 14px", borderRadius: 4, fontSize: 12,
              border: "1px solid #2d4a5e", background: "#0a1218",
              color: "#cde3ee", textDecoration: "none",
            }}
          >{t("weeklyReportSettingsCard:lastNedForhaandsvisning")}</a>
        </div>

        {runFeedback ? (
          <div
            data-testid="text-weekly-report-run-feedback"
            style={{
              padding: "8px 10px", borderRadius: 4, fontSize: 12,
              border: runFeedback.ok ? "1px solid #2d5e4a" : "1px solid #5e4a2d",
              background: runFeedback.ok ? "#0e2a1e" : "#3a2e14",
              color: runFeedback.ok ? "#a3e0c7" : "#e0c7a3",
            }}
          >{runFeedback.message}</div>
        ) : null}

        <div data-testid="text-weekly-report-last-run" style={{
          marginTop: 4, padding: "8px 10px", borderRadius: 4,
          border: "1px solid #1f2d3d", background: "#0a1218", fontSize: 12,
        }}>
          <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 4 }}>{t("weeklyReportSettingsCard:sisteKjoering")}</div>
          {!lastRun ? (
            <span style={{ opacity: 0.7 }}>{t("weeklyReportSettingsCard:aldriKjoertFoersteMandagEtter")}</span>
          ) : (
            <div style={{ display: "grid", gap: 2 }}>
              <div>
                <strong style={{
                  color: lastRun.status === "completed" ? "#a3e0c7"
                    : lastRun.status === "failed" ? "#e0a3a3"
                    : "#e0c7a3",
                }}>
                  {lastRun.status === "completed" ? "✓ Sendt"
                    : lastRun.status === "failed" ? "✗ Feilet"
                    : lastRun.status === "skipped" ? "⊘ Hoppet over"
                    : lastRun.status ?? "ukjent"}
                </strong>
                {" "}{lastRun.startedAt ? formatTriggeredAt(lastRun.startedAt) : ""}
                {lastRun.weekKey ? <> · uke <code>{lastRun.weekKey}</code></> : null}
                {lastRun.trigger ? <> · {lastRun.trigger === "manual" ? "manuell" : "automatisk"}</> : null}
              </div>
              {lastRun.status === "completed" && lastRun.itemsCount !== null ? (
                <div style={{ opacity: 0.85 }}>
                  {lastRun.itemsCount} mapping{lastRun.itemsCount === 1 ? "" : "er"},{" "}
                  {lastRun.totalAlerts ?? 0} alarmer ·{" "}
                  {lastRun.sent ?? 0}/{(lastRun.sent ?? 0) + (lastRun.failed ?? 0)} e-post sendt
                  {lastRun.failed && lastRun.failed > 0 ? <> ({lastRun.failed} feilet)</> : null}
                </div>
              ) : null}
              {lastRun.status === "skipped" && lastRun.reason ? (
                <div style={{ opacity: 0.85 }}>
                  Grunn: {REASON_LABEL[lastRun.reason] ?? lastRun.reason}
                </div>
              ) : null}
              {lastRun.errorMessage ? (
                <div style={{ color: "#e0a3a3", opacity: 0.95 }}>
                  Feil: {lastRun.errorMessage.slice(0, 240)}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
