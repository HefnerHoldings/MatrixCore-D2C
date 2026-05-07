import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ArrowLeft, X, Layers, ShoppingCart, FileText, Megaphone, Activity } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
interface SankeyNode {
  id: string;
  label: string;
  type: "landing" | "campaign" | "article" | "order";
}

interface SankeyLink {
  source: number;
  target: number;
  value: number;
  sourceId: string;
  targetId: string;
}

interface SankeyData {
  nodes: SankeyNode[];
  links: SankeyLink[];
  totals: {
    landings: number;
    campaigns: number;
    articles: number;
    totalVisitors: number;
    totalArticleViews: number;
    totalOrders: number;
    totalRevenue: number;
  };
  days: number;
}

const COLUMN_TYPES: Array<SankeyNode["type"]> = ["landing", "campaign", "article", "order"];
const COLUMN_LABELS: Record<SankeyNode["type"], string> = {
  landing: "Landing",
  campaign: "Kampanje",
  article: "Artikkel",
  order: "Ordre",
};
const NODE_COLORS: Record<SankeyNode["type"], string> = {
  landing: "#78716c",
  campaign: "#D4AF37",
  article: "#a8a29e",
  order: "#059669",
};

const fmtNum = (n: number) => (n || 0).toLocaleString("nb-NO");
const fmtKr = (n: number) => `${(n || 0).toLocaleString("nb-NO")} kr`;
const truncate = (s: string, max = 28) => (s.length > max ? s.slice(0, max - 1) + "…" : s);

