import { useMemo, useState } from "react";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, StatusPill, matrixcoreNav } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError, AdminEmptyState } from "./_states";
import { formatTimeNb, useActivityStream, useSystemStats, type ActivityEvent } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

type EventTone = "ok" | "info" | "warn";

const TONE_PILL: Record<EventTone, "ok" | "warn" | "info"> = {
  ok: "ok",
  info: "info",
  warn: "warn",
};

const TONE_LABEL: Record<EventTone, string> = {
  ok: t("aktivitet:fullfoert"),
  info: "Informasjon",
  warn: "Varsel",
};

const TONE_DOT: Record<EventTone, string> = {
  ok: "bg-emerald-500",
  info: "bg-blue-500",
  warn: "bg-amber-500",
};

const TONE_ICON: Record<EventTone, string> = {
  ok: "✓",
  info: "⊕",
  warn: "!",
};

type HubLabel = "Nettbutikk" | "Innhold";
type HubFilter = "alle" | HubLabel;
type ToneFilter = "alle" | EventTone;

const HUB_META: Record<HubLabel, { color: string }> = {
  Nettbutikk: { color: "#3B82F6" },
  Innhold: { color: "#8B5CF6" },
};

function classifyEvent(e: ActivityEvent): { tone: EventTone; hub: HubLabel } {
  const hub: HubLabel = e.hub === "innhold" ? "Innhold" : "Nettbutikk";
  if (e.kind === "review") {
    const m = e.label.match(/(\d+(?:[.,]\d+)?)/);
    const score = m ? parseFloat(m[1].replace(",", ".")) : 5;
    return { tone: score < 4 ? "warn" : "ok", hub };
  }
  if (e.kind === "customer") return { tone: "info", hub };
  return { tone: "ok", hub };
}

