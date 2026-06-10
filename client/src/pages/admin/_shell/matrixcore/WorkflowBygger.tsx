// Task #484 — Visuell workflow-builder (iPaaS-motor).
//
// Tre-kolonne layout:
//   [ Node-bibliotek ]  [ Reactflow-canvas ]  [ Node-config / Test-run output ]
//
// • Node-bibliotek: trigger + innebygde control-flow + connector-actions fra
//   `/api/admin/workflow-actions`. Klikk for å legge til midt i canvas.
// • Canvas: drag noder, drag for å koble (sourceHandle støtter `true`/`false`
//   for condition og `a`/`b` for split). Slett valgt med Delete.
// • Drawer: rediger label + node-spesifikke felt. Test-run viser per-node
//   output til høyre.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  addEdge,
  applyNodeChanges,
  applyEdgeChanges,
  type Node as RFNode,
  type Edge as RFEdge,
  type Connection,
  type NodeChange,
  type EdgeChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { NerveShell, ACCENTS, matrixcoreNav, StatusPill } from "../shared/_shell";
import { ErrorBanner, LoadingPanel, describeError } from "../shared/_states";
import { apiRequest } from "@/lib/queryClient";
import type { Workflow, WorkflowNodeRun } from "@shared/schema";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet ?? ACCENTS.cyan;

// ---- Typer ---------------------------------------------------------------

type WfNodeType =
  | "trigger"
  | "action"
  | "condition"
  | "split"
  | "filter"
  | "transform_map"
  | "transform_enrich"
  | "transform_aggregate";

interface WfNodeData {
  label?: string;
  subtype?: string;
  // action-spesifikt
  connectorKind?: string;
  connectorProvider?: string;
  actionKey?: string;
  inputs?: Record<string, unknown>;
  // condition / filter
  field?: string;
  operator?: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "contains" | "exists";
  value?: unknown;
  // split
  splitPercent?: number;
  // transform_map
  mapping?: Record<string, string>;
  // alle: dry-run sample-output
  sampleOutput?: unknown;
  [key: string]: unknown;
}

interface ActionCatalogEntry {
  connectorKind: string;
  connectorProvider: string;
  connectorDisplayName: string;
  key: string;
  label: string;
  description?: string;
  inputFields?: Array<{ key: string; label: string; type: string; required?: boolean }>;
}

interface BuiltinEntry {
  type: WfNodeType;
  subtype?: string;
  label: string;
  description?: string;
}

interface ActionsResponse { actions: ActionCatalogEntry[]; builtins: BuiltinEntry[] }

interface WorkflowDetailResponse { workflow: Workflow; recentRuns: unknown[] }

interface NodeRunOutcome {
  status: string;
  errorMessage: string | null;
  durationMs: number | null;
  nodeRuns: Array<{
    nodeId: string;
    nodeType: string;
    nodeLabel: string | null;
    status: string;
    input: unknown;
    output: unknown;
    durationMs: number | null;
    error: string | null;
  }>;
}

interface TestRunResponse { run: { id: string }; outcome: NodeRunOutcome }

// ---- Hjelpere ------------------------------------------------------------

function newNodeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function nodeBgColor(type: WfNodeType): string {
  switch (type) {
    case "trigger": return "border-emerald-400 bg-emerald-50";
    case "action": return "border-stone-400 bg-white";
    case "condition": return "border-amber-400 bg-amber-50";
    case "split": return "border-violet-400 bg-violet-50";
    case "filter": return "border-sky-400 bg-sky-50";
    default: return "border-stone-300 bg-stone-50";
  }
}

function safeStringify(v: unknown): string {
  try { return JSON.stringify(v, null, 2); } catch { return String(v); }
}

// ---- Custom node-render --------------------------------------------------
// Vi bruker default reactflow-noder med tilpasset styling via className. For
// condition / split rendrer vi labels på source-handles som vanlig tekst i
// node-en — handles vises av reactflow.

function nodeFromGraph(n: { id: string; type: WfNodeType; position: { x: number; y: number }; data: WfNodeData }): RFNode {
  return {
    id: n.id,
    position: n.position,
    data: { ...n.data, _nodeType: n.type },
    type: "default",
    className: `border ${nodeBgColor(n.type)} text-[12px] !rounded-none`,
    sourcePosition: "right" as const,
    targetPosition: "left" as const,
  };
}

