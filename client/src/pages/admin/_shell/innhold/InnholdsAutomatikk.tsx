import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, innholdNav, useNerveNavSelect, runStatusPill } from "../shared/_shell";
import {
  useAutomationSuggestions, type ScheduleRunSuggestion,
  useContentPipelines, useAutomationRuns, adminModulesApi,
  type ContentPipelineRow, type AutomationRunRow,
  useAutopilotConfig, useUpdateAutopilotConfig, useTriggerAutopilot, useAutopilotRuns,
  useScheduleRunsRecent,
  useArticleScrollEngagement,
  useContentSuggestions, type ContentSuggestion,
  formatDateTimeNb,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/admin/ConfirmDialog";
import {
  AcceptedSuggestionsCard,
  ScheduledRunsQueueCard,
  ScheduledRunsCalendarCard,
} from "@/components/admin/autopilot/AutopilotExtras";
const accent = ACCENTS.violet;

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function suggestionChannel(type: string): string {
  if (type.includes("internal_link")) return "Intern lenking";
  if (type.includes("topic") || type.includes("article")) return "Blogg";
  if (type.includes("seo")) return "SEO-side";
  if (type.includes("review")) return "Trustpilot";
  if (type.includes("newsletter")) return "Nyhetsbrev";
  if (type.includes("schedule")) return "Plan-justering";
  return "Forslag";
}

const modelChip: Record<string, string> = {
  "Sonnet": "bg-violet-50 text-violet-700",
  "Haiku":  "bg-emerald-50 text-emerald-700",
  "GPT-4o": "bg-blue-50 text-blue-700",
};

function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" {
  if (s === "active") return "ok";
  if (s === "paused") return "warn";
  if (s === "failed") return "crit";
  return "neutral";
}
function statusLabel(s: string): string {
  if (s === "active") return "Aktiv";
  if (s === "paused") return "Pauset";
  if (s === "failed") return "Feilet";
  return s;
}

