// Admin-onboarding for MCP-klienter: opprette/rotere/deaktivere
// klienter bundet til én front, justere scopes/rate-limit/allowlist,
// og lese audit-loggen. Alle endepunktene under /api/admin/mcp/*.
import { useEffect, useMemo, useState } from "react";
import { HubTabs, AI_SENTER_HUB_TABS } from "../shared/HubTabs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, KpiCard, NerveShell, matrixcoreNav, useEscClose } from "../shared/_shell";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

const ALL_SCOPES = ["catalog.read", "cart.write", "checkout.write"] as const;
type Scope = typeof ALL_SCOPES[number];

interface ClientRow {
  id: string;
  frontId: string;
  frontName: string | null;
  frontSlug: string | null;
  displayName: string;
  apiKeyHint: string | null;
  apiKeyHashPrefix: string | null;
  scopes: string[];
  rateLimitPerMin: number;
  allowedProductIds: string[];
  isActive: boolean;
  rotatedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  totalCalls: number;
  lastCallAt: string | null;
}

interface ProductOption { id: string; slug: string; name: string; status: string }

interface ActionLogRow {
  id: string;
  clientId: string;
  frontId: string;
  tool: string;
  params: Record<string, unknown>;
  result: Record<string, unknown>;
  status: string;
  errorCode: string | null;
  durationMs: number | null;
  ipAddress: string | null;
  createdAt: string;
}

interface FrontOption { id: string; name: string; slug: string }

function formatRelative(iso: string | null): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const diff = Date.now() - t;
  const sec = Math.round(diff / 1000);
  if (sec < 60) return `${sec}s siden`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m siden`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}t siden`;
  const days = Math.round(hr / 24);
  return `${days}d siden`;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// =====================================================================
