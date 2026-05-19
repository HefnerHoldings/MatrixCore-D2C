import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ArrowLeft, X, Layers, ShoppingCart, FileText, Megaphone, Activity } from "lucide-react";
import {
  sankey as d3Sankey,
  sankeyLinkHorizontal,
  type SankeyNode as D3SankeyNode,
  type SankeyLink as D3SankeyLink,
  type SankeyGraph,
} from "d3-sankey";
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
  const { t } = useTranslation();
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
        <ArrowLeft size={14} /> {t("driftsoversiktPage.tilbakeTilMarkedsforing")}
      </button>

      <div className="bg-white border border-stone-200 p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl font-serif text-stone-900">Driftsoversikt</h1>
            <p className="text-xs text-stone-500 mt-1">
              {"Flytdiagram fra landing → kampanje → artikkel → ordre. Klikk en node for detaljer."}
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
            <Stat icon={<Megaphone size={12} />} label={"Kampanjer"} value={fmtNum(data.totals.campaigns)} testId="stat-campaigns" />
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
                  <div><strong className="text-stone-800">Landing</strong> {"— første side besøkeren landet på."}</div>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-3 h-3 mt-0.5" style={{ background: NODE_COLORS.campaign }} />
                  <div><strong className="text-stone-800">{"Kampanje"}</strong> — UTM-kampanjenavnet fra annonsen.</div>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-3 h-3 mt-0.5" style={{ background: NODE_COLORS.article }} />
                  <div><strong className="text-stone-800">Artikkel</strong> {"— visning på /artikkel/[slug]."}</div>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-3 h-3 mt-0.5" style={{ background: NODE_COLORS.order }} />
                  <div><strong className="text-stone-800">Ordre</strong> {"— fullførte bestillinger med UTM-attribusjon."}</div>
                </li>
              </ul>
              <p className="text-[10px] text-stone-400 mt-4">{"Klikk en boks i diagrammet for å se underliggende rader."}</p>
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

// Task #2388 — Bytte ut hjemmesnekret SVG-layout med d3-sankey.
// d3-sankey skalerer til større datasett (typisk 50–200 noder) og håndterer
// node-overlapp, link-stacking og "justify"-aligment mye bedre enn vår forrige
// algoritme. Vi beholder samme datakontrakt (`SankeyData` med nodes/links/totals)
// og bruker fortsatt vår egen 4-kolonne-paletten + interaksjon (klikk = drilldown).
// Egne node/link-typer for d3-sankey. Vi utvider med våre felter (id, label,
// type, _origIndex) så vi kan unngå `any`-cast både ved oppsett og rendering.
type SankeyNodeExtra = {
  id: string;
  label: string;
  type: SankeyNode["type"];
  _origIndex: number;
};
type SankeyLinkExtra = { sourceId: string; targetId: string };
type LaidOutNode = D3SankeyNode<SankeyNodeExtra, SankeyLinkExtra> & SankeyNodeExtra;
type LaidOutLink = D3SankeyLink<SankeyNodeExtra, SankeyLinkExtra> & SankeyLinkExtra;

