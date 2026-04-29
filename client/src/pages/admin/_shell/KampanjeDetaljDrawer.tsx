import { useMemo } from "react";
import { useEscClose, StatusPill, Sparkline } from "./_shell";
import { getKampanjeDrawerData } from "./drawerData";
import { useAdminTeam } from "@/hooks/useAdminApi";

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

function fullSideUrl(r: KampanjeRecord) {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/KampanjeDetalj?id=${encodeURIComponent(r.kode)}`;
}

export function KampanjeDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: KampanjeRecord }) {
  useEscClose(onClose);
  const r: KampanjeRecord = record ?? standardRecord;
  const { data: team } = useAdminTeam();
  const eiere = useMemo(() => (team || []).map((m) => m.name).filter(Boolean), [team]);
  const data = getKampanjeDrawerData(r, eiere);
  const status = r.status ?? "ok";
  const statusLabel = r.statusLabel ?? (status === "ok" ? "Aktiv" : status === "warn" ? "Slitt" : "Pauset");
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kampanje-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kampanje-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-kampanje-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono tracking-wider text-slate-500" data-testid="text-kampanje-kode">{r.kode}</span>
              <StatusPill tone={status}>{statusLabel}</StatusPill>
            </div>
            <div className="text-base font-semibold text-slate-900 mt-0.5 truncate" data-testid="text-kampanje-navn">{r.navn}</div>
            <div className="text-[12px] text-slate-500 mt-0.5">{data.info.kanal} · oppstart {data.info.oppstart}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl(r)}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-pink-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              Åpne full side ↗
            </a>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Spend i dag</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-spend">{data.kpi.spend}</div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">ROAS</div>
              <div className="text-sm font-semibold text-emerald-600 tabular-nums mt-0.5" data-testid="kpi-roas">{data.kpi.roas}</div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Konv.</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-konv">{data.kpi.konv}</div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">CPA</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-cpa">{data.kpi.cpa}</div>
            </div>
          </div>

          <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 flex items-start gap-2">
            <span className="w-5 h-5 rounded bg-emerald-100 text-emerald-700 grid place-items-center text-[11px] shrink-0">↗</span>
            <div className="min-w-0">
              <div className="text-[10px] font-semibold tracking-wider text-emerald-700 uppercase">AI-anbefaling</div>
              <div className="text-[12px] text-slate-800 mt-0.5" data-testid="text-ai-anbefaling">{data.aiAnbefaling}</div>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Daglig spend · 30d</div>
            <div className="rounded-md border border-slate-200 p-3 flex items-center gap-3">
              <Sparkline data={data.spendTrend} color="#DB2777" height={40} />
              <div className="text-[11px] text-slate-500">
                Snitt <span className="font-semibold text-slate-800 tabular-nums">{data.spendSnitt}</span> / dag<br />
                <span className={data.spendDelta.startsWith("+") ? "text-emerald-600" : "text-rose-600"}>{data.spendDelta}</span>
              </div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Kampanje-info</div>
            <div className="rounded-md border border-slate-200 p-3 grid grid-cols-2 gap-y-1.5 text-[12px]">
              <div className="text-slate-500">Kanal</div><div className="font-medium text-slate-800 text-right">{data.info.kanal}</div>
              <div className="text-slate-500">Mål</div><div className="font-medium text-slate-800 text-right">{data.info.mal}</div>
              <div className="text-slate-500">Oppstart</div><div className="font-medium text-slate-800 text-right">{data.info.oppstart}</div>
              <div className="text-slate-500">Slutt</div><div className="font-medium text-slate-800 text-right">{data.info.slutt}</div>
              <div className="text-slate-500">Dagsbudsjett</div><div className="font-medium text-slate-800 text-right tabular-nums">{data.info.dagsbudsjett}</div>
              <div className="text-slate-500">Totalbudsjett</div><div className="font-medium text-slate-800 text-right tabular-nums">{data.info.totalbudsjett}</div>
              <div className="text-slate-500">Eier</div><div className="font-medium text-slate-800 text-right">{data.info.eier}</div>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-md border border-slate-200 px-2 py-1.5">
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Annonser</div>
                <div className="text-sm font-semibold text-slate-800">{data.info.annonser}</div>
              </div>
              <div className="rounded-md border border-slate-200 px-2 py-1.5">
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Målgrupper</div>
                <div className="text-sm font-semibold text-slate-800">{data.info.malgrupper}</div>
              </div>
              <div className="rounded-md border border-slate-200 px-2 py-1.5">
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Pacing</div>
                <div className="text-sm font-semibold text-emerald-600">{data.info.pacing}</div>
              </div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Topp annonser</div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {data.annonser.map((a, i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2.5" data-testid={`row-annonse-${i}`}>
                  <div className={`w-9 h-9 rounded bg-gradient-to-br ${a.grad} shrink-0`} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">{a.n}</div>
                    <div className="text-[11px] text-slate-500">{a.t}</div>
                  </div>
                  <div className="text-right text-[11px] tabular-nums">
                    <div><span className="text-slate-500">CTR </span><span className="font-semibold text-slate-800">{a.ctr}</span></div>
                    <div>
                      <span className="text-slate-500">ROAS </span>
                      <span className={`font-semibold ${a.tone === "crit" ? "text-rose-600" : a.tone === "warn" ? "text-amber-600" : "text-emerald-600"}`}>{a.roas}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Målgrupper</div>
            <ul className="space-y-1.5">
              {data.malgrupper.map((m, i) => (
                <li key={i} className="flex items-center gap-3" data-testid={`row-malgruppe-${i}`}>
                  <div className="w-32 text-[12px] text-slate-700 truncate">{m.navn}</div>
                  <div className="flex-1 h-1.5 bg-slate-100 rounded">
                    <div className="h-1.5 rounded bg-pink-600" style={{ width: `${m.andel * 2.5}%` }} />
                  </div>
                  <div className="text-[11px] tabular-nums font-semibold text-emerald-600 w-12 text-right">{m.roas}</div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-pause-kampanje">▢ Pause</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-skaler-kampanje">↗ Skalér +50%</button>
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