function PipelineDrawer({ open, onClose, onSaved, editing }: { open: boolean; onClose: () => void; onSaved: () => void; editing: ContentPipelineRow | null }) {
  const [name, setName] = useState(editing?.name ?? "");
  const [trigger, setTrigger] = useState(editing?.trigger ?? "");
  const [model, setModel] = useState<string>(editing?.model ?? "Sonnet");
  // Task #2189 — `publishMode` er sannhetskilden. `autoPublish` (legacy) er
  // nå et derivert felt som backend fortsatt forstår, men UI-et eksponerer
  // ikke lenger den separate toggle-en — det forhindrer motstridende konfig
  // (publishMode=human_first + autoPublish=true) som tidligere var mulig.
  const [publishMode, setPublishMode] = useState<"ai_first" | "human_first">(
    editing?.publishMode ?? (editing?.autoPublish ? "ai_first" : "human_first"),
  );
  const autoPublish = publishMode === "ai_first";
  const [status, setStatus] = useState<string>(editing?.status ?? "active");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-pipeline-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[460px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{editing ? "Rediger pipeline" : "Ny pipeline"}</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-pipeline-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-pipeline-name" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Trigger</label>
            <input value={trigger} onChange={(e) => setTrigger(e.target.value)} placeholder="Sesong, Ny kategori, Lav-trafikk-keyword …" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-pipeline-trigger" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Modell</label>
            <select value={model} onChange={(e) => setModel(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-pipeline-model">
              <option>Sonnet</option><option>Haiku</option><option>GPT-4o</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-pipeline-status">
              <option value="active">Aktiv</option><option value="paused">Pauset</option><option value="failed">Feilet</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Modus</label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <label
                className={`text-[12px] border rounded-md px-3 py-2 cursor-pointer ${publishMode === "ai_first" ? "border-violet-500 bg-violet-50" : "border-slate-200 hover:bg-slate-50"}`}
                data-testid="label-publish-mode-ai-first"
              >
                <input
                  type="radio"
                  name="publish-mode"
                  className="mr-2"
                  checked={publishMode === "ai_first"}
                  onChange={() => setPublishMode("ai_first")}
                  data-testid="radio-publish-mode-ai-first"
                />
                <span className="font-semibold text-slate-800">AI-først</span>
                <div className="text-[11px] text-slate-500 mt-0.5">Autopilot publiserer over kvalitets-terskel. Menneske ser kun avvik.</div>
              </label>
              <label
                className={`text-[12px] border rounded-md px-3 py-2 cursor-pointer ${publishMode === "human_first" ? "border-violet-500 bg-violet-50" : "border-slate-200 hover:bg-slate-50"}`}
                data-testid="label-publish-mode-human-first"
              >
                <input
                  type="radio"
                  name="publish-mode"
                  className="mr-2"
                  checked={publishMode === "human_first"}
                  onChange={() => setPublishMode("human_first")}
                  data-testid="radio-publish-mode-human-first"
                />
                <span className="font-semibold text-slate-800">Menneske-først</span>
                <div className="text-[11px] text-slate-500 mt-0.5">Alt går til review-køen før publisering.</div>
              </label>
            </div>
          </div>
          <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-100 rounded-md px-3 py-2" data-testid="hint-publish-mode-derived">
            {autoPublish
              ? "Auto-publisering er på fordi modus er AI-først."
              : "Auto-publisering er av fordi modus er Menneske-først."}
          </div>
          {error && <div className="text-[12px] text-rose-600">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">{"Avbryt"}</button>
            <button
              disabled={!name.trim() || !trigger.trim() || saving}
              onClick={async () => {
                setSaving(true); setError(null);
                try {
                  const body = { name: name.trim(), trigger: trigger.trim(), model, autoPublish, publishMode, status };
                  if (editing) await adminModulesApi.updateContentPipeline(editing.id, body);
                  else await adminModulesApi.createContentPipeline(body);
                  onSaved(); onClose();
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
              }}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-pipeline"
            >{saving ? "Lagrer…" : editing ? "Lagre" : "Opprett pipeline"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Task #1755 — Autopilot-styringskort: toggle, manuell trigger, neste/siste kjøring,
// schedule-runs-historikk. Tidligere bare nåbar via dødskode-`InnholdSeksjon.tsx`.
function AutopilotControlCard() {
  const { t } = useTranslation();
  const cfgQ = useAutopilotConfig();
  const updateCfg = useUpdateAutopilotConfig();
  const triggerRun = useTriggerAutopilot();
  const runsQ = useAutopilotRuns(5);
  const scheduleRunsQ = useScheduleRunsRecent(5);
  const [busy, setBusy] = useState<"toggle" | "trigger" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();

  const cfg = cfgQ.data;
  const enabled = cfg?.enabled ?? false;

  const handleToggle = async () => {
    if (!cfg) return;
    setBusy("toggle"); setError(null);
    try { await updateCfg.mutateAsync({ enabled: !enabled }); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };

  const handleTrigger = async () => {
    const ok = await askConfirm({
      title: t("innholdsAutomatikk.autopilotConfirm"),
      description: t("innholdsAutomatikk.autopilotConfirmManual"),
      confirmLabel: t("innholdsAutomatikk.autopilotTriggerNow"),
      tone: "default",
    });
    if (!ok) return;
    setBusy("trigger"); setError(null);
    try { await triggerRun.mutateAsync(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };

  const dayLabels = t("innholdsAutomatikk.dayShortLabels").split(",");
  const cadence = cfg ? `${dayLabels[cfg.scheduleDayOfWeek] ?? "?"} kl. ${String(cfg.scheduleHour).padStart(2,"0")}:00` : "—";
  const perRun = cfg ? `${cfg.textsPerRun} tekster · ${cfg.imagesPerRun} bilder · ${cfg.videosPerRun} videoer · ${cfg.landingPagesPerRun} LP` : "—";

  return (
    <Card
      title={t("innholdsAutomatikk.autopilotTitle")}
      subtitle={t("innholdsAutomatikk.autopilotSubtitle")}
      action={
        <div className="flex items-center gap-2">
          <button
            onClick={handleTrigger}
            disabled={!cfg || busy !== null}
            className={`text-[12px] border border-slate-200 rounded-md px-3 py-1.5 disabled:opacity-50 hover:bg-slate-50`}
            data-testid="btn-autopilot-trigger"
          >
            {busy === "trigger" ? t("innholdsAutomatikk.autopilotStarting") : t("innholdsAutomatikk.autopilotTriggerNow")}
          </button>
          <button
            onClick={handleToggle}
            disabled={!cfg || busy !== null}
            className={`text-[12px] rounded-md px-3 py-1.5 disabled:opacity-50 ${enabled ? "bg-emerald-600 text-white hover:bg-emerald-700" : `${accent.bg} text-white hover:opacity-90`}`}
            data-testid="btn-autopilot-toggle"
          >
            {busy === "toggle" ? t("innholdsAutomatikk.lagrer") : enabled ? t("innholdsAutomatikk.autopilotTurnOff") : t("innholdsAutomatikk.autopilotTurnOn")}
          </button>
        </div>
      }
    >
      {cfgQ.isLoading && <StateNote testId="state-autopilot-loading">Henter Autopilot-konfig…</StateNote>}
      {cfgQ.isError && <StateNote testId="state-autopilot-error" tone="warn">Kunne ikke hente konfig: {(cfgQ.error as Error).message}</StateNote>}
      {error && <StateNote testId="state-autopilot-mutation-error" tone="warn">Feil: {error}</StateNote>}

      {cfg && (
        <div className="grid grid-cols-4 gap-4 text-sm">
          <div>
            <div className="text-[10px] tracking-wider uppercase text-slate-500">Status</div>
            <div className="mt-1" data-testid="autopilot-status">
              <StatusPill tone={enabled ? "ok" : "neutral"}>{enabled ? "Aktiv" : "Pauset"}</StatusPill>
            </div>
          </div>
          <div>
            <div className="text-[10px] tracking-wider uppercase text-slate-500">Kadens</div>
            <div className="mt-1 font-medium text-slate-800" data-testid="autopilot-cadence">{cadence}</div>
          </div>
          <div>
            <div className="text-[10px] tracking-wider uppercase text-slate-500">{t("innholdsAutomatikk.autopilotPerRun")}</div>
            <div className="mt-1 text-[12px] text-slate-700" data-testid="autopilot-per-run">{perRun}</div>
          </div>
          <div>
            <div className="text-[10px] tracking-wider uppercase text-slate-500">Kvalitets-port</div>
            <div className="mt-1 font-medium text-slate-800" data-testid="autopilot-quality-gate">≥ {cfg.qualityGateThreshold}</div>
          </div>
          <div className="col-span-2">
            <div className="text-[10px] tracking-wider uppercase text-slate-500">{t("innholdsAutomatikk.autopilotLastRun")}</div>
            <div className="mt-1 text-[12px] text-slate-700" data-testid="autopilot-last-run">{formatDateTimeNb(cfg.lastRunAt)}</div>
          </div>
          <div className="col-span-2">
            <div className="text-[10px] tracking-wider uppercase text-slate-500">Neste planlagte</div>
            <div className="mt-1 text-[12px] text-slate-700" data-testid="autopilot-next-run">{formatDateTimeNb(cfg.nextRunAt)}</div>
          </div>
        </div>
      )}

      <div className="mt-5 pt-4 border-t border-slate-100">
        <div className="text-[11px] tracking-wider uppercase text-slate-500 mb-2">{t("innholdsAutomatikk.autopilotRecentRuns")}</div>
        {runsQ.isLoading && <StateNote testId="state-autopilot-runs-loading">{t("innholdsAutomatikk.autopilotLoadingRuns")}</StateNote>}
        {runsQ.isSuccess && (runsQ.data?.length ?? 0) === 0 && (
          <StateNote testId="state-autopilot-runs-empty">{t("innholdsAutomatikk.autopilotNoRuns")}</StateNote>
        )}
        {runsQ.isSuccess && (runsQ.data?.length ?? 0) > 0 && (
          <ul className="divide-y divide-slate-100">
            {runsQ.data!.map((r, i) => (
              <li key={r.id} className="py-2 flex items-center justify-between text-[12px]" data-testid={`row-autopilot-run-${i}`}>
                <div className="flex items-center gap-3">
                  <StatusPill tone={r.status === "completed" || r.status === "success" ? "ok" : r.status === "failed" || r.status === "error" ? "crit" : "warn"}>{r.status}</StatusPill>
                  <span className="text-slate-700">{formatDateTimeNb(r.startedAt)}</span>
                  <span className="text-slate-500">
                    {[r.textsGenerated && `${r.textsGenerated} tekst`, r.imagesGenerated && `${r.imagesGenerated} bilde`, r.videosGenerated && `${r.videosGenerated} video`, r.landingPagesGenerated && `${r.landingPagesGenerated} LP`].filter(Boolean).join(" · ") || "—"}
                  </span>
                </div>
                {r.errorMessage && <span className="text-rose-600 truncate max-w-[260px]" title={r.errorMessage}>{r.errorMessage}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 pt-4 border-t border-slate-100">
        <div className="text-[11px] tracking-wider uppercase text-slate-500 mb-2">{t("innholdsAutomatikk.autopilotScheduleRuns")}</div>
        {scheduleRunsQ.isLoading && <StateNote testId="state-schedule-runs-loading">{t("innholdsAutomatikk.henter")}</StateNote>}
        {scheduleRunsQ.isSuccess && (scheduleRunsQ.data?.length ?? 0) === 0 && (
          <StateNote testId="state-schedule-runs-empty">{t("innholdsAutomatikk.autopilotNo")}</StateNote>
        )}
        {scheduleRunsQ.isSuccess && (scheduleRunsQ.data?.length ?? 0) > 0 && (
          <ul className="divide-y divide-slate-100">
            {scheduleRunsQ.data!.slice(0, 5).map((r, i) => (
              <li key={r.id} className="py-2 flex items-center justify-between text-[12px]" data-testid={`row-schedule-run-${i}`}>
                <div className="flex items-center gap-3">
                  <StatusPill tone={r.status === "completed" ? "ok" : r.status === "failed" ? "crit" : "warn"}>{r.status}</StatusPill>
                  <span className="text-slate-700">{formatDateTimeNb(r.startedAt)}</span>
                  <span className="text-slate-500">{r.keyword ?? "—"}</span>
                </div>
                {r.errorMessage && <span className="text-rose-600 truncate max-w-[260px]" title={r.errorMessage}>{r.errorMessage}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {confirmDialog}
    </Card>
  );
}

export default function InnholdsAutomatikk() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const sugQ = useAutomationSuggestions();
  const sugData = sugQ.data;
  const queue = useMemo<ScheduleRunSuggestion[]>(() => sugData?.suggestions ?? [], [sugData]);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const pipelinesQ = useContentPipelines({ page, search });
  // Task #636 — sist-kjørt-status fra automation_runs (kind=content_pipeline).
  const runsQ = useAutomationRuns({ kind: "content_pipeline", limit: 100 });
  const lastRunByPipeline = new Map<string, AutomationRunRow>();
  for (const r of runsQ.data?.rows ?? []) {
    if (r.referenceId && !lastRunByPipeline.has(r.referenceId)) lastRunByPipeline.set(r.referenceId, r);
  }
  const pipelines = pipelinesQ.data?.rows ?? [];
  const total = pipelinesQ.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 25));

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<ContentPipelineRow | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/admin/content/pipelines"] });

  const onDelete = async (p: ContentPipelineRow) => {
    const ok = await askConfirm({
      title: t("innholdsAutomatikk.deletePipeline", { name: p.name }),
      description: t("innholdsAutomatikk.deletePipelineConfirm"),
      confirmLabel: t("innholdsAutomatikk.slett"),
      tone: "danger",
    });
    if (!ok) return;
    await adminModulesApi.deleteContentPipeline(p.id);
    refresh();
  };

  const activeCount = pipelines.filter((p) => p.status === "active").length;

  return (
    <NerveShell
      activeHub="innhold" brand="Ditt Produkt" productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Innholds-automatikk"]}
      pageTitle="Innholds-automatikk"
      pageSubtitle={"AI-pipelines fra trigger til publisert — kalender, kø og kvalitetsporten"}
      nav={innholdNav("auto")} accent={accent}
      headerActions={
        <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-pipeline">+ Ny pipeline</button>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-auto-heading">Innholds-automatikk</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-auto-sub">
          {sugQ.isSuccess
            ? t("innholdsAutomatikk.queueSummary", { queueLength: queue.length, total: total })
            : "Henter automatikk-data…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={"AI-FORSLAG I KØ"}    value={sugQ.isSuccess ? String(queue.length) : "—"} sub={"basert på siste analyse"} icon="↻" />
        <KpiCard accent={accent} label={"PLANLAGTE KJØRINGER"} value={sugQ.isSuccess ? String(sugData?.scheduleRunIds.length ?? 0) : "—"} sub={"påvirket av forslagene"} icon="◎" />
        <KpiCard accent={accent} label="AKTIVE PIPELINES"   value={pipelinesQ.isSuccess ? String(activeCount) : "—"} sub={`av totalt ${total}`} icon="✓" />
        <KpiCard accent={accent} label={"GODKJENNINGS-KØ"}    value={pipelinesQ.isSuccess ? String(pipelines.reduce((s, p) => s + p.runCount7d, 0)) : "—"} sub={"kjøringer 7d"} icon="!" />
      </div>

      <AutopilotControlCard />
      {/* Task #2382 (sub-step 6) — kalender + kø + aksepterte forslag. */}
      <ScheduledRunsCalendarCard />
      <div className="grid gap-3 lg:grid-cols-2">
        <ScheduledRunsQueueCard />
        <AcceptedSuggestionsCard />
      </div>

      {sugQ.isSuccess && queue.length > 0 && (
        <AiInsightRow
          items={queue.slice(0, 3).map((s, i) => ({
            tone: i === 0 ? "mulighet" : i === 1 ? "advarsel" : "mulighet",
            label: suggestionChannel(s.type).toUpperCase(),
            text: s.label, sub: s.autoChecked ? "AI anbefaler å aktivere automatisk." : "Krever manuell godkjenning.",
            onClick: goto("art"), testId: `ai-auto-${i}`,
          }))}
        />
      )}

      <Card title="Aktive pipelines" subtitle={pipelinesQ.isSuccess ? `${total} totalt` : "—"}
        action={
          <div className="flex items-center gap-2">
            <input type="text" placeholder={"Søk pipeline…"} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-violet-500" data-testid="input-search-pipelines" />
          </div>
        }
      >
        {pipelinesQ.isLoading && <StateNote testId="state-pipe-loading">Henter pipelines…</StateNote>}
        {pipelinesQ.isError && <StateNote testId="state-pipe-error" tone="warn">Feil: {(pipelinesQ.error as Error).message}</StateNote>}
        {pipelinesQ.isSuccess && pipelines.length === 0 && (
          <div className="py-10 text-center" data-testid="empty-pipelines">
            <div className="text-sm text-slate-700 font-medium">{"Ingen pipelines ennå."}</div>
            <div className="text-[12px] text-slate-500 mt-1 mb-3">{"Opprett din første automatikk-pipeline for å starte AI-genereringen."}</div>
            <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-create-pipeline">{"Opprett din første pipeline"}</button>
          </div>
        )}
        {pipelines.length > 0 && (
          <>
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Pipeline</th><th className="text-left">Trigger</th><th className="text-left">Modell</th>
                  <th className="text-center">Modus</th><th className="text-right">{"Kjørt 7d"}</th><th className="text-right">Godkjent</th>
                  <th className="text-left pl-2">Status</th><th className="text-right pr-2">Handling</th>
                </tr>
              </thead>
              <tbody>
                {pipelines.map((p, i) => (
                  <tr key={p.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60" data-testid={`row-pipeline-${i}`}>
                    <td className="py-2.5 font-medium text-slate-800"><div className="truncate max-w-[200px]">{p.name}</div></td>
                    <td className="text-[11px] text-slate-600">{p.trigger}</td>
                    <td><span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${modelChip[p.model] ?? "bg-slate-100 text-slate-600"}`}>{p.model}</span></td>
                    <td className="text-center">
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${p.publishMode === "ai_first" ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-600"}`}
                        data-testid={`pill-publish-mode-${i}`}
                        title={p.publishMode === "ai_first" ? "AI-først: publiserer over kvalitets-terskel" : "Menneske-først: alt går til review"}
                      >
                        {p.publishMode === "ai_first" ? "AI-først" : "Menneske-først"}
                      </span>
                    </td>
                    <td className="text-right tabular-nums text-slate-700 text-[12px]">{p.runCount7d}</td>
                    <td className="text-right"><span className={`tabular-nums font-semibold text-[12px] ${p.approvalRate >= 80 ? "text-emerald-600" : p.approvalRate >= 60 ? "text-amber-600" : "text-rose-600"}`}>{p.approvalRate} %</span></td>
                    <td className="pl-2 space-y-1">
                      <StatusPill tone={statusTone(p.status)}>{statusLabel(p.status)}</StatusPill>
                      {(() => {
                        // Task #636 — Felles ærlig sannhetstabell. content-
                        // pipelines har en kadens (hour/daily/weekly) så
                        // foreldet-sjekken slår inn (>2× intervall siden siste
                        // OK-kjøring → gul "Forsinket"). For "manual"-trigger
                        // (uten skedulert kadens) gir vi kun status-mapping.
                        const last = lastRunByPipeline.get(p.id);
                        const isActive = p.status !== "paused";
                        const pill = runStatusPill({
                          isActive,
                          lastStatus: last?.status ?? null,
                          lastFinishedAt: last?.finishedAt ?? last?.startedAt ?? null,
                          schedule: p.trigger,
                        });
                        if (!pill) return null;
                        return <div data-testid={`pill-pipeline-runstatus-${i}`}><StatusPill tone={pill.tone}>{pill.label}</StatusPill></div>;
                      })()}
                    </td>
                    <td className="text-right pr-2 space-x-2">
                      <button onClick={() => { setEditing(p); setDrawerOpen(true); }} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-edit-pipeline-${i}`}>{"Rediger"}</button>
                      <button onClick={() => onDelete(p)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-pipeline-${i}`}>{"Slett"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100">
              <div className="text-[11px] text-slate-500" data-testid="text-pagination">Side {page} av {totalPages} · {total} totalt</div>
              <div className="flex gap-2">
                <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-prev-page">← Forrige</button>
                <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-next-page">Neste →</button>
              </div>
            </div>
          </>
        )}
      </Card>

      <Card title={"AI-forslag i køen"} subtitle={sugQ.isSuccess ? t("innholdsAutomatikk.queueLength", { count: queue.length }) : "Henter…"}
        action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-queue">{"Se hele køen →"}</button>}>
        {sugQ.isLoading && <StateNote testId="state-queue-loading">Henter AI-forslag…</StateNote>}
        {sugQ.isError && <StateNote testId="state-queue-error">Kunne ikke hente forslag: {String((sugQ.error as Error).message)}</StateNote>}
        {sugQ.isSuccess && queue.length === 0 && <StateNote testId="state-queue-empty">{"Ingen AI-forslag for øyeblikket — alt er på skinner."}</StateNote>}
        {sugQ.isSuccess && queue.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {queue.map((k, i) => (
              <li key={`${k.type}-${i}`} className="py-3 first:pt-0 last:pb-0" data-testid={`row-queue-${i}`}>
                <div className="flex items-start justify-between gap-3 mb-1">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-slate-500">{k.type}</div>
                    <div className="text-sm font-medium text-slate-800">{k.label}</div>
                  </div>
                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${accent.soft} ${accent.text} shrink-0`}>{suggestionChannel(k.type)}</span>
                </div>
                <div className="text-[10px] text-slate-500">{k.autoChecked ? "Foreslås aktivert" : "Krever godkjenning"}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ContentSuggestionsCard />

      <ArticleScrollEngagementCard />

      <PipelineDrawer key={editing?.id ?? "new"} open={drawerOpen} onClose={() => setDrawerOpen(false)} onSaved={refresh} editing={editing} />
      {confirmDialog}
    </NerveShell>
  );
}

// Task #2092 — Kvalitets-baserte forslag fra `/api/admin/content/suggestions`.
// Backend (Task #2087) returnerer fire detector-typer:
// low_quality_articles, missing_alt_text, dead_internal_links, low_scroll_articles.
function ContentSuggestionsCard() {
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const sugQ = useContentSuggestions();
  const generatedAt = sugQ.data?.generatedAt ? formatDateTimeNb(sugQ.data.generatedAt) : "—";
  const suggestions = sugQ.data?.suggestions ?? [];

  return (
    <Card
      title={t("content.suggestions.panelTitle")}
      subtitle={t("content.suggestions.panelSubtitle", { generatedAt })}
    >
      {sugQ.isLoading && (
        <StateNote testId="state-content-suggestions-loading">
          {t("content.suggestions.loading")}
        </StateNote>
      )}
      {sugQ.isError && (
        <StateNote testId="state-content-suggestions-error" tone="warn">
          {t("content.suggestions.error", { message: (sugQ.error as Error).message })}
        </StateNote>
      )}
      {sugQ.isSuccess && suggestions.length === 0 && (
        <StateNote testId="state-content-suggestions-empty">
          {t("content.suggestions.empty")}
        </StateNote>
      )}
      {suggestions.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="grid-content-suggestions">
          {suggestions.map((s, i) => (
            <SuggestionCard
              key={`${s.type}-${i}`}
              suggestion={s}
              onOpenArticle={(id) => navigate(`/admin/artikkel/${id}`)}
              testId={`card-content-suggestion-${s.type}`}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

function SuggestionCard({
  suggestion,
  onOpenArticle,
  testId,
}: {
  suggestion: ContentSuggestion;
  onOpenArticle: (articleId: string) => void;
  testId: string;
}) {
  const { t } = useTranslation();
  const typeLabel = t(`content.suggestions.type.${suggestion.type}`);
  const total = suggestion.articleIds.length;
  const shown = suggestion.examples.length;
  const remaining = Math.max(0, total - shown);

  return (
    <div className="border border-slate-200 rounded-lg p-4 bg-white flex flex-col gap-3" data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${accent.soft} ${accent.text}`} data-testid={`badge-suggestion-type-${suggestion.type}`}>
            {typeLabel}
          </span>
          <div className="mt-2 text-sm font-semibold text-slate-800" data-testid={`text-suggestion-title-${suggestion.type}`}>
            {suggestion.title}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] tracking-wider uppercase text-slate-500">{t("content.suggestions.countLabel")}</div>
          <div className="text-lg font-semibold tabular-nums text-slate-800" data-testid={`text-suggestion-count-${suggestion.type}`}>
            {suggestion.count}
          </div>
        </div>
      </div>

      <p className="text-[12px] text-slate-600 leading-relaxed" data-testid={`text-suggestion-description-${suggestion.type}`}>
        {suggestion.description}
      </p>

      {shown > 0 && (
        <div className="pt-2 border-t border-slate-100">
          <div className="text-[10px] tracking-wider uppercase text-slate-500 mb-1.5" data-testid={`text-suggestion-examples-heading-${suggestion.type}`}>
            {t("content.suggestions.examplesHeading", { shown, total })}
          </div>
          <ul className="space-y-1">
            {suggestion.examples.map((e, idx) => (
              <li key={e.id} className="flex items-center justify-between gap-2 text-[12px]" data-testid={`row-suggestion-example-${suggestion.type}-${idx}`}>
                <span className="text-slate-700 truncate" title={e.title}>{e.title}</span>
                <button
                  onClick={() => onOpenArticle(e.id)}
                  className={`text-[11px] ${accent.text} font-medium hover:underline shrink-0`}
                  data-testid={`btn-open-suggestion-article-${suggestion.type}-${idx}`}
                >
                  {t("content.suggestions.openArticle")} →
                </button>
              </li>
            ))}
          </ul>
          {remaining > 0 && (
            <div className="text-[11px] text-slate-500 mt-1.5" data-testid={`text-suggestion-more-${suggestion.type}`}>
              {t("content.suggestions.examplesViewMore", { count: remaining })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Task #1514 — Scroll-engasjement per artikkel. Speiler "Scroll-
// engasjement per produkt"-panelet i NettbutikkRapport, men kjører mot
// `view_article*`-events. Bouncer-flagget gjenbrukes for tidlig avhopp
// (under 30 % nådde 50 % og minst 20 visninger), slik at innholds-teamet
// kan rangere artikler etter "lese-fullføring" og oppdatere de som
// mister leseren tidlig.
function ArticleScrollEngagementCard() {
  const scrollQ = useArticleScrollEngagement({ days: 30 });
  const fmtPct = (n: number | null) => (n == null ? "—" : `${(n * 100).toFixed(1)} %`);
  return (
    <Card
      title="Scroll-engasjement per artikkel"
      subtitle="Andel av artikkel-besøk som leste til 50 % og 90 % siste 30 dager"
    >
      {scrollQ.isLoading && (
        <StateNote testId="state-article-scroll-loading">Henter scroll-engasjement…</StateNote>
      )}
      {scrollQ.isError && (
        <StateNote testId="state-article-scroll-error" tone="warn">
          Feil: {(scrollQ.error as Error).message}
        </StateNote>
      )}
      {scrollQ.isSuccess && (scrollQ.data?.rows.length ?? 0) === 0 && (
        <StateNote testId="state-article-scroll-empty">
          Ingen scroll-events registrert ennå. Tallene fylles etter hvert som lesere ruller forbi 50 % og 90 % av en artikkel-side (storefront <code>view_article_scroll</code>).
        </StateNote>
      )}
      {scrollQ.data && scrollQ.data.rows.length > 0 && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4" data-testid="row-article-scroll-totals">
            <KpiCard
              accent={accent}
              label="Totale visninger"
              value={scrollQ.data.totalViews.toLocaleString("nb-NO")}
              sub="Sum view_article"
              testId="kpi-article-scroll-views"
            />
            <KpiCard
              accent={accent}
              label="Nådde 50 %"
              value={scrollQ.data.totalScroll50.toLocaleString("nb-NO")}
              sub={
                scrollQ.data.totalViews > 0
                  ? `${((scrollQ.data.totalScroll50 / scrollQ.data.totalViews) * 100).toFixed(1)} % av visninger`
                  : "—"
              }
              testId="kpi-article-scroll-50"
            />
            <KpiCard
              accent={accent}
              label="Nådde 90 %"
              value={scrollQ.data.totalScroll90.toLocaleString("nb-NO")}
              sub={
                scrollQ.data.totalViews > 0
                  ? `${((scrollQ.data.totalScroll90 / scrollQ.data.totalViews) * 100).toFixed(1)} % av visninger`
                  : "—"
              }
              testId="kpi-article-scroll-90"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Artikkel</th>
                  <th className="text-right">Visninger</th>
                  <th className="text-right">50 %</th>
                  <th className="text-right">90 %</th>
                  <th className="text-right">Andel 50 %</th>
                  <th className="text-right">Andel 90 %</th>
                </tr>
              </thead>
              <tbody>
                {scrollQ.data.rows.map((r) => {
                  const bouncing =
                    r.scroll50Rate != null && r.views >= 20 && r.scroll50Rate < 0.3;
                  return (
                    <tr
                      key={r.articleSlug}
                      className="border-b border-slate-50 last:border-0"
                      data-testid={`row-article-scroll-${r.articleSlug}`}
                    >
                      <td className="py-2.5">
                        <div className="font-medium text-slate-800 flex items-center gap-2" data-testid={`text-article-scroll-name-${r.articleSlug}`}>
                          {r.articleTitle}
                          {bouncing && <StatusPill tone="warn">Bouncer tidlig</StatusPill>}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">{r.articleSlug}</div>
                      </td>
                      <td className="text-right tabular-nums" data-testid={`text-article-scroll-views-${r.articleSlug}`}>
                        {r.views.toLocaleString("nb-NO")}
                      </td>
                      <td className="text-right tabular-nums" data-testid={`text-article-scroll-50-${r.articleSlug}`}>
                        {r.scroll50.toLocaleString("nb-NO")}
                      </td>
                      <td className="text-right tabular-nums" data-testid={`text-article-scroll-90-${r.articleSlug}`}>
                        {r.scroll90.toLocaleString("nb-NO")}
                      </td>
                      <td className="text-right tabular-nums text-slate-600" data-testid={`text-article-scroll-50-rate-${r.articleSlug}`}>
                        {fmtPct(r.scroll50Rate)}
                      </td>
                      <td className="text-right tabular-nums text-slate-700 font-semibold" data-testid={`text-article-scroll-90-rate-${r.articleSlug}`}>
                        {fmtPct(r.scroll90Rate)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-400 mt-3">
            Scroll-events kommer fra storefront (<code>view_article_scroll</code>) og fyres maksimalt én gang per terskel per artikkel-besøk. Tallene oppdateres hvert minutt.
          </p>
        </>
      )}
    </Card>
  );
}
