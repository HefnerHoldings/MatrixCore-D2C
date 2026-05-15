// Task #2382 (sub-step 4) — Visuelt klynge-kart
//
// Enkelt SVG-pillar→spoke-tre per klynge. Henter data fra
// /api/admin/clusters/map. Klikk på node åpner Article Hub i ny fane.
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ArrowLeft, Loader2, Network } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

interface ClusterNode { id: string; title: string; slug: string; score: number | null }
interface ClusterMapItem {
  cluster: { id: string; name: string; primaryKeyword: string; pillarArticleId: string | null };
  pillar: ClusterNode | null;
  spokes: Array<ClusterNode & { pillarArticleId: string | null }>;
}

function ScoreBadge({ score }: { score: number | null }) {
  const v = score ?? 0;
  const tone = v >= 80 ? "bg-emerald-100 text-emerald-800" : v >= 60 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800";
  return (
    <span className={`inline-block text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded ${tone}`}>
      {score == null ? "—" : score}
    </span>
  );
}

function ClusterTree({ item, onOpen }: { item: ClusterMapItem; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const spokes = item.spokes;
  const cx = 320;
  const cy = 80;
  const radius = 180;

  return (
    <div className="border border-stone-200 bg-white p-4" data-testid={`cluster-tree-${item.cluster.id}`}>
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="text-sm font-serif text-stone-900">{item.cluster.name}</div>
          <div className="text-[10px] uppercase tracking-wider text-stone-400">{item.cluster.primaryKeyword}</div>
        </div>
        <span className="text-[10px] uppercase tracking-wider text-stone-500">
          {t("clusterMap.spokeCount", "{{count}} spokes", { count: spokes.length })}
        </span>
      </div>

      {!item.pillar ? (
        <div className="text-xs text-stone-400 py-8 text-center">
          {t("clusterMap.noPillar", "Mangler pillar-artikkel.")}
        </div>
      ) : (
        <svg width="100%" height={Math.max(220, 80 + spokes.length * 22)} viewBox={`0 0 640 ${Math.max(220, 80 + spokes.length * 22)}`}>
          {spokes.map((s, idx) => {
            const angle = (idx / Math.max(1, spokes.length)) * Math.PI * 2 - Math.PI / 2;
            const sx = cx + Math.cos(angle) * radius;
            const sy = cy + 80 + Math.sin(angle) * (Math.min(radius, 90));
            return (
              <g key={s.id}>
                <line x1={cx} y1={cy} x2={sx} y2={sy} stroke="#d6d3d1" strokeWidth="1" />
                <circle
                  cx={sx} cy={sy} r="6" fill="#fafaf9" stroke="#a8a29e" strokeWidth="1"
                  className="cursor-pointer hover:fill-[#D4AF37]"
                  onClick={() => onOpen(s.id)}
                  data-testid={`node-spoke-${s.id}`}
                />
                <text x={sx + 10} y={sy + 3} fontSize="10" fill="#44403c" className="cursor-pointer" onClick={() => onOpen(s.id)}>
                  {s.title.slice(0, 24)}
                </text>
              </g>
            );
          })}
          <circle
            cx={cx} cy={cy} r="14" fill="#D4AF37" stroke="#78350f" strokeWidth="1.5"
            className="cursor-pointer"
            onClick={() => onOpen(item.pillar!.id)}
            data-testid={`node-pillar-${item.pillar.id}`}
          />
          <text x={cx} y={cy + 4} fontSize="10" textAnchor="middle" fontWeight="bold" fill="#1c1917" className="cursor-pointer" onClick={() => onOpen(item.pillar!.id)}>
            P
          </text>
          <text x={cx} y={cy + 28} fontSize="11" textAnchor="middle" fill="#1c1917" className="cursor-pointer" onClick={() => onOpen(item.pillar!.id)}>
            {item.pillar.title.slice(0, 36)}
          </text>
        </svg>
      )}

      <div className="mt-3 flex flex-wrap gap-2 items-center">
        {item.pillar && (
          <span className="text-[10px] text-stone-500">
            {t("clusterMap.pillarLabel", "Pillar:")} <ScoreBadge score={item.pillar.score} />
          </span>
        )}
        {spokes.length > 0 && (
          <span className="text-[10px] text-stone-500">
            {t("clusterMap.avgSpokeScore", "Snitt spoke-score:")} {" "}
            <ScoreBadge score={Math.round(spokes.reduce((a, s) => a + (s.score ?? 0), 0) / spokes.length)} />
          </span>
        )}
      </div>
    </div>
  );
}

export default function ClusterMap() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const { data, isLoading, error } = useQuery<{ clusters: ClusterMapItem[] }>({
    queryKey: ["clusters-map"],
    queryFn: () => apiRequest("/api/admin/clusters/map"),
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <Loader2 size={16} className="animate-spin text-stone-400" />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <p className="text-sm text-stone-700">{t("clusterMap.errorLoad", "Kunne ikke laste klynger.")}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50" data-testid="cluster-map-page">
      <header className="bg-white border-b border-stone-200 px-6 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button
          onClick={() => setLocation("/admin/innhold/auto")}
          className="text-stone-500 hover:text-stone-900"
          data-testid="button-cluster-map-back"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="flex items-center gap-2">
          <Network size={16} className="text-stone-700" />
          <h1 className="text-base font-serif text-stone-900">{t("clusterMap.title", "Klynge-kart")}</h1>
          <span className="text-[10px] uppercase tracking-wider text-stone-400">
            {t("clusterMap.subtitle", "{{count}} klynger", { count: data.clusters.length })}
          </span>
        </div>
      </header>
      <main className="p-6 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {data.clusters.length === 0 ? (
          <div className="text-sm text-stone-400 col-span-full text-center py-12">
            {t("clusterMap.empty", "Ingen klynger opprettet ennå.")}
          </div>
        ) : (
          data.clusters.map((c) => (
            <ClusterTree
              key={c.cluster.id}
              item={c}
              onOpen={(id) => window.open(`/admin/article-hub/${id}`, "_blank", "noopener")}
            />
          ))
        )}
      </main>
    </div>
  );
}
