import { useMemo, useState } from "react";
import { HubTabs, ORG_HUB_TABS } from "./HubTabs";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError, AdminEmptyState } from "./_states";
import {
  formatDateTimeNb,
  useAuditLogs,
  type AuditLogEntry,
} from "@/hooks/useAdminApi";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const REVERT_WINDOW_MS = 24 * 60 * 60 * 1000;
function aiCopilotMeta(details: Record<string, unknown> | null): {
  isAiSuggested: boolean;
  reversalToken: string | null;
  revertableUntil: number | null;
  isRevertAction: boolean;
} {
  if (!details || typeof details !== "object") {
    return { isAiSuggested: false, reversalToken: null, revertableUntil: null, isRevertAction: false };
  }
  const ai = (details as Record<string, unknown>).aiSuggested === true;
  const token =
    typeof (details as Record<string, unknown>).reversalToken === "string"
      ? ((details as Record<string, unknown>).reversalToken as string)
      : null;
  const untilStr = (details as Record<string, unknown>).revertableUntil;
  const until = typeof untilStr === "string" ? Date.parse(untilStr) : NaN;
  return {
    isAiSuggested: ai,
    reversalToken: token,
    revertableUntil: Number.isFinite(until) ? until : null,
    isRevertAction: false,
  };
}

const accent = ACCENTS.cyan;

const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "Audit-logg";

type Sev = "info" | "warn" | "crit";

const sevLabel: Record<Sev, string> = { info: "Info", warn: "Advarsel", crit: "Kritisk" };

function severityForAction(action: string, entityType: string): Sev {
  const a = action.toLowerCase();
  if (a.includes("delete") || a.includes("revoke")) return "crit";
  if (a.includes("update") || a.includes("change") || a.includes("disable") || a.includes("invalidate")) return "warn";
  return "info";
}

function categoryFor(action: string, entityType: string): string {
  const a = action.toLowerCase();
  if (a.includes("login")) return "Innlogging";
  if (a.includes("delete")) return "Sletting";
  if (entityType.toLowerCase().includes("user") || a.includes("role")) return "Tilgang";
  if (entityType.toLowerCase().includes("ai") || a.includes("ai")) return "AI-handling";
  return "Endring";
}

const kategoriBadge: Record<string, string> = {
  "Innlogging": "bg-blue-50 text-blue-700",
  "Endring": "bg-cyan-50 text-cyan-700",
  "Sletting": "bg-rose-50 text-rose-700",
  "AI-handling": "bg-violet-50 text-violet-700",
  "Tilgang": "bg-emerald-50 text-emerald-700",
};

