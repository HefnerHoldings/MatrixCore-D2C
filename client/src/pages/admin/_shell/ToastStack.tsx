import { useTranslation } from "react-i18next";
type Toast = {
  tone: "success" | "info" | "warn" | "error";
  icon: string;
  title: string;
  body: string;
  time: string;
};

const toasts: Toast[] = [
  {
    tone: "success",
    icon: "✓",
    title: "Ordre #RT-10847 oppdatert",
    body: "kr 1 890 refundert til kunden via Vipps.",
    time: t("toastStack:akkuratNaa"),
  },
  {
    tone: "info",
    icon: "◐",
    title: t("toastStack:syncPaagaar"),
    body: "Shopify-katalog 78 % importert (1 248 / 1 600).",
    time: "1 sek",
  },
  {
    tone: "warn",
    icon: "!",
    title: "Lager lavt",
    body: "Self-Tan Mousse Light: 12 stk igjen.",
    time: "12 sek",
  },
  {
    tone: "error",
    icon: "!",
    title: t("toastStack:aPIGrenseNaadd"),
    body: "Klarna avviste 2 transaksjoner siste minutt.",
    time: "1 min",
  },
];

const toneIconBg: Record<Toast["tone"], string> = {
  success: "bg-emerald-500",
  info: "bg-blue-500",
  warn: "bg-amber-500",
  error: "bg-rose-500",
};

const toneRing: Record<Toast["tone"], string> = {
  success: "border-emerald-100",
  info: "border-blue-100",
  warn: "border-amber-100",
  error: "border-rose-100",
};

function FadedAdminBg() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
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
          <div className="grid grid-cols-4 gap-3 mt-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 bg-white rounded border border-slate-200" />
            ))}
          </div>
          <div className="bg-white rounded border border-slate-200 mt-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-9 border-b border-slate-100 last:border-0 px-3 flex items-center gap-3">
                <div className="h-3 w-16 bg-slate-100 rounded" />
                <div className="h-3 w-32 bg-slate-100 rounded" />
                <div className="h-3 w-20 bg-slate-100 rounded ml-auto" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ToastStack() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedAdminBg />
      <div className="absolute inset-0 bg-black/10 pointer-events-none" />
      <div className="absolute right-6 bottom-6 z-10 flex flex-col gap-2" data-testid="stack-toasts">
        {toasts.map((t, i) => (
          <div
            key={i}
            className={`flex items-stretch gap-3 bg-white rounded-lg shadow-xl border ${toneRing[t.tone]} w-[360px] overflow-hidden`}
            data-testid={`toast-${t.tone}`}
          >
            <div className={`w-10 grid place-items-center text-white text-base font-semibold ${toneIconBg[t.tone]}`}>
              <span aria-hidden>{t.icon}</span>
            </div>
            <div className="flex-1 py-2.5 pr-2 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="text-[13px] font-semibold text-slate-900 truncate" data-testid={`text-toast-title-${i}`}>{t.title}</div>
                <div className="text-[10px] text-slate-400 tabular-nums shrink-0 mt-0.5">{t.time}</div>
              </div>
              <div className="text-[12px] text-slate-600 mt-0.5">{t.body}</div>
              <div className="mt-1.5 flex justify-end">
                <button
                  className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-0.5 rounded hover:bg-slate-100"
                  data-testid={`btn-lukk-toast-${i}`}
                >
                  Lukk
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
