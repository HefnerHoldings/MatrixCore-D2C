import { useTranslation } from "react-i18next";
import { useEscClose, StatusPill, Sparkline } from "./_shell";
import { getLagerDrawerData } from "./drawerData";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="h-40 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

export type LagerRecord = {
  sku: string;
  produkt: string;
  beholdning: number;
  maks: number;
  lager: string;
  hastighet: string;
  eta: string;
  kritisk: boolean;
};

const standardRecord: LagerRecord = {
  sku: "RT-SP-080",
  produkt: "SPF50 Mineral",
  beholdning: 12,
  maks: 200,
  lager: "Oslo",
  hastighet: "8 / dag",
  eta: "om 4 dager",
  kritisk: true,
};

function fullSideUrl(r: LagerRecord) {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/Lager?lager=${encodeURIComponent(r.sku)}`;
}

export function LagerDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: LagerRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r: LagerRecord = record ?? standardRecord;
  const data = getLagerDrawerData(r);
  const pct = r.maks > 0 ? Math.round((r.beholdning / r.maks) * 100) : 0;
  const totalt = data.fordeling.reduce((sum, l) => sum + l.antall, 0);
  const innkjopAntall = Math.max(r.maks - r.beholdning, 0);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-lager-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-lager-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-lager-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="text-base font-semibold text-slate-900 truncate" data-testid="text-lager-produkt">{r.produkt}</div>
              {r.kritisk && <StatusPill tone="crit">{t("lager.drawer.critical", "Kritisk")}</StatusPill>}
            </div>
            <div className="text-[12px] text-slate-500 mt-0.5">
              {t("lager.drawer.sku", "SKU")}: <span className="font-mono">{r.sku}</span> · {t("lager.drawer.warehouse", "Lager")} <span className="font-medium text-slate-700">{r.lager}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl(r)}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              {t("lager.drawer.openFullPage", "Åpne full side ↗")}
            </a>
            <button
              onClick={onClose}
              className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
              data-testid="btn-lukk-drawer"
            >
              {t("lager.drawer.close", "Lukk")}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
              {t("lager.drawer.stockAt", "Beholdning på {{location}}", { location: r.lager })}
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-3xl font-semibold text-slate-900 tabular-nums leading-none" data-testid="text-beholdning">{r.beholdning}</span>
              <span className="text-[12px] text-slate-500">{t("lager.drawer.ofMax", "av {{max}} maks", { max: r.maks })}</span>
              <span className="ml-auto text-[11px] tabular-nums text-slate-500">{pct} %</span>
            </div>
            <div className="mt-2 h-2 bg-slate-100 rounded">
              <div className={`h-2 rounded ${r.kritisk ? "bg-rose-500" : "bg-amber-500"}`} style={{ width: `${Math.max(pct, 4)}%` }} />
            </div>
          </section>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("lager.drawer.salesRate", "Salgshastighet")}</div>
              <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1">{r.hastighet}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("lager.drawer.etaEmpty", "ETA tom")}</div>
              <div className={`text-sm font-semibold mt-1 ${r.kritisk ? "text-rose-600" : "text-slate-800"}`} data-testid="text-eta">{r.eta}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("lager.drawer.refillThreshold", "Påfyll-grense")}</div>
              <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1">
                {data.pafyllGrense} {t("lager.drawer.pieces", "stk")}
              </div>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("lager.drawer.historyTitle", "Lager-historikk · 30d")}</div>
            <div className="rounded-md border border-slate-200 p-3 flex items-center gap-3">
              <Sparkline data={data.historikk} color="#E11D48" height={40} />
              <div className="text-[11px] text-slate-500">
                {t("lager.drawer.from", "Fra")} <span className="font-semibold text-slate-800 tabular-nums">{data.historikk[0]} {t("lager.drawer.pieces", "stk")}</span> {t("lager.drawer.to", "til")} <span className="font-semibold text-rose-600 tabular-nums">{r.beholdning} {t("lager.drawer.pieces", "stk")}</span>
                <br /><span className="text-rose-600">{data.historikkDelta}</span>
              </div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
              {t("lager.drawer.distributionTitle", "Lager-fordeling — {{total}} totalt", { total: totalt })}
            </div>
            <ul className="space-y-1.5">
              {data.fordeling.map((l, i) => (
                <li key={i} className="flex items-center gap-3" data-testid={`row-fordeling-${l.lokasjon.toLowerCase()}`}>
                  <div className="w-24 text-[12px] text-slate-700 truncate">{l.lokasjon}</div>
                  <div className="flex-1 h-2 bg-slate-100 rounded">
                    <div className="h-2 rounded bg-blue-600" style={{ width: `${Math.min(l.andel * 1.8, 100)}%` }} />
                  </div>
                  <div className="text-[11px] tabular-nums text-slate-700 w-16 text-right">
                    {l.antall} {t("lager.drawer.pieces", "stk")}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("lager.drawer.proposedPurchase", "Foreslått innkjøp")}</div>
            <div className="rounded-md border border-slate-200 p-3 text-sm space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">{t("lager.drawer.supplier", "Leverandør")}</span>
                <span className="font-medium text-slate-800">{data.leverandor.navn}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t("lager.drawer.quantity", "Antall")}</span>
                <span className="font-semibold tabular-nums">{innkjopAntall} {t("lager.drawer.pieces", "stk")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t("lager.drawer.leadTime", "Ledetid")}</span>
                <span className="font-medium text-slate-800">{data.leverandor.ledetid}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t("lager.drawer.estimatedCost", "Estimert kostnad")}</span>
                <span className="font-semibold tabular-nums">kr {(innkjopAntall * data.leverandor.stykkpris).toLocaleString("nb-NO")}</span>
              </div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("lager.drawer.purchaseHistory", "Innkjøps-historikk")}</div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {data.innkjop.map((p, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2.5" data-testid={`row-po-${p.kode}`}>
                  <div>
                    <div className="text-sm font-medium text-slate-800 font-mono">{p.kode}</div>
                    <div className="text-[11px] text-slate-500">{p.antall} {t("lager.drawer.pieces", "stk")} · {p.dato}</div>
                  </div>
                  <StatusPill tone={p.status === "neutral" ? "neutral" : p.status}>{p.statusLabel}</StatusPill>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-flytt-lager">
            {t("lager.drawer.moveFromWarehouse", "Flytt fra annet lager")}
          </button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-bestill-na">
            {t("lager.drawer.orderNow", "+ Bestill nå")}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LagerDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <LagerDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
