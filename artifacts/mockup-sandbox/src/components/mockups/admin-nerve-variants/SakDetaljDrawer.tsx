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

type Melding = { fra: "kunde" | "agent"; tid: string; tekst: string };

function fullSideUrl() {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/KundeserviceInnboks`;
}

export function SakDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: SakRecord }) {
  useEscClose(onClose);
  const r: SakRecord = record ?? standardRecord;
  const fornavn = r.navn.split(" ")[0];
  const trad: Melding[] = [
    { fra: "kunde", tid: "12:14", tekst: r.preview },
    { fra: "agent", tid: "12:42", tekst: `Hei ${fornavn}! Beklager forsinkelsen. Jeg sjekker bestillingen din nå og kommer tilbake innen 30 min.` },
    { fra: "kunde", tid: "16:22", tekst: "Tusen takk! Trengte den til helgen så håper det går." },
  ];
  const aiUtkast = `Hei ${fornavn}! Sporings-link ble dessverre ikke sendt automatisk. Pakken din (${r.id}) er nå hos Posten — link: postnord.no/spor/RT-2812. Den leveres tirsdag 28. apr. Beklager bryderiet! Mvh Royal Tan`;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-sak-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-sak-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-sak-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] tracking-wider text-slate-500" data-testid="text-sak-id">{r.id}</span>
              <StatusPill tone={prioTone[r.prioritet]}>{r.prioritet}</StatusPill>
            </div>
            <div className="text-base font-semibold text-slate-900 mt-1 truncate" data-testid="text-sak-navn">{r.navn}</div>
            <div className="text-[12px] text-slate-500 mt-0.5">{r.kanal} · {r.tag} · ventet {r.ventet}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl()}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              Åpne full side ↗
            </a>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="rounded-md border border-slate-200 p-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-100 grid place-items-center text-blue-700 text-xs font-semibold shrink-0">{r.initialer}</div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 truncate">{r.navn}</div>
                <div className="text-[11px] text-slate-500 truncate">ingrid.halvorsen@email.no · +47 952 14 882</div>
              </div>
              <span className="text-[10px] font-semibold tracking-wider px-2 py-0.5 rounded bg-amber-50 text-amber-700">VIP</span>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-center">
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Klubb</div>
                <div className="text-sm font-semibold text-slate-800 mt-0.5">Gull</div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Ordre</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-0.5">14</div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">CLV</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-0.5">kr 8 420</div>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <span className="text-slate-500">Tildelt: <span className="font-semibold text-slate-700">{r.tildelt}</span></span>
              <span className="text-slate-500 flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{r.tag}</span>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">VIP-kunde</span>
              </span>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Samtale</div>
            <ul className="space-y-2">
              {trad.map((m, i) => (
                <li
                  key={i}
                  className={`flex ${m.fra === "kunde" ? "justify-start" : "justify-end"}`}
                  data-testid={`msg-${m.fra}-${i}`}
                >
                  <div className={`max-w-[78%] rounded-md px-3 py-2 text-[13px] leading-relaxed ${m.fra === "kunde" ? "bg-slate-100 text-slate-800" : "bg-blue-600 text-white"}`}>
                    <div className="whitespace-pre-wrap">{m.tekst}</div>
                    <div className={`text-[10px] mt-1 tabular-nums ${m.fra === "kunde" ? "text-slate-500" : "text-blue-100"}`}>{m.tid}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-md border border-blue-200 bg-blue-50 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-semibold tracking-wider text-blue-700 uppercase flex items-center gap-1.5">
                <span>✦</span> AI-utkast
              </span>
              <span className="text-[10px] text-slate-500">Sonnet · varm tone</span>
            </div>
            <p className="text-[13px] text-slate-800 leading-relaxed bg-white border border-blue-100 rounded-md p-2.5" data-testid="text-ai-utkast">{aiUtkast}</p>
            <div className="flex items-center justify-end gap-1.5 mt-2">
              <button className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-1" data-testid="btn-ai-avvis">Avvis</button>
              <button className="text-[11px] text-slate-700 hover:text-slate-900 px-2 py-1" data-testid="btn-ai-rediger">Rediger</button>
              <button className="text-[11px] bg-blue-600 text-white rounded px-2.5 py-1 hover:bg-blue-700" data-testid="btn-ai-bruk">Bruk svar →</button>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Skriv svar</div>
            <textarea
              rows={3}
              placeholder="Skriv svar til kunden …"
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              data-testid="textarea-sak-svar"
            />
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Interne notater</div>
            <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[12px] text-amber-900" data-testid="text-internt-notat">
              <span className="font-semibold">AB</span> for 1 t — Sjekket sporing — pakken ligger på terminal i Oslo, sendt videre i dag.
            </div>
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
