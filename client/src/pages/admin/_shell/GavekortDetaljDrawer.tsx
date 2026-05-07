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
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type GavekortRecord = {
  id: string;
  kode: string;
  kjopt: string;
  kjoper: string;
  mottaker: string;
  verdi: string;
  gjenstaar: string;
  utlop: string;
  status: "Aktiv" | "Brukt opp" | t("gavekortDetaljDrawer:utloept") | "Sperret";
};

const standardRecord: GavekortRecord = {
  id: "RT-0000-0000",
  kode: "RT-0000-0000",
  kjopt: "—",
  kjoper: "—",
  mottaker: "—",
  verdi: "—",
  gjenstaar: "—",
  utlop: "—",
  status: "Aktiv",
};

const statusTone: Record<GavekortRecord["status"], string> = {
  Aktiv: "text-blue-600",
  "Brukt opp": "text-slate-500",
  Utløpt: "text-amber-600",
  Sperret: "text-rose-600",
};

export function GavekortDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: GavekortRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-gavekort-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-gavekort-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-gavekort-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="font-mono text-base font-semibold text-slate-900" data-testid="text-gavekort-kode">{r.kode}</div>
            <div className={`text-[12px] mt-1 ${statusTone[r.status]}`}>{r.status} · {t("gavekortDetaljDrawer:utloeper")} {r.utlop}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="rounded-md p-5 text-white" style={{ background: "linear-gradient(135deg, #d4af37 0%, #8a6d1f 100%)" }}>
            <div className="text-[10px] tracking-wider uppercase opacity-80">Royal Tan</div>
            <div className="font-mono text-lg mt-2">{r.kode}</div>
            <div className="flex items-end justify-between mt-4">
              <div>
                <div className="text-[10px] uppercase tracking-wider opacity-80">{t("gavekortDetaljDrawer:gjenstaar")}</div>
                <div className="text-2xl font-semibold tabular-nums">{r.gjenstaar}</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider opacity-80">Verdi</div>
                <div className="text-base tabular-nums opacity-90">{r.verdi}</div>
              </div>
            </div>
          </section>

          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("gavekortDetaljDrawer:kjoeper")}</div>
              <div className="text-[13px] text-slate-700">{r.kjoper}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Mottaker</div>
              <div className="text-[13px] text-slate-700">{r.mottaker}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("gavekortDetaljDrawer:kjoept")}</div>
              <div className="text-[13px] text-slate-700 tabular-nums">{r.kjopt}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("gavekortDetaljDrawer:utloep")}</div>
              <div className="text-[13px] text-slate-700 tabular-nums">{r.utlop}</div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-rose-600" data-testid="btn-sperr-gavekort">Sperr</button>
          <button className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 hover:bg-blue-700" data-testid="btn-resend-gavekort">{t("gavekortDetaljDrawer:sendPaaNytt")}</button>
        </div>
      </div>
    </div>
  );
}

export default function GavekortDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <GavekortDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