export default function Aktivitet() {
  const [hubFilter, setHubFilter] = useState<HubFilter>("alle");
  const [toneFilter, setToneFilter] = useState<ToneFilter>("alle");

  const stream = useActivityStream(50);
  const sysStats = useSystemStats();

  const events = stream.data ?? [];

  const enriched = useMemo(
    () => events.map((e) => ({ event: e, ...classifyEvent(e) })),
    [events],
  );

  const filtered = useMemo(() => {
    return enriched.filter(({ event, tone, hub }) => {
      if (hubFilter !== "alle" && hub !== hubFilter) return false;
      if (toneFilter !== "alle" && tone !== toneFilter) return false;
      return true;
    });
  }, [enriched, hubFilter, toneFilter]);

  const counts = useMemo(() => {
    return {
      total: enriched.length,
      ok: enriched.filter((x) => x.tone === "ok").length,
      warn: enriched.filter((x) => x.tone === "warn").length,
      info: enriched.filter((x) => x.tone === "info").length,
    };
  }, [enriched]);

  const hubFilters: { id: HubFilter; label: string; color?: string }[] = [
    { id: "alle", label: t("aktivitet:alleHubs") },
    { id: "Nettbutikk", label: "Nettbutikk", color: HUB_META.Nettbutikk.color },
    { id: "Innhold", label: "Innhold", color: HUB_META.Innhold.color },
  ];

  const toneFilters: { id: ToneFilter; label: string }[] = [
    { id: "alle", label: t("aktivitet:alleTyper") },
    { id: "ok", label: t("aktivitet:fullfoert") },
    { id: "warn", label: "Varsler" },
    { id: "info", label: "Informasjon" },
  ];

  const aktivBrukere = sysStats.data?.unreadNotifications ?? 0;

  const aiInsights: { tone: "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  if (counts.warn > 0) {
    aiInsights.push({
      tone: "advarsel",
      label: "ADVARSEL",
      text: `${counts.warn} hendelser krever oppmerksomhet`,
      sub: "Se hendelser merket «Varsel» i listen under.",
    });
  }
  if (counts.total > 0) {
    aiInsights.push({
      tone: "mulighet",
      label: "OPPSUMMERING",
      text: t("aktivitet:countsOkFullfoerteCountsInfo", { countswarn: counts.warn }),
      sub: `Viser ${enriched.length} siste hendelser fra Nettbutikk- og Innhold-hub.`,
    });
  }

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", t("aktivitet:aktivitetsStroem")]}
      pageTitle={t("aktivitet:aktivitetsStroem")}
      pageSubtitle="Sanntids-hendelser fra Nettbutikk- og Innhold-hub"
      nav={matrixcoreNav("aktivitet")}
      accent={accent}
    >
      {stream.error && (
        <ErrorBanner
          title={t("aktivitet:kunneIkkeHenteAktivitetsStroem")}
          detail={describeError(stream.error)}
          onRetry={() => stream.refetch()}
        />
      )}

      <div className="grid grid-cols-4 gap-3" data-testid="kpi-row">
        <KpiCard accent={accent} label="HENDELSER" value={stream.isLoading ? "…" : String(counts.total)} sub={t("aktivitet:sisteHentetStroem")} icon="≡" />
        <KpiCard accent={accent} label={t("aktivitet:fULLFoeRTE")} value={stream.isLoading ? "…" : String(counts.ok)} sub="ordre, publiseringer" icon="✓" />
        <KpiCard accent={accent} label="VARSLER" value={stream.isLoading ? "…" : String(counts.warn)} sub="krever oppmerksomhet" deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="ULESTE VARSLER" value={sysStats.isLoading ? "…" : String(aktivBrukere)} sub="totalt i systemet" icon="◐" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <Card title="Filtre">
        <div className="flex flex-wrap gap-2 mb-3" data-testid="filter-hub-row">
          {hubFilters.map((f) => (
            <button
              key={f.id}
              onClick={() => setHubFilter(f.id)}
              data-testid={`filter-hub-${f.id}`}
              className={`text-[12px] px-3 py-1.5 rounded-md border transition-colors ${
                hubFilter === f.id
                  ? `${accent.bg} text-white border-transparent`
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
              style={hubFilter !== f.id && f.color ? { borderLeftWidth: 3, borderLeftColor: f.color } : {}}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" data-testid="filter-tone-row">
          {toneFilters.map((f) => (
            <button
              key={f.id}
              onClick={() => setToneFilter(f.id)}
              data-testid={`filter-tone-${f.id}`}
              className={`text-[11px] px-2.5 py-1 rounded-md border transition-colors ${
                toneFilter === f.id
                  ? "bg-slate-900 text-white border-transparent"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </Card>

      <Card
        title={`Hendelser (${filtered.length})`}
        action={
          <button
            className={`text-[11px] ${accent.text} font-mono tracking-wider`}
            data-testid="btn-eksporter-csv"
          >
            → EKSPORTER CSV
          </button>
        }
      >
        {stream.isLoading && <LoadingPanel label={t("aktivitet:lasterAktivitetsStroem")} />}
        {!stream.isLoading && filtered.length === 0 && (
          <AdminEmptyState />
        )}
        {!stream.isLoading && filtered.length > 0 && (
          <div className="divide-y divide-slate-100" data-testid="list-events">
            {filtered.map(({ event: e, tone, hub }) => (
              <div
                key={e.id}
                className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
                data-testid={`row-event-${e.id}`}
              >
                <div className="text-[11px] text-slate-500 font-mono w-12 shrink-0 pt-1" data-testid={`text-tid-${e.id}`}>
                  {formatTimeNb(e.ts)}
                </div>
                <div className={`w-7 h-7 rounded-full ${TONE_DOT[tone]} text-white grid place-items-center text-[12px] shrink-0`}>
                  {TONE_ICON[tone]}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-medium text-slate-900" data-testid={`text-event-${e.id}`}>{e.label}</span>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded text-white font-medium"
                      style={{ background: HUB_META[hub].color }}
                      data-testid={`badge-hub-${e.id}`}
                    >
                      {hub}
                    </span>
                    <StatusPill tone={TONE_PILL[tone]}>{TONE_LABEL[tone]}</StatusPill>
                  </div>
                  {e.sub && <div className="text-[12px] text-slate-500 mt-0.5" data-testid={`text-sub-${e.id}`}>{e.sub}</div>}
                </div>
                <div className="text-[11px] text-slate-500 shrink-0 pt-1 font-mono" data-testid={`text-kind-${e.id}`}>
                  {e.kind}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </NerveShell>
  );
}
