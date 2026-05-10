import { useEscClose } from "./_shell";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useSegmentHistory,
  useRecomputeSegment,
  useFreezeSegment,
} from "@/hooks/useAdminApi";

// Task #1997 (S-1) — kjenner igjen ekte segment-UUID slik at vi ikke
// fyrer av API-kall for syntetiske RFM-rader (id: "0", "1", …).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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

export type MalgruppeSegmentRecord = {
  id: string;
  navn: string;
  regel: string;
  antall: number;
  plattformer: string[];
  sist: string;
};

const standardRecord: MalgruppeSegmentRecord = {
  id: "0",
  navn: "VIP-kunder",
  regel: "kjøpt > 5 ganger og ordresum > kr 10 000",
  antall: 412,
  plattformer: ["M", "G", "K"],
  sist: "for 8 min",
};

const platformBg: Record<string, string> = { M: "#0668E1", G: "#4285F4", K: "#FF6900" };
const platformLabel: Record<string, string> = { M: "Meta", G: "Google", K: "Klaviyo" };

export function MalgruppeSegmentDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: MalgruppeSegmentRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r = record ?? standardRecord;
  // Task #1997 (S-1) — bare ekte segment-UUID-er får history-tab + frys-knapp.
  const isRealSegment = UUID_RE.test(r.id);
  const [tab, setTab] = useState<"detaljer" | "historikk">("detaljer");
  const historyQ = useSegmentHistory(isRealSegment && tab === "historikk" ? r.id : null);
  const recomputeMut = useRecomputeSegment();
  const freezeMut = useFreezeSegment();
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-malgruppe-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-malgruppe-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-malgruppe-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-base font-semibold text-slate-900" data-testid="text-segment-navn">{r.navn}</div>
            <div className="text-[12px] text-slate-500 mt-1">Sist sync <span className="font-mono">{r.sist}</span></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        {/* Task #1997 (S-1) — fane-veksler vises kun for ekte segmenter. */}
        {isRealSegment && (
          <div className="px-6 pt-3 border-b border-slate-100 flex gap-1">
            {(["detaljer", "historikk"] as const).map((id) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`text-[12px] px-3 py-1.5 rounded-t-md ${tab === id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                data-testid={`tab-${id}`}
              >
                {id === "detaljer" ? "Detaljer" : "Historikk"}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          {tab === "detaljer" && (
            <>
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Regel</div>
                <div className="text-[13px] text-slate-700 bg-slate-50 border border-slate-100 rounded-md p-3" data-testid="text-segment-regel">{r.regel}</div>
              </section>

              <section className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Personer</div>
                  <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-segment-antall">{r.antall.toLocaleString("no-NO")}</div>
                </div>
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Synker til</div>
                  <div className="flex gap-1.5 mt-1">
                    {r.plattformer.map((p) => (
                      <span key={p} className="w-7 h-7 rounded text-white text-[11px] grid place-items-center font-bold" style={{ background: platformBg[p] ?? "#64748B" }} title={platformLabel[p] ?? p}>
                        {p}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === "historikk" && isRealSegment && (
            <section data-testid="section-segment-historikk">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Regel-versjoner</div>
              {historyQ.isLoading && <div className="text-[12px] text-slate-500">Laster historikk …</div>}
              {historyQ.isError && <div className="text-[12px] text-rose-600">Kunne ikke hente historikk.</div>}
              {historyQ.data && historyQ.data.length === 0 && (
                <div className="text-[12px] text-slate-500">Ingen historikk lagret ennå.</div>
              )}
              <ul className="space-y-2">
                {(historyQ.data ?? []).map((h) => (
                  <li key={h.id} className="border border-slate-200 rounded-md p-2.5" data-testid={`row-history-${h.id}`}>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-mono uppercase tracking-wide text-slate-700">{h.changeKind}</span>
                      <span className="text-slate-500">{new Date(h.changedAt).toLocaleString("no-NO")}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {h.changedBy ? `Endret av ${h.changedBy}` : "Endret"} · modus {h.computationMode ?? "live"} · {h.refreshSchedule ?? "manual"}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          {isRealSegment && (
            <>
              <button
                onClick={() => freezeMut.mutate({ id: r.id, action: "freeze" })}
                disabled={freezeMut.isPending}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
                data-testid="btn-freeze-segment"
              >
                {freezeMut.isPending ? "Fryser …" : "Frys"}
              </button>
              <button
                onClick={() => recomputeMut.mutate({ id: r.id, force: true })}
                disabled={recomputeMut.isPending}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
                data-testid="btn-recompute-segment"
              >
                {recomputeMut.isPending ? "Beregner …" : "Beregn nå"}
              </button>
            </>
          )}
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-edit-segment">{"Rediger regel"}</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-sync-segment">{t("malgruppeSegmentDetalj.syncNow")}</button>
        </div>
      </div>
    </div>
  );
}

export default function MalgruppeSegmentDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <MalgruppeSegmentDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
