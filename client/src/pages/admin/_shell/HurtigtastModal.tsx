import { Trans, useTranslation } from "react-i18next";

type Shortcut = { keys: string[]; rowKey: string };
type Group = { groupKey: "navigation" | "actions" | "help"; rows: Shortcut[] };

const groups: Group[] = [
  {
    groupKey: "navigation",
    rows: [
      { keys: ["Ctrl K"], rowKey: "openCommandPalette" },
      { keys: ["g", "s"], rowKey: "goDashboard" },
      { keys: ["g", "o"], rowKey: "goOrders" },
      { keys: ["g", "k"], rowKey: "goCustomers" },
      { keys: ["g", "i"], rowKey: "goContentStudio" },
    ],
  },
  {
    groupKey: "actions",
    rows: [
      { keys: ["n", "o"], rowKey: "newOrder" },
      { keys: ["n", "k"], rowKey: "newCampaign" },
      { keys: ["n", "a"], rowKey: "newArticle" },
      { keys: ["/"], rowKey: "focusSearch" },
      { keys: ["r"], rowKey: "refreshPage" },
    ],
  },
  {
    groupKey: "help",
    rows: [
      { keys: ["?"], rowKey: "showDialog" },
      { keys: ["Ctrl Shift R"], rowKey: "sendFeedback" },
    ],
  },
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
          <div className="grid grid-cols-4 gap-3 mt-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 bg-white rounded border border-slate-200" />
            ))}
          </div>
          <div className="bg-white rounded border border-slate-200 mt-3 h-64" />
        </div>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-grid place-items-center min-w-[22px] h-6 px-1.5 rounded border border-slate-300 bg-slate-50 text-[11px] font-mono text-slate-700 shadow-[0_1px_0_rgba(0,0,0,0.06)]">
      {children}
    </kbd>
  );
}

export default function HurtigtastModal() {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedAdminBg />
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-4xl border border-slate-200" data-testid="modal-hurtigtaster">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">{t("hotkeys.title")}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">{t("hotkeys.subtitle")}</div>
            </div>
            <button
              className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
              data-testid="btn-lukk-modal"
            >
              {t("hotkeys.close")}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-8 px-6 py-6">
            {groups.map((g) => (
              <div key={g.groupKey} data-testid={`group-shortcut-${g.groupKey}`}>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase font-semibold mb-3">{t(`hotkeys.groups.${g.groupKey}`)}</div>
                <ul className="space-y-2.5">
                  {g.rows.map((r, i) => (
                    <li key={i} className="flex items-center justify-between gap-3" data-testid={`row-shortcut-${g.groupKey}-${i}`}>
                      <span className="text-[13px] text-slate-700">{t(`hotkeys.rows.${r.rowKey}`)}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        {r.keys.map((k, ki) => (
                          <Kbd key={ki}>{k}</Kbd>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="text-[12px] text-slate-500">
              <Trans i18nKey="hotkeys.tip" components={[<Kbd key="0">?</Kbd>]} />
            </div>
            <button
              className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800"
              data-testid="btn-lukk-bunn"
            >
              {t("hotkeys.close")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
