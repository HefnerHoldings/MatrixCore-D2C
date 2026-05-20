// Task #843 — Admin-side: AI-prompts redaktør.
//
// Liste over alle prompt-templates (siste pr key) med klikk → drawer som
// viser system+user-prompt + temperatur + modell. Admin kan:
//   • Lagre som ny versjon (auto-aktiverer).
//   • Velge en historisk versjon og rulle tilbake til den.
//   • Kjøre "Test mot OpenAI" med utkast + variabler.
//   • Se kost/latens-statistikk siste 7/30/90 dager.
//
// Krever superadmin for mutasjoner; serveren håndhever det.

import { useEffect, useState } from "react";
import { HubTabs, AI_SENTER_HUB_TABS } from "../shared/HubTabs";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

import { NerveShell, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { ErrorBanner, LoadingPanel, describeError } from "../shared/_states";
import { apiRequest } from "@/lib/queryClient";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.violet ?? ACCENTS.cyan;

interface PromptRow {
  id: string;
  key: string;
  version: number;
  name: string;
  description: string | null;
  model: string;
  systemPrompt: string;
  userPromptTemplate: string;
  temperature: number;
  isActive: boolean;
  createdAt: string;
  createdBy: string | null;
  createdByName: string | null;
}

function formatEditor(
  row: { createdBy: string | null; createdByName: string | null; key?: string; version?: number },
  seededKeys: readonly string[] = [],
): string {
  if (row.createdByName) return row.createdByName;
  if (row.createdBy) return "ukjent";
  if (row.key && row.version === 1 && seededKeys.includes(row.key)) return "seed";
  return "system";
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

interface ListResponse { templates: PromptRow[]; seededKeys: readonly string[] }
interface VersionsResponse { key: string; active: PromptRow | null; versions: PromptRow[] }
interface StatsResponse { key: string; days: number; stats: {
  invocations: number; successCount: number; failureCount: number;
  avgInputTokens: number; avgOutputTokens: number;
  avgCostOre: number; avgLatencyMs: number; totalCostOre: number;
} }

function fmtOre(ore: number): string {
  if (ore < 100) return  t("aiPrompts.oreOere", { ore: ore });
  return `${(ore / 100).toFixed(2)} kr`;
}

export default function AiPrompts(): JSX.Element {
  const { t } = useTranslation();
  const list = useQuery<ListResponse>({ queryKey: ["/api/admin/ai-prompts"] });
  const [activeKey, setActiveKey] = useState<string | null>(null);

  if (list.isLoading) {
    return (
      <NerveShell activeHub="matrixcore" brand="Royal Tan" productName="MATRIX" pageCrumbs={["MatrixCore", "AI-prompts"]} pageTitle="AI-prompts" pageSubtitle="" accent={accent} nav={matrixcoreNav("ai-prompts")}>
      <HubTabs activeId="ai-prompts" tabs={AI_SENTER_HUB_TABS} />
        <LoadingPanel label={t("adminPages.aiPrompts.loading")} />
      </NerveShell>
    );
  }
  if (list.error || !list.data) {
    return (
      <NerveShell activeHub="matrixcore" brand="Royal Tan" productName="MATRIX" pageCrumbs={["MatrixCore", "AI-prompts"]} pageTitle="AI-prompts" pageSubtitle="" accent={accent} nav={matrixcoreNav("ai-prompts")}>
      <HubTabs activeId="ai-prompts" tabs={AI_SENTER_HUB_TABS} />
        <ErrorBanner detail={describeError(list.error)} onRetry={() => list.refetch()} />
      </NerveShell>
    );
  }
  const templates = list.data.templates;

  return (
    <NerveShell activeHub="matrixcore" brand="Royal Tan" productName="MATRIX" pageCrumbs={["MatrixCore", "AI-prompts"]} pageTitle="AI-prompts" pageSubtitle={"Rediger system+user-prompts for survey-AI-assistenten"} accent={accent} nav={matrixcoreNav("ai-prompts")}>
      <HubTabs activeId="ai-prompts" tabs={AI_SENTER_HUB_TABS} />
      <SuggestionLatencyPanel />
      <div className="grid grid-cols-[280px_1fr] gap-3" style={{ minHeight: "calc(100vh - 220px)" }}>
        <div className="border border-stone-200 bg-white overflow-y-auto">
          <div className="px-3 py-2 text-[11px] font-medium text-stone-600 uppercase tracking-wide">{t("adminPages.aiPrompts.templates")}</div>
          {templates.length === 0 ? (
            <div className="px-3 py-2 text-[12px] text-stone-500 italic" data-testid="text-prompts-empty">{t("adminPages.aiPrompts.noPrompts")}</div>
          ) : templates.map((tpl) => (
            <button
              key={tpl.key}
              type="button"
              onClick={() => setActiveKey(tpl.key)}
              className={`w-full text-left px-3 py-2 border-t border-stone-100 hover:bg-stone-50 ${activeKey === tpl.key ? "bg-violet-50" : ""}`}
              data-testid={`btn-select-prompt-${tpl.key}`}
            >
              <div className="text-[12px] font-medium" data-testid={`text-prompt-name-${tpl.key}`}>{tpl.name}</div>
              <div className="text-[10px] text-stone-500 font-mono">{tpl.key}</div>
              <div className="text-[10px] text-stone-500 mt-0.5">v{tpl.version} · {tpl.model} · t={tpl.temperature.toFixed(2)}</div>
              <div
                className="text-[10px] text-stone-500 mt-0.5"
                data-testid={`text-prompt-last-edited-${tpl.key}`}
              >
                Sist endret av {formatEditor(tpl, list.data.seededKeys)}, {formatShortDate(tpl.createdAt)}
              </div>
            </button>
          ))}
        </div>
        <div>
          {activeKey ? <PromptEditor promptKey={activeKey} /> : (
            <div className="border border-stone-200 bg-white p-4 text-[12px] text-stone-500 italic" data-testid="text-no-selection">
              {t("adminPages.aiPrompts.selectTemplate")}
            </div>
          )}
        </div>
      </div>
    </NerveShell>
  );
}

// Task #2203 — Viser p50/p95-latency for AI-forslag-endepunktet
// (`POST /api/admin/articles/:id/suggestions`) over et valgbart vindu.
// SLO: p50 < 1 s, p95 < 2 s. Brudd markeres rødt så drift kan reagere
// før kundene merker tregheten i artikkel-editoren.
interface SuggestionLatencyResponse {
  stats: {
    windowMinutes: number;
    count: number;
    cachedCount: number;
    uncachedCount: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    maxMs: number;
    ttftP50Ms: number | null;
    ttftP95Ms: number | null;
    sloP50Ms: number;
    sloP95Ms: number;
    p50Breach: boolean;
    p95Breach: boolean;
  };
  fetchedAt: string;
}

function fmtMs(ms: number | null): string {
  if (ms === null) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

interface LatencyBucket {
  bucketStart: string;
  count: number;
  p50Ms: number;
  p95Ms: number;
}

interface LatencyBucketsResponse {
  windowMinutes: number;
  bucketMinutes: number;
  sloP50Ms: number;
  sloP95Ms: number;
  buckets: LatencyBucket[];
  fetchedAt: string;
}

function SuggestionLatencyPanel(): JSX.Element {
  const [windowMinutes, setWindowMinutes] = useState(60);
  const q = useQuery<SuggestionLatencyResponse>({
    queryKey: ["/api/admin/articles/suggestions/latency-stats", windowMinutes],
    queryFn: async () => {
      const r = await apiRequest(
        "GET",
        `/api/admin/articles/suggestions/latency-stats?windowMinutes=${windowMinutes}`,
      );
      return r.json();
    },
    refetchInterval: 60_000,
  });

  // Trend-grafen viser alltid siste 24 t i 1-times bøtter — den dekker
  // saktegående forverring uavhengig av hvilket vindu p50/p95-tallene
  // over er regnet ut for.
  const trend = useQuery<LatencyBucketsResponse>({
    queryKey: ["/api/admin/articles/suggestions/latency-buckets", 24 * 60, 60],
    queryFn: async () => {
      const r = await apiRequest(
        "GET",
        `/api/admin/articles/suggestions/latency-buckets?windowMinutes=1440&bucketMinutes=60`,
      );
      return r.json();
    },
    refetchInterval: 60_000,
  });

  const stats = q.data?.stats;
  const breach = stats?.p95Breach ?? false;

  return (
    <div
      className="border border-stone-200 bg-white p-3 mb-3"
      data-testid="panel-suggestion-latency"
    >
      <div className="flex items-center justify-between mb-2">
        <div>
          <div className="text-[12px] font-medium">AI-forslag — responstid</div>
          <div className="text-[10px] text-stone-500">
            POST /api/admin/articles/:id/suggestions · SLO p50 &lt; 1 s, p95 &lt; 2 s
          </div>
        </div>
        <div className="flex items-center gap-1">
          {[15, 60, 1440].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setWindowMinutes(m)}
              className={`text-[11px] px-2 py-1 border ${
                windowMinutes === m
                  ? "border-stone-900 bg-stone-900 text-white"
                  : "border-stone-300 text-stone-700 hover:bg-stone-50"
              }`}
              data-testid={`btn-latency-window-${m}`}
            >
              {m === 1440 ? "24 t" : m === 60 ? "1 t" : "15 min"}
            </button>
          ))}
        </div>
      </div>
      {q.isLoading ? (
        <div className="text-[11px] text-stone-500 italic">Laster…</div>
      ) : !stats ? (
        <div className="text-[11px] text-stone-500 italic">Ingen data.</div>
      ) : stats.count === 0 ? (
        <div className="text-[11px] text-stone-500 italic" data-testid="text-latency-empty">
          Ingen kall i valgt vindu.
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-3">
          <div>
            <div className="text-[10px] text-stone-500 uppercase">Antall</div>
            <div className="text-[14px] font-medium" data-testid="text-latency-count">
              {stats.count}
            </div>
            <div className="text-[10px] text-stone-500">
              cache {stats.cachedCount}/{stats.count}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-stone-500 uppercase">p50</div>
            <div
              className={`text-[14px] font-medium ${
                stats.p50Breach ? "text-red-700" : "text-stone-900"
              }`}
              data-testid="text-latency-p50"
            >
              {fmtMs(stats.p50Ms)}
            </div>
            <div className="text-[10px] text-stone-500">SLO {fmtMs(stats.sloP50Ms)}</div>
          </div>
          <div>
            <div className="text-[10px] text-stone-500 uppercase">p95</div>
            <div
              className={`text-[14px] font-medium ${
                breach ? "text-red-700" : "text-stone-900"
              }`}
              data-testid="text-latency-p95"
            >
              {fmtMs(stats.p95Ms)}
            </div>
            <div className="text-[10px] text-stone-500">SLO {fmtMs(stats.sloP95Ms)}</div>
          </div>
          <div>
            <div className="text-[10px] text-stone-500 uppercase">p99 / maks</div>
            <div className="text-[14px] font-medium">{fmtMs(stats.p99Ms)}</div>
            <div className="text-[10px] text-stone-500">maks {fmtMs(stats.maxMs)}</div>
          </div>
          <div>
            <div className="text-[10px] text-stone-500 uppercase">TTFT p50/p95</div>
            <div className="text-[14px] font-medium">
              {fmtMs(stats.ttftP50Ms)} / {fmtMs(stats.ttftP95Ms)}
            </div>
            <div className="text-[10px] text-stone-500">first-token-tid</div>
          </div>
        </div>
      )}
      {breach ? (
        <div
          className="mt-2 text-[11px] text-red-700 border border-red-300 bg-red-50 px-2 py-1"
          data-testid="banner-latency-slo-breach"
        >
          SLO-brudd registrert: p95 over {fmtMs(stats?.sloP95Ms ?? 2000)}.
          Varsel publiseres til admin-feeden når brudd vedvarer over måleperioden.
        </div>
      ) : null}
      <LatencyTrendChart data={trend.data} loading={trend.isLoading} />
    </div>
  );
}

