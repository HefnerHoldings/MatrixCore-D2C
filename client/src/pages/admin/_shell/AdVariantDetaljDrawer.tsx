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
              <div key={i} className="h-12 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type AdVariantRecord = {
  id: string;
  plattform: "Meta" | "Google" | "TikTok";
  grad: string;
  overlay: string;
  headline: string;
  beskrivelse: string;
  cta: string;
  score: number;
};

const standardRecord: AdVariantRecord = {
  id: "0",
  plattform: "Meta",
  grad: "from-amber-200 to-orange-400",
  overlay: t("adVariantDetaljDrawer:faaDenPerfekteSommerglod"),
  headline: t("adVariantDetaljDrawer:sommerklarHudPaa4Timer"),
  beskrivelse: "Self-Tan Mousse Light gir naturlig bronse uten flekker — testet av norske influensere.",
  cta: t("adVariantDetaljDrawer:handleNaa"),
  score: 9.2,
};

const plattformChip: Record<AdVariantRecord["plattform"], string> = {
  Meta: "bg-blue-100 text-blue-700",
  Google: "bg-amber-100 text-amber-700",
  TikTok: "bg-slate-900 text-white",
};

export function AdVariantDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: AdVariantRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-advariant-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-advariant-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-advariant-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className={`text-[10px] font-mono tracking-wider px-1.5 py-0.5 rounded ${plattformChip[r.plattform]}`}>{r.plattform}</span>
              <span className="text-base font-semibold text-slate-900" data-testid="text-variant-headline">{r.headline}</span>
            </div>
            <div className="text-[12px] text-slate-500 mt-1">AI-score <span className="font-semibold text-slate-700 tabular-nums">{r.score.toFixed(1)} / 10</span></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className={`relative aspect-video rounded-md bg-gradient-to-br ${r.grad} grid place-items-center`}>
              <div className="px-6 text-center text-white text-[15px] font-semibold drop-shadow leading-tight" data-testid="text-variant-overlay">{r.overlay}</div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Headline</div>
            <div className="text-[14px] font-semibold text-slate-800">{r.headline}</div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Beskrivelse</div>
            <p className="text-[13px] text-slate-700 leading-relaxed">{r.beskrivelse}</p>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Call-to-action</div>
            <span className="inline-block text-[12px] bg-pink-50 text-pink-700 font-semibold rounded px-3 py-1.5">{r.cta}</span>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-forkast-variant">Forkast</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-abtest-variant">◐ A/B</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid="btn-godkjenn-variant">✓ Godkjenn</button>
        </div>
      </div>
    </div>
  );
}

export default function AdVariantDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <AdVariantDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
