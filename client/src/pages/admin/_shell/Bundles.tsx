// Task #450 — Bundles & kit-administrasjon.
//
// Lar admin lage et bundle-SKU som ved bestilling trekker fra
// komponent-SKU-er definert her. Selve ekspandering skjer i
// inventory-service.ts under decrement/restore.

import { Fragment, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
import { AdminEmptyState } from "./_states";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("bundles");

interface BundleComponent {
  id: string;
  componentSku: string;
  quantity: number;
}
interface Bundle {
  id: string;
  bundleSku: string;
  name: string;
  description: string | null;
  status: string;
  priceOre: number | null;
  // Task #1976 — sesong-vindu (kan være null for "alltid gyldig").
  validFrom?: string | null;
  validTo?: string | null;
  components: BundleComponent[];
}

// Task #1976 — Beregner et kort badge basert på valid_from/valid_to.
// Returnerer null hvis bundlen ikke har en planlagt aktivering eller utløp
// innen rimelig tid (60 dager). Tonen styrer farge: amber = aktiveres,
// rose = utløper.
function seasonBadge(b: Bundle): { text: string; tone: "amber" | "rose" } | null {
  const now = Date.now();
  const fromMs = b.validFrom ? new Date(b.validFrom).getTime() : null;
  const toMs = b.validTo ? new Date(b.validTo).getTime() : null;
  if (fromMs && fromMs > now) {
    const days = Math.ceil((fromMs - now) / (24 * 60 * 60 * 1000));
    return { text: days <= 1 ? "Aktiveres i dag" : `Aktiveres om ${days} dager`, tone: "amber" };
  }
  if (toMs && toMs > now) {
    const days = Math.ceil((toMs - now) / (24 * 60 * 60 * 1000));
    if (days <= 14) return { text: days <= 1 ? "Utløper i dag" : `Utløper om ${days} dager`, tone: "rose" };
  }
  return null;
}

interface NewComp { componentSku: string; quantity: number }

function NyBundleSkjema({ existing, onClose, onSaved }: { existing: Bundle | null; onClose: () => void; onSaved: () => void }) {
  const [bundleSku, setBundleSku] = useState(existing?.bundleSku ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [status, setStatus] = useState<"active" | "inactive">((existing?.status as "active" | "inactive") ?? "active");
  const [priceKr, setPriceKr] = useState(existing?.priceOre != null ? (existing.priceOre / 100).toFixed(2) : "");
  const [components, setComponents] = useState<NewComp[]>(
    existing?.components.length
      ? existing.components.map((c) => ({ componentSku: c.componentSku, quantity: c.quantity }))
      : [{ componentSku: "", quantity: 1 }],
  );
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    if (!bundleSku.trim() || !name.trim()) { setError("SKU og navn kreves"); return; }
    const cleanComps = components.filter((c) => c.componentSku.trim() && c.quantity > 0);
    if (cleanComps.length === 0) { setError("Minst én komponent kreves"); return; }
    try {
      const body = {
        bundleSku,
        name,
        description: description || null,
        status,
        priceOre: priceKr ? Math.round(Number(priceKr) * 100) : null,
        components: cleanComps,
      };
      const res = await fetch(existing ? `/api/admin/bundles/${existing.id}` : "/api/admin/bundles", {
        method: existing ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-start justify-center pt-12 overflow-auto" data-testid="overlay-ny-bundle">
      <div className="bg-white border border-slate-200 w-full max-w-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">{existing ? "Rediger bundle" : "Nytt bundle"}</div>
          <button className="text-slate-400 hover:text-slate-700" onClick={onClose} data-testid="btn-lukk-bundle">×</button>
        </div>
        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2">{error}</div>}
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Bundle-SKU *</div>
            <input className="w-full border border-slate-200 px-2 py-1.5" value={bundleSku} onChange={(e) => setBundleSku(e.target.value)} data-testid="input-bundle-sku" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Navn *</div>
            <input className="w-full border border-slate-200 px-2 py-1.5" value={name} onChange={(e) => setName(e.target.value)} data-testid="input-bundle-name" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Pris (kr) — valgfritt</div>
            <input type="number" min={0} step="0.01" className="w-full border border-slate-200 px-2 py-1.5" value={priceKr} onChange={(e) => setPriceKr(e.target.value)} data-testid="input-bundle-price" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Status</div>
            <select className="w-full border border-slate-200 px-2 py-1.5" value={status} onChange={(e) => setStatus(e.target.value as "active" | "inactive")} data-testid="select-bundle-status">
              <option value="active">Aktiv</option>
              <option value="inactive">Inaktiv</option>
            </select>
          </label>
        </div>
        <label className="block text-sm">
          <div className="text-slate-500 mb-1">Beskrivelse</div>
          <textarea className="w-full border border-slate-200 px-2 py-1.5" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} data-testid="textarea-bundle-desc" />
        </label>
        <div>
          <div className="text-sm text-slate-700 font-medium mb-2">Komponenter</div>
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase">
              <tr><th className="text-left">SKU</th><th className="text-right">Antall</th><th /></tr>
            </thead>
            <tbody>
              {components.map((c, i) => (
                <tr key={i} className="border-b border-slate-50">
                  <td><input className="w-full border border-slate-200 px-2 py-1" value={c.componentSku} onChange={(e) => setComponents((arr) => arr.map((x, j) => j === i ? { ...x, componentSku: e.target.value } : x))} data-testid={`input-comp-sku-${i}`} /></td>
                  <td><input type="number" min={1} className="w-20 text-right border border-slate-200 px-2 py-1" value={c.quantity} onChange={(e) => setComponents((arr) => arr.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) || 0 } : x))} data-testid={`input-comp-qty-${i}`} /></td>
                  <td className="text-right"><button className="text-rose-600 text-xs" onClick={() => setComponents((arr) => arr.filter((_, j) => j !== i))} data-testid={`btn-fjern-comp-${i}`}>Fjern</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="text-xs text-blue-600 mt-2" onClick={() => setComponents((arr) => [...arr, { componentSku: "", quantity: 1 }])} data-testid="btn-legg-til-comp">+ Legg til komponent</button>
        </div>
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <button className="text-sm border border-slate-200 px-4 py-1.5 hover:bg-slate-50" onClick={onClose} data-testid="btn-avbryt-bundle">{"Avbryt"}</button>
          <button className={`text-sm ${accent.bg} text-white px-4 py-1.5`} onClick={submit} data-testid="btn-lagre-bundle">{"Lagre bundle"}</button>
        </div>
      </div>
    </div>
  );
}

interface ComponentClickRow {
  componentSku: string;
  quantity: number;
  clicks: number;
  orphan: boolean;
}
interface ComponentClicksResponse {
  bundleId: string;
  bundleSku: string;
  windowDays: number;
  since: string;
  totalClicks: number;
  components: ComponentClickRow[];
}

function KomponentKlikkPanel({ bundle }: { bundle: Bundle }) {
  const q = useQuery<ComponentClicksResponse>({
    queryKey: [`/api/admin/bundles/${bundle.id}/component-clicks`],
    queryFn: async () => {
      const r = await fetch(`/api/admin/bundles/${bundle.id}/component-clicks`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  if (q.isLoading) {
    return <div className="text-xs text-slate-500 px-3 py-2" data-testid={`state-clicks-loading-${bundle.bundleSku}`}>Henter klikk…</div>;
  }
  if (q.error) {
    return <div className="text-xs text-rose-700 px-3 py-2" data-testid={`state-clicks-error-${bundle.bundleSku}`}>Kunne ikke hente klikk</div>;
  }
  const data = q.data;
  if (!data) return null;
  const max = Math.max(1, ...data.components.map((c) => c.clicks));
  return (
    <div className="px-3 py-3 bg-slate-50 border-t border-slate-100" data-testid={`panel-clicks-${bundle.bundleSku}`}>
      <div className="flex items-baseline justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider text-slate-500">Komponent-klikk · siste 30 dager</div>
        <div className="text-xs text-slate-600" data-testid={`text-clicks-total-${bundle.bundleSku}`}>
          Totalt {data.totalClicks} klikk
        </div>
      </div>
      {data.components.length === 0 ? (
        <div className="text-xs text-slate-500" data-testid={`empty-clicks-${bundle.bundleSku}`}>Ingen komponenter eller klikk registrert.</div>
      ) : (
        <ul className="space-y-1.5">
          {data.components.map((c) => {
            const pct = Math.round((c.clicks / max) * 100);
            return (
              <li
                key={c.componentSku}
                className="grid grid-cols-[160px_1fr_60px] items-center gap-3 text-xs"
                data-testid={`row-clicks-${bundle.bundleSku}-${c.componentSku}`}
              >
                <span className="font-mono truncate" title={c.componentSku}>
                  {c.componentSku}
                  {c.orphan && <span className="ml-1 text-amber-600">(fjernet)</span>}
                </span>
                <span className="h-3 bg-slate-200 relative overflow-hidden">
                  <span
                    className={`absolute inset-y-0 left-0 ${accent.bg}`}
                    style={{ width: `${pct}%` }}
                    data-testid={`bar-clicks-${bundle.bundleSku}-${c.componentSku}`}
                  />
                </span>
                <span className="text-right tabular-nums text-slate-700" data-testid={`text-clicks-${bundle.bundleSku}-${c.componentSku}`}>
                  {c.clicks}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Task #1976 — Audit-drawer for en bundle. Viser hvem/hva/når og diff
// (changedFields). Henter fra `/api/admin/bundles/:id/audit`.
interface AuditEntry {
  id: string;
  bundle_id: string;
  bundle_sku: string | null;
  action: string;
  actor: string | null;
  diff: { before?: Record<string, unknown>; after?: Record<string, unknown>; changedFields?: string[]; reason?: string } | null;
  notes: string | null;
  created_at: string;
}

function AuditDrawer({ bundle, onClose }: { bundle: Bundle; onClose: () => void }) {
  const q = useQuery<{ entries: AuditEntry[] }>({
    queryKey: [`/api/admin/bundles/${bundle.id}/audit`],
    queryFn: async () => {
      const r = await fetch(`/api/admin/bundles/${bundle.id}/audit`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const entries = q.data?.entries ?? [];
  return (
    <div className="fixed inset-0 z-50 flex justify-end" data-testid="overlay-audit-drawer">
      <button className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-label="Lukk" />
      <div className="relative bg-white border-l border-slate-200 w-full max-w-lg h-full overflow-auto p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Audit-historikk</div>
            <div className="text-base font-semibold text-slate-800">{bundle.name}</div>
            <div className="font-mono text-[11px] text-slate-500">{bundle.bundleSku}</div>
          </div>
          <button className="text-slate-400 hover:text-slate-700" onClick={onClose} data-testid="btn-lukk-audit">×</button>
        </div>
        {q.isLoading && <div className="text-sm text-slate-500" data-testid="state-audit-loading">Henter…</div>}
        {q.error && <div className="text-sm text-rose-700" data-testid="state-audit-error">Kunne ikke hente</div>}
        {!q.isLoading && entries.length === 0 && <div className="text-sm text-slate-500" data-testid="state-audit-empty">Ingen audit-rader enda.</div>}
        <ol className="space-y-3">
          {entries.map((e) => (
            <li key={e.id} className="border border-slate-200 p-3" data-testid={`row-audit-${e.id}`}>
              <div className="flex items-baseline justify-between">
                <div className="text-sm font-medium text-slate-800">
                  {e.action === "create" && "Opprettet"}
                  {e.action === "update" && "Endret"}
                  {e.action === "delete" && "Slettet"}
                  {e.action === "status_toggle" && "Status-endring"}
                </div>
                <div className="text-[11px] text-slate-500" title={e.created_at}>
                  {new Date(e.created_at).toLocaleString("nb-NO")}
                </div>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {e.actor ?? <span className="italic">Automatisk (scheduler)</span>}
              </div>
              {e.diff?.changedFields && e.diff.changedFields.length > 0 && (
                <div className="text-[11px] text-slate-700 mt-2">
                  <span className="text-slate-500">Endret felt:</span> {e.diff.changedFields.join(", ")}
                </div>
              )}
              {e.notes && <div className="text-[11px] text-slate-600 mt-1">{e.notes}</div>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export default function Bundles() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Bundle | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Task #1976 — Audit-drawer state.
  const [auditFor, setAuditFor] = useState<Bundle | null>(null);
  const toggleExpanded = (id: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const bundlesQ = useQuery<{ bundles: Bundle[] }>({
    queryKey: ["/api/admin/bundles"],
    queryFn: async () => {
      const r = await fetch("/api/admin/bundles", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const bundles = bundlesQ.data?.bundles ?? [];
  const counts = {
    total: bundles.length,
    active: bundles.filter((b) => b.status === "active").length,
    inactive: bundles.filter((b) => b.status === "inactive").length,
    components: bundles.reduce((s, b) => s + b.components.length, 0),
  };

  return (
    <>
      <NerveShell
        activeHub="nettbutikk"
        brand="Royal Tan"
        productName="MATRIX"
        pageCrumbs={["Nettbutikk", "Bundles & kit"]}
        pageTitle={t("inventory.bundles.title")}
        pageSubtitle={t("inventory.bundles.subtitle")}
        nav={nav}
        accent={accent}
        headerActions={
          <button
            className={`text-sm ${accent.bg} text-white px-3 py-1.5`}
            onClick={() => { setEditing(null); setShowNew(true); }}
            data-testid="btn-ny-bundle"
          >+ Nytt bundle</button>
        }
      >
        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label="TOTALT" value={String(counts.total)} sub={"alle bundles"} delta="" deltaTone="neutral" icon="◇" />
          <KpiCard accent={accent} label={"AKTIVE"} value={String(counts.active)} sub="trekker komponenter" delta="" deltaTone="up" icon="✓" />
          <KpiCard accent={accent} label="INAKTIVE" value={String(counts.inactive)} sub="midlertidig av" delta="" deltaTone="neutral" icon="◯" />
          <KpiCard accent={accent} label="KOMPONENTER" value={String(counts.components)} sub="totalt antall" delta="" deltaTone="neutral" icon="≡" />
        </div>

        <Card title="Alle bundles" subtitle={bundles.length ? t("bundles.bundlesLengthBundleSkuer", { count: bundles.length }) : t("bundles.ingenEnna")} className="col-span-12">
          {bundlesQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-bundles-loading">Henter…</div>}
          {bundlesQ.error && <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-bundles-error">Kunne ikke hente: {(bundlesQ.error as Error).message}</div>}
          {!bundlesQ.isLoading && bundles.length === 0 && (
            <AdminEmptyState />
          )}
          {bundles.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Bundle-SKU</th>
                  <th className="text-left">Navn</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Komponenter</th>
                  <th className="text-right">Pris</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bundles.map((b) => {
                  const isOpen = expanded.has(b.id);
                  return (
                    <Fragment key={b.id}>
                      <tr className="border-b border-slate-50" data-testid={`row-bundle-${b.bundleSku}`}>
                        <td className="py-2.5 font-mono text-xs">{b.bundleSku}</td>
                        <td className="font-medium text-slate-800">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span>{b.name}</span>
                            {(() => {
                              // Task #1976 — sesong-badge basert på valid_from/valid_to.
                              const badge = seasonBadge(b);
                              if (!badge) return null;
                              const cls = badge.tone === "amber"
                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                : "bg-rose-50 text-rose-700 border-rose-200";
                              return (
                                <span className={`text-[10px] px-1.5 py-0.5 border ${cls}`} data-testid={`badge-season-${b.bundleSku}`}>
                                  {badge.text}
                                </span>
                              );
                            })()}
                          </div>
                          {b.components.length > 0 && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {b.components.map((c) => `${c.componentSku} ×${c.quantity}`).join(" + ")}
                            </div>
                          )}
                        </td>
                        <td>
                          <StatusPill tone={b.status === "active" ? "ok" : b.status === "scheduled" ? "warn" : b.status === "expired" ? "crit" : "neutral"}>
                            {b.status === "active" ? "Aktiv" : b.status === "scheduled" ? "Planlagt" : b.status === "expired" ? "Utløpt" : "Inaktiv"}
                          </StatusPill>
                        </td>
                        <td className="text-right tabular-nums">{b.components.length}</td>
                        <td className="text-right tabular-nums">{b.priceOre != null ? `${(b.priceOre / 100).toFixed(2)} kr` : "—"}</td>
                        <td className="text-right whitespace-nowrap">
                          <button
                            className="text-xs text-slate-600 hover:underline mr-3"
                            onClick={() => toggleExpanded(b.id)}
                            data-testid={`btn-klikk-${b.bundleSku}`}
                            aria-expanded={isOpen}
                          >
                            {isOpen ? "Skjul klikk" : "Vis klikk"}
                          </button>
                          <button className={`text-xs ${accent.text} hover:underline mr-3`} onClick={() => { setEditing(b); setShowNew(true); }} data-testid={`btn-rediger-${b.bundleSku}`}>{"Rediger"}</button>
                          {/* Task #1976 — Audit-drawer trigger. */}
                          <button className="text-xs text-slate-600 hover:underline" onClick={() => setAuditFor(b)} data-testid={`btn-audit-${b.bundleSku}`}>Audit</button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr data-testid={`row-clicks-wrap-${b.bundleSku}`}>
                          <td colSpan={6} className="p-0">
                            <KomponentKlikkPanel bundle={b} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </NerveShell>
      {showNew && <NyBundleSkjema existing={editing} onClose={() => { setShowNew(false); setEditing(null); }} onSaved={() => qc.invalidateQueries({ queryKey: ["/api/admin/bundles"] })} />}
      {auditFor && <AuditDrawer bundle={auditFor} onClose={() => setAuditFor(null)} />}
    </>
  );
}