function initialsFor(s: string | null | undefined): string {
  if (!s) return "?";
  const parts = s.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function colorFor(s: string): string {
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  const palette = ["#7C3AED", "#DB2777", "#059669", "#F59E0B", "#0891B2", "#2563EB"];
  return palette[hash % palette.length];
}

export default function AuditLogg() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [revertedIds, setRevertedIds] = useState<Set<string>>(new Set());
  const revertMutation = useMutation({
    mutationFn: async (input: { suggestionId: string; token: string }) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/ai-copilot/${input.suggestionId}/revert`,
        { reversalToken: input.token },
      );
      return res.json() as Promise<{ message: string }>;
    },
    onSuccess: (data, input) => {
      toast({ title: "Handling reversert", description: data.message });
      setRevertedIds((s) => new Set(s).add(input.suggestionId));
      qc.invalidateQueries({ queryKey: ["/api/admin/audit-logs"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-copilot/suggestions"] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      toast({ title: t("auditLogg:klarteIkkeAaReversere"), description: msg, variant: "destructive" });
    },
  });
  const [search, setSearch] = useState("");
  const [activeUsers, setActiveUsers] = useState<Set<string> | null>(null);
  const [activeKategorier, setActiveKategorier] = useState<Set<string>>(
    new Set(["Innlogging", "Endring", "Sletting", "AI-handling", "Tilgang"]),
  );
  const [activeSev, setActiveSev] = useState<Set<Sev>>(new Set(["info", "warn", "crit"]));
  const [onlyAiSuggested, setOnlyAiSuggested] = useState(false);

  const audit = useAuditLogs({ limit: 200, aiSuggested: onlyAiSuggested || undefined });

  const allLogs = audit.data?.logs ?? [];
  const total = audit.data?.total ?? 0;
  // Reversert-state utledes fra audit-loggen selv: hvis det finnes en
  // `ai_copilot.revert`-rad med samme entityId, så er handlingen reversert.
  // Lokal state brukes i tillegg for optimistisk UI mellom click og refetch.
  const backendRevertedIds = useMemo(() => {
    const out = new Set<string>();
    for (const l of allLogs) {
      if (l.action === "ai_copilot.revert" && l.entityId) out.add(l.entityId);
    }
    return out;
  }, [allLogs]);

  const enriched = useMemo(
    () =>
      allLogs.map((h) => {
        const meta = aiCopilotMeta(h.details);
        const isCopilotAction = h.action.startsWith("ai_copilot.");
        return {
          ...h,
          sev: severityForAction(h.action, h.entityType),
          kategori: isCopilotAction ? "AI-handling" : categoryFor(h.action, h.entityType),
          aiCopilot: meta,
          isCopilotAction,
        };
      }),
    [allLogs],
  );

  const allUsers = useMemo(() => {
    const set = new Set<string>();
    enriched.forEach((h) => set.add(h.adminUsername));
    return Array.from(set).sort();
  }, [enriched]);

  const effectiveUsers = activeUsers ?? new Set(allUsers);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter((h) => {
      if (q && !`${h.action} ${h.entityType} ${h.adminUsername}`.toLowerCase().includes(q)) return false;
      if (allUsers.length > 0 && !effectiveUsers.has(h.adminUsername)) return false;
      if (!activeKategorier.has(h.kategori)) return false;
      if (!activeSev.has(h.sev)) return false;
      return true;
    });
  }, [enriched, search, effectiveUsers, allUsers, activeKategorier, activeSev]);

  const counts = useMemo(() => {
    return {
      total: enriched.length,
      crit: enriched.filter((h) => h.sev === "crit").length,
      warn: enriched.filter((h) => h.sev === "warn").length,
      info: enriched.filter((h) => h.sev === "info").length,
      ai: enriched.filter((h) => h.kategori === "AI-handling").length,
    };
  }, [enriched]);

  const kategoriBars = useMemo(() => {
    return ["Innlogging", "Endring", "Sletting", "AI-handling", "Tilgang"].map(
      (k) => enriched.filter((h) => h.kategori === k).length,
    );
  }, [enriched]);
  const kategoriLabels = ["Innlogg.", "Endring", "Sletting", "AI", "Tilgang"];

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  if (counts.crit > 0) {
    const last = enriched.find((h) => h.sev === "crit");
    aiInsights.push({
      tone: "kritisk",
      label: "KRITISK",
      text: `${counts.crit} kritiske hendelser i logg`,
      sub: last ? `Sist: ${last.adminUsername} — ${last.action} (${formatDateTimeNb(last.createdAt)})` : "Gjennomgå hendelser merket «Kritisk».",
    });
  }
  if (counts.warn > 0) {
    aiInsights.push({
      tone: "advarsel",
      label: "ADVARSEL",
      text: t("auditLogg:countswarnEndringsSlettingHendelserBoer", { countswarn: counts.warn }),
      sub: t("auditLogg:filtrRAdvarselOgBekreft"),
    });
  }
  if (counts.ai > 0) {
    aiInsights.push({
      tone: "mulighet",
      label: "AI-AKTIVITET",
      text: `${counts.ai} AI-relaterte hendelser`,
      sub: "Inkluderer AI-godkjenninger, modell-bytter og policy-endringer.",
    });
  }

  const toggleSet = <T,>(s: Set<T>, value: T): Set<T> => {
    const next = new Set(s);
    if (next.has(value)) next.delete(value); else next.add(value);
    return next;
  };

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Audit-logg"]}
      pageTitle={t("security.auditLog.title")}
      pageSubtitle={t("security.auditLog.subtitle")}
      nav={matrixcoreNav("audit")}
      accent={accent}
      headerActions={
        <>
          <button
            type="button"
            onClick={() => setOnlyAiSuggested((v) => !v)}
            className={`text-sm rounded-md px-3 py-1.5 border ${onlyAiSuggested ? "bg-violet-600 text-white border-violet-600 hover:bg-violet-700" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
            data-testid="btn-filter-ai-suggested"
            aria-pressed={onlyAiSuggested}
            title={t("auditLogg:visKunHandlingerSomBle")}
          >
            ◇ {t("auditLogg:kunAiForeslaat")}{onlyAiSuggested ? " ✓" : ""}
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-audit">↧ Eksporter (CSV)</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-audit-rules">⚙ Regler & retensjon</button>
        </>
      }
    >
      <HubTabs activeId="audit" tabs={ORG_HUB_TABS} />
      {audit.error && (
        <ErrorBanner
          title="Kunne ikke hente audit-logg"
          detail={describeError(audit.error)}
          onRetry={() => audit.refetch()}
        />
      )}

      <div>
        <div className="text-[22px] font-semibold text-slate-900">Audit-logg</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {audit.isLoading
            ? "Laster …"
            : `${counts.total} hendelser hentet (${total} totalt) · ${counts.crit} kritiske`}
        </div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {tabs.map((t) => {
            const active = t === activeTab;
            return (
              <button
                key={t}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="HENDELSER" value={audit.isLoading ? "…" : String(counts.total)} sub={`${total} totalt i loggen`} icon="≡" />
        <KpiCard accent={accent} label="ENDRINGER" value={audit.isLoading ? "…" : String(counts.warn + counts.info)} sub="info + advarsel" icon="◉" />
        <KpiCard accent={accent} label="AI-AKSJONER" value={audit.isLoading ? "…" : String(counts.ai)} sub="modell + policy" icon="◇" />
        <KpiCard accent={accent} label="KRITISKE" value={audit.isLoading ? "…" : String(counts.crit)} sub="trenger gjennomgang" deltaTone="down" icon="!" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
        <Card title="Filter" subtitle={t("auditLogg:begrensHendelsesStroemmen")} className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="audit-search">{t("auditLogg:soek")}</label>
              <input
                id="audit-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("auditLogg:soekIHandlingTypeBruker")}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                data-testid="input-audit-search"
              />
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Bruker</label>
              <div className="border border-slate-200 rounded-md max-h-32 overflow-y-auto p-2 space-y-1">
                {allUsers.length === 0 && <div className="text-[11px] text-slate-400">{t("auditLogg:ingenBrukereFunnet")}</div>}
                {allUsers.map((u, i) => (
                  <label key={u} className="flex items-center gap-2 text-[12px] text-slate-700" data-testid={`filter-user-${i}`}>
                    <input
                      type="checkbox"
                      checked={effectiveUsers.has(u)}
                      onChange={() => setActiveUsers(toggleSet(effectiveUsers, u))}
                      className="rounded border-slate-300"
                      data-testid={`checkbox-filter-user-${i}`}
                    />
                    <span className="truncate">{u}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Kategori</label>
              <div className="space-y-1">
                {Object.keys(kategoriBadge).map((k, i) => (
                  <label key={k} className="flex items-center gap-2 text-[12px] text-slate-700" data-testid={`filter-kategori-${i}`}>
                    <input
                      type="checkbox"
                      checked={activeKategorier.has(k)}
                      onChange={() => setActiveKategorier(toggleSet(activeKategorier, k))}
                      className="rounded border-slate-300"
                      data-testid={`checkbox-filter-kategori-${i}`}
                    />
                    <span>{k}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Alvorlighet</label>
              <div className="space-y-1">
                {(["info", "warn", "crit"] as Sev[]).map((s) => (
                  <label key={s} className="flex items-center gap-2 text-[12px] text-slate-700" data-testid={`filter-sev-${s}`}>
                    <input
                      type="checkbox"
                      checked={activeSev.has(s)}
                      onChange={() => setActiveSev(toggleSet(activeSev, s))}
                      className="rounded border-slate-300"
                      data-testid={`checkbox-filter-sev-${s}`}
                    />
                    <span>{sevLabel[s]}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card
          title={t("auditLogg:hendelsesStroem")}
          subtitle={audit.isLoading ? "Laster …" : `${filtered.length} av ${counts.total} viste`}
          className="col-span-9"
        >
          {audit.isLoading && <LoadingPanel label={t("auditLogg:lasterAuditLogg")} />}
          {!audit.isLoading && filtered.length === 0 && (
            <AdminEmptyState />
          )}
          {!audit.isLoading && filtered.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {filtered.map((h) => {
                const farge = colorFor(h.adminUsername);
                const initialer = initialsFor(h.adminUsername);
                const ai = h.aiCopilot;
                // Audit-handlinger logges som `ai_copilot.<whitelist-type>` ved utføring
                // (f.eks. `ai_copilot.pause_low_ctr_campaign`). Avvis og revert har egne
                // action-strenger og skal ikke vise revert-knapp.
                const isExecuteAction =
                  h.action.startsWith("ai_copilot.") &&
                  h.action !== "ai_copilot.dismiss" &&
                  h.action !== "ai_copilot.revert" &&
                  !!h.entityId &&
                  !!ai.reversalToken;
                const isAlreadyReverted =
                  revertedIds.has(h.entityId ?? "") ||
                  backendRevertedIds.has(h.entityId ?? "");
                const stillInWindow =
                  ai.revertableUntil != null && ai.revertableUntil > Date.now();
                const canRevert = isExecuteAction && stillInWindow && !isAlreadyReverted;
                return (
                  <li key={h.id} className="py-3 flex items-start gap-3" data-testid={`audit-row-${h.id}`}>
                    <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap w-32 mt-1">
                      {formatDateTimeNb(h.createdAt)}
                    </div>
                    <div
                      className="w-7 h-7 rounded-full grid place-items-center text-white text-[10px] font-semibold shrink-0"
                      style={{ background: farge }}
                      aria-label={h.adminUsername}
                    >
                      {initialer}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-sm font-medium text-slate-800">{h.adminUsername}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${kategoriBadge[h.kategori] ?? "bg-slate-100 text-slate-600"}`}>
                          {h.kategori}
                        </span>
                        {ai.isAiSuggested && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 font-medium"
                            data-testid={`badge-ai-suggested-${h.id}`}
                          >
                            {t("auditLogg:aIForeslaatt")}
                          </span>
                        )}
                        <StatusPill tone={h.sev}>{sevLabel[h.sev]}</StatusPill>
                      </div>
                      <div className="text-[12px] text-slate-700">
                        <span className="font-mono text-slate-600">{h.action}</span>
                        {h.entityType && <span className="text-slate-500"> · {h.entityType}</span>}
                        {h.entityId && <span className="text-slate-400 font-mono"> #{h.entityId.slice(0, 8)}</span>}
                      </div>
                    </div>
                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      {canRevert ? (
                        <button
                          type="button"
                          onClick={() =>
                            revertMutation.mutate({
                              suggestionId: h.entityId as string,
                              token: ai.reversalToken as string,
                            })
                          }
                          disabled={revertMutation.isPending}
                          className="text-[11px] font-mono uppercase tracking-wider text-violet-700 hover:text-violet-900 border border-violet-300 rounded px-2 py-1 disabled:opacity-50"
                          data-testid={`btn-revert-audit-${h.id}`}
                        >
                          ↶ Reverser (24t)
                        </button>
                      ) : isExecuteAction && !stillInWindow ? (
                        <span className="text-[10px] text-slate-400" data-testid={`text-revert-expired-${h.id}`}>
                          {t("auditLogg:reverseringsVinduUtloept")}
                        </span>
                      ) : isAlreadyReverted ? (
                        <span className="text-[10px] text-emerald-600" data-testid={`text-reverted-${h.id}`}>
                          Reversert
                        </span>
                      ) : null}
                      <span className="text-[10px] font-mono text-slate-400">{h.ipAddress ?? "—"}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {!audit.isLoading && counts.total > 0 && (
          <Card title="Hendelser per kategori" subtitle={`${counts.total} hendelser i utvalget`} className="col-span-12">
            <Bars data={kategoriBars} color={accent.hex} labels={kategoriLabels} height={180} highlight={kategoriBars.indexOf(Math.max(...kategoriBars))} />
            <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
              <div>AI-handlinger: <span className="font-semibold text-slate-800">{counts.ai}</span></div>
              <div>Kritiske: <span className="font-semibold text-slate-800">{counts.crit}</span></div>
            </div>
          </Card>
        )}
      </div>
    </NerveShell>
  );
}
