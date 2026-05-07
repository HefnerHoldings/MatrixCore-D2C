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

export type TeamMedlemRecord = {
  id: string;
  name: string;
  email: string;
  role: "Admin" | t("teamMedlemDetaljDrawer:redaktoer") | "Analytiker" | "Lese";
  last: string;
  mfa: boolean;
  initials: string;
  color: string;
};

const standardRecord: TeamMedlemRecord = {
  id: "—",
  name: "—",
  email: "—",
  role: "Admin",
  last: "—",
  mfa: false,
  initials: "—",
  color: "#0891B2",
};

const roleTone: Record<TeamMedlemRecord["role"], string> = {
  Admin: "bg-amber-50 text-amber-700",
  {t("teamMedlemDetaljDrawer:redaktoerBgBlue50Text")}
  Analytiker: "bg-emerald-50 text-emerald-700",
  Lese: "bg-slate-100 text-slate-700",
};

export function TeamMedlemDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: TeamMedlemRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-medlem-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-medlem-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-team-medlem-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full text-white text-[12px] grid place-items-center font-semibold" style={{ background: r.color }}>{r.initials}</div>
            <div>
              <div className="text-base font-semibold text-slate-900" data-testid="text-medlem-name">{r.name}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">{r.email}</div>
            </div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Rolle</div>
              <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded ${roleTone[r.role]}`}>{r.role}</span>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Sist innlogget</div>
              <div className="text-[13px] text-slate-700 font-mono">{r.last}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">MFA</div>
              {r.mfa
                ? <span className="text-[12px] font-semibold text-emerald-600">✓ Aktivert</span>
                : <span className="text-[12px] font-semibold text-rose-600">! Mangler</span>}
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Konto-status</div>
              <div className="text-[12px] font-semibold text-emerald-600">Aktiv</div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-rose-600" data-testid="btn-fjern-medlem">Fjern medlem</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-bytt-rolle">Bytt rolle</button>
          <button className="text-sm bg-cyan-600 text-white rounded-md px-3 py-1.5 hover:bg-cyan-700" data-testid="btn-send-mfa">{t("teamMedlemDetaljDrawer:sendMfaPaaminnelse")}</button>
        </div>
      </div>
    </div>
  );
}

export default function TeamMedlemDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <TeamMedlemDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
