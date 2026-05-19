// Task #2300 — CDP segmenter (liste + opprett/rediger).
// Task #2761 — Drag-drop reordering av filtre + prediction-filter
// (churn/clv/next_purchase/best_channel/best_send_time som segment-vilkår).
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  arrayMove,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

interface CdpSegment {
  id: string;
  name: string;
  description: string | null;
  definition: SegmentDefinition;
  memberCount: number;
  lastBuiltAt: string | null;
  status: string;
  updatedAt: string;
}

type PredictionModel = "churn" | "clv" | "next_purchase" | "best_channel" | "best_send_time";

type LeafFilter =
  | { kind: "trait"; key: string; op: "exists" | "missing" | "eq" | "neq" | "contains"; value?: string | number | boolean }
  | { kind: "computed"; key: string; op: "eq" | "neq" | "gte" | "lte" | "exists"; value?: string | number | boolean }
  | { kind: "event"; eventName: string; op: "performed" | "not_performed" | "count_gte" | "count_lte"; value?: number; withinDays?: number }
  | { kind: "prediction"; model: PredictionModel; op: "gte" | "lte" | "eq" | "neq" | "exists"; value?: string | number };

interface SegmentDefinition {
  op: "and" | "or";
  filters: (LeafFilter | SegmentDefinition)[];
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return res.json() as Promise<T>;
}

const EMPTY_DEF: SegmentDefinition = {
  op: "and",
  filters: [{ kind: "event", eventName: "order_placed", op: "performed" }],
};

export default function CdpSegmenter() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["cdp-segments"],
    queryFn: () => fetchJson<{ segments: CdpSegment[] }>("/api/admin/cdp/segments"),
  });
  const [editing, setEditing] = useState<CdpSegment | "new" | null>(null);

  const rebuildAll = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/cdp/segments/rebuild-all", {});
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cdp-segments"] }),
  });

  const backfill = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/cdp/backfill", { batchSize: 1000 });
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cdp-segments"] }),
  });

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 16, gap: 12 }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>CDP — Segmenter</h1>
        <button
          data-testid="button-backfill"
          onClick={() => backfill.mutate()}
          disabled={backfill.isPending}
          style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}
        >
          {backfill.isPending ? "Backfiller…" : "Backfill fra kunder"}
        </button>
        <button
          data-testid="button-rebuild-all"
          onClick={() => rebuildAll.mutate()}
          disabled={rebuildAll.isPending}
          style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}
        >
          {rebuildAll.isPending ? "Bygger…" : "Bygg alle segmenter"}
        </button>
        <button
          data-testid="button-new-segment"
          onClick={() => setEditing("new")}
          style={{ padding: "6px 12px", background: "#d4af37", color: "#000", border: "none", borderRadius: 4, cursor: "pointer", fontWeight: 600 }}
        >
          + Nytt segment
        </button>
      </div>

      {editing && (
        <SegmentEditor
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            qc.invalidateQueries({ queryKey: ["cdp-segments"] });
          }}
        />
      )}

      <div style={{ marginTop: 16 }}>
        {list.isLoading && <div>Laster…</div>}
        {list.data?.segments.map((s) => (
          <div
            key={s.id}
            data-testid={`row-segment-${s.id}`}
            style={{ padding: 12, marginBottom: 8, background: "#161616", border: "1px solid #2a2a2a", borderRadius: 6, display: "flex", alignItems: "center", gap: 12 }}
          >
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{s.name}</div>
              {s.description && <div style={{ fontSize: 12, color: "#aaa" }}>{s.description}</div>}
              <div style={{ fontSize: 11, color: "#666", marginTop: 2 }}>
                {s.memberCount} medlemmer{s.lastBuiltAt && <> · sist bygget {new Date(s.lastBuiltAt).toLocaleString()}</>}
              </div>
            </div>
            <ExportSegmentButton segmentId={s.id} segmentName={s.name} />
            <button onClick={() => setEditing(s)} style={{ padding: "4px 10px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>
              Rediger
            </button>
          </div>
        ))}
        {list.data?.segments.length === 0 && <div style={{ color: "#888" }}>Ingen segmenter ennå.</div>}
      </div>
    </div>
  );
}

