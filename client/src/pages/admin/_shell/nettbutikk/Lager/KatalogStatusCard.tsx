import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Card, StatusPill, ACCENTS } from "../../shared/_shell";
import { ProductThumb } from "../../shared/_thumb";
import { formatRelative, rowKeyboardProps, useProducts, useProductStats, type ProductRow } from "@/hooks/useAdminApi";
import { buildProduktRecord, type ProduktRecord } from "../ProduktDetaljDrawer";
import type { LagerRecord } from "../LagerDetaljDrawer";
import i18n from "@/i18n";

const accent = ACCENTS.blue;

function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" {
  if (s === "active") return "ok";
  if (s === "draft") return "warn";
  if (s === "archived") return "crit";
  return "neutral";
}
function statusText(s: string): string {
  if (s === "active") return "Aktiv";
  if (s === "draft") return "Utkast";
  if (s === "archived") return i18n.t("adminI18n.katalogStatusCard.utgatt", "Utgått");
  return s;
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

// Task #1973 — Katalog-status + status-fordeling (utdrag fra Lager.tsx).
export function KatalogStatusCard({
  onOpenLager,
  onOpenProdukt,
}: {
  onOpenLager: (rec: LagerRecord, slug: string) => void;
  onOpenProdukt: (rec: ProduktRecord, slug: string) => void;
}) {
  const { t } = useTranslation();
  const productsQ = useProducts({ limit: 100 });
  const statsQ = useProductStats();
  const all: ProductRow[] = productsQ.data || [];
  const stats = statsQ.data;
  const sliceArchived = useMemo(() => all.filter((p) => p.status === "archived"), [all]);
  const sliceDrafts = useMemo(() => all.filter((p) => p.status === "draft"), [all]);
  const sliceActive = useMemo(() => all.filter((p) => p.status === "active"), [all]);

  return (
    <div className="grid grid-cols-12 gap-4">
      <Card title="Katalog-status" subtitle={all.length ? `${all.length} produkter — sortert etter status` : "Henter…"} className="col-span-8">
        {productsQ.isLoading && <StateNote testId="state-lager-loading">Henter produktkatalog…</StateNote>}
        {productsQ.error && <StateNote testId="state-lager-error">Kunne ikke hente produkter: {String((productsQ.error as Error).message)}</StateNote>}
        {!productsQ.isLoading && !productsQ.error && all.length === 0 && (
          <StateNote testId="state-lager-empty">{i18n.t("adminI18n.katalogStatusCard.ingenProdukterDb", "Ingen produkter i databasen ennå.")}</StateNote>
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
                const activate = () => onOpenLager({ sku: r.slug, produkt: r.name, beholdning: 0, maks: 0, lager: null, hastighet: "—", eta: "—", kritisk: r.status === "archived" }, r.slug);
                return (
                  <tr
                    key={r.id}
                    className={`border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100 ${r.status === "archived" ? "bg-rose-50/40" : ""}`}
                    onClick={activate}
                    {...rowKeyboardProps(activate)}
                    aria-label={t("lager.aapneSku", { rslug: r.slug })}
                    data-testid={`row-lager-${r.slug}`}
                  >
                    <td className="py-2.5 font-medium text-slate-800">
                      <div className="flex items-center gap-2">
                        <ProductThumb
                          url={r.primaryImageUrl}
                          name={r.name}
                          fallbackKey={r.slug}
                          testIdPrefix="lager"
                          testIdSuffix={r.slug}
                          onActivate={() => onOpenProdukt(buildProduktRecord({ id: r.slug, navn: r.name, sku: r.slug }), r.slug)}
                        />
                        <span>{r.name}</span>
                      </div>
                    </td>
                    <td className="text-slate-500 text-xs">{r.slug}</td>
                    <td><StatusPill tone={statusTone(r.status)}>{statusText(r.status)}</StatusPill></td>
                    <td className="text-right text-xs text-slate-500">{formatRelative(r.updatedAt)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); activate(); }}
                        className={`text-[11px] ${accent.text} font-medium hover:underline`}
                        data-testid={`btn-vis-${r.slug}`}
                      >Vis →</button>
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
                <span className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-rose-500" />{i18n.t("adminI18n.katalogStatusCard.utgattLabel", "Utgått")}</span>
                <span className="text-slate-500 tabular-nums">{stats.archived}</span>
              </li>
            </ul>
            {all.length > 0 && stats.total > Math.min(all.length, 12) && (
              <div className="text-[11px] text-slate-400 mt-3 pt-3 border-t border-slate-50">
                Tabell viser {Math.min(all.length, 12)} av {stats.total}. Tallene over er aggregert fra hele katalogen.
              </div>
            )}
            {sliceActive.length + sliceDrafts.length + sliceArchived.length === 0 && stats.total === 0 && (
              <div className="text-[11px] text-slate-400 mt-3">{i18n.t("adminI18n.katalogStatusCard.ingenProdukterEnna", "Ingen produkter ennå.")}</div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
