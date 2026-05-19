import { useEscClose } from "../shared/_shell";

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
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type EpostFlowRecord = {
  id: string;
  navn: string;
  steps: string[];
  antall: number;
  inntekt: string;
  status: "ok" | "warn" | "crit" | "info" | "neutral";
  statusLabel: string;
};

const standardRecord: EpostFlowRecord = {
  id: "0",
  navn: "Velkomst-serie",
  steps: ["Velkomst", "Produktguide", "Rabatt 10%", "Sosiale bevis"],
  antall: 1248,
  inntekt: "kr 84 200",
  status: "ok",
  statusLabel: "Aktiv",
};

const statusTone: Record<EpostFlowRecord["status"], string> = {
  ok: "text-emerald-600",
  warn: "text-amber-600",
  crit: "text-rose-600",
  info: "text-blue-600",
  neutral: "text-slate-600",
};

export function EpostFlowDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: EpostFlowRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-epostflow-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-epostflow-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-epostflow-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-base font-semibold text-slate-900" data-testid="text-flow-navn">{r.navn}</div>
            <div className={`text-[12px] mt-1 ${statusTone[r.status]}`}>{r.statusLabel}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Sekvens ({r.steps.length} steg)</div>
            <ol className="space-y-2">
              {r.steps.map((s, i) => (
                <li key={i} className="flex items-center gap-3 bg-slate-50 border border-slate-100 rounded-md px-3 py-2">
                  <span className="w-6 h-6 rounded-full bg-pink-100 text-pink-600 text-[11px] grid place-items-center font-semibold shrink-0">{i + 1}</span>
                  <span className="text-[13px] text-slate-700">{s}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("adminMisc.iFlowNa")}</div>
              <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-flow-antall">{r.antall.toLocaleString("no-NO")}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Inntekt 30d</div>
              <div className="text-[22px] font-semibold text-pink-600 tabular-nums">{r.inntekt}</div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-pause-flow">Pause</button>
          <button className="text-sm bg-pink-600 text-white rounded-md px-3 py-1.5 hover:bg-pink-700" data-testid="btn-rediger-flow">{"Rediger flow"}</button>
        </div>
      </div>
    </div>
  );
}

export default function EpostFlowDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <EpostFlowDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
