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
          <div className="grid grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-32 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Kort = { id: string; ikon: string; tittel: string; sub: string; valgt: boolean };
const kort: Kort[] = [
  { id: "konv",   ikon: "◈", tittel: "Konvertering",       sub: t("kampanjeWizard:direkteSalgRoasMaalVipps"),     valgt: true  },
  { id: "native", ikon: "◇", tittel: "Native Advertorial", sub: "Sponset historie i nettavis-stil",            valgt: false },
  { id: "edit",   ikon: "▤", tittel: "Editorial Review",   sub: "Anmeldelse fra anerkjent journalist",         valgt: false },
  { id: "brand",  ikon: "★", tittel: "Brand Awareness",    sub: t("kampanjeWizard:synlighetRekkeviddeMerkevareLoeft"),     valgt: false },
];

const info = [
  { ikon: "◉", tittel: t("kampanjeWizard:tydeligKonverteringsMaal"),   tekst: t("kampanjeWizard:rOASMaal35xCpa") },
  { ikon: "⚙", tittel: "Auto-optimalisering",         tekst: "Algoritmen flytter budsjett mellom annonser hver 4 t." },
  { ikon: "◐", tittel: t("kampanjeWizard:maalgruppePakkeFoelger"),      tekst: t("kampanjeWizard:vIPKunderLookalike1Blir") },
];

export function KampanjeWizardOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kampanje-wizard">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kampanje-wizard" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200 pointer-events-auto" data-testid="modal-kampanje-wizard">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">{t("kampanjeWizard:nyKampanjeSteg1Av")}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Royal Tan — Kanal velges i steg 2</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="px-6 py-5 space-y-5">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-3">{t("kampanjeWizard:velgKampanjeType")}</div>
              <div className="grid grid-cols-2 gap-3">
                {kort.map((k) => (
                  <button
                    key={k.id}
                    className={`relative text-left p-4 rounded-lg border transition ${k.valgt ? "border-slate-900 bg-slate-50 ring-2 ring-slate-900/5" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"}`}
                    data-testid={`card-type-${k.id}`}
                  >
                    {k.valgt && (
                      <span className="absolute top-2 right-2 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5" data-testid="pill-valgt">
                        ✓ Valgt
                      </span>
                    )}
                    <div className="text-2xl text-slate-800">{k.ikon}</div>
                    <div className="text-sm font-semibold text-slate-900 mt-2">{k.tittel}</div>
                    <div className="text-[12px] text-slate-500 mt-1 leading-snug">{k.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {info.map((i, idx) => (
                <div key={idx} className="rounded-md border border-slate-200 p-3" data-testid={`info-${idx}`}>
                  <div className="text-base text-slate-700">{i.ikon}</div>
                  <div className="text-[12px] font-semibold text-slate-800 mt-1">{i.tittel}</div>
                  <div className="text-[11px] text-slate-500 mt-1 leading-snug">{i.tekst}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="flex items-center gap-2 text-slate-400" data-testid="progress-steps">
              <span className="text-sm text-slate-900">●</span>
              <span className="text-sm">◯</span>
              <span className="text-sm">◯</span>
              <span className="text-sm">◯</span>
              <span className="text-[11px] text-slate-500 ml-2">Steg 1 av 4</span>
            </div>
            <div className="flex gap-2">
              <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">{t("kampanjeWizard:avbryt")}<//button>
              <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-neste">Neste →</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function KampanjeWizard() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <KampanjeWizardOverlay onClose={() => {}} />
    </div>
  );
}