// ---- Hovedkomponent ------------------------------------------------------

function WorkflowByggerInner() {
  const [location, setLocation] = useLocation();
  const qc = useQueryClient();

  // Les `?id=...`
  const wfId = useMemo(() => {
    const sp = new URLSearchParams(location.split("?")[1] ?? "");
    return sp.get("id");
  }, [location]);

  const detail = useQuery<WorkflowDetailResponse>({
    queryKey: ["/api/admin/workflows", wfId],
    enabled: !!wfId,
  });

  const catalog = useQuery<ActionsResponse>({
    queryKey: ["/api/admin/workflow-actions"],
  });

  // Lokal canvas-state
  const [nodes, setNodes] = useState<RFNode[]>([]);
  const [edges, setEdges] = useState<RFEdge[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [testPayload, setTestPayload] = useState<string>('{\n  "kunde": { "id": "cust_001", "navn": "Test Bruker" }\n}');
  const [testOutcome, setTestOutcome] = useState<NodeRunOutcome | null>(null);
  const [name, setName] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const dirtyRef = useRef(false);

  // Init fra serveren
  useEffect(() => {
    if (!detail.data) return;
    const wf = detail.data.workflow;
    setName(wf.name);
    setDescription(wf.description ?? "");
    const g = wf.graph as { nodes?: Array<{ id: string; type: WfNodeType; position: { x: number; y: number }; data: WfNodeData }>; edges?: Array<{ id: string; source: string; target: string; sourceHandle?: string | null; label?: string | null }> } | null;
    setNodes((g?.nodes ?? []).map(nodeFromGraph));
    setEdges((g?.edges ?? []).map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? undefined,
      label: e.label ?? undefined,
      animated: false,
    })));
    dirtyRef.current = false;
  }, [detail.data]);

  // ---- Canvas event-handlers --------------------------------------------

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((nds) => applyNodeChanges(changes, nds));
    if (changes.some((c) => c.type === "position" || c.type === "remove")) dirtyRef.current = true;
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setEdges((eds) => applyEdgeChanges(changes, eds));
    if (changes.length > 0) dirtyRef.current = true;
  }, []);

  const onConnect = useCallback((conn: Connection) => {
    setEdges((eds) => addEdge({ ...conn, id: `e-${Math.random().toString(36).slice(2, 8)}` }, eds));
    dirtyRef.current = true;
  }, []);

  const onSelectionChange = useCallback(({ nodes: sel }: { nodes: RFNode[] }) => {
    setSelectedId(sel[0]?.id ?? null);
  }, []);

  // ---- Legg-til-fra-bibliotek -------------------------------------------

  const addNode = useCallback((spec: { type: WfNodeType; data: WfNodeData }) => {
    const id = newNodeId(spec.type);
    const baseX = 200 + Math.round(Math.random() * 200);
    const baseY = 120 + Math.round(Math.random() * 200);
    const node = nodeFromGraph({ id, type: spec.type, position: { x: baseX, y: baseY }, data: spec.data });
    setNodes((n) => [...n, node]);
    setSelectedId(id);
    dirtyRef.current = true;
  }, []);

  // ---- Rebuild label visning når data endres ----------------------------

  const decoratedNodes = useMemo(
    () => nodes.map((n) => {
      const data = n.data as WfNodeData & { _nodeType?: WfNodeType };
      const lbl = data.label ?? data.actionKey ?? data._nodeType ?? n.id;
      return {
        ...n,
        data: { ...n.data, label: lbl },
      };
    }),
    [nodes],
  );

  // ---- Mutations: lagre / aktivere / test-kjør --------------------------

  function buildGraphPayload() {
    return {
      name: name || "Uten navn",
      description: description || null,
      graph: {
        nodes: nodes.map((n) => {
          const data = n.data as WfNodeData & { _nodeType?: WfNodeType };
          const { _nodeType, ...rest } = data;
          return {
            id: n.id,
            type: (_nodeType ?? "action") as WfNodeType,
            position: { x: n.position.x, y: n.position.y },
            data: rest,
          };
        }),
        edges: edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle ?? null,
          label: typeof e.label === "string" ? e.label : null,
        })),
      },
    };
  }

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!wfId) throw new Error("Mangler id");
      const res = await apiRequest("PUT", `/api/admin/workflows/${wfId}`, buildGraphPayload());
      return await res.json();
    },
    onSuccess: () => {
      dirtyRef.current = false;
      qc.invalidateQueries({ queryKey: ["/api/admin/workflows", wfId] });
      qc.invalidateQueries({ queryKey: ["/api/admin/workflows"] });
    },
  });

  const activateMut = useMutation({
    mutationFn: async () => {
      if (!wfId) throw new Error("Mangler id");
      const action = detail.data?.workflow.isActive ? "pause" : "activate";
      const res = await apiRequest("POST", `/api/admin/workflows/${wfId}/${action}`, {});
      return await res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/workflows", wfId] });
    },
  });

  const testRunMut = useMutation({
    mutationFn: async () => {
      if (!wfId) throw new Error("Mangler id");
      let payload: unknown = {};
      try { payload = JSON.parse(testPayload); } catch { /* noop */ }
      const res = await apiRequest("POST", `/api/admin/workflows/${wfId}/test-run`, {
        payload,
        graph: buildGraphPayload().graph,
      });
      return (await res.json()) as TestRunResponse;
    },
    onSuccess: (data) => {
      setTestOutcome(data.outcome);
    },
  });

  // ---- Render ------------------------------------------------------------

  const shellProps = {
    activeHub: "matrixcore" as const,
    brand: "Ditt Produkt",
    productName: "MATRIX",
    pageCrumbs: ["MatrixCore", "Workflows", "Bygger"],
    pageTitle: "Workflow-bygger",
    pageSubtitle: "Visuell node-graf-editor med test-kjør og lagrede versjoner.",
    nav: matrixcoreNav("workflows-bygger"),
    accent,
  };

  if (!wfId) {
    return (
      <NerveShell {...shellProps}>
        <ErrorBanner title="Mangler workflow-id" detail="URL må inneholde ?id=…" onRetry={() => setLocation("/admin/matrixcore/workflows")} />
      </NerveShell>
    );
  }

  if (detail.isLoading) {
    return (
      <NerveShell {...shellProps}>
        <LoadingPanel label={"Laster workflow…"} />
      </NerveShell>
    );
  }

  if (detail.error || !detail.data) {
    return (
      <NerveShell {...shellProps}>
        <ErrorBanner detail={describeError(detail.error)} onRetry={() => detail.refetch()} />
      </NerveShell>
    );
  }

  const wf = detail.data.workflow;
  const selectedNode = nodes.find((n) => n.id === selectedId) ?? null;
  const selectedNodeRun = testOutcome?.nodeRuns.find((nr) => nr.nodeId === selectedId) ?? null;

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Workflows", "Bygger"]}
      pageTitle={`Workflow: ${name}`}
      pageSubtitle={`v${wf.version} · ${wf.isActive ? "Aktiv" : "Pauset"}`}
      accent={accent}
      nav={matrixcoreNav("workflows-bygger")}
    >
      {/* Topp-bar */}
      <div className="flex items-center justify-between border border-stone-200 bg-white px-3 py-2 mb-3">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <input
            type="text"
            value={name}
            onChange={(e) => { setName(e.target.value); dirtyRef.current = true; }}
            className="text-[13px] font-medium border border-transparent hover:border-stone-300 px-2 py-1 w-72 max-w-full"
            placeholder="Workflow-navn"
            data-testid="input-workflow-name"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => { setDescription(e.target.value); dirtyRef.current = true; }}
            className="text-[12px] text-stone-600 border border-transparent hover:border-stone-300 px-2 py-1 flex-1 min-w-0"
            placeholder="Beskrivelse (valgfri)"
            data-testid="input-workflow-description"
          />
        </div>
        <div className="flex items-center gap-2">
          <StatusPill tone={wf.isActive ? "ok" : "neutral"}>{wf.isActive ? "Aktiv" : "Pauset"}</StatusPill>
          <button
            type="button"
            onClick={() => activateMut.mutate()}
            disabled={activateMut.isPending}
            className="text-[12px] border border-stone-300 px-3 py-1.5 hover:bg-stone-50 disabled:opacity-50"
            data-testid="btn-toggle-active"
          >
            {wf.isActive ? "Pause" : "Aktiver"}
          </button>
          <button
            type="button"
            onClick={() => testRunMut.mutate()}
            disabled={testRunMut.isPending}
            className="text-[12px] border border-stone-900 text-stone-900 px-3 py-1.5 hover:bg-stone-100 disabled:opacity-50"
            data-testid="btn-test-run"
          >
            {testRunMut.isPending ? "Kjører…" : "Test-kjør"}
          </button>
          <button
            type="button"
            onClick={() => saveMut.mutate()}
            disabled={saveMut.isPending}
            className="text-[12px] bg-stone-900 text-white px-3 py-1.5 hover:bg-stone-800 disabled:opacity-50"
            data-testid="btn-save"
          >
            {saveMut.isPending ? "Lagrer…" : "Lagre"}
          </button>
        </div>
      </div>

      {/* Hovedoppsett */}
      <div className="grid grid-cols-[260px_1fr_320px] gap-3" style={{ height: "calc(100vh - 240px)" }}>
        {/* Node-bibliotek */}
        <div className="border border-stone-200 bg-white overflow-y-auto">
          <NodeLibrary catalog={catalog.data} onAdd={addNode} />
        </div>

        {/* Canvas */}
        <div className="border border-stone-200 bg-white relative" data-testid="canvas-workflow">
          <ReactFlow
            nodes={decoratedNodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onSelectionChange={onSelectionChange}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1} color="#e7e5e4" />
            <MiniMap pannable zoomable />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        {/* Inspektør / test-output */}
        <div className="border border-stone-200 bg-white overflow-y-auto">
          {selectedNode ? (
            <NodeInspector
              node={selectedNode}
              catalog={catalog.data}
              nodeRun={selectedNodeRun}
              onChange={(patch) => {
                setNodes((n) => n.map((x) => x.id === selectedNode.id ? { ...x, data: { ...x.data, ...patch } } : x));
                dirtyRef.current = true;
              }}
              onDelete={() => {
                setNodes((n) => n.filter((x) => x.id !== selectedNode.id));
                setEdges((e) => e.filter((ed) => ed.source !== selectedNode.id && ed.target !== selectedNode.id));
                setSelectedId(null);
                dirtyRef.current = true;
              }}
            />
          ) : (
            <TestRunPanel
              testPayload={testPayload}
              setTestPayload={setTestPayload}
              outcome={testOutcome}
              error={testRunMut.error instanceof Error ? testRunMut.error.message : null}
            />
          )}
        </div>
      </div>
    </NerveShell>
  );
}

