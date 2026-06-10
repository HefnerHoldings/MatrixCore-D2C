import { useTranslation } from "react-i18next";
import { NerveShell, nettbutikkNav, ACCENTS } from "./_shell";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("kunder");

const radBredder: string[][] = [
  ["w-40", "w-48", "w-16", "w-20", "w-24"],
  ["w-36", "w-52", "w-20", "w-16", "w-28"],
  ["w-44", "w-44", "w-12", "w-24", "w-20"],
  ["w-32", "w-56", "w-16", "w-20", "w-24"],
  ["w-40", "w-48", "w-20", "w-16", "w-28"],
  ["w-36", "w-52", "w-12", "w-24", "w-20"],
  ["w-44", "w-40", "w-16", "w-20", "w-24"],
  ["w-32", "w-56", "w-20", "w-16", "w-28"],
  ["w-40", "w-44", "w-12", "w-24", "w-20"],
  ["w-36", "w-48", "w-16", "w-20", "w-24"],
];

export default function KunderLastingSkeleton() {
  const { t } = useTranslation();
  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={[t("customers.skeleton.crumb"), t("customers.skeleton.crumbKunder")]}
      pageTitle={t("customers.skeleton.pageTitle")}
      pageSubtitle={t("customers.skeleton.pageSubtitle")}
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="bg-white rounded-lg border border-slate-200 p-4 animate-pulse" data-testid={`skeleton-kpi-${i}`}>
            <div className="h-3 w-20 bg-slate-200 rounded mb-3" />
            <div className="h-7 w-24 bg-slate-200 rounded mb-2" />
            <div className="h-3 w-32 bg-slate-200 rounded" />
          </div>
        ))}
      </div>

      <div className="bg-white rounded-lg border border-slate-200 p-4 animate-pulse">
        <div className="flex gap-2">
          <div className="h-7 w-24 bg-slate-200 rounded-full" />
          <div className="h-7 w-32 bg-slate-200 rounded-full" />
          <div className="h-7 w-28 bg-slate-200 rounded-full" />
        </div>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="grid grid-cols-5 gap-4 px-5 py-3 border-b border-slate-100 animate-pulse" data-testid="skeleton-tabell-header">
          <div className="h-3 bg-slate-200 rounded w-24" />
          <div className="h-3 bg-slate-200 rounded w-32" />
          <div className="h-3 bg-slate-200 rounded w-16" />
          <div className="h-3 bg-slate-200 rounded w-20" />
          <div className="h-3 bg-slate-200 rounded w-24" />
        </div>
        {radBredder.map((rad, i) => (
          <div key={i} className="grid grid-cols-5 gap-4 px-5 py-3 border-b border-slate-50 animate-pulse" data-testid={`skeleton-rad-${i}`}>
            {rad.map((b, j) => (
              <div key={j} className={`h-4 bg-slate-200 rounded ${b}`} />
            ))}
          </div>
        ))}
        <div className="flex items-center justify-between px-5 py-3 animate-pulse" data-testid="skeleton-pagination">
          <div className="h-3 bg-slate-200 rounded w-32" />
          <div className="flex gap-1.5">
            <div className="h-7 bg-slate-200 rounded w-20" />
            <div className="h-7 bg-slate-200 rounded w-12" />
            <div className="h-7 bg-slate-200 rounded w-20" />
          </div>
        </div>
      </div>
    </NerveShell>
  );
}
