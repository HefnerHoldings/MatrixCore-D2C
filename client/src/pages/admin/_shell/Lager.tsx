import { useCallback, useMemo } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { LagerDetaljDrawerOverlay, LagerRecord } from "./LagerDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { useProducts, useProductStats, useWooSyncStatus, formatRelative, rowKeyboardProps, type ProductRow } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("lager");

function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" {
  if (s === "active") return "ok";
  if (s === "draft") return "warn";
  if (s === "archived") return "crit";
  return "neutral";
}

function statusText(s: string): string {
  if (s === "active") return "Aktiv";
  if (s === "draft") return "Utkast";
  if (s === "archived") return "Utgått";
  return s;
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function formatRelativeFromNow(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const diffMin = Math.floor((Date.now() - t) / 60000);
  if (diffMin < 1) return "akkurat nå";
  if (diffMin < 60) return `${diffMin} min siden`;
  const h = Math.floor(diffMin / 60);
  if (h < 24) return `${h} t siden`;
  const d = Math.floor(h / 24);
  return `${d} d siden`;
}

export default function Lager() {
  const productsQ = useProducts({ limit: 100 });
  const statsQ = useProductStats();
  const syncQ = useWooSyncStatus();

  const all: ProductRow[] = productsQ.data || [];
  const stats = statsQ.data;
  const sync = syncQ.data;
  const inv = sync?.latestInventory;
  const lagerKoblingValue = syncQ.isLoading
    ? "—"
    : inv
    ? `${sync.successLast24h}/${sync.totalLast24h}`
    : sync?.connected
    ? "0/0"
    : "0/1";
  const lagerKoblingSub = syncQ.isLoading
    ? "henter…"
    : inv
    ? `siste inventory-sync ${formatRelativeFromNow(inv.startedAt)} (${inv.status})`
    : "ingen inventory-sync registrert";
  const lagerKoblingDelta = syncQ.isLoading
    ? "henter…"
    : sync && sync.failuresLast24h > 0
    ? `${sync.failuresLast24h} feil siste 24t`
    : sync?.connected
    ? "OK"
    : "kobling pågår";
  const lagerKoblingTone: "up" | "down" | "neutral" =
    sync && sync.failuresLast24h > 0 ? "down" : sync?.connected ? "up" : "neutral";

  const sliceArchived = useMemo(() => all.filter((p) => p.status === "archived"), [all]);
  const sliceDrafts = useMemo(() => all.filter((p) => p.status === "draft"), [all]);
  const sliceActive = useMemo(() => all.filter((p) => p.status === "active"), [all]);

  const resolveLager = useCallback((id: string): LagerRecord | null => {
    const p = all.find((x) => x.slug === id);
    if (!p) return null;
    return { sku: p.slug, produkt: p.name, beholdning: 0, maks: 0, lager: "Oslo" as const, hastighet: "—", eta: "—", kritisk: p.status === "archived" };
  }, [all]);
  const [valgtLager, setValgtLager] = useOverlayParam<LagerRecord>("lager", resolveLager);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lager"]}
      pageTitle="Lager"
      pageSubtitle="Beholdning og leverandører — kobling til WooCommerce-lager pågår"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-importer-leverandor">↧ Importer fra leverandør</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 opacity-50 cursor-not-allowed`} disabled data-testid="btn-bestill-alle">+ Bestill alle kritiske</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Lager</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? `${stats.total} produkter i katalogen — lokal lagerdata ikke tilgjengelig ennå (kobling til WooCommerce ventes)` : "Henter katalog…"}.
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="TOTALT SKUer" value={stats ? String(stats.total) : "—"} sub="aktive varenummer" delta={stats ? `${stats.active} publisert` : "henter…"} deltaTone="neutral" icon="▦" />
        <KpiCard accent={accent} label="UTGÅTT" value={stats ? String(stats.archived) : "—"} sub="ute av sortiment" delta={stats && stats.archived > 0 ? "se nedenfor" : "ingen"} deltaTone="neutral" icon="◯" />
        <KpiCard accent={accent} label="UTKAST" value={stats ? String(stats.draft) : "—"} sub="venter publisering" delta={stats && stats.draft > 0 ? "krever oppfølging" : "ingen"} deltaTone="neutral" icon="✎" />
        <KpiCard accent={accent} label="LAGER-KOBLING" value={lagerKoblingValue} sub={lagerKoblingSub} delta={lagerKoblingDelta} deltaTone={lagerKoblingTone} icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "DATAKILDE", text: "Lokal lagerdata ikke tilgjengelig", sub: "Lager hentes fra WooCommerce — synkronisering ennå ikke aktivert i admin. Tall vises når koblingen er i drift.", onClick: goto("rapport"), testId: "ai-lager-0" },
          { tone: "kritisk", label: "ARKIVERT",
            text: statsQ.isError ? "Arkiv-status utilgjengelig" : (statsQ.isSuccess ? (stats!.archived > 0 ? `${stats!.archived} produkter er arkivert` : "Ingen arkiverte produkter") : "Henter arkivstatus…"),
            sub: statsQ.isError ? `Feil: ${(statsQ.error as Error).message}` : "Arkiverte SKU-er bør fjernes fra produkthylle og leverandør-bestillinger.", onClick: goto("prod"), testId: "ai-lager-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Katalog-status" subtitle={all.length ? `${all.length} produkter — sortert etter status` : "Henter…"} className="col-span-8">
          {productsQ.isLoading && <StateNote testId="state-lager-loading">Henter produktkatalog…</StateNote>}
          {productsQ.error && <StateNote testId="state-lager-error">Kunne ikke hente produkter: {String((productsQ.error as Error).message)}</StateNote>}
          {!productsQ.isLoading && !productsQ.error && all.length === 0 && (
            <StateNote testId="state-lager-empty">Ingen produkter i databasen ennå.</StateNote>
          )}
          {all.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Produkt</th>
                  <th className="text-left">Slug</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Sist oppdatert</th>
                  <th className="text-right"></th>
                </tr>
              </thead>
              <tbody>
                {all.slice(0, 12).map((r) => {
                  const activate = () => setValgtLager({ sku: r.slug, produkt: r.name, beholdning: 0, maks: 0, lager: "Oslo", hastighet: "—", eta: "—", kritisk: r.status === "archived" }, r.slug);
                  return (
                  <tr
                    key={r.id}
                    className={`border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100 ${r.status === "archived" ? "bg-rose-50/40" : ""}`}
                    onClick={activate}
                    {...rowKeyboardProps(activate)}
                    aria-label={`Åpne SKU ${r.slug}`}
                    data-testid={`row-lager-${r.slug}`}
                  >
                    <td className="py-2.5 font-medium text-slate-800">{r.name}</td>
                    <td className="text-slate-500 text-xs">{r.slug}</td>
                    <td><StatusPill tone={statusTone(r.status)}>{statusText(r.status)}</StatusPill></td>
                    <td className="text-right text-xs text-slate-500">{formatRelative(r.updatedAt)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); activate(); }}
                        className={`text-[11px] ${accent.text} font-medium hover:underline`}
                        data-testid={`btn-vis-${r.slug}`}
                      >
                        Vis →
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Status-fordeling" subtitle={stats ? `${stats.total} produkter (aggregert)` : "Henter…"} className="col-span-4">
          {statsQ.isLoading && <StateNote testId="state-fordeling-loading">Laster fordeling…</StateNote>}
          {statsQ.isError && <StateNote testId="state-fordeling-error">Kunne ikke hente fordeling: {String((statsQ.error as Error).message)}</StateNote>}
          {stats && (
            <>
              <ul className="space-y-3">
                <li className="flex items-center justify-between pb-2 border-b border-slate-50">
                  <span className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-emerald-500" />Aktive</span>
                  <span className="text-slate-500 tabular-nums">{stats.active}</span>
                </li>
                <li className="flex items-center justify-between pb-2 border-b border-slate-50">
                  <span className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-amber-500" />Utkast</span>
                  <span className="text-slate-500 tabular-nums">{stats.draft}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-rose-500" />Utgått</span>
                  <span className="text-slate-500 tabular-nums">{stats.archived}</span>
                </li>
              </ul>
              {all.length > 0 && stats.total > Math.min(all.length, 12) && (
                <div className="text-[11px] text-slate-400 mt-3 pt-3 border-t border-slate-50">
                  Tabell viser {Math.min(all.length, 12)} av {stats.total}. Tallene over er aggregert fra hele katalogen.
                </div>
              )}
              {sliceActive.length + sliceDrafts.length + sliceArchived.length === 0 && stats.total === 0 && (
                <div className="text-[11px] text-slate-400 mt-3">Ingen produkter ennå.</div>
              )}
            </>
          )}
        </Card>
      </div>

      <Card title="Datakilde" subtitle="Hvor henter vi lagerdata fra?" className="col-span-12">
        <div className="text-sm text-slate-600 leading-relaxed space-y-2">
          <p>Denne siden viser kun katalog-metadata fra hovedappens products-tabell. Faktiske beholdninger (antall på lager, plassering, etterforsyning, leverandør-ledetid) hentes ikke ennå.</p>
          <p>Lagerdata kommer fra WooCommerce. For å aktivere full lagervisning må vi koble en synkroniseringsjobb som henter <code className="bg-slate-100 px-1 rounded">stock_quantity</code> og <code className="bg-slate-100 px-1 rounded">manage_stock</code> per produkt fra Woo-API-et og lagrer dem lokalt.</p>
        </div>
      </Card>
    </NerveShell>
    {valgtLager && <LagerDetaljDrawerOverlay record={valgtLager} onClose={() => setValgtLager(null)} />}
    </>
  );
}
