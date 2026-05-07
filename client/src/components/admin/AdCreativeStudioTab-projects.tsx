import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { ChevronLeft, ChevronRight, Download, FileText, Loader2, Plus } from "lucide-react";

interface ProjectData {
  id: string;
  name: string;
  status: string;
  mediaType: string;
  platforms: string[];
  createdAt: string;
  updatedAt: string;
}

interface ProjectDetails {
  project: ProjectData;
  assets: Array<{
    id: string;
    type: string;
    platform: string | null;
    fileUrl: string | null;
    variantLabel: string | null;
    status: string;
    content: Record<string, any> | null;
    createdAt: string;
  }>;
  linkedCampaigns: Array<{ id: string; name: string; status: string }>;
  linkedCreativeCount: number;
}

const PROJECT_STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  in_progress: "bg-stone-50 text-stone-600",
  review: "bg-stone-50 text-stone-700",
  approved: "bg-stone-50 text-stone-700",
  archived: "bg-stone-100 text-stone-500",
};

const PROJECT_STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  in_progress: "Under arbeid",
  review: "Til gjennomgang",
  approved: "Godkjent",
  archived: "Arkivert",
};

export function ProjectOverview() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [exportingZip, setExportingZip] = useState<string | null>(null);
  const [savingToCampaign, setSavingToCampaign] = useState<string | null>(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [saveResult, setSaveResult] = useState<{ projectId: string; message: string; type: "success" | "error" } | null>(null);

  const { data: projects = [] } = useQuery<ProjectData[]>({
    queryKey: ["/api/admin/studio/projects"],
  });

  const { data: campaigns = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const { data: projectDetails } = useQuery<ProjectDetails>({
    queryKey: ["/api/admin/studio/projects", selectedProjectId, "details"],
    queryFn: () => apiRequest(`/api/admin/studio/projects/${selectedProjectId}/details`),
    enabled: !!selectedProjectId,
  });

  const handleExportZip = async (projectId: string) => {
    setExportingZip(projectId);
    try {
      const response = await fetch("/api/admin/studio/export-zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Eksport feilet");
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `studio-assets-${projectId.substring(0, 8)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.error("ZIP export failed:", e);
    } finally {
      setExportingZip(null);
    }
  };

  const handleSaveToCampaign = async (projectId: string) => {
    if (!selectedCampaignId) return;
    setSavingToCampaign(projectId);
    setSaveResult(null);
    try {
      const assets = projectDetails?.assets || [];
      const assetIds = assets.filter(a => a.fileUrl || a.status === "approved").map(a => a.id);
      if (assetIds.length === 0) {
        setSaveResult({ projectId, message: t("adCreativeStudioTabProjects:ingenAssetsAaLagre"), type: "error" });
        return;
      }
      const result = await apiRequest<{ message: string }>("/api/admin/studio/save-to-campaign", {
        method: "POST",
        body: JSON.stringify({ projectId, campaignId: selectedCampaignId, assetIds }),
        headers: { "Content-Type": "application/json" },
      });
      setSaveResult({ projectId, message: result.message, type: "success" });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/studio/projects", selectedProjectId, "details"] });
    } catch (e) {
      setSaveResult({ projectId, message: e instanceof Error ? e.message : "Lagring feilet", type: "error" });
    } finally {
      setSavingToCampaign(null);
    }
  };

  if (selectedProjectId && projectDetails) {
    const pd = projectDetails;
    return (
      <div data-testid="project-detail-view">
        <button
          onClick={() => { setSelectedProjectId(null); setSaveResult(null); }}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800 border border-stone-200 mb-4 transition-colors"
          data-testid="button-back-projects"
        >
          <ChevronLeft size={14} /> Alle prosjekter
        </button>

        <div className="border border-stone-200 bg-white p-5 mb-4">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-lg font-semibold text-stone-800">{pd.project.name}</h3>
              <div className="flex items-center gap-2 mt-1">
                <span className={`px-2 py-0.5 text-xs font-medium ${PROJECT_STATUS_COLORS[pd.project.status] || "bg-stone-100 text-stone-600"}`}>
                  {PROJECT_STATUS_LABELS[pd.project.status] || pd.project.status}
                </span>
                <span className="text-[10px] text-stone-400">
                  Opprettet {new Date(pd.project.createdAt).toLocaleDateString("nb-NO")}
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => handleExportZip(pd.project.id)}
                disabled={exportingZip === pd.project.id}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-stone-200 bg-white hover:bg-stone-50 transition-colors"
                data-testid="button-export-zip"
              >
                {exportingZip === pd.project.id ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                {exportingZip === pd.project.id ? "Eksporterer…" : "Last ned ZIP"}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
          <div className="border border-stone-200 bg-white p-4">
            <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wide mb-1">Assets</p>
            <p className="text-xl font-bold text-stone-800">{pd.assets.length}</p>
          </div>
          <div className="border border-stone-200 bg-white p-4">
            <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wide mb-1">{t("adCreativeStudioTabProjects:kobledeKampanjer")}</p>
            <p className="text-xl font-bold text-stone-800">{pd.linkedCampaigns.length}</p>
          </div>
          <div className="border border-stone-200 bg-white p-4">
            <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wide mb-1">Kreativ-varianter</p>
            <p className="text-xl font-bold text-stone-800">{pd.linkedCreativeCount}</p>
          </div>
        </div>

        {pd.linkedCampaigns.length > 0 && (
          <div className="border border-stone-200 bg-white p-4 mb-4">
            <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-3">{t("adCreativeStudioTabProjects:kobledeKampanjer")}</h4>
            <div className="space-y-2">
              {pd.linkedCampaigns.map((c: any) => (
                <div key={c.id} className="flex items-center gap-3 p-2 bg-stone-50 border border-stone-100" data-testid={`linked-campaign-${c.id}`}>
                  <span className="text-xs font-medium text-stone-800">{c.name}</span>
                  <span className={`px-2 py-0.5 text-[10px] font-medium ${PROJECT_STATUS_COLORS[c.status] || "bg-stone-100 text-stone-600"}`}>
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="border border-stone-200 bg-white p-4 mb-4">
          <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-3">{t("adCreativeStudioTabProjects:lagreTilKampanje")}</h4>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <label className="block text-[11px] text-stone-500 mb-1">{t("adCreativeStudioTabProjects:velgKampanje")}</label>
              <select
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
                data-testid="select-campaign-project"
              >
                <option value="">{t("adCreativeStudioTabProjects:velgKampanje2")}</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <button
              onClick={() => handleSaveToCampaign(pd.project.id)}
              disabled={!selectedCampaignId || savingToCampaign === pd.project.id}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50 transition-colors"
              data-testid="button-save-project-to-campaign"
            >
              {savingToCampaign === pd.project.id ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              {savingToCampaign === pd.project.id ? t("adCreativeStudioTabProjects:lagrer") : t("adCreativeStudioTabProjects:lagreAlleAssets")}
            </button>
          </div>
          {saveResult && saveResult.projectId === pd.project.id && (
            <p className={`text-xs mt-2 ${saveResult.type === "success" ? "text-[#D4AF37]" : "text-stone-500"}`}>
              {saveResult.message}
            </p>
          )}
        </div>

        {pd.assets.length > 0 && (
          <div className="border border-stone-200 bg-white p-4">
            <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-3">Assets ({pd.assets.length})</h4>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {pd.assets.map((asset) => (
                <div key={asset.id} className="border border-stone-200 overflow-hidden" data-testid={`asset-card-${asset.id}`}>
                  {asset.fileUrl && asset.type === "image" ? (
                    <img src={asset.fileUrl} alt={asset.variantLabel || "Asset"} className="w-full h-28 object-cover" />
                  ) : (
                    <div className="w-full h-28 bg-stone-100 flex items-center justify-center">
                      <FileText size={20} className="text-stone-300" />
                    </div>
                  )}
                  <div className="p-2">
                    <p className="text-[10px] font-medium text-stone-700 truncate">{asset.variantLabel || asset.id.substring(0, 8)}</p>
                    <div className="flex items-center gap-1 mt-1">
                      {asset.platform && <span className="text-[9px] px-1 py-0.5 bg-stone-100 text-stone-500">{asset.platform}</span>}
                      <span className={`text-[9px] px-1 py-0.5 ${PROJECT_STATUS_COLORS[asset.status] || "bg-stone-100 text-stone-500"}`}>
                        {PROJECT_STATUS_LABELS[asset.status] || asset.status}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="project-overview">
      {projects.length === 0 ? (
        <div className="border border-stone-200 bg-white p-10 text-center">
          <FileText size={36} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm font-medium text-stone-700 mb-1">{t("adCreative.projects.empty", t("adCreativeStudioTabProjects:ingenProsjekterEnnaa"))}</p>
          <p className="text-xs text-stone-400">{t("adCreative.projects.emptyHint", t("adCreativeStudioTabProjects:prosjekterOpprettesAutomatiskNaarDu"))}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelectedProjectId(p.id)}
              className="w-full text-left bg-white border border-stone-200 p-4 hover:border-[#D4AF37]/30 transition-all group"
              data-testid={`project-card-${p.id}`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="text-sm font-semibold text-stone-800 group-hover:text-[#D4AF37] transition-colors">{p.name}</h4>
                    <span className={`px-2 py-0.5 text-[10px] font-medium ${PROJECT_STATUS_COLORS[p.status] || "bg-stone-100 text-stone-600"}`}>
                      {PROJECT_STATUS_LABELS[p.status] || p.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[10px] text-stone-400">
                    <span>{p.mediaType}</span>
                    {p.platforms && p.platforms.length > 0 && (
                      <span>{p.platforms.join(", ")}</span>
                    )}
                    <span>Opprettet {new Date(p.createdAt).toLocaleDateString("nb-NO")}</span>
                  </div>
                </div>
                <ChevronRight size={16} className="text-stone-300 group-hover:text-[#D4AF37] transition-colors mt-1" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