export function SankeyDiagram({ data, onNodeClick, selectedId }: { data: SankeyData; onNodeClick: (n: SankeyNode) => void; selectedId: string | null }) {
  // Skaler høyden ut fra antall noder per kolonne så store datasett ikke
  // klemmer rektanglene flate (d3-sankey trenger plass for å få plassert
  // alle nodene uten overlapp).
  const layout = useMemo<{ sNodes: LaidOutNode[]; sLinks: LaidOutLink[]; width: number; height: number }>(() => {
    if (!data.nodes.length || !data.links.length) {
      return { sNodes: [], sLinks: [], width: 900, height: 320 };
    }

    // Tell hvor mange noder den tyngste kolonnen har
    const perCol = COLUMN_TYPES.map(
      (t) => data.nodes.filter((n) => n.type === t).length,
    );
    const maxPerCol = Math.max(...perCol, 4);

    const width = 900;
    // ~22px per node + buffer; minst 320, makskutt 1400 så vi ikke får et
    // stupbratt diagram for ekstreme datasett.
    const height = Math.min(1400, Math.max(320, maxPerCol * 22 + 80));

    // Bygg noder/lenker i d3-sankey-format. d3-sankey muterer node-objektene
    // (legger til x0/x1/y0/y1) så vi lager kopier.
    const sNodes: SankeyNodeExtra[] = data.nodes.map((n, idx) => ({
      id: n.id,
      label: n.label,
      type: n.type,
      _origIndex: idx,
    }));
    const sLinks: Array<{ source: number; target: number; value: number } & SankeyLinkExtra> =
      data.links.map((l) => ({
        source: l.source,
        target: l.target,
        // d3-sankey krever positive verdier; sub-pixel-min hindrer NaN i layout.
        value: Math.max(l.value, 0.0001),
        sourceId: l.sourceId,
        targetId: l.targetId,
      }));

    const generator = d3Sankey<SankeyNodeExtra, SankeyLinkExtra>()
      .nodeWidth(14)
      .nodePadding(8)
      // Lås kolonner basert på node-type istedenfor topologi — uten dette
      // ender ordre/article opp i feil kolonne hvis de mangler inn-lenker.
      .nodeAlign((n) => COLUMN_TYPES.indexOf((n as SankeyNodeExtra).type))
      .nodeId((n) => n._origIndex)
      .nodeSort((a, b) => ((b.value ?? 0) - (a.value ?? 0)))
      .extent([
        [16, 24],
        [width - 16, height - 16],
      ]);

    const result: SankeyGraph<SankeyNodeExtra, SankeyLinkExtra> = generator({
      nodes: sNodes,
      links: sLinks,
    });
    return {
      sNodes: result.nodes as LaidOutNode[],
      sLinks: result.links as LaidOutLink[],
      width,
      height,
    };
  }, [data]);

  const linkPath = sankeyLinkHorizontal<SankeyNodeExtra, SankeyLinkExtra>();

  return (
    <div className="overflow-x-auto" data-testid="sankey-container">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width="100%"
        style={{ minWidth: 600 }}
        role="img"
        aria-label="Flytdiagram"
      >
        {/* Column headers */}
        {COLUMN_TYPES.map((t) => {
          const colNodes = layout.sNodes.filter((n) => n.type === t);
          if (!colNodes.length) return null;
          const first = colNodes[0];
          const x0 = first.x0 ?? 0;
          const x1 = first.x1 ?? x0;
          const x = x0 + (x1 - x0) / 2;
          return (
            <text
              key={t}
              x={x}
              y={14}
              textAnchor="middle"
              className="fill-stone-400"
              style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.05em" }}
            >
              {COLUMN_LABELS[t]}
            </text>
          );
        })}

        {/* Links */}
        <g>
          {layout.sLinks.map((l, i) => {
            const srcNode = l.source as LaidOutNode;
            const tgtNode = l.target as LaidOutNode;
            const dimmed = selectedId && srcNode.id !== selectedId && tgtNode.id !== selectedId;
            return (
              <path
                key={i}
                d={linkPath(l) || ""}
                fill="none"
                stroke={NODE_COLORS[srcNode.type]}
                strokeOpacity={dimmed ? 0.08 : 0.35}
                strokeWidth={Math.max(1, l.width ?? 1)}
                data-testid={`link-${srcNode.id}-${tgtNode.id}`}
              >
                <title>{`${srcNode.label} → ${tgtNode.label}: ${fmtNum(l.value)}`}</title>
              </path>
            );
          })}
        </g>

        {/* Nodes */}
        <g>
          {layout.sNodes.map((n) => {
            const isSelected = selectedId === n.id;
            const colIndex = COLUMN_TYPES.indexOf(n.type);
            const labelOnRight = colIndex < 2;
            const x0 = n.x0 ?? 0;
            const x1 = n.x1 ?? x0;
            const y0 = n.y0 ?? 0;
            const y1 = n.y1 ?? y0;
            const nodeHeight = Math.max(1, y1 - y0);
            const nodeWidthPx = x1 - x0;
            const origNode: SankeyNode = { id: n.id, label: n.label, type: n.type };
            return (
              <g key={n.id} data-testid={`node-${n.id}`}>
                <rect
                  x={x0}
                  y={y0}
                  width={nodeWidthPx}
                  height={nodeHeight}
                  fill={NODE_COLORS[n.type]}
                  fillOpacity={isSelected ? 1 : 0.85}
                  stroke={isSelected ? "#1c1917" : "transparent"}
                  strokeWidth={1.5}
                  style={{ cursor: "pointer" }}
                  onClick={() => onNodeClick(origNode)}
                >
                  <title>{`${n.label}: ${fmtNum(n.value ?? 0)}`}</title>
                </rect>
                <text
                  x={n.x0 + (labelOnRight ? nodeWidthPx + 4 : -4)}
                  y={n.y0 + nodeHeight / 2}
                  textAnchor={labelOnRight ? "start" : "end"}
                  dominantBaseline="middle"
                  className="fill-stone-700 pointer-events-none"
                  style={{ fontSize: 10 }}
                >
                  {truncate(n.label)}
                </text>
                <text
                  x={n.x0 + (labelOnRight ? nodeWidthPx + 4 : -4)}
                  y={n.y0 + nodeHeight / 2 + 11}
                  textAnchor={labelOnRight ? "start" : "end"}
                  dominantBaseline="middle"
                  className="fill-stone-400 pointer-events-none"
                  style={{ fontSize: 9 }}
                >
                  {fmtNum(n.value)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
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
          <h4 className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">{"Kampanjer som driver trafikk"}</h4>
          {(data.rows || []).length === 0 ? (
            <p className="text-xs text-stone-400">{"Ingen kampanjer."}</p>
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
            <h4 className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">{"Henvisende kampanjer"}</h4>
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
          <h4 className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">{"Ordre per kampanje"}</h4>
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