function LatencyTrendChart({
  data,
  loading,
}: {
  data: LatencyBucketsResponse | undefined;
  loading: boolean;
}): JSX.Element {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (loading && !data) {
    return (
      <div className="mt-3 text-[11px] text-stone-500 italic">Laster trend…</div>
    );
  }
  if (!data || data.buckets.length === 0) {
    return (
      <div
        className="mt-3 text-[11px] text-stone-500 italic"
        data-testid="text-latency-trend-empty"
      >
        Ingen trend-data ennå.
      </div>
    );
  }

  const buckets = data.buckets;
  const sloP95 = data.sloP95Ms;
  const maxP95 = Math.max(sloP95 * 1.2, ...buckets.map((b) => b.p95Ms));
  const W = 480;
  const H = 80;
  const padX = 2;
  const padY = 4;
  const innerW = W - padX * 2;
  const innerH = H - padY * 2;
  const stepX = buckets.length > 1 ? innerW / (buckets.length - 1) : 0;
  const yFor = (v: number) =>
    padY + innerH - (Math.min(v, maxP95) / maxP95) * innerH;
  const xFor = (i: number) =>
    buckets.length === 1 ? padX + innerW / 2 : padX + i * stepX;

  const linePoints = buckets
    .map((b, i) => `${xFor(i)},${yFor(b.p95Ms)}`)
    .join(" ");
  const sloY = yFor(sloP95);

  const hoverBucket = hoverIdx !== null ? buckets[hoverIdx] : null;

  return (
    <div className="mt-3" data-testid="chart-latency-trend">
      <div className="flex items-center justify-between mb-1">
        <div className="text-[10px] text-stone-500 uppercase tracking-wide">
          p95-trend siste 24 t (1-times bøtter)
        </div>
        <div className="text-[10px] text-stone-500">
          <span className="inline-block w-2 h-px bg-red-500 align-middle mr-1" />
          SLO {fmtMs(sloP95)}
        </div>
      </div>
      <div className="relative">
        <svg
          width="100%"
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="block w-full border border-stone-200 bg-stone-50"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const px = ((e.clientX - rect.left) / rect.width) * W;
            const i =
              buckets.length === 1
                ? 0
                : Math.max(
                    0,
                    Math.min(
                      buckets.length - 1,
                      Math.round((px - padX) / Math.max(stepX, 1)),
                    ),
                  );
            setHoverIdx(i);
          }}
        >
          <line
            x1={padX}
            x2={W - padX}
            y1={sloY}
            y2={sloY}
            stroke="#dc2626"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          {buckets.length > 1 ? (
            <polyline
              points={linePoints}
              fill="none"
              stroke="#7c3aed"
              strokeWidth="1.5"
            />
          ) : null}
          {buckets.map((b, i) => {
            const cx = xFor(i);
            const cy = yFor(b.p95Ms);
            const isHover = hoverIdx === i;
            const isEmpty = b.count === 0;
            return (
              <circle
                key={b.bucketStart}
                cx={cx}
                cy={cy}
                r={isHover ? 3 : 2}
                fill={isEmpty ? "#d6d3d1" : isHover ? "#5b21b6" : "#7c3aed"}
                data-testid={`dot-trend-${i}`}
              />
            );
          })}
          {hoverIdx !== null ? (
            <line
              x1={xFor(hoverIdx)}
              x2={xFor(hoverIdx)}
              y1={padY}
              y2={H - padY}
              stroke="#a8a29e"
              strokeWidth="1"
            />
          ) : null}
        </svg>
      </div>
      <div className="flex items-center justify-between mt-1 text-[10px] text-stone-500">
        <span>{formatBucketTime(buckets[0]?.bucketStart)}</span>
        {hoverBucket ? (
          <span data-testid="text-trend-hover">
            {formatBucketTime(hoverBucket.bucketStart)} · n={hoverBucket.count} ·
            p50 {fmtMs(hoverBucket.p50Ms)} · p95 {fmtMs(hoverBucket.p95Ms)}
          </span>
        ) : (
          <span>Hold over for detaljer</span>
        )}
        <span>{formatBucketTime(buckets[buckets.length - 1]?.bucketStart)}</span>
      </div>
    </div>
  );
}