// Task #2440 — "Eksporter"-knapp pr. segment.
//
// Henter destinasjoner koblet til segmentet, viser dem i en panel, og
// trigger manuell sync mot ALLE i ett klikk via /export. Hver kjøring
// blir audit-logget i `cdp_destination_syncs.triggered_by_user_id`.
interface SegmentDestination {
  id: string; name: string; type: string; status: string;
  syncFrequency: string; lastSyncAt: string | null; lastSyncStatus: string | null;
}
interface ExportResult {
  destinationId: string; name: string; status: string; syncId?: string; error?: string;
}
function ExportSegmentButton({ segmentId, segmentName }: { segmentId: string; segmentName: string }) {
  const [open, setOpen] = useState(false);
  const [destinations, setDestinations] = useState<SegmentDestination[] | null>(null);
  const [results, setResults] = useState<ExportResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadDestinations() {
    setLoading(true); setError(null);
    try {
      const res = await apiRequest("GET", `/api/admin/cdp/segments/${segmentId}/destinations`);
      const json = (await res.json()) as { destinations: SegmentDestination[] };
      setDestinations(json.destinations);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function runExport() {
    setLoading(true); setError(null); setResults(null);
    try {
      const res = await apiRequest("POST", `/api/admin/cdp/segments/${segmentId}/export`, {});
      const json = (await res.json()) as { results: ExportResult[] };
      setResults(json.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        data-testid={`button-export-segment-${segmentId}`}
        onClick={() => { setOpen(true); void loadDestinations(); }}
        style={{ padding: "4px 10px", background: "#d4af37", color: "#000", border: "1px solid #b08e1e", borderRadius: 4, cursor: "pointer", fontWeight: 600 }}
      >
        Eksporter
      </button>
      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: "#0f0f0f", border: "1px solid #2a2a2a", borderRadius: 8, padding: 20, width: 560, maxHeight: "80vh", overflow: "auto", color: "#eee" }}
          >
            <h2 style={{ fontSize: 18, marginBottom: 4 }}>Eksporter «{segmentName}»</h2>
            <p style={{ fontSize: 12, color: "#888", marginBottom: 16 }}>
              Trigger manuell synkronisering mot alle aktive destinasjoner som er koblet til segmentet. Resultatet logges i audit-trail.
            </p>
            {error && <div style={{ padding: 10, background: "#3b1a1a", border: "1px solid #6b2a2a", borderRadius: 4, marginBottom: 12, fontSize: 12 }}>{error}</div>}
            {loading && <div style={{ color: "#888", fontSize: 12 }}>Henter…</div>}
            {!loading && destinations && destinations.length === 0 && (
              <div style={{ padding: 12, background: "#161616", border: "1px dashed #333", borderRadius: 4, fontSize: 12, color: "#aaa" }}>
                Ingen destinasjoner er koblet til dette segmentet ennå. Opprett en på <a href="/admin/marked/cdp-destinasjoner" style={{ color: "#d4af37" }}>CDP-destinasjoner</a>.
              </div>
            )}
            {!loading && destinations && destinations.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                {destinations.map((d) => (
                  <div key={d.id} data-testid={`row-export-dest-${d.id}`} style={{ padding: "8px 10px", background: "#161616", border: "1px solid #2a2a2a", borderRadius: 4, marginBottom: 6, fontSize: 12 }}>
                    <div style={{ display: "flex", gap: 8 }}>
                      <span style={{ flex: 1, fontWeight: 600 }}>{d.name}</span>
                      <span style={{ color: "#888" }}>{d.type}</span>
                      <span style={{ color: d.status === "active" ? "#7fbf7f" : "#bf7f7f" }}>{d.status}</span>
                    </div>
                    <div style={{ color: "#666", marginTop: 2 }}>
                      Frekvens: {d.syncFrequency} · Sist sync: {d.lastSyncAt ? new Date(d.lastSyncAt).toLocaleString() : "aldri"} {d.lastSyncStatus && `(${d.lastSyncStatus})`}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {results && (
              <div style={{ marginBottom: 16 }}>
                <h3 style={{ fontSize: 13, color: "#aaa", marginBottom: 6 }}>Resultat</h3>
                {results.map((r) => (
                  <div key={r.destinationId} data-testid={`row-export-result-${r.destinationId}`} style={{ padding: "6px 10px", background: "#161616", border: "1px solid #2a2a2a", borderRadius: 4, marginBottom: 4, fontSize: 12 }}>
                    <span style={{ flex: 1 }}>{r.name}</span> — <span style={{ color: r.status === "success" || r.status === "partial" ? "#7fbf7f" : "#bf7f7f" }}>{r.status}</span>
                    {r.error && <span style={{ color: "#bf7f7f", marginLeft: 8 }}>{r.error}</span>}
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => setOpen(false)} style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>Lukk</button>
              <button
                data-testid="button-confirm-export"
                disabled={loading || !destinations || destinations.length === 0}
                onClick={() => void runExport()}
                style={{ padding: "6px 12px", background: "#d4af37", color: "#000", border: "1px solid #b08e1e", borderRadius: 4, cursor: "pointer", fontWeight: 600, opacity: loading || !destinations || destinations.length === 0 ? 0.5 : 1 }}
              >
                {results ? "Eksporter på nytt" : "Synk nå"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SegmentEditor({ initial, onClose, onSaved }: { initial: CdpSegment | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [definition, setDefinition] = useState<SegmentDefinition>(initial?.definition ?? EMPTY_DEF);
  const [previewCount, setPreviewCount] = useState<number | null>(null);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = { name, description, definition };
      const url = initial ? `/api/admin/cdp/segments/${initial.id}` : "/api/admin/cdp/segments";
      const method = initial ? "PUT" : "POST";
      const res = await apiRequest(method, url, body);
      return res.json();
    },
    onSuccess: () => onSaved(),
  });

  const previewMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/cdp/segments/preview-count", { definition });
      return (await res.json()) as { count: number };
    },
    onSuccess: (data) => setPreviewCount(data.count),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!initial) return;
      const res = await apiRequest("DELETE", `/api/admin/cdp/segments/${initial.id}`);
      return res.json();
    },
    onSuccess: () => onSaved(),
  });

  return (
    <div style={{ padding: 16, background: "#1a1a1a", border: "1px solid #d4af37", borderRadius: 8, marginBottom: 16 }}>
      <h3 style={{ fontSize: 16, marginBottom: 12 }}>{initial ? "Rediger segment" : "Nytt segment"}</h3>
      <input
        data-testid="input-segment-name"
        placeholder="Navn"
        value={name}
        onChange={(e) => setName(e.target.value)}
        style={{ width: "100%", padding: 8, marginBottom: 8, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4 }}
      />
      <textarea
        data-testid="input-segment-description"
        placeholder="Beskrivelse (valgfri)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        style={{ width: "100%", padding: 8, marginBottom: 12, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4, minHeight: 60 }}
      />
      <FilterTreeEditor node={definition} onChange={setDefinition} />

      <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center" }}>
        <button
          data-testid="button-preview-count"
          onClick={() => previewMutation.mutate()}
          disabled={previewMutation.isPending}
          style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}
        >
          {previewMutation.isPending ? "Teller…" : "Forhåndsvis antall"}
        </button>
        {previewCount !== null && (
          <span data-testid="text-preview-count" style={{ color: "#d4af37", fontWeight: 600 }}>
            {previewCount} treff
          </span>
        )}
        <div style={{ flex: 1 }} />
        {initial && (
          <button
            data-testid="button-delete-segment"
            onClick={() => { if (confirm("Slette segmentet?")) deleteMutation.mutate(); }}
            style={{ padding: "6px 12px", background: "#8b1e3f", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}
          >
            Slett
          </button>
        )}
        <button onClick={onClose} style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>
          Avbryt
        </button>
        <button
          data-testid="button-save-segment"
          onClick={() => saveMutation.mutate()}
          disabled={!name.trim() || saveMutation.isPending}
          style={{ padding: "6px 12px", background: "#d4af37", color: "#000", border: "none", borderRadius: 4, cursor: "pointer", fontWeight: 600 }}
        >
          {saveMutation.isPending ? "Lagrer…" : "Lagre"}
        </button>
      </div>
      {saveMutation.isError && <div style={{ color: "#f88", marginTop: 6 }}>Lagring feilet.</div>}
    </div>
  );
}

// Stabil drag-handle pr. rad. `useState`-genererte ID-er overlever
// reorder uten å trigge React-rekonsiliering på feil rad.
let __filterRowSeq = 0;
function nextRowId(): string {
  __filterRowSeq += 1;
  return `frow-${__filterRowSeq}`;
}

function FilterTreeEditor({ node, onChange }: { node: SegmentDefinition; onChange: (n: SegmentDefinition) => void }) {
  // Pakker hvert filter i { id, value } slik at @dnd-kit kan reordere stabilt
  // selv om innholdet endrer seg under redigering.
  const [rows, setRows] = useState<Array<{ id: string; value: LeafFilter | SegmentDefinition }>>(
    () => node.filters.map((f) => ({ id: nextRowId(), value: f })),
  );

  // Sync inn dersom parent erstatter hele node (f.eks. ny segment-redigering).
  if (rows.length !== node.filters.length) {
    // Tilbakestill når antall endrer seg utenfra (sjeldent — kun ved load).
    setRows(node.filters.map((f) => ({ id: nextRowId(), value: f })));
  }

  const commit = (next: Array<{ id: string; value: LeafFilter | SegmentDefinition }>) => {
    setRows(next);
    onChange({ ...node, filters: next.map((r) => r.value) });
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIdx = rows.findIndex((r) => r.id === active.id);
    const newIdx = rows.findIndex((r) => r.id === over.id);
    if (oldIdx === -1 || newIdx === -1) return;
    commit(arrayMove(rows, oldIdx, newIdx));
  };

  const update = (id: string, value: LeafFilter | SegmentDefinition) =>
    commit(rows.map((r) => (r.id === id ? { ...r, value } : r)));
  const remove = (id: string) => commit(rows.filter((r) => r.id !== id));
  const addLeaf = () => commit([...rows, { id: nextRowId(), value: { kind: "trait", key: "primaryEmail", op: "exists" } }]);
  const addEvent = () => commit([...rows, { id: nextRowId(), value: { kind: "event", eventName: "order_placed", op: "performed" } }]);
  const addComputed = () => commit([...rows, { id: nextRowId(), value: { kind: "computed", key: "rfmSegment", op: "eq", value: "champions" } }]);
  const addPrediction = () => commit([...rows, { id: nextRowId(), value: { kind: "prediction", model: "churn", op: "gte", value: 7000 } }]);

  return (
    <div style={{ padding: 10, background: "#0e0e0e", border: "1px solid #2a2a2a", borderRadius: 6 }}>
      <div style={{ marginBottom: 8 }}>
        Kombiner med:{" "}
        <select value={node.op} onChange={(e) => onChange({ ...node, op: e.target.value as "and" | "or" })} style={{ background: "#111", color: "#eee", border: "1px solid #444", padding: 4 }}>
          <option value="and">OG (alle må stemme)</option>
          <option value="or">ELLER (én må stemme)</option>
        </select>
        <span style={{ marginLeft: 12, fontSize: 11, color: "#666" }}>Dra håndtaket (⋮⋮) for å endre rekkefølge.</span>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
          {rows.map((r) => (
            <SortableFilterRow
              key={r.id}
              id={r.id}
              row={r.value}
              onChange={(v) => update(r.id, v)}
              onRemove={() => remove(r.id)}
            />
          ))}
        </SortableContext>
      </DndContext>
      <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
        <button data-testid="button-add-trait" onClick={addLeaf} style={btnStyle}>+ Trait-filter</button>
        <button data-testid="button-add-event" onClick={addEvent} style={btnStyle}>+ Event-filter</button>
        <button data-testid="button-add-computed" onClick={addComputed} style={btnStyle}>+ Beregnet attributt</button>
        <button data-testid="button-add-prediction" onClick={addPrediction} style={btnStyle}>+ Prediksjon</button>
      </div>
    </div>
  );
}

function SortableFilterRow({
  id, row, onChange, onRemove,
}: {
  id: string;
  row: LeafFilter | SegmentDefinition;
  onChange: (v: LeafFilter | SegmentDefinition) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    marginBottom: 6,
    padding: 8,
    background: isDragging ? "#1f1f1f" : "#161616",
    borderRadius: 4,
    border: isDragging ? "1px solid #d4af37" : "1px solid transparent",
    display: "flex",
    gap: 6,
    alignItems: "center",
    flexWrap: "wrap",
  };
  return (
    <div ref={setNodeRef} style={style} data-testid={`row-filter-${id}`}>
      <span
        {...attributes}
        {...listeners}
        data-testid={`drag-handle-${id}`}
        style={{ cursor: "grab", color: "#666", padding: "0 6px", fontSize: 16, userSelect: "none" }}
        title="Dra for å endre rekkefølge"
      >
        ⋮⋮
      </span>
      {"kind" in row
        ? <LeafEditor leaf={row} onChange={(x) => onChange(x)} />
        : <div style={{ width: "100%" }}><FilterTreeEditor node={row} onChange={(x) => onChange(x)} /></div>}
      <button onClick={onRemove} style={{ marginLeft: "auto", padding: "2px 8px", background: "#222", color: "#f88", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>
        ×
      </button>
    </div>
  );
}

const btnStyle = { padding: "4px 8px", background: "#1d1d1d", color: "#d4af37", border: "1px solid #444", borderRadius: 4, cursor: "pointer", fontSize: 12 };

function LeafEditor({ leaf, onChange }: { leaf: LeafFilter; onChange: (l: LeafFilter) => void }) {
  if (leaf.kind === "trait") {
    return (
      <>
        <span style={{ color: "#aaa" }}>Trait</span>
        <input value={leaf.key} onChange={(e) => onChange({ ...leaf, key: e.target.value })} placeholder="key" style={inputStyle} />
        <select value={leaf.op} onChange={(e) => onChange({ ...leaf, op: e.target.value as typeof leaf.op })} style={selectStyle}>
          <option value="exists">finnes</option>
          <option value="missing">mangler</option>
          <option value="eq">=</option>
          <option value="neq">≠</option>
          <option value="contains">inneholder</option>
        </select>
        {(leaf.op === "eq" || leaf.op === "neq" || leaf.op === "contains") && (
          <input value={String(leaf.value ?? "")} onChange={(e) => onChange({ ...leaf, value: e.target.value })} placeholder="verdi" style={inputStyle} />
        )}
      </>
    );
  }
  if (leaf.kind === "prediction") {
    const isCategorical = leaf.model === "best_channel" || leaf.model === "best_send_time";
    const label =
      leaf.model === "churn" ? "Churn-score (0–10000)" :
      leaf.model === "clv" ? "Forventet CLV (kr)" :
      leaf.model === "next_purchase" ? "Sannsyn neste kjøp (0–10000)" :
      leaf.model === "best_channel" ? "Beste kanal" :
      "Beste send-tidspunkt (time 0–23)";
    return (
      <>
        <span style={{ color: "#aaa" }}>Prediksjon</span>
        <select
          data-testid="select-prediction-model"
          value={leaf.model}
          onChange={(e) => onChange({ ...leaf, model: e.target.value as PredictionModel })}
          style={selectStyle}
        >
          <option value="churn">Churn-risiko</option>
          <option value="clv">CLV (livstidsverdi)</option>
          <option value="next_purchase">Neste kjøp (30 d)</option>
          <option value="best_channel">Beste kanal</option>
          <option value="best_send_time">Beste send-tidspunkt</option>
        </select>
        <select
          data-testid="select-prediction-op"
          value={leaf.op}
          onChange={(e) => onChange({ ...leaf, op: e.target.value as typeof leaf.op })}
          style={selectStyle}
        >
          <option value="exists">finnes</option>
          {!isCategorical && <option value="gte">≥</option>}
          {!isCategorical && <option value="lte">≤</option>}
          <option value="eq">=</option>
          <option value="neq">≠</option>
        </select>
        {leaf.op !== "exists" && (
          <input
            data-testid="input-prediction-value"
            value={String(leaf.value ?? "")}
            placeholder={isCategorical ? "verdi (f.eks. email)" : "tall"}
            onChange={(e) => onChange({ ...leaf, value: isCategorical ? e.target.value : Number(e.target.value) })}
            style={inputStyle}
          />
        )}
        <span style={{ color: "#666", fontSize: 11 }}>{label}</span>
      </>
    );
  }
  if (leaf.kind === "computed") {
    return (
      <>
        <span style={{ color: "#aaa" }}>Beregnet</span>
        <input value={leaf.key} onChange={(e) => onChange({ ...leaf, key: e.target.value })} placeholder="key (f.eks. rfmSegment)" style={inputStyle} />
        <select value={leaf.op} onChange={(e) => onChange({ ...leaf, op: e.target.value as typeof leaf.op })} style={selectStyle}>
          <option value="eq">=</option>
          <option value="neq">≠</option>
          <option value="gte">≥</option>
          <option value="lte">≤</option>
          <option value="exists">finnes</option>
        </select>
        {leaf.op !== "exists" && (
          <input value={String(leaf.value ?? "")} onChange={(e) => onChange({ ...leaf, value: e.target.value })} placeholder="verdi" style={inputStyle} />
        )}
      </>
    );
  }
  return (
    <>
      <span style={{ color: "#aaa" }}>Event</span>
      <input value={leaf.eventName} onChange={(e) => onChange({ ...leaf, eventName: e.target.value })} placeholder="event_name" style={inputStyle} />
      <select value={leaf.op} onChange={(e) => onChange({ ...leaf, op: e.target.value as typeof leaf.op })} style={selectStyle}>
        <option value="performed">utført</option>
        <option value="not_performed">ikke utført</option>
        <option value="count_gte">antall ≥</option>
        <option value="count_lte">antall ≤</option>
      </select>
      {(leaf.op === "count_gte" || leaf.op === "count_lte") && (
        <input
          type="number"
          value={leaf.value ?? 1}
          onChange={(e) => onChange({ ...leaf, value: Number(e.target.value) })}
          style={{ ...inputStyle, width: 70 }}
        />
      )}
      <span style={{ color: "#aaa", marginLeft: 6 }}>siste</span>
      <input
        type="number"
        value={leaf.withinDays ?? ""}
        placeholder="dager"
        onChange={(e) => onChange({ ...leaf, withinDays: e.target.value ? Number(e.target.value) : undefined })}
        style={{ ...inputStyle, width: 80 }}
      />
      <span style={{ color: "#aaa" }}>dager</span>
    </>
  );
}

const inputStyle = { padding: 4, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4, fontSize: 12 };
const selectStyle = { padding: 4, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4, fontSize: 12 };
