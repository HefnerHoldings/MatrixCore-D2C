// Task #450 — Bundles & kit-administrasjon.
//
// Lar admin lage et bundle-SKU som ved bestilling trekker fra
// komponent-SKU-er definert her. Selve ekspandering skjer i
// inventory-service.ts under decrement/restore.

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";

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
  components: BundleComponent[];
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
          <button className="text-sm border border-slate-200 px-4 py-1.5 hover:bg-slate-50" onClick={onClose} data-testid="btn-avbryt-bundle">Avbryt</button>
          <button className={`text-sm ${accent.bg} text-white px-4 py-1.5`} onClick={submit} data-testid="btn-lagre-bundle">Lagre bundle</button>
        </div>
      </div>
    </div>
  );
}

export default function Bundles() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Bundle | null>(null);
  const [showNew, setShowNew] = useState(false);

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
        pageTitle="Bundles & kit"
        pageSubtitle="Bundle-SKU-er som trekker fra komponenter ved bestilling"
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
          <KpiCard accent={accent} label="TOTALT" value={String(counts.total)} sub="alle bundles" delta="" deltaTone="neutral" icon="◇" />
          <KpiCard accent={accent} label="AKTIVE" value={String(counts.active)} sub="trekker komponenter" delta="" deltaTone="up" icon="✓" />
          <KpiCard accent={accent} label="INAKTIVE" value={String(counts.inactive)} sub="midlertidig av" delta="" deltaTone="neutral" icon="◯" />
          <KpiCard accent={accent} label="KOMPONENTER" value={String(counts.components)} sub="totalt antall" delta="" deltaTone="neutral" icon="≡" />
        </div>

        <Card title="Alle bundles" subtitle={bundles.length ? `${bundles.length} bundle-SKU-er` : "Ingen ennå"} className="col-span-12">
          {bundlesQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-bundles-loading">Henter…</div>}
          {bundlesQ.error && <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-bundles-error">Kunne ikke hente: {(bundlesQ.error as Error).message}</div>}
          {!bundlesQ.isLoading && bundles.length === 0 && (
            <div className="text-sm text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100" data-testid="state-bundles-empty">
              Ingen bundles ennå. Klikk "Nytt bundle" for å opprette det første kit-produktet.
            </div>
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
                {bundles.map((b) => (
                  <tr key={b.id} className="border-b border-slate-50" data-testid={`row-bundle-${b.bundleSku}`}>
                    <td className="py-2.5 font-mono text-xs">{b.bundleSku}</td>
                    <td className="font-medium text-slate-800">
                      {b.name}
                      {b.components.length > 0 && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {b.components.map((c) => `${c.componentSku} ×${c.quantity}`).join(" + ")}
                        </div>
                      )}
                    </td>
                    <td><StatusPill tone={b.status === "active" ? "ok" : "neutral"}>{b.status === "active" ? "Aktiv" : "Inaktiv"}</StatusPill></td>
                    <td className="text-right tabular-nums">{b.components.length}</td>
                    <td className="text-right tabular-nums">{b.priceOre != null ? `${(b.priceOre / 100).toFixed(2)} kr` : "—"}</td>
                    <td className="text-right">
                      <button className={`text-xs ${accent.text} hover:underline`} onClick={() => { setEditing(b); setShowNew(true); }} data-testid={`btn-rediger-${b.bundleSku}`}>Rediger</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </NerveShell>
      {showNew && <NyBundleSkjema existing={editing} onClose={() => { setShowNew(false); setEditing(null); }} onSaved={() => qc.invalidateQueries({ queryKey: ["/api/admin/bundles"] })} />}
    </>
  );
}