function formatBucketTime(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
}

function PromptEditor({ promptKey }: { promptKey: string }): JSX.Element {
  const qc = useQueryClient();
  const versions = useQuery<VersionsResponse>({ queryKey: [`/api/admin/ai-prompts/${promptKey}/versions`] });
  const [days, setDays] = useState(30);
  const stats = useQuery<StatsResponse>({ queryKey: [`/api/admin/ai-prompts/${promptKey}/stats`, days], queryFn: async () => {
    const r = await apiRequest("GET", `/api/admin/ai-prompts/${promptKey}/stats?days=${days}`);
    return r.json();
  } });

  const active = versions.data?.active ?? null;
  const [draft, setDraft] = useState<{
    name: string;
    description: string;
    model: string;
    systemPrompt: string;
    userPromptTemplate: string;
    temperature: number;
    initFromVersion: number;
  } | null>(null);

  // Når active endres (annen template valgt eller versjons-data lastet),
  // fyll utkastet på nytt så feltene stemmer med valgt template.
  useEffect(() => {
    if (!active) { setDraft(null); return; }
    setDraft({
      name: active.name,
      description: active.description ?? "",
      model: active.model,
      systemPrompt: active.systemPrompt,
      userPromptTemplate: active.userPromptTemplate,
      temperature: active.temperature,
      initFromVersion: active.version,
    });
  }, [active?.id]);

  const save = useMutation({
    mutationFn: async () => {
      if (!draft) throw new Error("Tomt utkast");
      const r = await apiRequest("POST", `/api/admin/ai-prompts/${promptKey}/versions`, {
        name: draft.name,
        description: draft.description || null,
        model: draft.model,
        systemPrompt: draft.systemPrompt,
        userPromptTemplate: draft.userPromptTemplate,
        temperature: draft.temperature,
        setActive: true,
      });
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/ai-prompts/${promptKey}/versions`] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-prompts"] });
    },
  });

  const rollback = useMutation({
    mutationFn: async (version: number) => {
      const r = await apiRequest("POST", `/api/admin/ai-prompts/${promptKey}/activate`, { version });
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/ai-prompts/${promptKey}/versions`] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-prompts"] });
      // Force draft to refill from new active.
      setDraft(null);
    },
  });

  const [testVarsRaw, setTestVarsRaw] = useState('{}');
  const [testResult, setTestResult] = useState<{ text: string; parsed: unknown; latencyMs: number; costOre: number } | null>(null);
  const test = useMutation({
    mutationFn: async () => {
      let parsed: Record<string, unknown> = {};
      try { parsed = testVarsRaw.trim() ? JSON.parse(testVarsRaw) : {}; } catch { throw new Error("Ugyldig JSON i variabler"); }
      const r = await apiRequest("POST", `/api/admin/ai-prompts/${promptKey}/test`, {
        variables: parsed,
        draft: draft ? {
          name: draft.name,
          description: draft.description || null,
          model: draft.model,
          systemPrompt: draft.systemPrompt,
          userPromptTemplate: draft.userPromptTemplate,
          temperature: draft.temperature,
        } : undefined,
        expectJson: true,
      });
      return r.json() as Promise<{ text: string; parsed: unknown; latencyMs: number; costOre: number }>;
    },
    onSuccess: (data) => setTestResult(data),
  });

  if (versions.isLoading) return <div className="border border-stone-200 bg-white p-4"><LoadingPanel label={"Laster versjoner…"} /></div>;
  if (versions.error || !versions.data) return <div className="border border-stone-200 bg-white p-4"><ErrorBanner detail={describeError(versions.error)} onRetry={() => versions.refetch()} /></div>;

  return (
    <div className="border border-stone-200 bg-white p-4 space-y-4" data-testid="panel-prompt-editor">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[14px] font-medium" data-testid="text-editor-key">{promptKey}</div>
          {active ? (
            <div className="text-[11px] text-stone-500">Aktiv versjon: v{active.version} · {active.model}</div>
          ) : (
            <div className="text-[11px] text-amber-700">{"Ingen aktiv versjon — lagre utkast for å aktivere."}</div>
          )}
        </div>
      </div>

      {draft ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[12px]">
              Navn
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px]" data-testid="input-prompt-name" />
            </label>
            <label className="text-[12px]">
              Modell
              <select value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px]" data-testid="select-prompt-model">
                <option value="gpt-4o">gpt-4o</option>
                <option value="gpt-4o-mini">gpt-4o-mini</option>
              </select>
            </label>
          </div>
          <label className="block text-[12px]">
            Beskrivelse
            <textarea value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px] h-16" data-testid="input-prompt-description" />
          </label>
          <label className="block text-[12px]">
            System-prompt
            <textarea value={draft.systemPrompt} onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })} className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px] font-mono h-44" data-testid="input-prompt-system" />
          </label>
          <label className="block text-[12px]">
            User-prompt-mal (bruk {"{{variabel}}"} for substitusjon)
            <textarea value={draft.userPromptTemplate} onChange={(e) => setDraft({ ...draft, userPromptTemplate: e.target.value })} className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px] font-mono h-32" data-testid="input-prompt-user" />
          </label>
          <label className="block text-[12px]">
            Temperatur ({draft.temperature.toFixed(2)})
            <input type="range" min={0} max={1.5} step={0.05} value={draft.temperature} onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })} className="w-full" data-testid="input-prompt-temperature" />
          </label>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => save.mutate()} disabled={save.isPending} className="text-[12px] bg-stone-900 text-white px-3 py-1.5 disabled:opacity-50" data-testid="btn-save-version">
              {save.isPending ? "Lagrer…" : "Lagre som ny versjon (auto-aktiver)"}
            </button>
            {save.error ? <span className="text-[11px] text-red-700">{describeError(save.error)}</span> : null}
            {save.isSuccess ? <span className="text-[11px] text-green-700">Lagret.</span> : null}
          </div>
        </div>
      ) : null}

      <div className="border border-stone-200 p-3">
        <div className="text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">Test mot OpenAI</div>
        <label className="block text-[12px] mb-2">
          Variabler (JSON)
          <textarea value={testVarsRaw} onChange={(e) => setTestVarsRaw(e.target.value)} className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px] font-mono h-20" placeholder='{ "productCategory": "Royal Tan" }' data-testid="input-test-vars" />
        </label>
        <button type="button" onClick={() => test.mutate()} disabled={test.isPending} className="text-[12px] bg-violet-700 text-white px-3 py-1.5 disabled:opacity-50" data-testid="btn-test-prompt">
          {test.isPending ? "Kjører…" : "Kjør test"}
        </button>
        {test.error ? <div className="text-[11px] text-red-700 mt-2">{describeError(test.error)}</div> : null}
        {testResult ? (
          <div className="mt-2 space-y-1">
            <div className="text-[11px] text-stone-600">Latens {testResult.latencyMs} ms · est. kost {fmtOre(testResult.costOre)}</div>
            <pre className="text-[11px] bg-stone-50 border border-stone-200 p-2 max-h-60 overflow-auto" data-testid="text-test-result">{testResult.text}</pre>
          </div>
        ) : null}
      </div>

      <div className="border border-stone-200 p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[11px] font-medium text-stone-600 uppercase tracking-wide">Statistikk</div>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="text-[11px] border border-stone-300 px-2 py-1" data-testid="select-stats-days">
            <option value={7}>Siste 7 dager</option>
            <option value={30}>Siste 30 dager</option>
            <option value={90}>Siste 90 dager</option>
          </select>
        </div>
        {stats.data ? (
          <div className="grid grid-cols-3 gap-2 text-[11px]">
            <Stat label="Kall" value={String(stats.data.stats.invocations)} testId="stat-invocations" />
            <Stat label="Suksess / feil" value={`${stats.data.stats.successCount} / ${stats.data.stats.failureCount}`} testId="stat-success" />
            <Stat label="Total kost" value={fmtOre(stats.data.stats.totalCostOre)} testId="stat-total-cost" />
            <Stat label="Snitt input-tokens" value={String(stats.data.stats.avgInputTokens)} testId="stat-input-tokens" />
            <Stat label="Snitt output-tokens" value={String(stats.data.stats.avgOutputTokens)} testId="stat-output-tokens" />
            <Stat label="Snitt latens" value={`${stats.data.stats.avgLatencyMs} ms`} testId="stat-latency" />
          </div>
        ) : <div className="text-[11px] text-stone-500">Laster…</div>}
      </div>

      <div className="border border-stone-200 p-3">
        <div className="text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-2">Versjons-historikk</div>
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-left text-stone-500">
              <th className="py-1">Versjon</th>
              <th>Modell</th>
              <th>Temp</th>
              <th>Aktiv</th>
              <th>Opprettet</th>
              <th>Av</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {versions.data.versions.map((v) => (
              <tr key={v.id} className="border-t border-stone-100" data-testid={`row-version-${v.version}`}>
                <td className="py-1">v{v.version}</td>
                <td>{v.model}</td>
                <td>{v.temperature.toFixed(2)}</td>
                <td>{v.isActive ? <span className="text-green-700" data-testid={`text-active-${v.version}`}>aktiv</span> : "—"}</td>
                <td>{new Date(v.createdAt).toLocaleString("no-NO")}</td>
                <td data-testid={`text-version-author-${v.version}`}>{formatEditor({ ...v, key: promptKey })}</td>
                <td>
                  {!v.isActive ? (
                    <button type="button" onClick={() => rollback.mutate(v.version)} disabled={rollback.isPending} className="text-[11px] underline text-violet-700" data-testid={`btn-activate-${v.version}`}>
                      {"Rull tilbake hit"}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }): JSX.Element {
  return (
    <div className="border border-stone-200 p-2">
      <div className="text-[10px] text-stone-500 uppercase tracking-wide">{label}</div>
      <div className="text-[13px] font-medium" data-testid={testId}>{value}</div>
    </div>
  );
}
