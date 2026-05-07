import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import type { UseMutationResult } from "@tanstack/react-query";
import {
  UsersRound,
  Plus,
  Trash2,
  Play,
  Eye,
  RefreshCw,
  CheckCircle,
  XCircle,
  Clock,
  Settings2,
  Zap,
  MessageSquare,
  TrendingUp,
  Activity,
  Sparkles,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  Segment,
  SyncRun,
  SegmentRules,
  Rule,
  TriggerData,
  ChatStats,
} from "./AudiencesTab-types";
import {
  allFieldOptions,
  operatorOptions,
  hypothesisCategoryLabels,
} from "./AudiencesTab-types";
import { StatCard, ConversionBadge, EmptyState } from "./AudiencesTab-sections";

interface TriggerSectionProps {
  triggers: TriggerData[] | undefined;
}

export function TriggerSection({ triggers }: TriggerSectionProps) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<{ device: string; category: string }>({ device: "all", category: "all" });

  const filtered = triggers?.filter(tr => {
    if (filter.device !== "all" && tr.deviceType !== filter.device) return false;
    if (filter.category !== "all" && tr.hypothesisCategory !== filter.category) return false;
    return true;
  }) || [];

  const devices = Array.from(new Set(triggers?.map(t => t.deviceType).filter(Boolean) || []));
  const categories = Array.from(new Set(triggers?.map(t => t.hypothesisCategory).filter(Boolean) || []));

  return (
    <div className="space-y-4" data-testid="section-triggers">
      <div className="flex items-center gap-3">
        <Select value={filter.device} onValueChange={v => setFilter(f => ({ ...f, device: v }))}>
          <SelectTrigger className="h-8 text-xs w-36" data-testid="select-trigger-device">
            <SelectValue placeholder={t("audiences.triggers.device", "Enhet")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("audiences.triggers.allDevices", "Alle enheter")}</SelectItem>
            {devices.map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filter.category} onValueChange={v => setFilter(f => ({ ...f, category: v }))}>
          <SelectTrigger className="h-8 text-xs w-40" data-testid="select-trigger-category">
            <SelectValue placeholder={t("audiences.triggers.category", "Kategori")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("audiences.triggers.allCategories", "Alle kategorier")}</SelectItem>
            {categories.map(c => <SelectItem key={c} value={c}>{hypothesisCategoryLabels[c] || c}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {filtered.length > 0 ? (
        <div className="border border-stone-200 rounded-none bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50">
                  <th className="text-left py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Kategori</th>
                  <th className="text-left py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Funnel-steg</th>
                  <th className="text-left py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Enhet</th>
                  <th className="text-left py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Exit-side</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Totalt</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Behandlet</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Konvertert</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Conv.rate</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Gj.snitt scroll</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t, i: number) => (
                  <tr key={i} className="border-b border-stone-100 hover:bg-stone-50/50" data-testid={`row-trigger-${i}`}>
                    <td className="py-2 px-3 text-stone-700">
                      {hypothesisCategoryLabels[t.hypothesisCategory] || t.hypothesisCategory}
                    </td>
                    <td className="py-2 px-3 text-stone-600 text-[12px]">{t.funnelStage || "–"}</td>
                    <td className="py-2 px-3 text-stone-600 text-[12px]">{t.deviceType || "–"}</td>
                    <td className="py-2 px-3 text-stone-500 text-[11px] max-w-[120px] truncate">{t.exitPage || "–"}</td>
                    <td className="text-right py-2 px-3 tabular-nums text-stone-600">{t.total}</td>
                    <td className="text-right py-2 px-3 tabular-nums text-stone-600">{t.treated}</td>
                    <td className="text-right py-2 px-3 tabular-nums text-[#D4AF37] font-semibold">{t.converted}</td>
                    <td className="text-right py-2 px-3">
                      <ConversionBadge rate={t.conversionRate} />
                    </td>
                    <td className="text-right py-2 px-3 tabular-nums text-stone-500">{t.avgScroll}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <EmptyState icon={Zap} text={t("audiencesTabAudiences:ingenTriggerData")} subtext="Triggere analyseres automatisk fra dropout-profiler" />
      )}
    </div>
  );
}

interface AudienceSegmentsSectionProps {
  segments: Segment[] | undefined;
  isLoading: boolean;
  segmentsError: boolean;
  syncRuns: SyncRun[] | undefined;
  syncRunsError: boolean;
  setCreateOpen: (open: boolean) => void;
  setPreviewSegmentId: (id: string | null) => void;
  setSyncSegmentId: (id: string | null) => void;
  setDeleteConfirmId: (id: string | null) => void;
  toggleMutation: UseMutationResult<unknown, Error, { id: string; isActive: boolean }, unknown>;
  seedMutation: UseMutationResult<unknown, Error, void, unknown>;
  segmentFilter: "all" | "direct" | "lookalike" | "smart";
  setSegmentFilter: (filter: "all" | "direct" | "lookalike" | "smart") => void;
}

export function AudienceSegmentsSection({
  segments, isLoading, segmentsError, syncRuns, syncRunsError,
  setCreateOpen, setPreviewSegmentId, setSyncSegmentId, setDeleteConfirmId,
  toggleMutation, seedMutation, segmentFilter, setSegmentFilter,
}: AudienceSegmentsSectionProps) {
  const filterButtons: { key: string; label: string }[] = [
    { key: "all", label: t("audiencesTabAudiences:alle") },
    { key: "direct", label: "Direkte" },
    { key: "lookalike", label: "Lookalike" },
    { key: "smart", label: "Smart" },
  ];

  const filteredSegments = segments?.filter((seg: Segment) => {
    if (segmentFilter === "all") return true;
    if (segmentFilter === "direct") return seg.segmentType === "custom_audience" || !seg.segmentType;
    if (segmentFilter === "lookalike") return seg.segmentType === "lookalike_seed";
    if (segmentFilter === "smart") return seg.includeCustomerValue;
    return true;
  });

  return (
    <div className="space-y-4" data-testid="section-audiences">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">Audience-segmenter</h3>
          <p className="text-[11px] text-stone-500">Predefinerte + egendefinerte segmenter med abonnement, atferd og lookalike</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="text-xs h-7"
            onClick={() => seedMutation.mutate()}
            disabled={seedMutation.isPending}
            data-testid="button-seed-segments"
          >
            {seedMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : <Sparkles size={12} className="mr-1" />}
            {t("audiencesTabAudiences:opprettStandard")}
          </Button>
          <Button size="sm" className="text-xs h-7" onClick={() => setCreateOpen(true)} data-testid="button-create-segment">
            <Plus size={12} className="mr-1" />
            Nytt segment
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-1.5" data-testid="segment-filter-bar">
        {filterButtons.map(fb => (
          <button
            key={fb.key}
            onClick={() => setSegmentFilter(fb.key as "all" | "direct" | "lookalike" | "smart")}
            className={`px-3 py-1 text-[11px] rounded-sm transition-colors ${
              segmentFilter === fb.key
                ? "bg-stone-900 text-white"
                : "bg-stone-50 text-stone-600 hover:bg-stone-100 border border-stone-200"
            }`}
            data-testid={`button-filter-${fb.key}`}
          >
            {fb.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => <div key={i} className="h-20 bg-stone-50 animate-pulse rounded-none border border-stone-200" />)}
        </div>
      ) : segmentsError ? (
        <div className="text-center py-12 bg-stone-50 border border-stone-200 rounded-none">
          <XCircle size={32} className="mx-auto text-stone-400 mb-3" />
          <p className="text-sm text-stone-500">{t("audiencesTabAudiences:kunneIkkeLasteSegmenterProev")}</p>
        </div>
      ) : filteredSegments?.length === 0 ? (
        <EmptyState icon={UsersRound} text=t("audiencesTabAudiences:ingenSegmenterOpprettetEnnaa") subtext="Opprett et segment eller bruk standard-segmentene" />
      ) : (
        <div className="space-y-3">
          {filteredSegments?.map((seg: Segment) => (
            <motion.div
              key={seg.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="border border-stone-200 rounded-none p-4 bg-white hover:bg-stone-50/50 transition-colors"
              data-testid={`card-segment-${seg.id}`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-stone-900 truncate">{seg.name}</h3>
                    <span className={`inline-flex items-center px-1.5 py-0.5 text-[10px] rounded ${seg.isActive ? "bg-stone-50 text-stone-700" : "bg-stone-100 text-stone-500"}`}>
                      {seg.isActive ? "Aktiv" : "Inaktiv"}
                    </span>
                    <span className={`inline-flex items-center px-1.5 py-0.5 text-[10px] rounded font-medium ${
                      seg.segmentType === "lookalike_seed"
                        ? "bg-stone-50 text-stone-600 border border-stone-200"
                        : "bg-stone-100 text-stone-600 border border-stone-200"
                    }`} data-testid={`badge-type-${seg.id}`}>
                      {seg.segmentType === "lookalike_seed" ? `Lookalike ${seg.lookalikePercentage || 1}%` : "Direkte"}
                    </span>
                    {seg.includeCustomerValue && (
                      <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] rounded font-medium bg-stone-50 text-stone-700 border border-stone-200" data-testid={`badge-clv-${seg.id}`}>
                        LTV
                      </span>
                    )}
                  </div>
                  {seg.description && <p className="text-[11px] text-stone-500 mt-0.5">{seg.description}</p>}
                  <div className="flex items-center gap-4 mt-2 text-[11px] text-stone-500">
                    <span>~{seg.estimatedSize} kunder</span>
                    <span>{seg.platforms?.join(", ") || "Ingen plattform"}</span>
                    <span>Frekvens: {seg.syncFrequency}</span>
                    {seg.lastSyncAt && (
                      <span title={new Date(seg.lastSyncAt).toLocaleString("nb-NO")} data-testid={`text-last-sync-${seg.id}`}>
                        Siste sync: {new Date(seg.lastSyncAt).toLocaleDateString("nb-NO")}
                      </span>
                    )}
                    {(() => {
                      const latestRun = (syncRuns ?? []).filter((r: SyncRun) => r.segmentId === seg.id)
                        .sort((a: SyncRun, b: SyncRun) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())[0] as SyncRun | undefined;
                      if (!latestRun) return null;
                      const isOk = latestRun.status === "completed" || latestRun.status === "success";
                      const isFailed = latestRun.status === "failed";
                      const isPartial = latestRun.status === "partial";
                      const isRunning = latestRun.status === "running";
                      const statusColor = isOk ? "text-[#D4AF37]" : isFailed ? "text-stone-500" : isPartial ? "text-stone-400" : "text-stone-400";
                      return (
                        <span className={`flex items-center gap-1 ${statusColor}`} data-testid={`text-sync-status-${seg.id}`} title={latestRun.errorMessage || undefined}>
                          {isOk ? <CheckCircle size={10} /> : isFailed ? <XCircle size={10} /> : isRunning ? <RefreshCw size={10} className="animate-spin" /> : <Clock size={10} />}
                          {latestRun.exportedUsers != null
                            ? `${latestRun.exportedUsers} eksportert${isPartial ? " (delvis)" : isFailed ? " (feilet)" : ""}`
                            : latestRun.status}
                          {isFailed && latestRun.errorMessage && (
                            <span className="text-stone-400 text-[9px] max-w-[120px] truncate" title={latestRun.errorMessage}> – {latestRun.errorMessage.slice(0, 40)}</span>
                          )}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {(seg.rules as SegmentRules)?.conditions?.map((c: Rule, i: number) => (
                      <span key={i} className="inline-flex items-center px-2 py-0.5 bg-stone-100 text-stone-600 text-[10px] rounded">
                        {allFieldOptions.find(f => f.value === c.field)?.label || c.field} {operatorOptions.find(o => o.value === c.operator)?.label || c.operator} {c.value || "—"}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 ml-3 flex-shrink-0">
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setPreviewSegmentId(seg.id)} data-testid={`button-preview-${seg.id}`}>
                    <Eye size={13} className="text-stone-500" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    title="Last ned CSV (SHA-256-hashet)"
                    onClick={() => {
                      const link = document.createElement("a");
                      link.href = `/api/admin/segments/${seg.id}/export-csv`;
                      link.download = "";
                      document.body.appendChild(link);
                      link.click();
                      document.body.removeChild(link);
                    }}
                    data-testid={`button-download-csv-${seg.id}`}
                  >
                    <Download size={13} className="text-stone-500" />
                  </Button>
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setSyncSegmentId(seg.id)} data-testid={`button-sync-${seg.id}`}>
                    <Play size={13} className="text-stone-500" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => toggleMutation.mutate({ id: seg.id, isActive: !seg.isActive })}
                    data-testid={`button-toggle-${seg.id}`}
                  >
                    <Settings2 size={13} className={seg.isActive ? "text-[#D4AF37]" : "text-stone-500"} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-stone-500 hover:text-stone-500"
                    onClick={() => setDeleteConfirmId(seg.id)}
                    data-testid={`button-delete-${seg.id}`}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {syncRunsError ? (
        <div className="border border-stone-200 rounded-none p-4 bg-stone-50">
          <p className="text-sm text-stone-500">Kunne ikke laste synkroniseringslogg.</p>
        </div>
      ) : null}

      {syncRuns && syncRuns.length > 0 && (
        <div className="border border-stone-200 rounded-none p-4 bg-white">
          <h3 className="text-sm font-semibold text-stone-900 mb-3">Synkroniseringslogg</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Plattform</th>
                  <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Navn</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Matchet</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Eksportert</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Dato</th>
                </tr>
              </thead>
              <tbody>
                {syncRuns.slice(0, 15).map((run: SyncRun) => (
                  <tr key={run.id} className="border-b border-stone-100">
                    <td className="py-2 text-stone-700 capitalize">{run.platform}</td>
                    <td className="py-2 text-stone-600 text-[13px]">{run.audienceName || "–"}</td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{run.matchedUsers}</td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{run.exportedUsers}</td>
                    <td className="text-right py-2">
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded ${
                        run.status === "completed" ? "bg-stone-50 text-stone-700" :
                        run.status === "failed" ? "bg-stone-50 text-stone-600" :
                        "bg-stone-50 text-stone-600"
                      }`}>
                        {run.status === "completed" ? <CheckCircle size={10} /> : run.status === "failed" ? <XCircle size={10} /> : <Clock size={10} />}
                        {run.status}
                      </span>
                    </td>
                    <td className="text-right py-2 text-[11px] text-stone-500">{new Date(run.startedAt).toLocaleDateString("nb-NO")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

interface ExitChatSectionProps {
  stats: ChatStats | undefined;
}

export function ExitChatSection({ stats }: ExitChatSectionProps) {
  const total = parseInt(stats?.total_chats || "0");
  const converted = parseInt(stats?.converted_chats || "0");
  const checkout = parseInt(stats?.checkout_chats || "0");
  const continued = parseInt(stats?.continued_chats || "0");
  const closed = parseInt(stats?.closed_chats || "0");
  const avgMessages = parseFloat(stats?.avg_messages || "0");
  const engaged = parseInt(stats?.engaged_chats || "0");

  const landingVariants = [
    { key: "sosial_bevis", label: "Sosial bevis" },
    { key: "pris_usikkerhet", label: "Pris-usikkerhet" },
    { key: "troverdighet", label: "Troverdighet" },
    { key: "resultat_tvil", label: "Resultat-tvil" },
    { key: "praktisk_info", label: "Praktisk info" },
    { key: "generell", label: "Generell" },
  ];

  return (
    <div className="space-y-4" data-testid="section-exitchat">
      <div className="border border-stone-200 rounded-none p-4 bg-white">
        <h3 className="text-sm font-semibold text-stone-900 mb-3">Exit-intent chat-resultater</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label="Totalt chatter" value={total.toString()} icon={MessageSquare} testId="stat-chat-total" />
          <StatCard label="Konvertert" value={converted.toString()} icon={CheckCircle} testId="stat-chat-converted" />
          <StatCard label="Til kasse" value={checkout.toString()} icon={TrendingUp} testId="stat-chat-checkout" />
          <StatCard label="Engasjerte (>2 msg)" value={engaged.toString()} icon={Activity} testId="stat-chat-engaged" />
        </div>
        <div className="grid grid-cols-3 gap-3 mt-3">
          <div className="bg-stone-50 border border-stone-200 rounded-none p-3 text-center">
            <p className="text-[11px] text-stone-500">Fortsatt surfing</p>
            <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="stat-chat-continued">{continued}</p>
          </div>
          <div className="bg-stone-50 border border-stone-200 rounded-none p-3 text-center">
            <p className="text-[11px] text-stone-500">Lukket</p>
            <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="stat-chat-closed">{closed}</p>
          </div>
          <div className="bg-stone-50 border border-stone-200 rounded-none p-3 text-center">
            <p className="text-[11px] text-stone-500">Gj.snitt meldinger</p>
            <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="stat-chat-avg-messages">{avgMessages.toFixed(1)}</p>
          </div>
        </div>
        {total > 0 && (
          <div className="mt-4 pt-3 border-t border-stone-200">
            <h4 className="text-[11px] font-semibold text-stone-600 mb-2 uppercase">Konverteringsrate</h4>
            <div className="flex items-center gap-3">
              <div className="flex-1 h-6 bg-stone-100 rounded overflow-hidden flex">
                {converted > 0 && (
                  <div
                    className="h-full bg-[#D4AF37] flex items-center justify-center text-[10px] text-white font-semibold"
                    style={{ width: `${(converted / total) * 100}%` }}
                  >
                    {((converted / total) * 100).toFixed(1)}%
                  </div>
                )}
                {checkout > 0 && (
                  <div
                    className="h-full bg-stone-300 flex items-center justify-center text-[10px] text-white font-semibold"
                    style={{ width: `${(checkout / total) * 100}%` }}
                  >
                    {((checkout / total) * 100).toFixed(1)}%
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 text-[10px] text-stone-500 shrink-0">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded bg-[#D4AF37]" /> Konvertert</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded bg-stone-300" /> Til kasse</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="border border-stone-200 rounded-none p-4 bg-white">
        <h3 className="text-sm font-semibold text-stone-900 mb-3">Landingssider per mangel-variant</h3>
        <p className="text-[11px] text-stone-500 mb-3">6 retargeting-landingssider med variant-spesifikk konverteringssporing</p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {landingVariants.map(v => (
            <div
              key={v.key}
              className="border border-stone-200 rounded-none p-3 bg-stone-50 hover:bg-stone-100/50 transition-colors"
              data-testid={`card-landing-${v.key}`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-semibold text-stone-800">{v.label}</span>
                <span className="text-[10px] text-stone-400 bg-stone-200 rounded px-1.5 py-0.5">/retarget?variant={v.key}</span>
              </div>
              <p className="text-[11px] text-stone-500">
                Sporing via <code className="text-[10px] bg-stone-200 px-1 rounded">dropout_profiles</code>
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