export default function WorkflowBygger() {
  return (
    <ReactFlowProvider>
      <WorkflowByggerInner />
    </ReactFlowProvider>
  );
}

// ---- Underkomponenter ----------------------------------------------------

function NodeLibrary({
  catalog,
  onAdd,
}: {
  catalog: ActionsResponse | undefined;
  onAdd: (spec: { type: WfNodeType; data: WfNodeData }) => void;
}) {
  if (!catalog) {
    return <div className="p-3 text-[12px] text-stone-500">Laster bibliotek…</div>;
  }

  const triggers = catalog.builtins.filter((b) => b.type === "trigger");
  const controls = catalog.builtins.filter((b) => b.type !== "trigger");

  // Grupper connector-actions per connector
  const grouped = catalog.actions.reduce<Record<string, ActionCatalogEntry[]>>((acc, a) => {
    const key = `${a.connectorDisplayName} · ${a.connectorProvider}`;
    (acc[key] ??= []).push(a);
    return acc;
  }, {});

  return (
    <div className="text-[12px]" data-testid="panel-node-library">
      <Section label="Triggere">
        {triggers.map((t) => (
          <LibraryButton
            key={`${t.type}-${t.subtype}`}
            label={t.label}
            description={t.description}
            onClick={() => onAdd({ type: "trigger", data: { label: t.label, subtype: t.subtype } })}
            testId={`btn-add-trigger-${t.subtype}`}
          />
        ))}
      </Section>
      <Section label="Kontrollflyt">
        {controls.map((c) => (
          <LibraryButton
            key={`${c.type}-${c.subtype ?? ""}`}
            label={c.label}
            description={c.description}
            onClick={() => onAdd({ type: c.type, data: { label: c.label } })}
            testId={`btn-add-${c.type}`}
          />
        ))}
      </Section>
      {Object.entries(grouped).map(([groupName, actions]) => (
        <Section key={groupName} label={groupName}>
          {actions.map((a) => (
            <LibraryButton
              key={`${a.connectorKind}-${a.key}`}
              label={a.label}
              description={a.description}
              onClick={() => onAdd({
                type: "action",
                data: {
                  label: a.label,
                  connectorKind: a.connectorKind,
                  connectorProvider: a.connectorProvider,
                  actionKey: a.key,
                  inputs: {},
                },
              })}
              testId={`btn-add-action-${a.connectorKind}-${a.key}`}
            />
          ))}
        </Section>
      ))}
      {Object.keys(grouped).length === 0 && (
        <div className="px-3 py-4 text-[11px] text-stone-500">
          Ingen connector-actions tilgjengelig. Installer connector-er under Koblinger.
        </div>
      )}
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-stone-200">
      <div className="px-3 pt-3 pb-1 text-[10px] uppercase tracking-wide text-stone-500">{label}</div>
      <div className="pb-2">{children}</div>
    </div>
  );
}

