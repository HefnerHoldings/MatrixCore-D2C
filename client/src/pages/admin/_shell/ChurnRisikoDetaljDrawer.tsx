import { useEscClose } from "./_shell";

import { useTranslation } from "react-i18next";
function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type ChurnRisikoRecord = {
  id: string;
  navn: string;
  initialer: string;
  plan: string;
  siden: string;
  risiko: number;
  tone: "crit" | "warn" | "info";
  arsak: string;
  trend: number[];
  grep: string;
};

const standardRecord: ChurnRisikoRecord = {
  id: "0",
  navn: "Eskild Knutsen",
  initialer: "EK",
  plan: "Premium",
  siden: "14 mnd",
  risiko: 88,
  tone: "crit",
  arsak: "Ikke logget inn 67d",
  trend: [22, 18, 14, 8, 4, 2, 1],
  grep: "Ring + 1 mnd gratis",
};

const toneColor: Record<ChurnRisikoRecord["tone"], string> = {
  crit: "text-rose-600",
  warn: "text-amber-600",
  info: "text-blue-600",
};

export function ChurnRisikoDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: ChurnRisikoRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const max = Math.max(...r.trend, 1);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-churn-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-churn-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-churn-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-600 text-white text-[12px] grid place-items-center font-semibold">{r.initialer}</div>
            <div>
              <div className="text-base font-semibold text-slate-900" data-testid="text-churn-navn">{r.navn}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">{r.plan} · aktiv siden {r.siden}</div>
            </div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Risiko-score</div>
              <div className={`text-[28px] font-semibold tabular-nums ${toneColor[r.tone]}`} data-testid="text-churn-risiko">{r.risiko}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("churnRisikoDetaljDrawer:hovedaarsak")}</div>
              <div className="text-[13px] text-slate-700">{r.arsak}</div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Bruks-trend (siste 7 perioder)</div>
            <div className="flex items-end gap-1 h-20 bg-slate-50 border border-slate-100 rounded-md p-3">
              {r.trend.map((v, i) => (
                <div key={i} className="flex-1 bg-rose-400 rounded-sm" style={{ height: `${(v / max) * 100}%` }} />
              ))}
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Anbefalt grep</div>
            <div className="text-[13px] text-slate-700 bg-emerald-50 border border-emerald-100 rounded-md p-3" data-testid="text-churn-grep">{r.grep}</div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-snooze-drawer">Utsett 7d</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid="btn-trigger-grep">{t("churnRisikoDetaljDrawer:utfoerGrep")}</button>
        </div>
      </div>
    </div>
  );
}

export default function ChurnRisikoDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <ChurnRisikoDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
