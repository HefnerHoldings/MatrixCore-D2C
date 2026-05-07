import { useTranslation } from "react-i18next";
type Row = {
  id: string;
  kunde: string;
  belop: string;
  status: string;
  selected?: boolean;
};

const rows: Row[] = [
  { id: "#RT-10847", kunde: "—",                belop: "kr 1 890", status: "Ny",        selected: true },
  { id: "#RT-10846", kunde: "—",                belop: "kr 689",   status: "Ny",        selected: true },
  { id: "#RT-10845", kunde: "—",                belop: "kr 2 480", status: "Behandles", selected: true },
  { id: "#RT-10844", kunde: "Lars Pedersen",    belop: "kr 489",   status: "Behandles" },
  { id: "#RT-10843", kunde: "—",                belop: "kr 1 240", status: "Sendt"     },
  { id: "#RT-10842", kunde: "—",                belop: "kr 990",   status: "Sendt"     },
  { id: "#RT-10841", kunde: "Camilla Berg",     belop: "kr 1 470", status: "Sendt"     },
  { id: "#RT-10840", kunde: "Marte Lie",        belop: "kr 690",   status: "Levert"    },
  { id: "#RT-10839", kunde: "Jonas Strand",     belop: "kr 1 180", status: "Levert"    },
];

function FadedAdminBg() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-25 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200">
          <div className="p-3 space-y-2">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-5 bg-slate-100 rounded" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-8 space-y-3">
          <div className="h-7 w-72 bg-slate-200 rounded" />
          <div className="h-4 w-96 bg-slate-100 rounded" />
        </div>
      </div>
    </div>
  );
}

export default function BulkVelgVerktoyrad() {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedAdminBg />
      <div className="relative z-10 ml-56 pt-16 px-8 pb-32">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <div>
              <div className="text-base font-semibold text-slate-900">Ordre</div>
              <div className="text-[12px] text-slate-500">Alle ordre — siste 24 timer</div>
            </div>
            <button className="text-[12px] text-slate-500 border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50" data-testid="btn-filter">Filter ▤</button>
          </div>
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left pl-4 py-2 w-8"></th>
                <th className="text-left">#</th>
                <th className="text-left">Kunde</th>
                <th className="text-right">{t("adminMisc.belop")}</th>
                <th className="text-left pl-4">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={r.id}
                  className={`border-b border-slate-50 last:border-0 ${r.selected ? "bg-blue-50/50 ring-1 ring-inset ring-blue-200" : ""}`}
                  data-testid={`row-ordre-${r.id.replace("#", "")}`}
                >
                  <td className="pl-4 py-2.5">
                    <span
                      className={`inline-grid place-items-center w-4 h-4 rounded border ${r.selected ? "bg-blue-600 border-blue-600 text-white" : "border-slate-300 bg-white"}`}
                      data-testid={`checkbox-row-${i}`}
                    >
                      {r.selected && <span className="text-[10px] leading-none">✓</span>}
                    </span>
                  </td>
                  <td className="font-mono text-[12px] text-slate-700 tabular-nums">{r.id}</td>
                  <td className="text-slate-800">{r.kunde}</td>
                  <td className="text-right font-semibold tabular-nums">{r.belop}</td>
                  <td className="pl-4 text-[12px] text-slate-600">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div
            className="sticky bottom-0 mt-0 bg-zinc-900 text-white px-4 py-2.5 flex items-center justify-between border-t border-zinc-800"
            data-testid="bar-bulk-actions"
          >
            <div className="flex items-center gap-3">
              <span className="text-[12px] font-semibold tabular-nums" data-testid="text-bulk-count">12 valgt</span>
              <button className="text-[11px] text-blue-300 hover:underline" data-testid="link-avmark-alle">Avmark alle</button>
              <span className="w-px h-5 bg-zinc-700" />
              <button className="text-[12px] text-white/90 hover:bg-white/10 rounded px-2 py-1 flex items-center gap-1.5" data-testid="btn-endre-status">
                Endre status ▤
              </button>
              <button className="text-[12px] text-white/90 hover:bg-white/10 rounded px-2 py-1 flex items-center gap-1.5" data-testid="btn-send-epost">
                Send e-post ✉
              </button>
              <button className="text-[12px] text-white/90 hover:bg-white/10 rounded px-2 py-1 flex items-center gap-1.5" data-testid="btn-eksport">
                Eksport ▤
              </button>
              <button className="text-[12px] text-white/90 hover:bg-white/10 rounded px-2 py-1 flex items-center gap-1.5" data-testid="btn-tilordne-tag">
                Tilordne tag ★
              </button>
              <button className="text-[12px] text-rose-300 hover:bg-rose-500/15 rounded px-2 py-1 flex items-center gap-1.5" data-testid="btn-slett">
                {"Slett ✎"}
              </button>
            </div>
            <div className="text-[11px] text-white/50 tabular-nums" data-testid="text-bulk-total">Av 248 totalt</div>
          </div>
        </div>
      </div>
    </div>
  );
}