export function DriftsoversiktPage() {
  const [, navigate] = useLocation();
  const [days, setDays] = useState(30);
  const [selectedNode, setSelectedNode] = useState<SankeyNode | null>(null);

  const { data, isLoading, error } = useQuery<SankeyData>({
    queryKey: ["/api/admin/marketing-center/drift/sankey", days],
    queryFn: () => apiRequest<SankeyData>(`/api/admin/marketing-center/drift/sankey?days=${days}`),
  });

  return (
    <div className="space-y-4" data-testid="panel-drift">
      <button
        onClick={() => navigate("/admin/markedsforing")}
        className="flex items-center gap-2 text-xs text-stone-500 hover:text-stone-800"
        data-testid="button-back-marketing"
      >
        <ArrowLeft size={14} /> {t("driftsoversiktPage:tilbakeTilMarkedsforing")}
      </button>

      <div className="bg-white border border-stone-200 p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl font-serif text-stone-900">Driftsoversikt</h1>
            <p className="text-xs text-stone-500 mt-1">
              {t("driftsoversiktPage:flytdiagramFraLandingKampanjeArtikkel")}
            </p>
          </div>
          <select
            value={days}
            onChange={(e) => setDays(parseInt(e.target.value, 10))}
            className="border border-stone-200 px-2 py-1 text-xs"
            data-testid="select-period"
          >
            <option value={7}>7 dager</option>
            <option value={30}>30 dager</option>
            <option value={90}>90 dager</option>
          </select>
        </div>

        {data && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-px bg-stone-200 border border-stone-200">
            <Stat icon={<Layers size={12} />} label="Landingssider" value={fmtNum(data.totals.landings)} testId="stat-landings" />
            <Stat icon={<Megaphone size={12} />} label={t("driftsoversiktPage:kampanjer")} value={fmtNum(data.totals.campaigns)} testId="stat-campaigns" />
            <Stat icon={<FileText size={12} />} label="Artikkelvisninger" value={fmtNum(data.totals.totalArticleViews)} testId="stat-article-views" />
            <Stat icon={<ShoppingCart size={12} />} label="Ordre" value={fmtNum(data.totals.totalOrders)} sub={fmtKr(data.totals.totalRevenue)} testId="stat-orders" />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        <div className="bg-white border border-stone-200 p-4">
          {isLoading && <p className="text-xs text-stone-400" data-testid="text-loading">Beregner flyt…</p>}
          {error && <p className="text-xs text-red-600" data-testid="text-error">Kunne ikke laste flytdiagram.</p>}
          {data && data.links.length === 0 && (
            <p className="text-xs text-stone-400" data-testid="text-empty">Ingen flytdata i perioden.</p>
          )}
          {data && data.links.length > 0 && (
            <SankeyDiagram
              data={data}
              onNodeClick={(n) => setSelectedNode(n)}
              selectedId={selectedNode?.id || null}
            />
          )}
        </div>

        <aside className="bg-white border border-stone-200 p-4 min-h-[200px]" data-testid="aside-drilldown">
          {selectedNode ? (
            <DrilldownPanel node={selectedNode} days={days} onClose={() => setSelectedNode(null)} navigate={navigate} />
          ) : (
            <div>
              <h3 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium mb-2">Forklaring</h3>
              <ul className="text-[11px] text-stone-600 space-y-2">
                <li className="flex items-start gap-2">
                  <span className="w-3 h-3 mt-0.5" style={{ background: NODE_COLORS.landing }} />
                  <div><strong className="text-stone-800">Landing</strong> {t("driftsoversiktPage:foersteSideBesoekerenLandetPaa")}</div>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-3 h-3 mt-0.5" style={{ background: NODE_COLORS.campaign }} />
                  <div><strong className="text-stone-800">{t("driftsoversiktPage:kampanje")}</strong> — UTM-kampanjenavnet fra annonsen.</div>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-3 h-3 mt-0.5" style={{ background: NODE_COLORS.article }} />
                  <div><strong className="text-stone-800">Artikkel</strong> {t("driftsoversiktPage:visningPaaArtikkelSlug")}</div>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-3 h-3 mt-0.5" style={{ background: NODE_COLORS.order }} />
                  <div><strong className="text-stone-800">Ordre</strong> {t("driftsoversiktPage:fullfoerteBestillingerMedUtmAttribusjon")}</div>
                </li>
              </ul>
              <p className="text-[10px] text-stone-400 mt-4">{t("driftsoversiktPage:klikkEnBoksIDiagrammet")}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Stat({ icon, label, value, sub, testId }: { icon: React.ReactNode; label: string; value: string; sub?: string; testId: string }) {
  return (
    <div className="bg-white p-3" data-testid={testId}>
      <div className="flex items-center gap-1.5 text-[10px] text-stone-400 uppercase tracking-wide">{icon}{label}</div>
      <div className="text-base font-semibold text-stone-900 mt-1">{value}</div>
      {sub && <div className="text-[10px] text-stone-500 mt-0.5">{sub}</div>}
    </div>
  );
}

function SankeyDiagram({ data, onNodeClick, selectedId }: { data: SankeyData; onNodeClick: (n: SankeyNode) => void; selectedId: string | null }) {
  const layout = useMemo(() => computeLayout(data), [data]);
  const width = 900;
  const height = layout.height;

  return (
    <div className="overflow-x-auto" data-testid="sankey-container">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ minWidth: 600 }} role="img" aria-label="Flytdiagram">
        {/* Column headers */}
        {COLUMN_TYPES.map((t, i) => (
          <text
            key={t}
            x={layout.columnX[i] + layout.nodeWidth / 2}
            y={14}
            textAnchor="middle"
            className="fill-stone-400"
            style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.05em" }}
          >
            {COLUMN_LABELS[t]}
          </text>
        ))}

        {/* Links */}
        <g>
          {layout.linkPaths.map((lp, i) => (
            <path
              key={i}
              d={lp.path}
              fill="none"
              stroke={lp.color}
              strokeOpacity={selectedId && (lp.sourceId !== selectedId && lp.targetId !== selectedId) ? 0.08 : 0.35}
              strokeWidth={lp.width}
              data-testid={`link-${lp.sourceId}-${lp.targetId}`}
            >
              <title>{`${lp.sourceLabel} → ${lp.targetLabel}: ${fmtNum(lp.value)}`}</title>
            </path>
          ))}
        </g>

        {/* Nodes */}
        <g>
          {layout.nodePositions.map((np, i) => {
            const node = data.nodes[i];
            const isSelected = selectedId === node.id;
            return (
              <g key={node.id} data-testid={`node-${node.id}`}>
                <rect
                  x={np.x}
                  y={np.y}
                  width={layout.nodeWidth}
                  height={np.height}
                  fill={NODE_COLORS[node.type]}
                  fillOpacity={isSelected ? 1 : 0.85}
                  stroke={isSelected ? "#1c1917" : "transparent"}
                  strokeWidth={1.5}
                  style={{ cursor: "pointer" }}
                  onClick={() => onNodeClick(node)}
                >
                  <title>{`${node.label}: ${fmtNum(np.totalValue)}`}</title>
                </rect>
                <text
                  x={np.x + (np.colIndex < 2 ? layout.nodeWidth + 4 : -4)}
                  y={np.y + np.height / 2}
                  textAnchor={np.colIndex < 2 ? "start" : "end"}
                  dominantBaseline="middle"
                  className="fill-stone-700 pointer-events-none"
                  style={{ fontSize: 10 }}
                >
                  {truncate(node.label)}
                </text>
                <text
                  x={np.x + (np.colIndex < 2 ? layout.nodeWidth + 4 : -4)}
                  y={np.y + np.height / 2 + 11}
                  textAnchor={np.colIndex < 2 ? "start" : "end"}
                  dominantBaseline="middle"
                  className="fill-stone-400 pointer-events-none"
                  style={{ fontSize: 9 }}
                >
                  {fmtNum(np.totalValue)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

function computeLayout(data: SankeyData) {
  const width = 900;
  const padding = { top: 24, bottom: 16, left: 16, right: 16 };
  const nodeWidth = 14;
  const nodeGap = 8;
  const numCols = COLUMN_TYPES.length;
  const colSpacing = (width - padding.left - padding.right - nodeWidth) / (numCols - 1);
  const columnX = COLUMN_TYPES.map((_, i) => padding.left + i * colSpacing);

  // Compute total flow per node from links (sum of either incoming or outgoing — use max)
  const totals = data.nodes.map(() => ({ inSum: 0, outSum: 0 }));
  for (const link of data.links) {
    totals[link.source].outSum += link.value;
    totals[link.target].inSum += link.value;
  }
  const nodeTotals = totals.map((t) => Math.max(t.inSum, t.outSum, 1));

  // Group nodes by column type
  const indicesByCol: number[][] = COLUMN_TYPES.map(() => []);
  data.nodes.forEach((n, idx) => {
    const ci = COLUMN_TYPES.indexOf(n.type);
    if (ci >= 0) indicesByCol[ci].push(idx);
  });

  // Sort within column by total value desc
  indicesByCol.forEach((indices) => indices.sort((a, b) => nodeTotals[b] - nodeTotals[a]));

  // Compute column total to derive scale
  const columnTotals = indicesByCol.map((indices) => indices.reduce((s, i) => s + nodeTotals[i], 0));
  const maxColTotal = Math.max(...columnTotals, 1);
  const targetUsable = 480; // pixels for the largest column
  const valueScale = targetUsable / maxColTotal;

  const minNodeHeight = 6;
  // Compute heights
  const heights: number[] = data.nodes.map((_, i) => Math.max(minNodeHeight, nodeTotals[i] * valueScale));

  // Compute column heights
  const computedColHeights = indicesByCol.map((indices) =>
    indices.reduce((s, i) => s + heights[i], 0) + Math.max(0, indices.length - 1) * nodeGap
  );
  const totalHeight = Math.max(...computedColHeights) + padding.top + padding.bottom;

  // Position nodes
  type NodePos = { x: number; y: number; height: number; totalValue: number; colIndex: number };
  const nodePositions: NodePos[] = data.nodes.map(() => ({ x: 0, y: 0, height: 0, totalValue: 0, colIndex: 0 }));
  indicesByCol.forEach((indices, ci) => {
    const colHeight = computedColHeights[ci];
    let y = padding.top + (totalHeight - padding.top - padding.bottom - colHeight) / 2;
    for (const i of indices) {
      nodePositions[i] = {
        x: columnX[ci],
        y,
        height: heights[i],
        totalValue: nodeTotals[i],
        colIndex: ci,
      };
      y += heights[i] + nodeGap;
    }
  });

  // Track running offsets at source (right edge) and target (left edge) for stacked links
  const sourceOffsets = data.nodes.map(() => 0);
  const targetOffsets = data.nodes.map(() => 0);

  // Sort links so larger flows render under smaller
  const sortedLinks = [...data.links]
    .map((l, i) => ({ ...l, originalIndex: i }))
    .sort((a, b) => b.value - a.value);

  const linkPaths = sortedLinks.map((link) => {
    const sNode = nodePositions[link.source];
    const tNode = nodePositions[link.target];
    const sScale = sNode.height / Math.max(1, totals[link.source].outSum);
    const tScale = tNode.height / Math.max(1, totals[link.target].inSum);
    const linkSrcHeight = link.value * sScale;
    const linkTgtHeight = link.value * tScale;

    const sy0 = sNode.y + sourceOffsets[link.source];
    const sy1 = sy0 + linkSrcHeight;
    sourceOffsets[link.source] += linkSrcHeight;

    const ty0 = tNode.y + targetOffsets[link.target];
    const ty1 = ty0 + linkTgtHeight;
    targetOffsets[link.target] += linkTgtHeight;

    const x0 = sNode.x + nodeWidth;
    const x1 = tNode.x;
    const xMid = (x0 + x1) / 2;

    const path = [
      `M${x0},${sy0}`,
      `C${xMid},${sy0} ${xMid},${ty0} ${x1},${ty0}`,
      `L${x1},${ty1}`,
      `C${xMid},${ty1} ${xMid},${sy1} ${x0},${sy1}`,
      "Z",
    ].join(" ");

    return {
      path,
      width: Math.max(linkSrcHeight, linkTgtHeight, 1),
      color: NODE_COLORS[data.nodes[link.source].type],
      value: link.value,
      sourceId: link.sourceId,
      targetId: link.targetId,
      sourceLabel: data.nodes[link.source].label,
      targetLabel: data.nodes[link.target].label,
    };
  });

  return {
    nodePositions,
    linkPaths,
    columnX,
    nodeWidth,
    height: totalHeight,
  };
}

function DrilldownPanel({ node, days, onClose, navigate }: { node: SankeyNode; days: number; onClose: () => void; navigate: (path: string) => void }) {
  const { data, isLoading } = useQuery<any>({
    queryKey: ["/api/admin/marketing-center/drift/drilldown", node.id, days],
    queryFn: () => apiRequest<any>(`/api/admin/marketing-center/drift/drilldown?nodeId=${encodeURIComponent(node.id)}&days=${days}`),
  });

  return (
    <div data-testid="panel-drilldown">
      <div className="flex items-start justify-between mb-3">
        <div>
          <div className="text-[10px] uppercase tracking-wide text-stone-400">{COLUMN_LABELS[node.type]}</div>
          <div className="text-sm font-medium text-stone-900 break-words">{node.label}</div>
        </div>
        <button onClick={onClose} className="text-stone-400 hover:text-stone-700" data-testid="button-close-drilldown">
          <X size={14} />
        </button>
      </div>

      {isLoading && <p className="text-xs text-stone-400">Henter detaljer…</p>}

      {data && node.type === "landing" && (
        <div className="space-y-1">
          <h4 className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">{t("driftsoversiktPage:kampanjerSomDriverTrafikk")}</h4>
          {(data.rows || []).length === 0 ? (
            <p className="text-xs text-stone-400">{t("driftsoversiktPage:ingenKampanjer")}</p>
          ) : (
            data.rows.map((r: any, i: number) => (
              <div key={i} className="flex items-center justify-between py-1.5 border-b border-stone-100 text-[11px]" data-testid={`drill-row-${i}`}>
                <span className="text-stone-700 truncate">{r.utmCampaign || "(uten kampanje)"}</span>
                <span className="text-stone-500 shrink-0 ml-2">{fmtNum(r.visitors)}</span>
              </div>
            ))
          )}
        </div>
      )}

      {data && node.type === "campaign" && (
        <div className="space-y-3">
          <div>
            <h4 className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">Toppsider</h4>
            {(data.sessions || []).length === 0 ? (
              <p className="text-xs text-stone-400">Ingen sessions.</p>
            ) : (
              data.sessions.map((s: any, i: number) => (
                <div key={i} className="flex items-center justify-between py-1 text-[11px]" data-testid={`drill-session-${i}`}>
                  <span className="text-stone-700 truncate">{s.landingPage || "-"}</span>
                  <span className="text-stone-500 shrink-0 ml-2">{fmtNum(s.visitors)}</span>
                </div>
              ))
            )}
          </div>
          <div>
            <h4 className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">Siste ordre</h4>
            {(data.orders || []).length === 0 ? (
              <p className="text-xs text-stone-400">Ingen ordre.</p>
            ) : (
              data.orders.slice(0, 8).map((o: any) => (
                <div key={o.orderId} className="flex items-center justify-between py-1 text-[11px]" data-testid={`drill-order-${o.orderId}`}>
                  <span className="text-stone-700 truncate">{o.customerName || o.orderId.slice(0, 8)}</span>
                  <span className="text-stone-500 shrink-0 ml-2">{fmtKr(o.orderValue)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {data && node.type === "article" && (
        <div className="space-y-3">
          {data.article && (
            <div className="text-[11px] text-stone-700">
              <button
                onClick={() => navigate(`/artikkel/${data.article.slug}`)}
                className="text-[#C4A030] hover:underline"
                data-testid="link-article"
              >
                {data.article.title}
              </button>
            </div>
          )}
          <div>
            <h4 className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">{t("driftsoversiktPage:henvisendeKampanjer")}</h4>
            {(data.referrers || []).length === 0 ? (
              <p className="text-xs text-stone-400">Ingen.</p>
            ) : (
              data.referrers.map((r: any, i: number) => (
                <div key={i} className="flex items-center justify-between py-1 text-[11px]" data-testid={`drill-ref-${i}`}>
                  <span className="text-stone-700 truncate">{r.utmCampaign}</span>
                  <span className="text-stone-500 shrink-0 ml-2">{fmtNum(r.views)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {data && node.type === "order" && (
        <div className="space-y-1">
          <h4 className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">{t("driftsoversiktPage:ordrePerKampanje")}</h4>
          {(data.rows || []).map((r: any, i: number) => (
            <div key={i} className="flex items-center justify-between py-1.5 border-b border-stone-100 text-[11px]" data-testid={`drill-order-row-${i}`}>
              <span className="text-stone-700 truncate">{r.utmCampaign || "(uten)"}</span>
              <div className="flex gap-3 text-stone-500 shrink-0">
                <span>{fmtNum(r.count)}</span>
                <span>{fmtKr(r.revenue)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
