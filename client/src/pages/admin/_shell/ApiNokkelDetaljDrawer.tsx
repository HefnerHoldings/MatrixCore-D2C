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

export type ApiNokkelRecord = {
  id: string;
  navn: string;
  masked: string;
  scopes: string[];
  sist: string;
  kall7: string;
  ownerName: string;
  ownerInitials: string;
  ownerColor: string;
  opprettet: string;
  alder: string;
  status: "ok" | "warn" | "crit";
};

const standardRecord: ApiNokkelRecord = {
  id: "0",
  navn: "OpenAI prod",
  masked: "sk-proj-•••• •••• 4f8c",
  scopes: ["chat", "embeddings"],
  sist: "for 12 sek",
  kall7: "8 240",
  ownerName: "Silje L.",
  ownerInitials: "SL",
  ownerColor: "#0891B2",
  opprettet: "12. mar 2025",
  alder: "62 dg",
  status: "ok",
};

const statusTone: Record<ApiNokkelRecord["status"], { fg: string; label: string }> = {
  ok: { fg: "text-emerald-600", label: "● aktiv" },
  warn: { fg: "text-amber-600", label: "▲ rotér snart" },
  crit: { fg: "text-rose-600", label: "! blokkér" },
};

export function ApiNokkelDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: ApiNokkelRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const tone = statusTone[r.status];
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-apinokkel-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-apinokkel-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-apinokkel-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-base font-semibold text-slate-900" data-testid="text-nokkel-navn">{r.navn}</div>
            <div className={`text-[12px] mt-1 ${tone.fg}`}>{tone.label} · opprettet {r.opprettet} ({r.alder})</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("apiNokkelDetaljDrawer:maskertNoekkel")}</div>
            <div className="text-[12px] font-mono text-slate-700 bg-slate-50 border border-slate-100 rounded-md p-2.5" data-testid="text-nokkel-masked">{r.masked}</div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Skopes</div>
            <div className="flex flex-wrap gap-1.5">
              {r.scopes.map((s) => (
                <span key={s} className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">{s}</span>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Kall siste 7d</div>
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums">{r.kall7}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Sist brukt</div>
              <div className="text-[13px] text-slate-700 font-mono">{r.sist}</div>
            </div>
            <div className="col-span-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Eier</div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full text-white text-[10px] grid place-items-center font-semibold" style={{ background: r.ownerColor }}>{r.ownerInitials}</div>
                <span className="text-[13px] text-slate-700">{r.ownerName}</span>
              </div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-rose-600" data-testid="btn-revoke-nokkel">Tilbakekall</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid="btn-roter-nokkel">{t("apiNokkelDetaljDrawer:roterNaa")}</button>
        </div>
      </div>
    </div>
  );
}

export default function ApiNokkelDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <ApiNokkelDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
