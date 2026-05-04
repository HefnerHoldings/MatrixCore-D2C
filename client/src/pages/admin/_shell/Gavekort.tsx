import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, RABATT_HUB_TABS } from "./HubTabs";
import { useOrderStats, useGiftCardDesigns, adminModulesApi, type GiftCardDesignRow } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
// Task #966 — Gavekort er nå en fane i Rabatter & gavekort-hub-en. Sidebaren
// highlighter "Rabatter & gavekort" når brukeren er her.
const nav = nettbutikkNav("rabatt");

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function DesignDrawer({ open, onClose, onSaved, editing }: { open: boolean; onClose: () => void; onSaved: () => void; editing: GiftCardDesignRow | null }) {
  const [name, setName] = useState(editing?.name ?? "");
  const [gradient, setGradient] = useState(editing?.gradient ?? "linear-gradient(135deg, #d4af37 0%, #8a6d1f 100%)");
  const [isDefault, setIsDefault] = useState(editing?.isDefault ?? false);
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-design-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[440px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{editing ? "Rediger design" : "Nytt gavekort-design"}</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-design-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-design-name" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Gradient (CSS)</label>
            <input value={gradient} onChange={(e) => setGradient(e.target.value)} className="mt-1 w-full text-[12px] font-mono border border-slate-200 rounded-md px-3 py-2" data-testid="input-design-gradient" />
            <div className="mt-2 h-20 rounded-md" style={{ background: gradient }} aria-hidden="true" />
          </div>
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} data-testid="checkbox-design-default" />
            Standard-design
          </label>
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} data-testid="checkbox-design-active" />
            Aktivt
          </label>
          {error && <div className="text-[12px] text-rose-600">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">Avbryt</button>
            <button
              disabled={!name.trim() || saving}
              onClick={async () => {
                setSaving(true); setError(null);
                try {
                  const body = { name: name.trim(), gradient, isDefault, isActive };
                  if (editing) await adminModulesApi.updateGiftCardDesign(editing.id, body);
                  else await adminModulesApi.createGiftCardDesign(body);
                  onSaved(); onClose();
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
              }}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-design"
            >{saving ? "Lagrer…" : editing ? "Lagre" : "Opprett design"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Gavekort() {
  const qc = useQueryClient();
  const statsQ = useOrderStats(30);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const designsQ = useGiftCardDesigns({ page, search });
  const designs = designsQ.data?.rows ?? [];
  const total = designsQ.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 25));
  const stats = statsQ.data;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<GiftCardDesignRow | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/admin/gift-cards/designs"] });

  const onDelete = async (d: GiftCardDesignRow) => {
    if (!confirm(`Slette gavekort-design «${d.name}»?`)) return;
    await adminModulesApi.deleteGiftCardDesign(d.id);
    refresh();
  };

  const activeCount = designs.filter((d) => d.isActive).length;

  return (
    <NerveShell
      activeHub="nettbutikk" brand="Royal Tan" productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Rabatter & gavekort", "Gavekort-design"]}
      pageTitle="Gavekort-design" pageSubtitle="Design-katalog og innstillinger for digitale gavekort"
      nav={nav} accent={accent}
      headerActions={
        <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-utsted-gavekort">+ Nytt design</button>
      }
    >
      <HubTabs activeId="gavekort" tabs={RABATT_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Gavekort-oversikt</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? `Plattform har ${stats.totalOrders} ordre siste 30d.` : "Henter ordre-statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="DESIGNS"        value={designsQ.isSuccess ? String(total) : "—"} sub={`${activeCount} aktive`} icon="◈" />
        <KpiCard accent={accent} label="STANDARD"       value={designs.find((d) => d.isDefault)?.name?.slice(0, 12) ?? "—"} sub="standard ved utstedelse" icon="★" />
        <KpiCard accent={accent} label="AKTIVE DESIGNS" value={String(activeCount)} sub="i bruk" icon="✓" />
        <KpiCard accent={accent} label="ORDRE 30d"      value={stats ? String(stats.totalOrders) : "—"} sub={stats ? `${stats.completedOrders} fullført` : "—"} icon="↗" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "POTENSIAL",
            text: stats ? `${stats.totalOrders} ordre / 30d gir basis for kampanje` : "Henter…",
            sub: "Julen øker typisk gavekort-salg 4x — planlegg kampanje fra 15. november.",
            onClick: goto("rapport"), testId: "ai-gavekort-0" },
          { tone: "mulighet", label: "DESIGN",
            text: designsQ.isSuccess ? `${total} designs registrert` : "Henter…",
            sub: "Bruk «Nytt design»-knappen for å legge til sesongbaserte varianter.",
            onClick: () => { setEditing(null); setDrawerOpen(true); }, testId: "ai-gavekort-1" },
        ]}
      />

      <Card title="Gavekort-design" subtitle={designsQ.isSuccess ? `${total} ${total === 1 ? "design" : "designs"}` : "—"} className="col-span-12"
        action={
          <input type="text" placeholder="Søk design…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-blue-500" data-testid="input-search-design" />
        }
      >
        {designsQ.isLoading && <StateNote testId="state-design-loading">Henter designs…</StateNote>}
        {designsQ.isError && <StateNote testId="state-design-error" tone="warn">Feil: {(designsQ.error as Error).message}</StateNote>}
        {designsQ.isSuccess && designs.length === 0 && (
          <div className="py-10 text-center" data-testid="empty-designs">
            <div className="text-sm text-slate-700 font-medium">Ingen gavekort-design ennå.</div>
            <div className="text-[12px] text-slate-500 mt-1 mb-3">Opprett ditt første design for å aktivere gavekort-salg.</div>
            <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-create-design">Opprett ditt første gavekort-design</button>
          </div>
        )}
        {designs.length > 0 && (
          <>
            <div className="grid grid-cols-3 gap-4">
              {designs.map((d) => (
                <div key={d.id} className={`relative rounded-md border ${d.isActive ? "border-slate-200" : "border-dashed border-slate-300 opacity-70"} overflow-hidden`} data-testid={`card-design-${d.id}`}>
                  <div className="aspect-[7/4] p-3 text-white text-[11px] flex flex-col justify-between" style={{ background: d.gradient }}>
                    <span className="font-semibold tracking-wider text-[10px] uppercase">Royal Tan</span>
                    <span className="text-[9px] opacity-80">{d.name}</span>
                    {d.isDefault && <span className="absolute top-1.5 right-1.5 text-[9px] bg-white/95 text-slate-800 px-1.5 py-0.5 rounded font-semibold">Standard</span>}
                  </div>
                  <div className="px-3 py-2.5 bg-white">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-medium text-slate-800">{d.name}</div>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full ${d.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{d.isActive ? "Aktivt" : "Pauset"}</span>
                    </div>
                    <div className="flex items-center justify-end gap-3 mt-2">
                      <button onClick={() => { setEditing(d); setDrawerOpen(true); }} className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-edit-design-${d.id}`}>Rediger</button>
                      <button onClick={() => onDelete(d)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-design-${d.id}`}>Slett</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100">
              <div className="text-[11px] text-slate-500" data-testid="text-pagination">Side {page} av {totalPages} · {total} totalt</div>
              <div className="flex gap-2">
                <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-prev-page">← Forrige</button>
                <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-next-page">Neste →</button>
              </div>
            </div>
          </>
        )}
      </Card>

      <DesignDrawer key={editing?.id ?? "new"} open={drawerOpen} onClose={() => setDrawerOpen(false)} onSaved={refresh} editing={editing} />
    </NerveShell>
  );
}
