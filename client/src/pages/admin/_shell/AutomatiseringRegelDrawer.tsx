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
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type AutomatiseringRegelRecord = {
  id: string;
  navn: string;
  trigger: string;
  betingelse?: string;
  handling: string;
  kjor7d: number;
  suksess: string;
  sist: string;
  status: "ok" | "warn";
  on: boolean;
};

const standardRecord: AutomatiseringRegelRecord = {
  id: "0",
  navn: t("automatiseringRegelDrawer:sendSmsNaarOrdreStaar"),
  trigger: "Ordre i Behandles ≥ 4 t",
  betingelse: "har telefonnr",
  handling: "Send SMS via Twilio",
  kjor7d: 38,
  suksess: "100%",
  sist: "for 12 min",
  status: "ok",
  on: true,
};

export function AutomatiseringRegelDrawerOverlay({ onClose, record }: { onClose: () => void; record?: AutomatiseringRegelRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-automatisering-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-automatisering-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-automatisering-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div className="min-w-0 pr-3">
            <div className="text-base font-semibold text-slate-900" data-testid="text-regel-navn">{r.navn}</div>
            <div className="text-[12px] text-slate-500 mt-1">
              {r.on ? <span className="text-emerald-600">{t("automatiseringRegelDrawer:paa")}</span> : <span className="text-slate-400t("automatiseringRegelDrawer:avSpanSistKjoertSpan")font-mono">{r.sist}</span>
            </div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Pipeline</div>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-[10px] tracking-wider text-blue-600 font-mono w-6">TR</span>
                <span className="text-[12px] flex-1 px-2.5 py-1.5 rounded bg-blue-50 text-blue-700 border border-blue-100">{r.trigger}</span>
              </div>
              {r.betingelse && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] tracking-wider text-slate-500 font-mono w-6">BT</span>
                  <span className="text-[12px] flex-1 px-2.5 py-1.5 rounded bg-slate-100 text-slate-700 border border-slate-200">{r.betingelse}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <span className="text-[10px] tracking-wider text-emerald-600 font-mono w-6">HD</span>
                <span className="text-[12px] flex-1 px-2.5 py-1.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-100">{r.handling}</span>
              </div>
            </div>
          </section>

          <section className="grid grid-cols-3 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("automatiseringRegelDrawer:kjoer7d")}</div>
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums" data-testid="text-regel-kjor">{r.kjor7d}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Suksess</div>
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums">{r.suksess}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Status</div>
              <div className={`text-[13px] font-semibold ${r.status === "ok" ? "text-emerald-600" : "text-amber-600"}`}>{r.status === "ok" ? "OK" : "Treg"}</div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-test-regel">{t("automatiseringRegelDrawer:testKjoering")}</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-rediger-regel">{t("automatiseringRegelDrawer:rediger")}<//button>
        </div>
      </div>
    </div>
  );
}

export default function AutomatiseringRegelDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <AutomatiseringRegelDrawerOverlay onClose={() => {}} />
    </div>
  );
}
