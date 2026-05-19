import { useState, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  ArrowLeft, Pause, Play, Edit3, Copy, Trash2, Download, Link as LinkIcon,
  Megaphone, FileText, FlaskConical, UsersRound, LineChart, Target,
  ExternalLink, Plus, X, BarChart3, DollarSign, MousePointerClick, Eye,
  ShoppingCart, TrendingUp, Sparkles, AlertCircle, Send, History,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { CrossFrontPublishDialog, CrossFrontSyncIndicator } from "@/components/admin/CrossFrontPublishDialog";
import { RepushAuditLogPanel } from "@/components/admin/RepushAuditLogPanel";
import {
  LineChart as ReLineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid, Legend,
} from "recharts";

interface KampanjeHubProps {
  campaignId: string;
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  active: "Aktiv",
  running: "Aktiv",
  paused: "Pauset",
  completed: "Fullført",
  archived: "Arkivert",
};

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-emerald-50 text-emerald-700",
  running: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-stone-100 text-stone-600",
  archived: "bg-stone-100 text-stone-500",
};

const TABS = [
  { id: "annonser", label: "Annonser", icon: Megaphone },
  { id: "landingssider", label: "Landingssider", icon: FileText },
  { id: "artikler", label: "Tilknyttede artikler", icon: LinkIcon },
  { id: "ab-tester", label: "A/B-tester", icon: FlaskConical },
  { id: "malgrupper", label: "Målgrupper", icon: UsersRound },
  { id: "ytelse", label: "Ytelse-tidsserie", icon: LineChart },
] as const;

type TabId = typeof TABS[number]["id"];

const fmtKr = (n: number) => `${(n || 0).toLocaleString("nb-NO")} kr`;
const fmtNum = (n: number) => (n || 0).toLocaleString("nb-NO");
const fmtPct = (n: number) => `${(n || 0).toFixed(2)}%`;