function LibraryButton({
  label, description, onClick, testId,
}: { label: string; description?: string; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full text-left px-3 py-1.5 hover:bg-stone-50 text-stone-800"
      data-testid={testId}
    >
      <div className="font-medium">{label}</div>
      {description && <div className="text-[11px] text-stone-500 mt-0.5">{description}</div>}
    </button>
  );
}

function NodeInspector({
  node, catalog, nodeRun, onChange, onDelete,
}: {
  node: RFNode;
  catalog: ActionsResponse | undefined;
  nodeRun: NodeRunOutcome["nodeRuns"][number] | null;
  onChange: (patch: Partial<WfNodeData>) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const data = node.data as WfNodeData & { _nodeType?: WfNodeType };
  const type = (data._nodeType ?? "action") as WfNodeType;

  const action = type === "action"
    ? catalog?.actions.find((a) => a.connectorKind === data.connectorKind && a.key === data.actionKey)
    : null;

  return (
    <div className="p-3 text-[12px] space-y-3" data-testid={`panel-node-inspector-${node.id}`}>
      <div className="flex items-center justify-between">
        <div className="text-[10px] uppercase tracking-wide text-stone-500">{type}</div>
        <button
          type="button"
          onClick={onDelete}
          className="text-[11px] text-rose-700 border border-rose-200 px-2 py-0.5 hover:bg-rose-50"
          data-testid="btn-delete-node"
        >
          {"Slett"}
        </button>
      </div>

      <div>
        <Label>Navn</Label>
        <input
          type="text"
          value={data.label ?? ""}
          onChange={(e) => onChange({ label: e.target.value })}
          className="w-full border border-stone-300 px-2 py-1"
          data-testid="input-node-label"
        />
      </div>

      {type === "trigger" && (
        <>
          <div>
            <Label>Type</Label>
            <select
              value={data.subtype ?? "manual"}
              onChange={(e) => onChange({ subtype: e.target.value })}
              className="w-full border border-stone-300 px-2 py-1"
              data-testid="select-trigger-subtype"
            >
              <option value="manual">Manuell</option>
              <option value="webhook">Webhook</option>
              <option value="schedule">Schedule</option>
              <option value="order_paid">Ordre betalt</option>
              <option value="customer_created">Kunde opprettet</option>
              <option value="subscription_renewed">Abonnement fornyet</option>
              <option value="segment_membership_changed">Segment-medlemskap endret</option>
            </select>
          </div>
          {data.subtype === "segment_membership_changed" && (
            <SegmentMembershipTriggerConfig data={data} onChange={onChange} />
          )}
        </>
      )}

      {(type === "condition" || type === "filter") && (
        <>
          <FieldRow label="Felt-sti" value={String(data.field ?? "")} onChange={(v) => onChange({ field: v })} placeholder="f.eks. payload.kunde.id" testId="input-field" />
          <div>
            <Label>Operator</Label>
            <select
              value={data.operator ?? "eq"}
              onChange={(e) => onChange({ operator: e.target.value as WfNodeData["operator"] })}
              className="w-full border border-stone-300 px-2 py-1"
              data-testid="select-operator"
            >
              <option value="eq">==</option>
              <option value="neq">!=</option>
              <option value="gt">&gt;</option>
              <option value="gte">&gt;=</option>
              <option value="lt">&lt;</option>
              <option value="lte">&lt;=</option>
              <option value="contains">inneholder</option>
              <option value="exists">finnes</option>
            </select>
          </div>
          <FieldRow label="Verdi" value={String(data.value ?? "")} onChange={(v) => onChange({ value: v })} placeholder="(tom for 'finnes')" testId="input-value" />
          {type === "condition" && (
            <div className="text-[11px] text-stone-500">
              {"Bruk source-handle true / false i kantene for å rute resultatet."}
            </div>
          )}
        </>
      )}

      {type === "split" && (
        <>
          <FieldRow
            label="A-prosent (0–100)"
            value={String(data.splitPercent ?? 50)}
            onChange={(v) => onChange({ splitPercent: Math.max(0, Math.min(100, Number(v) || 0)) })}
            testId="input-split-percent"
          />
          <div className="text-[11px] text-stone-500">
            {"Bruk source-handle a / b for å rute trafikken."}
          </div>
        </>
      )}

      {type === "transform_map" && (
        <div>
          <Label>{"Mapping (JSON: «mål-felt» → «kilde-sti»)"}</Label>
          <textarea
            value={safeStringify(data.mapping ?? {})}
            onChange={(e) => {
              try { onChange({ mapping: JSON.parse(e.target.value) }); } catch { /* noop */ }
            }}
            className="w-full border border-stone-300 px-2 py-1 font-mono text-[11px] h-32"
            data-testid="textarea-mapping"
          />
        </div>
      )}

      {type === "action" && action && (
        <div className="space-y-2">
          <div className="text-[11px] text-stone-600">
            <strong>{action.connectorDisplayName}</strong> · {action.label}
            {action.description && <div className="text-stone-500 mt-1">{action.description}</div>}
          </div>
          {(action.inputFields ?? []).map((f) => (
            <FieldRow
              key={f.key}
              label={`${f.label}${f.required ? " *" : ""}`}
              value={String((data.inputs ?? {})[f.key] ?? "")}
              onChange={(v) => onChange({ inputs: { ...(data.inputs ?? {}), [f.key]: v } })}
              placeholder={f.type}
              testId={`input-action-${f.key}`}
            />
          ))}
        </div>
      )}

      {type === "action" && !action && (
        <div className="text-[11px] text-rose-700">{t("workflowBygger.ukjentAction", { key: data.actionKey })}</div>
      )}

      <div>
        <Label>{"Sample-output (test-kjør)"}</Label>
        <textarea
          value={safeStringify(data.sampleOutput ?? null)}
          onChange={(e) => {
            try { onChange({ sampleOutput: JSON.parse(e.target.value) }); } catch { /* noop */ }
          }}
          className="w-full border border-stone-300 px-2 py-1 font-mono text-[11px] h-24"
          data-testid="textarea-sample-output"
        />
      </div>

      {nodeRun && (
        <div className="border-t border-stone-200 pt-3 mt-3 space-y-2">
          <div className="text-[10px] uppercase tracking-wide text-stone-500">{"Siste test-kjøring"}</div>
          <div className="text-[11px]">
            Status: <strong>{nodeRun.status}</strong> · Varighet: {nodeRun.durationMs ?? "—"} ms
          </div>
          {nodeRun.error && (
            <div className="p-2 border border-rose-200 bg-rose-50 text-rose-800 font-mono text-[11px] whitespace-pre-wrap">
              {nodeRun.error}
            </div>
          )}
          <details>
            <summary className="cursor-pointer text-[11px] text-stone-700">Inn / ut</summary>
            <div className="mt-1 space-y-1">
              <pre className="text-[10px] font-mono bg-stone-50 border border-stone-200 p-2 max-h-32 overflow-auto whitespace-pre-wrap">{safeStringify(nodeRun.input)}</pre>
              <pre className="text-[10px] font-mono bg-stone-50 border border-stone-200 p-2 max-h-32 overflow-auto whitespace-pre-wrap">{safeStringify(nodeRun.output)}</pre>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

function TestRunPanel({
  testPayload, setTestPayload, outcome, error,
}: { testPayload: string; setTestPayload: (s: string) => void; outcome: NodeRunOutcome | null; error: string | null }) {
  return (
    <div className="p-3 text-[12px] space-y-3" data-testid="panel-test-run">
      <div>
        <Label>Sample-payload (JSON)</Label>
        <textarea
          value={testPayload}
          onChange={(e) => setTestPayload(e.target.value)}
          className="w-full border border-stone-300 px-2 py-1 font-mono text-[11px] h-32"
          data-testid="textarea-test-payload"
        />
        <div className="text-[10px] text-stone-500 mt-1">{"Trykk «Test-kjør» øverst for å kjøre dry-run."}</div>
      </div>

      {error && (
        <div className="p-2 border border-rose-200 bg-rose-50 text-rose-800 text-[11px]">{error}</div>
      )}

      {outcome && (
        <div className="space-y-2">
          <div className="text-[11px]">
            Resultat: <strong>{outcome.status}</strong> · {outcome.durationMs ?? "—"} ms ·{" "}
            {outcome.nodeRuns.length} noder
          </div>
          {outcome.errorMessage && (
            <div className="p-2 border border-rose-200 bg-rose-50 text-rose-800 font-mono text-[11px] whitespace-pre-wrap">
              {outcome.errorMessage}
            </div>
          )}
          <div className="space-y-1">
            {outcome.nodeRuns.map((nr) => (
              <details key={nr.nodeId} className="border border-stone-200" data-testid={`test-node-${nr.nodeId}`}>
                <summary className="px-2 py-1 cursor-pointer flex items-center justify-between">
                  <span className="truncate">{nr.nodeLabel ?? nr.nodeId}</span>
                  <span className={`text-[10px] ${nr.status === "failed" ? "text-rose-700" : nr.status === "completed" ? "text-emerald-700" : "text-stone-600"}`}>
                    {nr.status}
                  </span>
                </summary>
                <pre className="text-[10px] font-mono bg-stone-50 p-2 max-h-32 overflow-auto whitespace-pre-wrap">{safeStringify(nr.output)}</pre>
              </details>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Task #2114 — config-panel for "Segment-medlemskap endret"-trigger.
// Henter segment-listen fra /api/admin/segments og lar admin velge
// målsegment (req.), kildesegment (valg.) og retning (in/out/both).
interface SegmentLite { id: string; name: string }

function SegmentMembershipTriggerConfig({
  data, onChange,
}: { data: WfNodeData; onChange: (patch: Partial<WfNodeData>) => void }) {
  const segments = useQuery<SegmentLite[]>({
    queryKey: ["/api/admin/segments"],
  });
  const targetId = (data.targetSegmentId as string | undefined) ?? "";
  const sourceId = (data.sourceSegmentId as string | undefined) ?? "";
  const direction = (data.direction as string | undefined) ?? "in";
  const opts = segments.data ?? [];

  return (
    <div className="space-y-3 border-t border-stone-200 pt-3" data-testid="panel-trigger-segment-membership">
      <div>
        <Label>Mål-segment</Label>
        <select
          value={targetId}
          onChange={(e) => onChange({ targetSegmentId: e.target.value || undefined })}
          className="w-full border border-stone-300 px-2 py-1"
          data-testid="select-target-segment"
        >
          <option value="">— velg segment —</option>
          {opts.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </div>
      <div>
        <Label>Kilde-segment (valgfritt)</Label>
        <select
          value={sourceId}
          onChange={(e) => onChange({ sourceSegmentId: e.target.value || undefined })}
          className="w-full border border-stone-300 px-2 py-1"
          data-testid="select-source-segment"
        >
          <option value="">— ingen —</option>
          {opts.filter((s) => s.id !== targetId).map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <div className="text-[11px] text-stone-500 mt-1">
          {"Hvis satt: kjør kun når kunden også er medlem av kilde-segmentet."}
        </div>
      </div>
      <div>
        <Label>Retning</Label>
        <select
          value={direction}
          onChange={(e) => onChange({ direction: e.target.value })}
          className="w-full border border-stone-300 px-2 py-1"
          data-testid="select-direction"
        >
          <option value="in">{"Inn (entered)"}</option>
          <option value="out">{"Ut (exited)"}</option>
          <option value="both">{"Begge"}</option>
        </select>
      </div>
      {segments.isLoading && (
        <div className="text-[11px] text-stone-500" data-testid="text-segments-loading">{"Laster segmenter…"}</div>
      )}
      {segments.isError && (
        <div className="text-[11px] text-rose-600" data-testid="text-segments-error">{"Kunne ikke hente segmenter."}</div>
      )}
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">{children}</div>;
}

function FieldRow({
  label, value, onChange, placeholder, testId,
}: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; testId: string }) {
  return (
    <div>
      <Label>{label}</Label>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full border border-stone-300 px-2 py-1"
        data-testid={testId}
      />
    </div>
  );
}
