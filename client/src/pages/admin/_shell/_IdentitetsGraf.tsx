import { useEffect, useMemo, useState } from "react";

import { useTranslation } from "react-i18next";
interface IdentityNode {
  id: string;
  type: string;
  value: string;
  status: string | null;
  riskScore: number | null;
}

interface IdentityEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  edgeType: string;
  confidence: number | null;
}

interface GraphResponse {
  nodes: IdentityNode[];
  edges: IdentityEdge[];
  customers: { id: string; firstName: string | null; lastName: string | null; phone: string | null }[];
}

interface Position {
  x: number;
  y: number;
}

function nodeColor(type: string, status: string | null): string {
  if (status === "blocked") return "#E11D48";
  if (status === "review") return "#F59E0B";
  if (type === "phone") return "#3B82F6";
  if (type === "email") return "#8B5CF6";
  if (type === "address") return "#10B981";
  if (type === "device") return "#6B7280";
  if (type === "ip") return "#EC4899";
  return "#64748B";
}

function nodeIcon(type: string): string {
  if (type === "phone") return "📱";
  if (type === "email") return "✉";
  if (type === "address") return "⌂";
  if (type === "device") return "▣";
  if (type === "ip") return "◉";
  return "●";
}

/**
 * IdentitetsGraf — viser identity-graph for kunde som SVG.
 *
 * Layout: enkel sirkel-layout — kunde i sentrum, noder fordelt rundt.
 * Klikk på node viser hvem andre som deler den.
 */
export default function IdentitetsGraf({ kundeId }: { kundeId: string }) {
  const [data, setData] = useState<GraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeNode, setActiveNode] = useState<IdentityNode | null>(null);
  const [shared, setShared] = useState<{ id: string; firstName: string | null; lastName: string | null; phone: string | null }[]>([]);
  const [sharedLoading, setSharedLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/admin/customers/${kundeId}/identity-graph`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: GraphResponse | null) => {
        if (alive) setData(j);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [kundeId]);

  const positions = useMemo<Map<string, Position>>(() => {
    const map = new Map<string, Position>();
    if (!data) return map;
    const nodes = data.nodes;
    const cx = 200;
    const cy = 160;
    const r = 110;
    nodes.forEach((n, i) => {
      const angle = (2 * Math.PI * i) / Math.max(nodes.length, 1);
      map.set(n.id, { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
    });
    return map;
  }, [data]);

  const onClickNode = async (n: IdentityNode) => {
    setActiveNode(n);
    setShared([]);
    setSharedLoading(true);
    try {
      const res = await fetch(`/api/admin/identity-nodes/${n.id}/customers`, { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        setShared((j.customers ?? []).filter((c: { id: string }) => c.id !== kundeId));
      }
    } finally {
      setSharedLoading(false);
    }
  };

  if (loading) return <div className="text-[12px] text-slate-500" data-testid="state-graph-laster">Laster identitets-graf…</div>;
  if (!data || data.nodes.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-slate-200 p-4 text-[12px] text-slate-500" data-testid="state-graph-tom">
        {t("_IdentitetsGraf:ingenIdentitetsNoderRegistrertFor")}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="identity-graph">
      <svg viewBox="0 0 400 320" className="w-full max-w-md mx-auto bg-slate-50/40 rounded-md border border-slate-200" role="img" aria-label="Identitets-graf">
        {data.edges.map((e) => {
          const p1 = positions.get(e.fromNodeId);
          const p2 = positions.get(e.toNodeId);
          if (!p1 || !p2) return null;
          const conf = e.confidence ?? 50;
          const opacity = Math.max(0.2, Math.min(0.9, conf / 100));
          return (
            <line
              key={e.id}
              x1={p1.x} y1={p1.y}
              x2={p2.x} y2={p2.y}
              stroke="#94a3b8"
              strokeWidth={1 + conf / 80}
              opacity={opacity}
              data-testid={`graph-edge-${e.id}`}
            />
          );
        })}
        {data.nodes.map((n) => {
          const p = positions.get(n.id);
          if (!p) return null;
          const isActive = activeNode?.id === n.id;
          return (
            <g
              key={n.id}
              onClick={() => onClickNode(n)}
              style={{ cursor: "pointer" }}
              data-testid={`graph-node-${n.id}`}
            >
              <circle
                cx={p.x} cy={p.y}
                r={isActive ? 18 : 14}
                fill={nodeColor(n.type, n.status)}
                stroke={isActive ? "#0f172a" : "white"}
                strokeWidth={isActive ? 2 : 1.5}
              />
              <text
                x={p.x} y={p.y + 4}
                textAnchor="middle"
                fontSize="11"
                fill="white"
                fontWeight="600"
              >
                {nodeIcon(n.type)}
              </text>
              <text
                x={p.x} y={p.y + 32}
                textAnchor="middle"
                fontSize="9"
                fill="#475569"
              >
                {n.value.length > 16 ? `${n.value.slice(0, 14)}…` : n.value}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="text-[11px] text-slate-500 flex items-center justify-between">
        <span>{data.nodes.length} noder · {data.edges.length} kanter</span>
        <span className="text-slate-400">{t("_IdentitetsGraf:klikkEnNodeForAa")}</span>
      </div>

      {activeNode && (
        <div className="rounded-md border border-slate-200 bg-white p-3" data-testid="panel-active-node">
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-[12px] font-semibold text-slate-800">
              {nodeIcon(activeNode.type)} {activeNode.type}: <span className="font-mono">{activeNode.value}</span>
            </div>
            <button onClick={() => setActiveNode(null)} className="text-[11px] text-slate-500 hover:underline" data-testid="button-clear-node">Lukk</button>
          </div>
          <div className="text-[11px] text-slate-500 mb-2">
            Status: {activeNode.status ?? "—"} · Risiko-score: {activeNode.riskScore ?? "—"}
          </div>
          {sharedLoading ? (
            <div className="text-[11px] text-slate-500">{t("_IdentitetsGraf:henterDelteKunder")}</div>
          ) : shared.length === 0 ? (
            <div className="text-[11px] text-slate-500" data-testid="text-shared-tom">Kun denne kunden bruker noden.</div>
          ) : (
            <div>
              <div className="text-[11px] text-amber-700 font-medium mb-1">⚠ Delt med {shared.length} andre kunde(r):</div>
              <ul className="space-y-1">
                {shared.slice(0, 8).map((c) => (
                  <li key={c.id} className="text-[11px] text-slate-700" data-testid={`row-shared-${c.id}`}>
                    {[c.firstName, c.lastName].filter(Boolean).join(" ") || c.phone || c.id}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