// Hovedkomponent
// =====================================================================
function McpKlienterPanel() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [revealKey, setRevealKey] = useState<{ id: string; apiKey: string; source: "create" | "rotate" } | null>(null);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [docsOpen, setDocsOpen] = useState(false);

  const clientsQ = useQuery<{ ok: boolean; rows: ClientRow[] }>({
    queryKey: ["/api/admin/mcp/clients"],
    queryFn: () => fetchJson("/api/admin/mcp/clients"),
    refetchInterval: 30_000,
  });
  const frontsQ = useQuery<{ ok?: boolean; fronts?: FrontOption[] } | FrontOption[]>({
    queryKey: ["/api/fronts"],
    queryFn: () => fetchJson("/api/fronts"),
  });

  const fronts: FrontOption[] = useMemo(() => {
    const v = frontsQ.data;
    if (!v) return [];
    if (Array.isArray(v)) return v as FrontOption[];
    return v.fronts ?? [];
  }, [frontsQ.data]);

  const rows = clientsQ.data?.rows ?? [];

  const totals = useMemo(() => {
    const active = rows.filter((r) => r.isActive).length;
    const inactive = rows.filter((r) => !r.isActive).length;
    const totalCalls = rows.reduce((s, r) => s + r.totalCalls, 0);
    const lastCall = rows.reduce<string | null>((latest, r) => {
      if (!r.lastCallAt) return latest;
      if (!latest) return r.lastCallAt;
      return new Date(r.lastCallAt) > new Date(latest) ? r.lastCallAt : latest;
    }, null);
    return { active, inactive, totalCalls, lastCall };
  }, [rows]);

  return (
    <>
      <div className="px-6 py-5 space-y-5" data-testid="panel-mcp-klienter">
        {/* Task #3098 — MCP-klient-flaten er fortsatt eksperimentell og bør
            ikke brukes mot produksjons-data uten manuell oppfølging. */}
        <div
          className="border border-rose-300 bg-rose-50 text-rose-900 rounded-md px-4 py-3 text-[13px] flex items-start gap-3"
          data-testid="banner-mcp-eksperimentell"
        >
          <span className="font-mono text-[11px] tracking-wider px-2 py-0.5 rounded bg-rose-200 text-rose-900">
            EKSPERIMENTELL
          </span>
          <span>
            MCP-klient-integrasjonen er under utvikling og er <strong>ikke for produksjon</strong>.
            Bruk kun mot testfront og vær forsiktig med tilganger.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard label={"Aktive AI-klienter"} value={String(totals.active)} accent={accent} testId="kpi-mcp-aktive" />
          <KpiCard label="Inaktive" value={String(totals.inactive)} accent={accent} testId="kpi-mcp-inaktive" />
          <KpiCard label={"Verktøy-kall (totalt)"} value={totals.totalCalls.toLocaleString("nb-NO")} accent={accent} testId="kpi-mcp-kall" />
          <KpiCard label="Siste agent-kall" value={totals.lastCall ? formatRelative(totals.lastCall) : "—"} accent={accent} testId="kpi-mcp-siste" />
        </div>

        <Card
          title="MCP-klienter — eksperiment"
          subtitle="Eksterne AI-klienter (ChatGPT, Copilot, Gemini) som handler mot én utvalgt matrixCORE-front via Model Context Protocol."
          action={
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setDocsOpen(true)}
                className="text-[11px] font-mono tracking-wider px-2.5 py-1 border rounded bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                data-testid="btn-mcp-docs"
              >
                DOKUMENTASJON
              </button>
              <button
                onClick={() => setCreateOpen(true)}
                className="text-[11px] font-mono tracking-wider px-2.5 py-1 border rounded bg-slate-900 text-white border-slate-900 hover:bg-slate-800"
                data-testid="btn-mcp-opprett"
              >
                + NY KLIENT
              </button>
            </div>
          }
        >
          {clientsQ.isLoading ? (
            <div className="text-sm text-slate-500 py-6 text-center" data-testid="text-mcp-laster">Laster klienter…</div>
          ) : clientsQ.error ? (
            <div className="text-sm text-rose-600 py-6 text-center" data-testid="text-mcp-feil">
              Kunne ikke laste MCP-klienter. Sjekk admin-tilgang.
            </div>
          ) : rows.length === 0 ? (
            <div className="text-sm text-slate-500 py-8 text-center" data-testid="text-mcp-tom">
              {"Ingen AI-klienter er koblet på ennå. Klikk «+ NY KLIENT» for å gi en ekstern agent (ChatGPT, Copilot, Gemini) tilgang til én front."}
            </div>
          ) : (
            <div className="overflow-x-auto -mx-3">
              <table className="min-w-full text-[12px]">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase bg-slate-50/60">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Klient</th>
                    <th className="text-left px-3 py-2 font-medium">Front (tenant)</th>
                    <th className="text-left px-3 py-2 font-medium">Status</th>
                    <th className="text-left px-3 py-2 font-medium">{"Nøkkel-hint"}</th>
                    <th className="text-left px-3 py-2 font-medium">Scopes</th>
                    <th className="text-right px-3 py-2 font-medium">Rate</th>
                    <th className="text-right px-3 py-2 font-medium">Kall</th>
                    <th className="text-left px-3 py-2 font-medium">Siste</th>
                    <th className="text-right px-3 py-2 font-medium">Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/60" data-testid={`row-mcp-${r.id}`}>
                      <td className="px-3 py-2.5 font-medium text-slate-900" data-testid={`text-mcp-name-${r.id}`}>{r.displayName}</td>
                      <td className="px-3 py-2.5 text-slate-700" data-testid={`text-mcp-front-${r.id}`}>{r.frontName ?? r.frontId}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`text-[10px] font-mono tracking-wider px-1.5 py-0.5 rounded ${r.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}
                          data-testid={`status-mcp-${r.id}`}
                        >
                          {r.isActive ? "● AKTIV" : "○ INAKTIV"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-500" data-testid={`text-mcp-hint-${r.id}`}>
                        {r.apiKeyHint ? `mcp_…${r.apiKeyHint}` : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 text-[11px]" data-testid={`text-mcp-scopes-${r.id}`}>
                        {(r.scopes ?? []).join(", ") || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700" data-testid={`text-mcp-rate-${r.id}`}>{r.rateLimitPerMin}/min</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700" data-testid={`text-mcp-calls-${r.id}`}>{r.totalCalls.toLocaleString("nb-NO")}</td>
                      <td className="px-3 py-2.5 text-slate-500" data-testid={`text-mcp-last-${r.id}`}>{r.lastCallAt ? formatRelative(r.lastCallAt) : "—"}</td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          onClick={() => setSelectedClientId(r.id)}
                          className={`text-[11px] ${accent.text} font-medium hover:underline`}
                          data-testid={`btn-mcp-open-${r.id}`}
                        >
                          {"Åpne →"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <FrontCatalogCard fronts={fronts} />

        <FrontAutoExposureCard fronts={fronts} />

        <ActionLogCard clientFilter={null} />
      </div>

      {createOpen ? (
        <CreateClientModal
          fronts={fronts}
          onClose={() => setCreateOpen(false)}
          onCreated={(id, apiKey) => {
            setCreateOpen(false);
            qc.invalidateQueries({ queryKey: ["/api/admin/mcp/clients"] });
            setRevealKey({ id, apiKey, source: "create" });
          }}
        />
      ) : null}

      {selectedClientId ? (
        <ClientDrawer
          clientId={selectedClientId}
          onClose={() => setSelectedClientId(null)}
          onRevealKey={(apiKey) => setRevealKey({ id: selectedClientId, apiKey, source: "rotate" })}
        />
      ) : null}

      {revealKey ? (
        <RevealKeyModal
          apiKey={revealKey.apiKey}
          source={revealKey.source}
          onClose={() => setRevealKey(null)}
        />
      ) : null}

      {docsOpen ? <DocsModal onClose={() => setDocsOpen(false)} /> : null}
    </>
  );
}

// =====================================================================
// Front-katalog: hvilke produkter er tilgjengelige på en front
// =====================================================================
function FrontCatalogCard({ fronts }: { fronts: FrontOption[] }) {
  const qc = useQueryClient();
  const [frontId, setFrontId] = useState(fronts[0]?.id ?? "");
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (!frontId && fronts.length > 0) setFrontId(fronts[0].id);
  }, [fronts, frontId]);

  const allProductsQ = useQuery<{ ok: boolean; rows: ProductOption[] }>({
    queryKey: ["/api/admin/mcp/products"],
    queryFn: () => fetchJson("/api/admin/mcp/products"),
  });
  const onFrontQ = useQuery<{ ok: boolean; rows: ProductOption[] }>({
    queryKey: ["/api/admin/mcp/fronts", frontId, "products"],
    queryFn: () => fetchJson(`/api/admin/mcp/fronts/${encodeURIComponent(frontId)}/products`),
    enabled: frontId.length > 0,
  });

  const onFrontIds = useMemo(
    () => new Set((onFrontQ.data?.rows ?? []).map((r) => r.id)),
    [onFrontQ.data],
  );
  const [draft, setDraft] = useState<Set<string>>(new Set());
  useEffect(() => { setDraft(new Set(onFrontIds)); }, [onFrontIds]);

  const dirty = useMemo(() => {
    if (draft.size !== onFrontIds.size) return true;
    for (const id of draft) if (!onFrontIds.has(id)) return true;
    return false;
  }, [draft, onFrontIds]);

  const save = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", `/api/admin/mcp/fronts/${encodeURIComponent(frontId)}/products`, {
        productIds: Array.from(draft),
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/mcp/fronts", frontId, "products"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/mcp/clients"] });
      // Task #1197: nye produkter på fronten kan ha trigget en auto-eksponering-
      // logg — refetch auto-exposures-listen umiddelbart i stedet for å vente
      // på 30s-pollingen.
      qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.includes("/auto-exposures");
        },
      });
    },
  });

  const allProducts = allProductsQ.data?.rows ?? [];
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return allProducts;
    return allProducts.filter(
      (p) => p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q),
    );
  }, [allProducts, filter]);

  return (
    <Card
      title="Front-katalog (MCP-tenant)"
      subtitle={"Hvilke produkter er tilgjengelige på den valgte fronten. MCP-klienter kan kun gis allowlist mot produkter som ligger her."}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[12px]">
            <span className="text-[11px] font-mono tracking-wider text-slate-500">FRONT</span>
            <select
              value={frontId}
              onChange={(e) => setFrontId(e.target.value)}
              className="text-sm border border-slate-300 rounded px-2 py-1.5"
              data-testid="select-front-catalog"
            >
              {fronts.length === 0 ? <option value="">Ingen fronter</option> : null}
              {fronts.map((f) => (
                <option key={f.id} value={f.id}>{f.name} ({f.slug})</option>
              ))}
            </select>
          </label>
          <input
            type="text"
            placeholder={"Filtrer produkter…"}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="text-sm border border-slate-300 rounded px-2 py-1.5 flex-1 min-w-[180px]"
            data-testid="input-front-catalog-filter"
          />
          <span className="text-[11px] font-mono text-slate-500" data-testid="text-front-catalog-count">
            {draft.size} valgt
          </span>
          <button
            onClick={() => save.mutate()}
            disabled={!dirty || save.isPending || !frontId}
            className="text-[11px] font-mono tracking-wider px-3 py-1.5 border bg-slate-900 text-white border-slate-900 rounded disabled:opacity-40"
            data-testid="btn-front-catalog-save"
          >
            {save.isPending ? "LAGRER…" : "LAGRE"}
          </button>
          <button
            onClick={() => setDraft(new Set(allProducts.map((p) => p.id)))}
            disabled={!frontId || allProductsQ.isLoading}
            className="text-[11px] font-mono tracking-wider px-3 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            data-testid="btn-front-catalog-all"
          >
            {"VELG ALLE"}
          </button>
          <button
            onClick={() => setDraft(new Set())}
            disabled={!frontId || draft.size === 0}
            className="text-[11px] font-mono tracking-wider px-3 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            data-testid="btn-front-catalog-clear"
          >
            FJERN ALLE
          </button>
        </div>
        {save.error ? (
          <div className="text-xs text-rose-600" data-testid="text-front-catalog-error">
            Kunne ikke lagre: {save.error instanceof Error ? save.error.message : String(save.error)}
          </div>
        ) : null}
        <div className="border border-slate-200 rounded max-h-72 overflow-y-auto p-2 text-[12px]" data-testid="list-front-catalog">
          {allProductsQ.isLoading ? (
            <div className="text-slate-400 text-center py-4">{"Laster produkter…"}</div>
          ) : filtered.length === 0 ? (
            <div className="text-slate-400 text-center py-4">{"Ingen produkter matcher."}</div>
          ) : (
            filtered.map((p) => {
              const checked = draft.has(p.id);
              return (
                <label key={p.id} className="flex items-center gap-2 py-0.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      setDraft((cur) => {
                        const next = new Set(cur);
                        if (e.target.checked) next.add(p.id); else next.delete(p.id);
                        return next;
                      });
                    }}
                    data-testid={`checkbox-front-catalog-${p.id}`}
                  />
                  <span className="font-mono text-[11px] text-slate-500">{p.slug}</span>
                  <span className="text-slate-700">— {p.name}</span>
                </label>
              );
            })
          )}
        </div>
      </div>
    </Card>
  );
}

// =====================================================================
// Front auto-eksponering — historikk over når nye produkter på en front
// automatisk ble eksponert for MCP-klienter med tom allowlist (Task #1197).
// =====================================================================
interface AutoExposureRow {
  id: string;
  adminUser: string;
  details: {
    productId?: string;
    productSlug?: string;
    productName?: string;
    clientCount?: number;
    clients?: Array<{ id: string; name: string }>;
  } | null;
  createdAt: string;
}

function FrontAutoExposureCard({ fronts }: { fronts: FrontOption[] }) {
  const [frontId, setFrontId] = useState(fronts[0]?.id ?? "");
  useEffect(() => {
    if (!frontId && fronts.length > 0) setFrontId(fronts[0].id);
  }, [fronts, frontId]);

  const url = frontId
    ? `/api/admin/mcp/fronts/${encodeURIComponent(frontId)}/auto-exposures?limit=50`
    : "";
  const q = useQuery<{ ok: boolean; rows: AutoExposureRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    enabled: frontId.length > 0,
    refetchInterval: 30_000,
  });
  const rows = q.data?.rows ?? [];

  return (
    <Card
      title="Auto-eksponering — nye produkter på fronten"
      subtitle="Når et produkt legges på fronten får MCP-klienter med tom allowlist (= hele frontens katalog) automatisk tilgang. Her ser du hvilke klienter som ble eksponert for hvilke produkter, og når."
      action={
        <label className="flex items-center gap-2 text-[12px]">
          <span className="text-[11px] font-mono tracking-wider text-slate-500">FRONT</span>
          <select
            value={frontId}
            onChange={(e) => setFrontId(e.target.value)}
            className="text-sm border border-slate-300 rounded px-2 py-1.5"
            data-testid="select-front-auto-exposure"
          >
            {fronts.length === 0 ? <option value="">Ingen fronter</option> : null}
            {fronts.map((f) => (
              <option key={f.id} value={f.id}>{f.name} ({f.slug})</option>
            ))}
          </select>
        </label>
      }
    >
      {q.isLoading ? (
        <div className="text-sm text-slate-500 py-6 text-center">Laster…</div>
      ) : rows.length === 0 ? (
        <div className="text-sm text-slate-500 py-6 text-center" data-testid="text-mcp-auto-exposure-tom">
          {"Ingen auto-eksponeringer registrert for denne fronten ennå."}
        </div>
      ) : (
        <ul className="space-y-2" data-testid="list-mcp-auto-exposures">
          {rows.map((r) => {
            const d = r.details ?? {};
            const clients = d.clients ?? [];
            const count = d.clientCount ?? clients.length;
            return (
              <li
                key={r.id}
                className="border border-slate-200 rounded p-3 text-[12px] bg-cyan-50/40"
                data-testid={`row-mcp-auto-exposure-${r.id}`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-mono tracking-wider text-cyan-700">
                    {count} KLIENT{count === 1 ? "" : "ER"} FIKK AUTO-TILGANG
                  </span>
                  <span className="text-[11px] text-slate-500">{formatRelative(r.createdAt)}</span>
                </div>
                <div className="text-slate-700 mb-1">
                  <span className="text-[10px] font-mono tracking-wider text-slate-500">PRODUKT: </span>
                  <span className="font-mono text-[11px]" data-testid={`text-mcp-auto-product-${r.id}`}>
                    {d.productSlug ?? d.productId ?? "—"}
                  </span>
                  {d.productName ? <span className="text-slate-600"> — {d.productName}</span> : null}
                </div>
                <div className="text-slate-700">
                  <span className="text-[10px] font-mono tracking-wider text-slate-500">KLIENTER: </span>
                  <span className="text-[11px]" data-testid={`text-mcp-auto-clients-${r.id}`}>
                    {clients.length > 0 ? clients.map((c) => c.name).join(", ") : "—"}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// =====================================================================
// Create modal
// =====================================================================
function CreateClientModal({ fronts, onClose, onCreated }: { fronts: FrontOption[]; onClose: () => void; onCreated: (id: string, apiKey: string) => void }) {
  useEscClose(onClose);
  const [displayName, setDisplayName] = useState("");
  const [frontId, setFrontId] = useState(fronts[0]?.id ?? "");
  const [scopes, setScopes] = useState<Scope[]>(["catalog.read", "cart.write", "checkout.write"]);
  const [rateLimitPerMin, setRateLimitPerMin] = useState(60);
  const [allowedProductIds, setAllowedProductIds] = useState<string[]>([]);

  const productsQ = useQuery<{ ok: boolean; rows: ProductOption[] }>({
    queryKey: ["/api/admin/mcp/fronts", frontId, "products"],
    queryFn: () => fetchJson(`/api/admin/mcp/fronts/${encodeURIComponent(frontId)}/products`),
    enabled: frontId.length > 0,
  });
  const products = productsQ.data?.rows ?? [];

  useEffect(() => {
    if (!frontId && fronts.length > 0) setFrontId(fronts[0].id);
  }, [fronts, frontId]);

  useEffect(() => {
    setAllowedProductIds([]);
  }, [frontId]);

  const create = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/mcp/clients", { displayName, frontId, scopes, rateLimitPerMin, allowedProductIds });
      return res.json() as Promise<{ ok: boolean; id: string; api_key: string }>;
    },
    onSuccess: (data) => {
      if (data.ok) onCreated(data.id, data.api_key);
    },
  });

  const canSubmit = displayName.trim().length > 0 && frontId.length > 0 && scopes.length > 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" data-testid="modal-mcp-create">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-3">Ny MCP-klient</h2>
        <p className="text-[12px] text-slate-600 mb-4">
          {"Klienten bindes hardt til én front. Den kan kun se og handle på den fronten — aldri på andre."}
        </p>
        <div className="space-y-3">
          <label className="block">
            <div className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">VIST NAVN</div>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full text-sm border border-slate-300 rounded px-2 py-1.5"
              placeholder="ChatGPT — pilot"
              data-testid="input-mcp-name"
            />
          </label>
          <label className="block">
            <div className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">FRONT (TENANT)</div>
            <select
              value={frontId}
              onChange={(e) => setFrontId(e.target.value)}
              className="w-full text-sm border border-slate-300 rounded px-2 py-1.5"
              data-testid="select-mcp-front"
            >
              {fronts.length === 0 ? <option value="">Ingen fronter funnet</option> : null}
              {fronts.map((f) => (
                <option key={f.id} value={f.id}>{f.name} ({f.slug})</option>
              ))}
            </select>
          </label>
          <div>
            <div className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">SCOPES</div>
            <div className="flex flex-col gap-1">
              {ALL_SCOPES.map((s) => (
                <label key={s} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={scopes.includes(s)}
                    onChange={(e) => setScopes((cur) => e.target.checked ? Array.from(new Set([...cur, s])) : cur.filter((x) => x !== s))}
                    data-testid={`checkbox-scope-${s}`}
                  />
                  <span className="font-mono text-[12px]">{s}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">PRODUKT-ALLOWLIST (VALGFRI INNSNEVRING)</div>
            <p className="text-[11px] text-slate-500 mb-1.5">
              <strong>Tom liste = hele frontens katalog</strong> (klienten ser alt fronten eksponerer).
              Kryss av produkter kun hvis du vil <em>begrense</em> klienten til et utvalg (f.eks. en pilot-SKU).
            </p>
            <div className="border border-slate-200 rounded max-h-40 overflow-y-auto p-2 text-[12px]" data-testid="list-mcp-products">
              {productsQ.isLoading ? (
                <div className="text-slate-400 text-center py-2">{"Laster produkter…"}</div>
              ) : products.length === 0 ? (
                <div className="text-slate-400 text-center py-2">{"Ingen aktive produkter funnet."}</div>
              ) : (
                products.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 py-0.5">
                    <input
                      type="checkbox"
                      checked={allowedProductIds.includes(p.id)}
                      onChange={(e) => setAllowedProductIds((cur) => e.target.checked ? Array.from(new Set([...cur, p.id])) : cur.filter((x) => x !== p.id))}
                      data-testid={`checkbox-product-${p.id}`}
                    />
                    <span className="font-mono text-[11px] text-slate-500">{p.slug}</span>
                    <span className="text-slate-700">— {p.name}</span>
                  </label>
                ))
              )}
            </div>
          </div>
          <label className="block">
            <div className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">RATE-LIMIT (KALL / MIN)</div>
            <input
              type="number"
              min={1}
              max={10000}
              value={rateLimitPerMin}
              onChange={(e) => setRateLimitPerMin(Math.max(1, parseInt(e.target.value || "1", 10)))}
              className="w-full text-sm border border-slate-300 rounded px-2 py-1.5"
              data-testid="input-mcp-rate"
            />
          </label>
        </div>
        {create.error ? (
          <div className="text-xs text-rose-600 mt-3" data-testid="text-mcp-create-error">
            Kunne ikke opprette: {create.error instanceof Error ? create.error.message : String(create.error)}
          </div>
        ) : null}
        <div className="flex justify-end gap-2 mt-5">
          <button
            onClick={onClose}
            className="text-[11px] font-mono tracking-wider px-3 py-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50"
            data-testid="btn-mcp-cancel"
          >
            {"AVBRYT"}
          </button>
          <button
            onClick={() => create.mutate()}
            disabled={!canSubmit || create.isPending}
            className="text-[11px] font-mono tracking-wider px-3 py-1.5 border bg-slate-900 text-white border-slate-900 rounded disabled:opacity-50"
            data-testid="btn-mcp-create-confirm"
          >
            {create.isPending ? "OPPRETTER…" : "OPPRETT KLIENT"}
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Reveal-key modal
// =====================================================================
function RevealKeyModal({ apiKey, source, onClose }: { apiKey: string; source: "create" | "rotate"; onClose: () => void }) {
  useEscClose(onClose);
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" data-testid="modal-mcp-reveal">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-lg p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-2">
          {source === "create" ? "API-nøkkel opprettet" : "API-nøkkel rotert"}
        </h2>
        <p className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 mb-3">
          {"Denne nøkkelen vises kun ÉN gang. Lagre den i klientens secret-store før du lukker dialogen."}
        </p>
        <div className="font-mono text-[12px] bg-slate-50 border border-slate-200 rounded p-3 break-all" data-testid="text-mcp-apikey">
          {apiKey}
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={async () => { await navigator.clipboard.writeText(apiKey); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
            className="text-[11px] font-mono tracking-wider px-3 py-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50"
            data-testid="btn-mcp-copy"
          >
            {copied ? "KOPIERT ✓" : "KOPIER"}
          </button>
          <button
            onClick={onClose}
            className="text-[11px] font-mono tracking-wider px-3 py-1.5 border bg-slate-900 text-white border-slate-900 rounded"
            data-testid="btn-mcp-reveal-close"
          >
            JEG HAR LAGRET DEN
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Client drawer
// =====================================================================
function ClientDrawer({ clientId, onClose, onRevealKey }: { clientId: string; onClose: () => void; onRevealKey: (apiKey: string) => void }) {
  useEscClose(onClose);
  const qc = useQueryClient();
  const clientsQ = useQuery<{ ok: boolean; rows: ClientRow[] }>({
    queryKey: ["/api/admin/mcp/clients"],
    queryFn: () => fetchJson("/api/admin/mcp/clients"),
  });
  const row = clientsQ.data?.rows.find((r) => r.id === clientId) ?? null;

  const rotate = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/admin/mcp/clients/${clientId}/rotate-key`);
      return res.json() as Promise<{ ok: boolean; api_key: string }>;
    },
    onSuccess: (data) => {
      if (data.ok) {
        qc.invalidateQueries({ queryKey: ["/api/admin/mcp/clients"] });
        onRevealKey(data.api_key);
      }
    },
  });

  const toggleActive = useMutation({
    mutationFn: async (next: boolean) => {
      const res = await apiRequest("PATCH", `/api/admin/mcp/clients/${clientId}`, { isActive: next });
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/mcp/clients"] }),
  });

  const productsQ = useQuery<{ ok: boolean; rows: ProductOption[] }>({
    queryKey: ["/api/admin/mcp/fronts", row?.frontId ?? "", "products"],
    queryFn: () => fetchJson(`/api/admin/mcp/fronts/${encodeURIComponent(row!.frontId)}/products`),
    enabled: !!row?.frontId,
  });
  const allProducts = productsQ.data?.rows ?? [];

  const updateAllowed = useMutation({
    mutationFn: async (next: string[]) => {
      const res = await apiRequest("PATCH", `/api/admin/mcp/clients/${clientId}`, { allowedProductIds: next });
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/mcp/clients"] }),
  });

  if (!row) {
    return (
      <div className="fixed inset-0 z-40 bg-black/40 flex justify-end" onClick={onClose} data-testid="drawer-mcp-loading">
        <div className="w-full max-w-2xl bg-white p-5">Laster…</div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex justify-end" data-testid={`drawer-mcp-${row.id}`}>
      <div className="w-full max-w-3xl bg-white shadow-2xl overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
          <div>
            <div className="text-[11px] font-mono tracking-wider text-slate-500">MCP-KLIENT</div>
            <h3 className="text-base font-semibold text-slate-900" data-testid="text-mcp-drawer-name">{row.displayName}</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700" data-testid="btn-mcp-drawer-close">✕</button>
        </div>
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <Field label="Front (tenant)" value={row.frontName ? `${row.frontName} (${row.frontSlug ?? row.frontId})` : row.frontId} />
            <Field label="Status" value={row.isActive ? "Aktiv" : "Inaktiv"} />
            <Field label={"Nøkkel-hint"} value={row.apiKeyHint ? `mcp_…${row.apiKeyHint}` : "—"} />
            <Field label="Hash-prefix" value={row.apiKeyHashPrefix ? `${row.apiKeyHashPrefix}…` : "—"} mono />
            <Field label="Rate-limit" value={`${row.rateLimitPerMin} kall/min`} />
            <Field label="Scopes" value={(row.scopes ?? []).join(", ") || "—"} />
            <Field label="Opprettet" value={formatRelative(row.createdAt)} />
            <Field label="Sist rotert" value={row.rotatedAt ? formatRelative(row.rotatedAt) : "Aldri"} />
            <Field label="Sist brukt" value={row.lastUsedAt ? formatRelative(row.lastUsedAt) : "Aldri"} />
            <Field label="Antall kall" value={row.totalCalls.toLocaleString("nb-NO")} />
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              onClick={() => rotate.mutate()}
              disabled={rotate.isPending}
              className="text-[11px] font-mono tracking-wider px-3 py-1.5 border bg-slate-900 text-white border-slate-900 rounded disabled:opacity-50"
              data-testid="btn-mcp-rotate"
            >
              {rotate.isPending ? "ROTERER…" : "ROTER NØKKEL"}
            </button>
            <button
              onClick={() => toggleActive.mutate(!row.isActive)}
              disabled={toggleActive.isPending}
              className="text-[11px] font-mono tracking-wider px-3 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              data-testid="btn-mcp-toggle-active"
            >
              {row.isActive ? "DEAKTIVER" : "AKTIVER"}
            </button>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <div className="text-[11px] font-mono tracking-wider text-slate-500 mb-2">PRODUKT-ALLOWLIST (VALGFRI INNSNEVRING)</div>
            <p className="text-[11px] text-slate-500 mb-2">
              <strong>Tom liste = hele frontens katalog.</strong> Kryss kun av hvis du vil begrense klienten til et utvalg (f.eks. en pilot-SKU).
              {row.allowedProductIds.length > 0
                ? ` (${row.allowedProductIds.length} valgt — innsnevret pilot-modus)`
                : " (ingen valgt — klienten ser hele frontens katalog)"}
            </p>
            <div className="border border-slate-200 rounded max-h-48 overflow-y-auto p-2 text-[12px] mb-3" data-testid="list-mcp-drawer-products">
              {productsQ.isLoading ? (
                <div className="text-slate-400 text-center py-2">Laster…</div>
              ) : allProducts.length === 0 ? (
                <div className="text-slate-400 text-center py-2">{"Ingen aktive produkter funnet."}</div>
              ) : (
                allProducts.map((p) => {
                  const checked = row.allowedProductIds.includes(p.id);
                  return (
                    <label key={p.id} className="flex items-center gap-2 py-0.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={updateAllowed.isPending}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...row.allowedProductIds, p.id]))
                            : row.allowedProductIds.filter((x) => x !== p.id);
                          updateAllowed.mutate(next);
                        }}
                        data-testid={`checkbox-drawer-product-${p.id}`}
                      />
                      <span className="font-mono text-[11px] text-slate-500">{p.slug}</span>
                      <span className="text-slate-700">— {p.name}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <AllowlistTrimsCard clientId={row.id} allProducts={allProducts} />
          </div>

          <div className="pt-4 border-t border-slate-200">
            <ActionLogCard clientFilter={row.id} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Allowlist-trim historikk (Task #1082)
// Viser når klientens allowlist har blitt trimmet pga. en katalog-endring
// på fronten, og hvilke SKUer som forsvant. Slik kan klient-oppsett
// revideres etter at admin endrer hvilke produkter som ligger på fronten.
// ---------------------------------------------------------------------
interface AllowlistTrimRow {
  id: string;
  adminUser: string;
  details: {
    frontId?: string;
    reason?: string;
    before?: string[];
    after?: string[];
    removed?: string[];
  } | null;
  createdAt: string;
}

function AllowlistTrimsCard({ clientId, allProducts }: { clientId: string; allProducts: ProductOption[] }) {
  const url = `/api/admin/mcp/clients/${encodeURIComponent(clientId)}/allowlist-trims?limit=20`;
  const q = useQuery<{ ok: boolean; rows: AllowlistTrimRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
  });
  const rows = q.data?.rows ?? [];
  const productLabel = (id: string): string => {
    const p = allProducts.find((x) => x.id === id);
    return p ? `${p.slug}` : id;
  };

  return (
    <div data-testid="card-mcp-allowlist-trims">
      <div className="text-[11px] font-mono tracking-wider text-slate-500 mb-2">ALLOWLIST-TRIM HISTORIKK</div>
      <p className="text-[11px] text-slate-500 mb-2">
        SKUer som er fjernet fra klientens allowlist fordi fronten sin produktkatalog ble endret.
        {"Bruk dette til å revidere klient-oppsettet hvis et produkt plutselig forsvant."}
      </p>
      {q.isLoading ? (
        <div className="text-sm text-slate-500 py-4 text-center">Laster…</div>
      ) : rows.length === 0 ? (
        <div className="text-[12px] text-slate-500 py-3 text-center" data-testid="text-mcp-trims-tom">
          Ingen trim-hendelser registrert.
        </div>
      ) : (
        <ul className="space-y-2" data-testid="list-mcp-allowlist-trims">
          {rows.map((r) => {
            const removed = r.details?.removed ?? [];
            const before = r.details?.before ?? [];
            const after = r.details?.after ?? [];
            return (
              <li
                key={r.id}
                className="border border-slate-200 rounded p-3 text-[12px] bg-amber-50/40"
                data-testid={`row-mcp-trim-${r.id}`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-mono tracking-wider text-amber-700">
                    {removed.length} SKU{removed.length === 1 ? "" : "ER"} FJERNET
                  </span>
                  <span className="text-[11px] text-slate-500">{formatRelative(r.createdAt)}</span>
                </div>
                <div className="text-slate-700">
                  <span className="text-[10px] font-mono tracking-wider text-slate-500">FJERNET: </span>
                  <span className="font-mono text-[11px]" data-testid={`text-mcp-trim-removed-${r.id}`}>
                    {removed.length > 0 ? removed.map(productLabel).join(", ") : "—"}
                  </span>
                </div>
                <div className="text-slate-500 text-[11px] mt-1">
                  Før: {before.length} · Etter: {after.length}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Field({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10px] font-mono tracking-wider text-slate-500">{label.toUpperCase()}</div>
      <div className={`text-[13px] text-slate-800 ${mono ? "font-mono" : ""}`}>{value}</div>
    </div>
  );
}

// =====================================================================
// Action log
// =====================================================================
function ActionLogCard({ clientFilter }: { clientFilter: string | null }) {
  const url = clientFilter
    ? `/api/admin/mcp/actions?clientId=${encodeURIComponent(clientFilter)}&limit=100`
    : `/api/admin/mcp/actions?limit=100`;
  const q = useQuery<{ ok: boolean; rows: ActionLogRow[] }>({
    queryKey: [url],
    queryFn: () => fetchJson(url),
    refetchInterval: 15_000,
  });
  const rows = q.data?.rows ?? [];

  return (
    <Card title={clientFilter ? "Audit-logg (denne klienten)" : "Audit-logg — alle MCP-kall"} subtitle={"De siste 100 verktøy-kallene mot /mcp."}>
      {q.isLoading ? (
        <div className="text-sm text-slate-500 py-6 text-center">Laster…</div>
      ) : rows.length === 0 ? (
        <div className="text-sm text-slate-500 py-6 text-center" data-testid="text-mcp-log-tom">
          {"Ingen MCP-kall registrert ennå."}
        </div>
      ) : (
        <div className="overflow-x-auto -mx-3">
          <table className="min-w-full text-[12px]">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase bg-slate-50/60">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Tid</th>
                <th className="text-left px-3 py-2 font-medium">{"Verktøy"}</th>
                <th className="text-left px-3 py-2 font-medium">Status</th>
                <th className="text-left px-3 py-2 font-medium">Feilkode</th>
                <th className="text-right px-3 py-2 font-medium">ms</th>
                <th className="text-left px-3 py-2 font-medium">IP</th>
                <th className="text-left px-3 py-2 font-medium">Params</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} data-testid={`row-mcp-log-${r.id}`}>
                  <td className="px-3 py-2 text-slate-600">{formatRelative(r.createdAt)}</td>
                  <td className="px-3 py-2 font-mono text-slate-800">{r.tool}</td>
                  <td className="px-3 py-2">
                    <span className={`text-[10px] font-mono tracking-wider px-1.5 py-0.5 rounded ${
                      r.status === "ok" ? "bg-emerald-50 text-emerald-700" :
                      r.status === "error" ? "bg-rose-50 text-rose-700" :
                      r.status === "rate_limited" ? "bg-amber-50 text-amber-700" :
                      "bg-slate-100 text-slate-500"
                    }`}>
                      {r.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-rose-600 text-[11px]">{r.errorCode ?? "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600">{r.durationMs ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-slate-500 text-[11px]">{r.ipAddress ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-slate-500 text-[11px] max-w-md truncate" title={JSON.stringify(r.params)}>
                    {JSON.stringify(r.params).slice(0, 120)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// =====================================================================
// Docs modal
// =====================================================================
function DocsModal({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" data-testid="modal-mcp-docs">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold text-slate-900">{"MCP-eksperiment — koble på en AI-klient"}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700">✕</button>
        </div>
        <div className="space-y-4 text-[13px] text-slate-700 leading-relaxed">
          <section>
            <h3 className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">1. ENDEPUNKT</h3>
            <pre className="bg-slate-50 border border-slate-200 rounded p-3 font-mono text-[11px] overflow-x-auto">{`POST /mcp
Authorization: Bearer mcp_<din-noekkel>
Content-Type: application/json`}</pre>
          </section>
          <section>
            <h3 className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">2. PROTOKOLL</h3>
            <p>{"JSON-RPC 2.0. Klienten kjører først"} <code className="font-mono">initialize</code>{", så"} <code className="font-mono">tools/list</code>, deretter <code className="font-mono">tools/call</code> {"for hvert verktøy."}</p>
          </section>
          <section>
            <h3 className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">{"3. VERKTØY"}</h3>
            <ul className="list-disc pl-5 space-y-1">
              <li><code className="font-mono">search_catalog(query, limit?)</code> {"— søk produkter"}</li>
              <li><code className="font-mono">get_product(id_or_slug)</code> — produkt-detalj + lager</li>
              <li><code className="font-mono">add_to_cart(cart_id?, sku, quantity)</code> — legg i kurv</li>
              <li><code className="font-mono">get_cart(cart_id)</code> — vis kurv + total</li>
              <li><code className="font-mono">checkout(cart_id, customer, accept_terms)</code> {"— fullfør og motta wallet-betalings-URL"}</li>
            </ul>
          </section>
          <section>
            <h3 className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">{"4. EKSEMPEL: KATALOGSØK"}</h3>
            <pre className="bg-slate-50 border border-slate-200 rounded p-3 font-mono text-[11px] overflow-x-auto">{`curl -X POST https://<host>/mcp \\
  -H "Authorization: Bearer mcp_<din-noekkel>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": { "name": "search_catalog", "arguments": { "query": "termin", "limit": 5 } }
  }'`}</pre>
          </section>
          <section>
            <h3 className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">5. BETALING</h3>
            <p>
              <code className="font-mono">checkout</code> returnerer <code className="font-mono">payment_url</code> som
              {"kunden åpner på mobilen for å autentisere via Vipps / Apple Pay / Stripe Express."}
              {"Ingen kort-input gjøres i agent-samtalen."}
            </p>
          </section>
          <section>
            <h3 className="text-[11px] font-mono tracking-wider text-slate-500 mb-1">6. TENANT-ISOLASJON</h3>
            <p>
              {"Hver API-nøkkel er bundet til én front. Klienten ser automatisk hele frontens katalog"}
              (front_products) — admin trenger ikke vedlikeholde en egen liste. Hvis du vil begrense
              klienten til et utvalg (f.eks. en pilot-SKU) kan du sette en valgfri produkt-allowlist;
              {"klienten ser da kun snittet av fronten og allowlisten. Cart og checkout sjekker også at"}
              {"kurven tilhører riktig klient/front før den brukes."}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Page wrapper
// =====================================================================
export default function McpKlienter() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MATRIXCORE", "MCP-klienter"]}
      pageTitle="MCP-klienter (AI)"
      pageSubtitle="Agentic-handel via Model Context Protocol — eksperiment"
      nav={matrixcoreNav("mcp-klienter")}
      accent={accent}
    >
      <HubTabs activeId="mcp-klienter" tabs={AI_SENTER_HUB_TABS} />
      <McpKlienterPanel />
    </NerveShell>
  );
}
