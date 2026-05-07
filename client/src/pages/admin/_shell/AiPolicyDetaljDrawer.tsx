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
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type AiPolicyRecord = {
  id: string;
  bruksomrade: string;
  modell: string;
  begrensninger: string[];
};

const standardRecord: AiPolicyRecord = {
  id: "artikkel-generering",
  bruksomrade: "Artikkel-generering",
  modell: "Claude Sonnet 4.5",
  begrensninger: [t("aiPolicyDetaljDrawer:maks3000TokensForespoersel"), "Krever menneske-godkjenning over 1 500 ord"],
};

export function AiPolicyDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: AiPolicyRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-aipolicy-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-aipolicy-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-aipolicy-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-base font-semibold text-slate-900" data-testid="text-policy-bruksomrade">{r.bruksomrade}</div>
            <div className="text-[12px] text-slate-500 mt-1">Modell: <span className="font-medium text-slate-700">{r.modell}</span></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("aiPolicyDetaljDrawer:bruksomraade")}</div>
            <span className="text-[12px] px-2.5 py-1 rounded bg-violet-50 text-violet-700 border border-violet-100 font-medium">{r.bruksomrade}</span>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Modell</div>
            <span className="text-[12px] px-2.5 py-1 rounded bg-cyan-50 text-cyan-700 border border-cyan-100 font-medium">{r.modell}</span>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Begrensninger</div>
            <ul className="space-y-2">
              {r.begrensninger.map((b, i) => (
                <li key={i} className="text-[12px] px-3 py-2 rounded bg-slate-50 text-slate-700 border border-slate-100" data-testid={`text-policy-begrensning-${i}`}>{b}</li>
              ))}
            </ul>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-test-policy-drawer">↗ Test policy</button>
          <button className="text-sm bg-cyan-600 text-white rounded-md px-3 py-1.5 hover:bg-cyan-700" data-testid="btn-rediger-policy">{t("aiPolicyDetaljDrawer:rediger")}<//button>
        </div>
      </div>
    </div>
  );
}

export default function AiPolicyDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <AiPolicyDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
