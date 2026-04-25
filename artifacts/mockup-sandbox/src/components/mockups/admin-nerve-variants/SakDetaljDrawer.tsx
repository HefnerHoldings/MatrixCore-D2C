import { useEscClose, StatusPill } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-12 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type SakRecord = {
  id: string;
  navn: string;
  initialer: string;
  kanal: string;
  preview: string;
  tag: string;
  ventet: string;
  prioritet: "Høy" | "Middels" | "Lav";
  tildelt: string;
};

const standardRecord: SakRecord = {
  id: "S-9821",
  navn: "Ingrid Halvorsen",
  initialer: "IH",
  kanal: "Chat",
  preview: "Hei, har bestilt Self-Tan Mousse Light men har ikke fått sporings-link…",
  tag: "Frakt",
  ventet: "4 t 12 m",
  prioritet: "Høy",
  tildelt: "AB",
};

const prioTone: Record<SakRecord["prioritet"], "crit" | "warn" | "info"> = {
  "Høy":     "crit",
  "Middels": "warn",
  "Lav":     "info",
};

export function SakDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: SakRecord }) {
  useEscClose(onClose);
  const r: SakRecord = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-sak-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-sak-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-sak-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] tracking-wider text-slate-500" data-testid="text-sak-id">{r.id}</span>
              <StatusPill tone={prioTone[r.prioritet]}>{r.prioritet}</StatusPill>
            </div>
            <div className="text-base font-semibold text-slate-900 mt-1" data-testid="text-sak-navn">{r.navn}</div>
            <div className="text-[12px] text-slate-500 mt-0.5">{r.kanal} · {r.tag} · ventet {r.ventet}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="flex items-center gap-3 p-3 rounded-md bg-slate-50 border border-slate-200">
            <div className="w-9 h-9 rounded-full bg-blue-100 grid place-items-center text-blue-700 text-xs font-semibold">{r.initialer}</div>
            <div className="flex-1">
              <div className="text-sm font-medium text-slate-900">{r.navn}</div>
              <div className="text-[11px] text-slate-500">Tildelt: <span className="font-semibold">{r.tildelt}</span></div>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Siste melding</div>
            <p className="text-[13px] text-slate-700 leading-relaxed bg-white border border-slate-200 rounded-md p-3" data-testid="text-sak-preview">{r.preview}</p>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Svar</div>
            <textarea
              rows={4}
              placeholder="Skriv svar til kunden …"
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              data-testid="textarea-sak-svar"
            />
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eskaler">Eskaler</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-marker-lost">Marker som løst</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-send-svar">Send svar</button>
        </div>
      </div>
    </div>
  );
}

export default function SakDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <SakDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
