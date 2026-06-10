// Task #452 — General-purpose flow-bygger for Marked-huben.
// Erstatter den tidligere mockup-versjonen. Støtter blokkene:
// Trigger, Vent, Betingelse, E-post, SMS, Push, Splitt, Slutt.
// Lagrer/leser via /api/admin/marketing/flows og bumper versjon ved aktivering.
import { useEffect, useMemo, useState } from "react";
import { adminModulesApi, useMarketingFlow, type MarketingFlowRow } from "@/hooks/useAdminApi";
import { CrossFrontPublishDialog, CrossFrontSyncIndicator } from "@/components/admin/CrossFrontPublishDialog";
import { useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
type BlockKind = "trigger" | "vent" | "betingelse" | "epost" | "sms" | "push" | "splitt" | "slutt";

type FlowNode = {
  id: string;
  kind: BlockKind;
  title: string;
  config: Record<string, unknown>;
};

type FlowDefinition = { nodes: FlowNode[]; edges?: Array<{ from: string; to: string }> };

const BLOCK_META: Record<BlockKind, { ikon: string; label: string; tone: string }> = {
  trigger: { ikon: "◉", label: "Trigger", tone: "bg-violet-100 text-violet-700" },
  vent: { ikon: "◐", label: "Vent", tone: "bg-amber-100 text-amber-700" },
  betingelse: { ikon: "◇", label: "Betingelse", tone: "bg-sky-100 text-sky-700" },
  epost: { ikon: "✉", label: "E-post", tone: "bg-pink-100 text-pink-700" },
  sms: { ikon: "◇", label: "SMS", tone: "bg-emerald-100 text-emerald-700" },
  push: { ikon: "✦", label: "Push", tone: "bg-indigo-100 text-indigo-700" },
  splitt: { ikon: "◔", label: "Splitt A/B", tone: "bg-orange-100 text-orange-700" },
  slutt: { ikon: "■", label: "Slutt", tone: "bg-slate-200 text-slate-700" },
};

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function defaultDefinition(): FlowDefinition {
  return {
    nodes: [
      { id: uid(), kind: "trigger", title: "Ny abonnent registrert", config: { event: "subscriber.created" } },
      { id: uid(), kind: "epost", title: "Velkomst-e-post", config: { subject: "Velkommen til Ditt Produkt", template: "" } },
      { id: uid(), kind: "vent", title: "Vent 2 dager", config: { delayHours: 48 } },
      { id: uid(), kind: "slutt", title: "Slutt", config: {} },
    ],
  };
}

function fromExisting(flow: MarketingFlowRow): FlowDefinition {
  const def = flow.definition as FlowDefinition | null | undefined;
  if (!def || !Array.isArray(def.nodes) || def.nodes.length === 0) return defaultDefinition();
  return { nodes: def.nodes as FlowNode[], edges: def.edges as FlowDefinition["edges"] };
}

function inferChannels(nodes: FlowNode[]): string[] {
  const set = new Set<string>();
  for (const n of nodes) {
    if (n.kind === "epost") set.add("email");
    if (n.kind === "sms") set.add("sms");
    if (n.kind === "push") set.add("push");
  }
  if (set.size === 0) set.add("email");
  return Array.from(set);
}

function NodeCard({
  node,
  selected,
  onSelect,
  onDragStart,
  onDragOver,
  onDrop,
  onRemove,
}: {
  node: FlowNode;
  selected: boolean;
  onSelect: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onRemove: () => void;
}) {
  const meta = BLOCK_META[node.kind];
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={onSelect}
      className={`bg-white border rounded-lg px-4 py-3 w-72 cursor-grab active:cursor-grabbing transition ${
        selected ? "border-violet-500 ring-2 ring-violet-200" : "border-slate-200 hover:border-slate-300"
      }`}
      data-testid={`node-${node.id}`}
    >
      <div className="flex items-center gap-2">
        <span className={`inline-grid place-items-center w-7 h-7 rounded-md text-sm ${meta.tone}`}>{meta.ikon}</span>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">{meta.label}</div>
          <div className="text-[13px] font-medium text-slate-800 truncate">{node.title}</div>
        </div>
        {node.kind !== "trigger" && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="text-xs text-slate-400 hover:text-rose-600 px-1"
            data-testid={`btn-remove-node-${node.id}`}
            title="Fjern blokk"
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}

function Connector() {
  return (
    <div className="flex justify-center" aria-hidden>
      <div className="w-px h-6 bg-slate-300" />
    </div>
  );
}

function Sidebar({
  node,
  flowName,
  onChange,
  onAddBlock,
}: {
  node: FlowNode | null;
  flowName: string;
  onChange: (patch: Partial<FlowNode>) => void;
  onAddBlock: (kind: BlockKind) => void;
}) {
  return (
    <aside className="col-span-3 border-l border-slate-200 bg-white p-5 space-y-4 min-h-[calc(100vh-57px)]">
      <div>
        <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Flow</div>
        <div className="text-sm font-semibold text-slate-900">{flowName}</div>
      </div>

      <div>
        <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Legg til blokk</div>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(BLOCK_META) as BlockKind[]).filter((k) => k !== "trigger").map((k) => (
            <button
              key={k}
              onClick={() => onAddBlock(k)}
              className="text-[11px] border border-slate-200 rounded-md px-2 py-1.5 hover:bg-slate-50 text-left flex items-center gap-1.5"
              data-testid={`btn-add-${k}`}
            >
              <span className={`inline-grid place-items-center w-5 h-5 rounded ${BLOCK_META[k].tone} text-[10px]`}>{BLOCK_META[k].ikon}</span>
              {BLOCK_META[k].label}
            </button>
          ))}
        </div>
      </div>

      {node ? (
        <div className="pt-3 border-t border-slate-200 space-y-3">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">Valgt blokk</div>
          <div>
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">Tittel</label>
            <input
              type="text"
              value={node.title}
              onChange={(e) => onChange({ title: e.target.value })}
              className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
              data-testid="input-node-title"
            />
          </div>
          {node.kind === "vent" && (
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase">Vent (timer)</label>
              <input
                type="number"
                min={0}
                value={Number(node.config.delayHours ?? 0)}
                onChange={(e) => onChange({ config: { ...node.config, delayHours: Number(e.target.value) } })}
                className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                data-testid="input-node-delay"
              />
            </div>
          )}
          {node.kind === "betingelse" && (
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase">{"Vilkår"}</label>
              <input
                type="text"
                value={String(node.config.expression ?? "")}
                onChange={(e) => onChange({ config: { ...node.config, expression: e.target.value } })}
                placeholder="f.eks. har_kjopt == true"
                className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                data-testid="input-node-condition"
              />
            </div>
          )}
          {node.kind === "epost" && (
            <>
              <div>
                <label className="text-[10px] tracking-wider text-slate-500 uppercase">Emne</label>
                <input
                  type="text"
                  value={String(node.config.subject ?? "")}
                  onChange={(e) => onChange({ config: { ...node.config, subject: e.target.value } })}
                  className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                  data-testid="input-node-subject"
                />
              </div>
              <div>
                <label className="text-[10px] tracking-wider text-slate-500 uppercase">Mal-navn</label>
                <input
                  type="text"
                  value={String(node.config.template ?? "")}
                  onChange={(e) => onChange({ config: { ...node.config, template: e.target.value } })}
                  className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                  data-testid="input-node-template"
                />
              </div>
            </>
          )}
          {node.kind === "sms" && (
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase">Tekst</label>
              <textarea
                value={String(node.config.body ?? "")}
                onChange={(e) => onChange({ config: { ...node.config, body: e.target.value } })}
                rows={3}
                className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                data-testid="input-node-sms-body"
              />
            </div>
          )}
          {node.kind === "push" && (
            <>
              <div>
                <label className="text-[10px] tracking-wider text-slate-500 uppercase">Push-tittel</label>
                <input
                  type="text"
                  value={String(node.config.title ?? "")}
                  onChange={(e) => onChange({ config: { ...node.config, title: e.target.value } })}
                  className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                  data-testid="input-node-push-title"
                />
              </div>
              <div>
                <label className="text-[10px] tracking-wider text-slate-500 uppercase">Push-tekst</label>
                <textarea
                  value={String(node.config.body ?? "")}
                  onChange={(e) => onChange({ config: { ...node.config, body: e.target.value } })}
                  rows={2}
                  className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                  data-testid="input-node-push-body"
                />
              </div>
              <div>
                <label className="text-[10px] tracking-wider text-slate-500 uppercase">Lenke</label>
                <input
                  type="text"
                  value={String(node.config.url ?? "")}
                  onChange={(e) => onChange({ config: { ...node.config, url: e.target.value } })}
                  className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                  data-testid="input-node-push-url"
                />
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="pt-3 border-t border-slate-200 text-[12px] text-slate-500">{"Velg en blokk for å redigere."}</div>
      )}
    </aside>
  );
}

export default function EpostFlowBygger() {
  const { toast } = useToast();
  const params = new URLSearchParams(window.location.search);
  const flowId = params.get("id");
  const flowQuery = useMarketingFlow(flowId);

  const [definition, setDefinition] = useState<FlowDefinition>(defaultDefinition());
  const [name, setName] = useState<string>("Nytt flow");
  const [description, setDescription] = useState<string>("");
  const [trigger, setTrigger] = useState<string>("manual");
  const [status, setStatus] = useState<string>("draft");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(flowId);
  const [busy, setBusy] = useState<"save" | "activate" | "test" | null>(null);
  // Task #2116 — Cross-front-publisering for meldings-flyt.
  const [crossFrontOpen, setCrossFrontOpen] = useState(false);
  const [currentFrontId, setCurrentFrontId] = useState<string | null>(null);

  // Front-liste brukes av CrossFrontSyncIndicator for å oversette
  // front-id'er til lesbare navn i «Synket fra»-merket og kopi-listen.
  const frontsQuery = useQuery<Array<{ id: string; slug: string; name: string }>>({
    queryKey: ["/api/admin/cross-front/fronts"],
    queryFn: async () => {
      const r = await fetch("/api/admin/cross-front/fronts", { credentials: "include" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    enabled: !!savedId,
  });

  // Last inn eksisterende flow.
  useEffect(() => {
    if (flowQuery.data) {
      const f = flowQuery.data;
      setName(f.name);
      setDescription(f.description ?? "");
      setTrigger(f.trigger);
      setStatus(f.status);
      setDefinition(fromExisting(f));
      setSavedId(f.id);
      setCurrentFrontId(f.frontId ?? null);
    }
  }, [flowQuery.data]);

  const dragId = useMemo<{ current: string | null }>(() => ({ current: null }), []);

  const selected = useMemo(
    () => definition.nodes.find((n) => n.id === selectedId) ?? null,
    [definition.nodes, selectedId],
  );

  function reorder(fromId: string, toId: string) {
    if (fromId === toId) return;
    setDefinition((prev) => {
      const arr = [...prev.nodes];
      const fromIdx = arr.findIndex((n) => n.id === fromId);
      const toIdx = arr.findIndex((n) => n.id === toId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      // Trigger holdes alltid på toppen.
      if (arr[fromIdx].kind === "trigger" || arr[toIdx].kind === "trigger") return prev;
      const [item] = arr.splice(fromIdx, 1);
      arr.splice(toIdx, 0, item);
      return { ...prev, nodes: arr };
    });
  }

  function addBlock(kind: BlockKind) {
    setDefinition((prev) => {
      const node: FlowNode = {
        id: uid(),
        kind,
        title: BLOCK_META[kind].label,
        config: {},
      };
      // Plasser nye blokker rett før eventuell sluttblokk.
      const idx = prev.nodes.findIndex((n) => n.kind === "slutt");
      const arr = [...prev.nodes];
      if (idx >= 0) arr.splice(idx, 0, node);
      else arr.push(node);
      return { ...prev, nodes: arr };
    });
  }

  function removeNode(id: string) {
    setDefinition((prev) => ({ ...prev, nodes: prev.nodes.filter((n) => n.id !== id) }));
    if (selectedId === id) setSelectedId(null);
  }

  function patchSelected(patch: Partial<FlowNode>) {
    if (!selected) return;
    setDefinition((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === selected.id ? { ...n, ...patch } : n)),
    }));
  }

  async function persist(activate: boolean) {
    setBusy(activate ? "activate" : "save");
    try {
      const channels = inferChannels(definition.nodes);
      const payload = {
        name,
        description: description || null,
        trigger,
        channels,
        definition,
        status: activate ? "active" : "draft",
        isActive: activate,
      };
      const saved = savedId
        ? await adminModulesApi.updateMarketingFlow(savedId, payload)
        : await adminModulesApi.createMarketingFlow(payload);
      setSavedId(saved.id);
      setStatus(saved.status);
      // Task #2116 — Sørg for at vi fanger frontId fra backend etter
      // første create, slik at cross-front-dialogen filtrerer ut samme
      // front umiddelbart uten en ekstra refetch.
      setCurrentFrontId(saved.frontId ?? null);
      toast({ title: activate ? "Flow aktivert" : "Lagret som utkast", description: `Versjon ${saved.version}` });
    } catch (err) {
      toast({
        title: "Lagring feilet",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button
            onClick={() => window.history.back()}
            className="text-sm text-slate-600 hover:text-slate-900"
            data-testid="btn-tilbake-flows"
          >
            {"Tilbake"}
          </button>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="text-sm font-semibold text-slate-900 border border-transparent hover:border-slate-200 focus:border-slate-300 rounded px-2 py-1 focus:outline-none w-80"
            data-testid="input-flow-navn"
          />
          <span className="inline-flex items-center gap-1.5 text-[10px] tracking-wider font-semibold uppercase bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">
            <span className={`w-1.5 h-1.5 rounded-full ${status === "active" ? "bg-emerald-500" : "bg-slate-500"}`} />
            {status === "active" ? "Aktiv" : "Utkast"}
          </span>
          <select
            value={trigger}
            onChange={(e) => setTrigger(e.target.value)}
            className="text-[12px] border border-slate-200 rounded px-2 py-1"
            data-testid="select-trigger"
          >
            <option value="manual">Manuell trigger</option>
            <option value="subscriber.created">Ny abonnent</option>
            <option value="order.completed">{"Ordre fullført"}</option>
            <option value="order.delivered">Ordre levert</option>
            <option value="cart.abandoned">Forlatt handlekurv</option>
            <option value="subscription.cancelled">Abonnement kansellert (win-back)</option>
            <option value="review.approved">Anmeldelse godkjent</option>
            <option value="schedule">Planlagt</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button
            disabled={!!busy}
            onClick={() => persist(false)}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-lagre-flow"
          >
            {busy === "save" ? "Lagrer …" : "Lagre utkast"}
          </button>
          <button
            disabled={!savedId}
            onClick={() => setCrossFrontOpen(true)}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            title={savedId ? undefined : "Lagre flow-en før du publiserer til andre fronts"}
            data-testid="btn-publiser-flow-fronts"
          >
            {"Publiser til andre fronts"}
          </button>
          <button
            disabled={!!busy}
            onClick={() => persist(true)}
            className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
            data-testid="btn-aktiver-flow"
          >
            {busy === "activate" ? "Aktiverer …" : "Aktiver"}
          </button>
        </div>
      </div>

      {savedId && (
        <>
          <div className="border-b border-slate-200 bg-white px-6 py-3">
            <CrossFrontSyncIndicator
              entityType="flow"
              entityId={savedId}
              currentFrontId={currentFrontId}
              fronts={frontsQuery.data}
              onOpenPublishDialog={() => setCrossFrontOpen(true)}
            />
          </div>
          <CrossFrontPublishDialog
            open={crossFrontOpen}
            onClose={() => setCrossFrontOpen(false)}
            entityType="flow"
            entityId={savedId}
            currentFrontId={currentFrontId}
            defaults={{ name }}
          />
        </>
      )}

      <div className="grid grid-cols-12 gap-0">
        <div
          className="col-span-9 p-8 min-h-[calc(100vh-57px)] bg-[radial-gradient(circle,_#e2e8f0_1px,_transparent_1px)] [background-size:24px_24px]"
          data-testid="canvas-flow"
        >
          <div className="flex flex-col items-center space-y-0 max-w-3xl mx-auto">
            {definition.nodes.map((node, idx) => (
              <div key={node.id} className="contents">
                <NodeCard
                  node={node}
                  selected={selectedId === node.id}
                  onSelect={() => setSelectedId(node.id)}
                  onDragStart={(e) => {
                    dragId.current = node.id;
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = dragId.current;
                    if (from) reorder(from, node.id);
                    dragId.current = null;
                  }}
                  onRemove={() => removeNode(node.id)}
                />
                {idx < definition.nodes.length - 1 && <Connector />}
              </div>
            ))}
            {definition.nodes.length === 0 && (
              <div className="text-sm text-slate-500 border border-dashed border-slate-300 rounded-md px-6 py-12">
                {"Ingen blokker enda — legg til via panelet til høyre."}
              </div>
            )}
          </div>
        </div>
        <Sidebar
          node={selected}
          flowName={name}
          onChange={patchSelected}
          onAddBlock={addBlock}
        />
      </div>
    </div>
  );
}