export function KampanjeHub({ campaignId }: KampanjeHubProps) {
  const { t: tr } = useTranslation();
  const [, navigate] = useLocation();
  const [activeTab, setActiveTab] = useState<TabId>("annonser");
  const [days, setDays] = useState(30);
  const [showLinkPanel, setShowLinkPanel] = useState(false);
  // Task #740 — modal for cross-front-publisering av kampanjen.
  const [crossFrontDialogOpen, setCrossFrontDialogOpen] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data, isLoading, error } = useQuery<any>({
    queryKey: ["/api/admin/marketing-center/campaigns", campaignId, "hub", days],
    queryFn: () => apiRequest<any>(`/api/admin/marketing-center/campaigns/${campaignId}/hub?days=${days}`),
  });

  const statusMutation = useMutation({
    mutationFn: (newStatus: string) =>
      apiRequest(`/api/admin/ads/campaigns/${campaignId}`, {
        method: "PATCH",
        body: { status: newStatus },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/marketing-center/campaigns", campaignId, "hub"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      toast({ title: tr("kampanjeHub.header.statusUpdated", "Status oppdatert") });
    },
    onError: () => toast({ title: tr("kampanjeHub.header.statusUpdateFailed", "Kunne ikke oppdatere status"), variant: "destructive" }),
  });

  // Task #726 — Front-velger i Kampanje-Hub. Viser default-fronten + aktive
  // partner-fronter; admin kan reattribuere kampanjen til riktig front, og
  // backend audit-logger byttet for sporbarhet.
  const { data: frontsList } = useQuery<Array<{ id: string; name: string; slug: string; isDefault: boolean | null; isActive: boolean | null }>>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => apiRequest("/api/admin/fronts"),
  });
  const frontMutation = useMutation({
    mutationFn: (newFrontId: string | null) =>
      apiRequest(`/api/admin/ads/campaigns/${campaignId}`, {
        method: "PATCH",
        body: { frontId: newFrontId },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/marketing-center/campaigns", campaignId, "hub"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      toast({ title: tr("kampanjeHub.header.frontUpdated", "Front oppdatert") });
    },
    onError: (err: unknown) =>
      toast({
        title: tr("kampanjeHub.header.frontUpdateFailed", "Kunne ikke oppdatere front"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  // Task #2404 — Lytt på proaktive alerts fra core-orb-SSE. Hvis en
  // annen admin dupliserer eller pauser akkurat denne kampanjen, vis
  // en toast og invalider hub-spørringen så UI-et oppdaterer seg uten
  // at brukeren må refreshe manuelt.
  useEffect(() => {
    const onAlert = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as
        | { eventType?: string; entityType?: string; entityId?: string; payload?: any; title?: string; body?: string }
        | undefined;
      if (!detail) return;
      if (detail.entityType !== "ad_campaign") return;
      if (detail.entityId !== campaignId) return;
      const isPause = detail.eventType === "ad_campaign.paused";
      const isDup = detail.eventType === "ad_campaign.duplicated";
      if (!isPause && !isDup) return;
      toast({
        title: detail.title || (isPause ? "Kampanje pauset" : "Kampanje duplisert"),
        description: detail.body,
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/marketing-center/campaigns", campaignId, "hub"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    };
    window.addEventListener("coreorb:proactive-alert", onAlert as EventListener);
    return () => window.removeEventListener("coreorb:proactive-alert", onAlert as EventListener);
  }, [campaignId, qc, toast]);

  const duplicateMutation = useMutation({
    mutationFn: () => apiRequest(`/api/admin/ads/campaigns/${campaignId}/duplicate`, { method: "POST" }),
    onSuccess: (res: any) => {
      toast({ title: tr("kampanjeHub.header.campaignDuplicated", "Kampanje duplisert") });
      qc.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      if (res?.id) navigate(`/admin/markedsforing/kampanjer/${res.id}`);
    },
    onError: () => toast({ title: tr("kampanjeHub.header.duplicateNotSupported", "Duplisering støttes ikke ennå"), variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="p-8 text-stone-500 text-sm" data-testid="text-hub-loading">
        {tr("kampanjeHub.page.loading", "Laster kampanje…")}
      </div>
    );
  }

  if (error || !data?.campaign) {
    return (
      <div className="p-8" data-testid="panel-hub-error">
        <button
          onClick={() => navigate("/admin/markedsforing")}
          className="flex items-center gap-2 text-xs text-stone-500 hover:text-stone-800 mb-4"
          data-testid="button-back-marketing"
        >
          <ArrowLeft size={14} /> {tr("kampanjeHub.page.backToMarketing", "Tilbake til markedsføring")}
        </button>
        <p className="text-sm text-red-600">{tr("kampanjeHub.page.loadError", "Kunne ikke hente kampanjen.")}</p>
      </div>
    );
  }

  const c = data.campaign;
  const kpis = data.kpis || {};

  return (
    <div className="space-y-4" data-testid="panel-kampanje-hub">
      {/* Breadcrumb / back */}
      <button
        onClick={() => navigate("/admin/markedsforing/kampanjer")}
        className="flex items-center gap-2 text-xs text-stone-500 hover:text-stone-800"
        data-testid="button-back-campaigns"
      >
        <ArrowLeft size={14} /> {tr("kampanjeHub.page.backToCampaigns", "Tilbake til kampanjer")}
      </button>

      {/* Header card */}
      <div className="bg-white border border-stone-200 p-5" data-testid="card-hub-header">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className={`text-[10px] font-medium px-1.5 py-0.5 ${STATUS_COLORS[c.status] || "bg-stone-100 text-stone-600"}`} data-testid={`badge-status-${c.status}`}>
                {tr(`kampanjeHub.status.${c.status}`, STATUS_LABELS[c.status] || c.status)}
              </span>
              <span className="text-[10px] text-stone-400 uppercase tracking-wide">
                {c.platform || "custom"} · {c.objective || "conversions"}
              </span>
            </div>
            <h1 className="text-xl font-serif text-stone-900" data-testid="text-campaign-name">{c.name}</h1>
            {c.notes && <p className="mt-1 text-xs text-stone-500 max-w-2xl">{c.notes}</p>}
            <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-stone-500">
              {c.budget && <span data-testid="text-budget">{tr("kampanjeHub.header.budget", "Budsjett")}: <strong className="text-stone-700">{fmtKr(c.budget)}</strong>{c.budgetType ? ` / ${c.budgetType === "daily" ? tr("kampanjeHub.header.perDay", "dag") : c.budgetType}` : ""}</span>}
              {c.startDate && <span>{tr("kampanjeHub.header.start", "Start")}: {new Date(c.startDate).toLocaleDateString("nb-NO")}</span>}
              {c.endDate && <span>{tr("kampanjeHub.header.end", "Slutt")}: {new Date(c.endDate).toLocaleDateString("nb-NO")}</span>}
              {c.shareToken && <span>UTM: <code className="text-[10px] bg-stone-100 px-1">{c.shareToken}</code></span>}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Task #726 — Front-velger. Viser default + aktive fronter slik at
                admin kan reattribuere en kampanje til riktig front (eller
                løsne den ved å velge "Ingen / arve default"). */}
            <select
              value={c.frontId ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                frontMutation.mutate(v === "" ? null : v);
              }}
              disabled={frontMutation.isPending}
              className="border border-stone-200 px-2 py-1 text-xs"
              data-testid="select-front"
              title={tr("kampanjeHub.header.selectFront", "Hvilken front kampanjen attribueres til i rapporter")}
            >
              <option value="">{tr("kampanjeHub.header.noneInherit", "Ingen / arve default")}</option>
              {(frontsList ?? [])
                .filter((f) => f.isDefault || f.isActive || f.id === c.frontId)
                .map((f) => (
                  <option key={f.id} value={f.id} data-testid={`option-front-${f.id}`}>
                    {f.name}{f.isDefault ? " (default)" : ""}
                  </option>
                ))}
            </select>
            <select
              value={days}
              onChange={(e) => setDays(parseInt(e.target.value, 10))}
              className="border border-stone-200 px-2 py-1 text-xs"
              data-testid="select-period"
            >
              <option value={7}>{tr("kampanjeHub.header.period7", "7 dager")}</option>
              <option value={30}>{tr("kampanjeHub.header.period30", "30 dager")}</option>
              <option value={90}>{tr("kampanjeHub.header.period90", "90 dager")}</option>
            </select>
            {(c.status === "active" || c.status === "running") ? (
              <button
                onClick={() => statusMutation.mutate("paused")}
                className="flex items-center gap-1.5 border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 px-3 py-1.5 text-xs"
                data-testid="button-pause"
                disabled={statusMutation.isPending}
              >
                <Pause size={12} /> {tr("kampanjeHub.header.pause", "Pause")}
              </button>
            ) : c.status === "paused" || c.status === "draft" ? (
              <button
                onClick={() => statusMutation.mutate("active")}
                className="flex items-center gap-1.5 border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 px-3 py-1.5 text-xs"
                data-testid="button-activate"
                disabled={statusMutation.isPending}
              >
                <Play size={12} /> {tr("kampanjeHub.header.activate", "Aktiver")}
              </button>
            ) : null}
            <button
              onClick={() => duplicateMutation.mutate()}
              className="flex items-center gap-1.5 border border-stone-200 hover:border-stone-400 px-3 py-1.5 text-xs"
              data-testid="button-duplicate"
              disabled={duplicateMutation.isPending}
            >
              <Copy size={12} /> {tr("kampanjeHub.header.duplicate", "Dupliser")}
            </button>
            {/* Task #740 — Publiser samme kampanje til flere fronter samtidig. */}
            <button
              onClick={() => setCrossFrontDialogOpen(true)}
              className="flex items-center gap-1.5 border border-stone-300 hover:border-stone-500 px-3 py-1.5 text-xs"
              data-testid="button-open-cross-front-publish"
              title={tr("kampanjeHub.header.publishToFrontsTitle", "Publiser denne kampanjen til andre fronter samtidig")}
            >
              <Send size={12} /> {tr("kampanjeHub.header.publishToFronts", "Publiser til flere fronter")}
            </button>
            <button
              onClick={() => window.open(`/api/admin/export/report-pdf?type=campaigns&campaignId=${c.id}&period=${days}`, "_blank")}
              className="flex items-center gap-1.5 border border-stone-200 hover:border-stone-400 px-3 py-1.5 text-xs"
              data-testid="button-export"
            >
              <Download size={12} /> {tr("kampanjeHub.header.export", "Eksporter")}
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-stone-200 border border-stone-200">
          <Kpi icon={<Eye size={12} />} label={tr("kampanjeHub.kpis.impressions", "Visninger")} value={fmtNum(kpis.impressions)} testId="kpi-impressions" />
          <Kpi icon={<MousePointerClick size={12} />} label={tr("kampanjeHub.kpis.clicks", "Klikk")} value={fmtNum(kpis.clicks)} sub={`${tr("kampanjeHub.kpis.ctr", "CTR")} ${fmtPct(kpis.ctr)}`} testId="kpi-clicks" />
          <Kpi icon={<DollarSign size={12} />} label={tr("kampanjeHub.kpis.spend", "Brukt")} value={fmtKr(kpis.spend)} sub={kpis.budgetUsedPct !== null ? tr("kampanjeHub.kpis.budgetUsed", "{{pct}}% av budsjett", { pct: kpis.budgetUsedPct }) : undefined} testId="kpi-spend" />
          <Kpi icon={<Target size={12} />} label={tr("kampanjeHub.kpis.conversions", "Konverteringer")} value={fmtNum(kpis.conversions || kpis.websiteConversions)} sub={kpis.cpa > 0 ? `${tr("kampanjeHub.kpis.cpa", "CPA")} ${fmtKr(kpis.cpa)}` : undefined} testId="kpi-conversions" />
          <Kpi icon={<TrendingUp size={12} />} label={tr("kampanjeHub.kpis.revenue", "Inntekter")} value={fmtKr(kpis.revenue || kpis.websiteRevenue)} sub={kpis.roas > 0 ? `${kpis.roas}x ${tr("kampanjeHub.kpis.roas", "ROAS")}` : undefined} testId="kpi-revenue" />
          <Kpi icon={<ShoppingCart size={12} />} label={tr("kampanjeHub.kpis.orders", "Ordre")} value={fmtNum(kpis.websiteOrders)} testId="kpi-orders" />
        </div>
      </div>

      {/* Two-column: tabs + tools sidepanel */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-4">
        <div className="bg-white border border-stone-200">
          {/* Tab nav */}
          <div className="border-b border-stone-200 flex flex-wrap" data-testid="nav-hub-tabs">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const tabLabelKey: Record<string, string> = {
                annonser: "kampanjeHub.tabs.ads",
                landingssider: "kampanjeHub.tabs.landingPages",
                artikler: "kampanjeHub.tabs.articles",
                "ab-tester": "kampanjeHub.tabs.abTests",
                malgrupper: "kampanjeHub.tabs.audiences",
                ytelse: "kampanjeHub.tabs.performance",
              };
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-3 text-xs font-medium border-b-2 transition-colors ${
                    isActive
                      ? "border-[#D4AF37] text-stone-900 bg-stone-50"
                      : "border-transparent text-stone-500 hover:text-stone-800 hover:bg-stone-50"
                  }`}
                  data-testid={`tab-${tab.id}`}
                >
                  <tab.icon size={13} />
                  {tr(tabLabelKey[tab.id] || "", tab.label)}
                </button>
              );
            })}
          </div>

          <div className="p-5 min-h-[320px]">
            {activeTab === "annonser" && <AnnonserTab data={data} />}
            {activeTab === "landingssider" && <LandingssiderTab data={data} />}
            {activeTab === "artikler" && (
              <ArtiklerTab
                campaignId={campaignId}
                articles={data.articles || []}
                onAddClick={() => setShowLinkPanel(true)}
              />
            )}
            {activeTab === "ab-tester" && <AbTesterTab data={data} />}
            {activeTab === "malgrupper" && <MalgrupperTab data={data} />}
            {activeTab === "ytelse" && <YtelseTab data={data} />}
          </div>
        </div>

        {/* Tools sidepanel */}
        <aside className="space-y-3" data-testid="aside-tools">
          {/* Task #740 — Cross-front-publisering: «Synket fra»-merke,
              kopi-liste og re-push-knapp. */}
          <CrossFrontSyncIndicator
            entityType="campaign"
            entityId={campaignId}
            currentFrontId={c.frontId ?? null}
            fronts={frontsList}
            onOpenPublishDialog={() => setCrossFrontDialogOpen(true)}
          />

          <div className="bg-white border border-stone-200 p-4">
            <h3 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-3">{tr("kampanjeHub.tools.title", "Verktøy")}</h3>
            <div className="space-y-1.5">
              <ToolButton icon={<Plus size={12} />} label={tr("kampanjeHub.tools.newAdVariant", "Ny annonsevariant")} onClick={() => navigate(`/admin/markedsforing?section=kreativt-verksted&campaignId=${campaignId}`)} testId="tool-new-variant" />
              <ToolButton icon={<FileText size={12} />} label={tr("kampanjeHub.tools.newLandingPage", "Ny landingsside")} onClick={() => navigate(`/admin/markedsforing?section=kampanjesider&campaignId=${campaignId}`)} testId="tool-new-lp" />
              <ToolButton icon={<LinkIcon size={12} />} label={tr("kampanjeHub.tools.linkArticle", "Lenke artikkel")} onClick={() => { setActiveTab("artikler"); setShowLinkPanel(true); }} testId="tool-link-article" />
              <ToolButton icon={<FlaskConical size={12} />} label={tr("kampanjeHub.tools.startAbTest", "Start A/B-test")} onClick={() => navigate(`/admin/markedsforing?section=ab-testing&campaignId=${campaignId}`)} testId="tool-new-test" />
              <ToolButton icon={<UsersRound size={12} />} label={tr("kampanjeHub.tools.pickAudience", "Velg målgruppe")} onClick={() => navigate(`/admin/markedsforing?section=malgrupper&campaignId=${campaignId}`)} testId="tool-pick-audience" />
              <ToolButton icon={<BarChart3 size={12} />} label={tr("kampanjeHub.tools.operations", "Driftsoversikt")} onClick={() => navigate("/admin/markedsforing/drift")} testId="tool-drift" />
            </div>
          </div>

          {/* Task #734 — Front-historikk: hvem byttet front, når og fra → til.
              Henter audit-rader fra hub-endepunktet (ingen ekstra rundtur). */}
          <FrontHistoryPanel
            history={data.frontHistory || []}
            fronts={frontsList}
          />

          {/* Task #1526 — Sporings-logg for auto-sync pause/resume og
              auto-paused-skip-hendelser. */}
          <RepushAuditLogPanel entries={data.repushAuditLog || []} />

          <div className="bg-white border border-stone-200 p-4">
            <h3 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-3 flex items-center gap-1.5">
              <Sparkles size={12} className="text-[#D4AF37]" /> {tr("kampanjeHub.quickReview.title", "Hurtigvurdering")}
            </h3>
            <ul className="text-[11px] text-stone-600 space-y-1.5">
              {kpis.roas > 0 && kpis.roas < 1 && (
                <li className="flex items-start gap-1.5"><AlertCircle size={11} className="text-amber-600 shrink-0 mt-0.5" /> {"ROAS er under 1x. Vurder å pause svake varianter."}</li>
              )}
              {kpis.cpa > 0 && c.goalType === "conversions" && c.goalValue && kpis.cpa > c.goalValue && (
                <li className="flex items-start gap-1.5"><AlertCircle size={11} className="text-amber-600 shrink-0 mt-0.5" /> {t("kampanjeHub.cpaOverMaal", { goal: fmtKr(c.goalValue) })}</li>
              )}
              {(data.variants?.length || 0) === 0 && (
                <li className="flex items-start gap-1.5"><AlertCircle size={11} className="text-amber-600 shrink-0 mt-0.5" /> {"Ingen aktive annonsevarianter ennå."}</li>
              )}
              {(data.articles?.length || 0) === 0 && (
                <li className="flex items-start gap-1.5"><LinkIcon size={11} className="text-stone-400 shrink-0 mt-0.5" /> {"Ingen artikler tilknyttet — koble innhold for SEO-løft."}</li>
              )}
              {kpis.budgetUsedPct !== null && kpis.budgetUsedPct > 90 && (
                <li className="flex items-start gap-1.5"><AlertCircle size={11} className="text-amber-600 shrink-0 mt-0.5" /> Over 90% av budsjettet brukt.</li>
              )}
              {kpis.impressions === 0 && (
                <li className="flex items-start gap-1.5"><AlertCircle size={11} className="text-stone-400 shrink-0 mt-0.5" /> Ingen visninger registrert i perioden.</li>
              )}
              {kpis.roas >= 2 && (
                <li className="flex items-start gap-1.5"><TrendingUp size={11} className="text-emerald-600 shrink-0 mt-0.5" /> {"Solid ROAS — vurder budsjettøkning."}</li>
              )}
            </ul>
          </div>
        </aside>
      </div>

      {showLinkPanel && (
        <LinkArticlePanel
          campaignId={campaignId}
          existingIds={(data.articles || []).map((a: any) => a.id)}
          onClose={() => setShowLinkPanel(false)}
        />
      )}

      {/* Task #740 — modal for å velge målfronter + per-front overrides. */}
      <CrossFrontPublishDialog
        open={crossFrontDialogOpen}
        onClose={() => setCrossFrontDialogOpen(false)}
        entityType="campaign"
        entityId={campaignId}
        currentFrontId={c.frontId ?? null}
        defaults={{ name: c.name }}
      />
    </div>
  );
}

function Kpi({ icon, label, value, sub, testId }: { icon: React.ReactNode; label: string; value: string; sub?: string; testId: string }) {
  return (
    <div className="bg-white p-3" data-testid={testId}>
      <div className="flex items-center gap-1.5 text-[10px] text-stone-400 uppercase tracking-wide">
        {icon}
        {label}
      </div>
      <div className="text-base font-semibold text-stone-900 mt-1">{value}</div>
      {sub && <div className="text-[10px] text-stone-500 mt-0.5">{sub}</div>}
    </div>
  );
}

interface FrontHistoryEntry {
  id: string;
  createdAt: string | null;
  adminUser: string;
  adminUserName: string | null;
  fromFrontId: string | null;
  fromFrontName: string | null;
  toFrontId: string | null;
  toFrontName: string | null;
}

function FrontHistoryPanel({
  history,
  fronts,
}: {
  history: FrontHistoryEntry[];
  fronts?: Array<{ id: string; name: string }>;
}) {
  const frontById = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of fronts ?? []) m.set(f.id, f.name);
    return m;
  }, [fronts]);

  const resolveName = (id: string | null, fallback: string | null) => {
    if (!id) return "Ingen / default";
    return fallback || frontById.get(id) || id.slice(0, 8);
  };

  const formatWhen = (iso: string | null) => {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      return d.toLocaleString("nb-NO", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="bg-white border border-stone-200 p-4" data-testid="panel-front-history">
      <h3 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-3 flex items-center gap-1.5">
        <History size={12} className="text-stone-500" /> Front-historikk
      </h3>
      {history.length === 0 ? (
        <p className="text-[11px] text-stone-500" data-testid="text-front-history-empty">
          {"Ingen front-bytter registrert ennå."}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {history.map((h) => {
            const fromName = resolveName(h.fromFrontId, h.fromFrontName);
            const toName = resolveName(h.toFrontId, h.toFrontName);
            const who = h.adminUserName || h.adminUser || "ukjent";
            return (
              <li
                key={h.id}
                className="text-[11px] text-stone-600 border-l-2 border-stone-200 pl-2"
                data-testid={`row-front-history-${h.id}`}
              >
                <div className="text-stone-800">
                  <span className="font-medium" data-testid={`text-front-history-from-${h.id}`}>{fromName}</span>
                  <span className="text-stone-400 mx-1">→</span>
                  <span className="font-medium" data-testid={`text-front-history-to-${h.id}`}>{toName}</span>
                </div>
                <div className="text-stone-500 mt-0.5">
                  <span data-testid={`text-front-history-user-${h.id}`}>{who}</span>
                  <span className="mx-1">·</span>
                  <span data-testid={`text-front-history-when-${h.id}`}>{formatWhen(h.createdAt)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ToolButton({ icon, label, onClick, testId }: { icon: React.ReactNode; label: string; onClick: () => void; testId: string }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-stone-700 hover:bg-stone-50 hover:text-stone-900 text-left transition-colors"
      data-testid={testId}
    >
      <span className="text-stone-500">{icon}</span>
      <span className="flex-1">{label}</span>
    </button>
  );
}

function AnnonserTab({ data }: { data: any }) {
  const variants = data.variants || [];
  const sets = data.adSets || [];
  if (variants.length === 0 && sets.length === 0) {
    return <p className="text-xs text-stone-400" data-testid="text-no-ads">{"Ingen annonser ennå."}</p>;
  }
  return (
    <div className="space-y-4">
      {sets.length > 0 && (
        <div>
          <h4 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-2">Annonsesett ({sets.length})</h4>
          <div className="space-y-1">
            {sets.map((s: any) => (
              <div key={s.id} className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0 text-xs" data-testid={`row-adset-${s.id}`}>
                <div className="flex items-center gap-2">
                  <span className={`text-[10px] px-1.5 py-0.5 ${STATUS_COLORS[s.status] || "bg-stone-100 text-stone-600"}`}>{STATUS_LABELS[s.status] || s.status}</span>
                  <span className="font-medium text-stone-800">{s.name}</span>
                  <span className="text-stone-400">{s.format}</span>
                </div>
                <span className="text-stone-500">{s.budget ? fmtKr(s.budget) : "Ingen budsjett"}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <h4 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-2">Varianter ({variants.length})</h4>
        {variants.length === 0 ? (
          <p className="text-xs text-stone-400">{"Ingen varianter ennå."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]" data-testid="table-variants">
              <thead className="text-stone-400 text-left border-b border-stone-200">
                <tr>
                  <th className="py-2 pr-3">Variant</th>
                  <th className="py-2 pr-3">Format</th>
                  <th className="py-2 pr-3 text-right">Visninger</th>
                  <th className="py-2 pr-3 text-right">Klikk</th>
                  <th className="py-2 pr-3 text-right">Brukt</th>
                  <th className="py-2 pr-3 text-right">Konv.</th>
                  <th className="py-2 pr-3 text-right">CPA</th>
                  <th className="py-2 pr-3 text-right">ROAS</th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v: any) => (
                  <tr key={v.id} className="border-b border-stone-50" data-testid={`row-variant-${v.id}`}>
                    <td className="py-2 pr-3">
                      <div className="font-medium text-stone-800">{v.variantLabel}</div>
                      <div className="text-stone-500 text-[10px]">{v.utmContent}</div>
                    </td>
                    <td className="py-2 pr-3 text-stone-600">{v.adFormat || v.bannerSize || "-"}</td>
                    <td className="py-2 pr-3 text-right">{fmtNum(v.impressions)}</td>
                    <td className="py-2 pr-3 text-right">{fmtNum(v.clicks)}</td>
                    <td className="py-2 pr-3 text-right">{fmtKr(v.spend)}</td>
                    <td className="py-2 pr-3 text-right">{fmtNum(v.conversions)}</td>
                    <td className="py-2 pr-3 text-right">{v.cpa ? fmtKr(v.cpa) : "-"}</td>
                    <td className="py-2 pr-3 text-right">{v.roas || "0"}x</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function LandingssiderTab({ data }: { data: any }) {
  const lps = data.landingPages || [];
  const pages = data.campaignPages || [];
  if (lps.length === 0 && pages.length === 0) {
    return <p className="text-xs text-stone-400" data-testid="text-no-lp">Ingen landingssider tilknyttet.</p>;
  }
  return (
    <div className="space-y-4">
      {lps.length > 0 && (
        <div>
          <h4 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-2">Eksterne URL-er</h4>
          <div className="space-y-1">
            {lps.map((lp: any) => (
              <div key={lp.id} className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0 text-xs" data-testid={`row-lp-${lp.id}`}>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-stone-800">{lp.label || "(uten merkelapp)"} {lp.isDefault && <span className="text-[9px] text-[#C4A030] ml-1">STANDARD</span>}</div>
                  <div className="text-stone-500 truncate text-[10px]">{lp.url}</div>
                </div>
                <a href={lp.url} target="_blank" rel="noopener noreferrer" className="text-stone-400 hover:text-stone-700 ml-3" data-testid={`link-open-${lp.id}`}>
                  <ExternalLink size={12} />
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
      {pages.length > 0 && (
        <div>
          <h4 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-2">Kampanjesider ({pages.length})</h4>
          <div className="space-y-1">
            {pages.map((p: any) => (
              <div key={p.id} className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0 text-xs" data-testid={`row-page-${p.id}`}>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-stone-800">{p.title}</div>
                  <div className="text-stone-500 text-[10px]">/lp/{p.slug} · {p.pageType}</div>
                </div>
                <div className="flex items-center gap-3 text-[10px] text-stone-500 shrink-0">
                  <span>{fmtNum(p.views)} visn.</span>
                  <span>{fmtNum(p.conversions)} konv.</span>
                  <span className={`px-1.5 py-0.5 ${STATUS_COLORS[p.status] || "bg-stone-100 text-stone-600"}`}>{STATUS_LABELS[p.status] || p.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ArtiklerTab({ campaignId, articles, onAddClick }: { campaignId: string; articles: any[]; onAddClick: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const removeMutation = useMutation({
    mutationFn: (articleId: string) =>
      apiRequest(`/api/admin/marketing-center/campaigns/${campaignId}/articles/${articleId}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/marketing-center/campaigns", campaignId, "hub"] });
      toast({ title: "Artikkelen er fjernet fra kampanjen" });
    },
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[11px] text-stone-500">{"Artikler som driver trafikk eller støtter kampanjen."}</p>
        <button
          onClick={onAddClick}
          className="flex items-center gap-1.5 border border-stone-200 hover:border-stone-400 px-3 py-1.5 text-xs"
          data-testid="button-add-article-link"
        >
          <Plus size={12} /> Lenke artikkel
        </button>
      </div>
      {articles.length === 0 ? (
        <p className="text-xs text-stone-400" data-testid="text-no-articles">Ingen artikler tilknyttet.</p>
      ) : (
        <div className="space-y-1">
          {articles.map((a: any) => (
            <div key={a.id} className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0 text-xs" data-testid={`row-article-${a.id}`}>
              <div className="flex items-center gap-2 min-w-0">
                {a.linkType === "primary" && (
                  <span className="text-[9px] font-medium px-1 py-0.5 bg-[#D4AF37]/10 text-[#C4A030] border border-[#D4AF37]/20">{"PRIMÆR"}</span>
                )}
                <div className="min-w-0">
                  <div className="font-medium text-stone-800 truncate">{a.title}</div>
                  <div className="text-stone-500 text-[10px]">/artikkel/{a.slug} · {fmtNum(a.views)} visn.</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a href={`/artikkel/${a.slug}`} target="_blank" rel="noopener noreferrer" className="text-stone-400 hover:text-stone-700" data-testid={`link-open-article-${a.id}`}>
                  <ExternalLink size={12} />
                </a>
                {a.linkType !== "primary" && (
                  <button
                    onClick={() => removeMutation.mutate(a.id)}
                    className="text-stone-400 hover:text-red-600"
                    disabled={removeMutation.isPending}
                    data-testid={`button-unlink-article-${a.id}`}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LinkArticlePanel({ campaignId, existingIds, onClose }: { campaignId: string; existingIds: string[]; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: articleList } = useQuery<any>({
    queryKey: ["/api/admin/articles", "for-link"],
    queryFn: () => apiRequest<any>("/api/admin/articles?limit=100"),
  });

  const items: any[] = useMemo(() => {
    const arr = Array.isArray(articleList) ? articleList : (articleList?.articles || articleList?.items || []);
    return arr.filter((a: any) => !existingIds.includes(a.id));
  }, [articleList, existingIds]);

  const filtered = items.filter((a: any) => {
    if (!search) return true;
    const s = search.toLowerCase();
    return (a.title || "").toLowerCase().includes(s) || (a.slug || "").toLowerCase().includes(s);
  }).slice(0, 30);

  const addMutation = useMutation({
    mutationFn: (articleId: string) =>
      apiRequest(`/api/admin/marketing-center/campaigns/${campaignId}/articles`, {
        method: "POST",
        body: { articleId, linkType: "related" },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/marketing-center/campaigns", campaignId, "hub"] });
      toast({ title: "Artikkel lenket" });
    },
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose} data-testid="modal-link-article">
      <div className="bg-white border border-stone-200 max-w-lg w-full max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-stone-200">
          <h3 className="text-sm font-medium text-stone-900">{"Lenke artikkel til kampanje"}</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700" data-testid="button-close-link-modal">
            <X size={14} />
          </button>
        </div>
        <div className="p-4 border-b border-stone-200">
          <input
            type="text"
            placeholder={"Søk artikler…"}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full border border-stone-200 px-3 py-1.5 text-xs"
            data-testid="input-search-articles"
            autoFocus
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="p-4 text-xs text-stone-400">Ingen artikler funnet.</p>
          ) : (
            filtered.map((a: any) => (
              <button
                key={a.id}
                onClick={() => addMutation.mutate(a.id)}
                className="w-full px-4 py-2.5 hover:bg-stone-50 text-left border-b border-stone-100 last:border-0"
                disabled={addMutation.isPending}
                data-testid={`button-link-${a.id}`}
              >
                <div className="text-xs font-medium text-stone-800 truncate">{a.title}</div>
                <div className="text-[10px] text-stone-500">/artikkel/{a.slug}</div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function AbTesterTab({ data }: { data: any }) {
  const exps = data.experiments || [];
  if (exps.length === 0) {
    return <p className="text-xs text-stone-400" data-testid="text-no-tests">Ingen A/B-tester tilknyttet kampanjen.</p>;
  }
  return (
    <div className="space-y-1" data-testid="list-experiments">
      {exps.map((e: any) => (
        <div key={e.id} className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0 text-xs" data-testid={`row-experiment-${e.id}`}>
          <div className="min-w-0">
            <div className="font-medium text-stone-800">{e.name}</div>
            <div className="text-stone-500 text-[10px]">UTM: {e.utmCampaign || "-"} · {e.platforms?.join(", ") || "alle plattformer"}</div>
          </div>
          <span className={`text-[10px] px-1.5 py-0.5 ${STATUS_COLORS[e.status] || "bg-stone-100 text-stone-600"}`}>{STATUS_LABELS[e.status] || e.status}</span>
        </div>
      ))}
    </div>
  );
}

function MalgrupperTab({ data }: { data: any }) {
  const ta: any = data.campaign?.targetAudience || null;
  if (!ta) {
    return <p className="text-xs text-stone-400" data-testid="text-no-audience">{"Ingen målgruppe definert."}</p>;
  }
  const entries = Object.entries(ta);
  return (
    <div className="space-y-2" data-testid="panel-audience">
      {entries.map(([k, v]) => (
        <div key={k} className="flex items-start justify-between py-2 border-b border-stone-100 last:border-0 text-xs">
          <span className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">{k}</span>
          <span className="text-stone-800 text-right max-w-[60%]">
            {Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)}
          </span>
        </div>
      ))}
    </div>
  );
}

function YtelseTab({ data }: { data: any }) {
  const ts = data.timeseries || [];
  if (ts.length === 0) {
    return <p className="text-xs text-stone-400" data-testid="text-no-timeseries">Ingen ytelsedata i perioden.</p>;
  }
  return (
    <div className="space-y-6" data-testid="panel-ytelse">
      <div>
        <h4 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-2">Visninger og klikk</h4>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <ReLineChart data={ts} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#f5f5f4" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={{ fontSize: 11 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="impressions" stroke="#78716c" name="Visninger" dot={false} />
              <Line type="monotone" dataKey="clicks" stroke="#D4AF37" name="Klikk" dot={false} />
            </ReLineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div>
        <h4 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-2">Brukt vs. inntekter</h4>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={ts} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#f5f5f4" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={{ fontSize: 11 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="spend" fill="#a8a29e" name="Brukt" />
              <Bar dataKey="revenue" fill="#D4AF37" name="Inntekter" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
