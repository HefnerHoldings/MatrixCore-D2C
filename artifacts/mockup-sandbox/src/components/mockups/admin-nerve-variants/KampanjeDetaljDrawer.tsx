import { useEscClose, StatusPill } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="h-40 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

export type KampanjeRecord = {
  kode: string;
  navn: string;
  kanal?: string;
  status?: "ok" | "warn" | "crit";
  statusLabel?: string;
  roas?: string;
  spend?: string;
};

const standardRecord: KampanjeRecord = {
  kode: "SOMMER2026",
  navn: "Sommer 2026 — Bronze Glow",
  kanal: "Meta + Instagram",
  status: "ok",
  statusLabel: "Aktiv",
  roas: "5.8x",
  spend: "kr 12 800",
};

export function KampanjeDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: KampanjeRecord }) {
  useEscClose(onClose);
  const r: KampanjeRecord = record ?? standardRecord;
  const status = r.status ?? "ok";
  const statusLabel = r.statusLabel ?? (status === "ok" ? "Aktiv" : status === "warn" ? "Slitt" : "Pauset");
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kampanje-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kampanje-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-kampanje-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-[11px] font-mono tracking-wider text-slate-500" data-testid="text-kampanje-kode">{r.kode}</div>
            <div className="text-base font-semibold text-slate-900 mt-0.5" data-testid="text-kampanje-navn">{r.navn}</div>
            <div className="mt-2"><StatusPill tone={status}>{statusLabel}</StatusPill></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">ROAS</div>
              <div className="text-lg font-semibold text-emerald-600 tabular-nums mt-1" data-testid="text-roas">{r.roas ?? "—"}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Spend i dag</div>
              <div className="text-lg font-semibold text-slate-900 tabular-nums mt-1" data-testid="text-spend">{r.spend ?? "—"}</div>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Kanal</div>
            <div className="text-sm text-slate-800">{r.kanal ?? "Meta + Instagram"}</div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Sammendrag</div>
            <p className="text-[13px] text-slate-700 leading-relaxed">
              Kampanjen presterer over mål — vurder å skalere budsjettet for de tre best presterende annonsene. AI har klart 3 nye varianter for sliten kreativ.
            </p>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-pause-kampanje">▢ Pause</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-skaler-kampanje">↗ Skalér</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
      </div>
    </div>
  );
}

export default function KampanjeDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <KampanjeDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
