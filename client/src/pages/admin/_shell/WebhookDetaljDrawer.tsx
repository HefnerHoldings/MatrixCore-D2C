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

export type WebhookRecord = {
  id: string;
  navn: string;
  url: string;
  events: string[];
  leveringer24: string;
  suksess: string;
  latens: string;
  sist: string;
  status: "ok" | "warn" | "crit";
};

const standardRecord: WebhookRecord = {
  id: "0",
  navn: "Shopify → orders.created",
  url: "https://api.eksempel.no/hooks/shopify/orders",
  events: ["orders.created", "orders.updated"],
  leveringer24: "412",
  suksess: "99,8 %",
  latens: "84 ms",
  sist: "for 12 sek",
  status: "ok",
};

const statusTone: Record<WebhookRecord["status"], { fg: string; label: string }> = {
  ok: { fg: "text-emerald-600", label: "● live" },
  warn: { fg: "text-amber-600", label: "▲ tregt" },
  crit: { fg: "text-rose-600", label: "! feilet" },
};

export function WebhookDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: WebhookRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const tone = statusTone[r.status];
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-webhook-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-webhook-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-webhook-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div className="min-w-0 pr-3">
            <div className="text-base font-semibold text-slate-900" data-testid="text-webhook-navn">{r.navn}</div>
            <div className={`text-[12px] mt-1 ${tone.fg}`}>{tone.label} · sist <span className="font-mono">{r.sist}</span></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Endepunkt</div>
            <div className="text-[12px] font-mono text-slate-700 bg-slate-50 border border-slate-100 rounded-md p-2.5 break-all" data-testid="text-webhook-url">{r.url}</div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Hendelser</div>
            <div className="flex flex-wrap gap-1.5">
              {r.events.map((ev) => (
                <span key={ev} className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">{ev}</span>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-3 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Leveringer 24t</div>
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums">{r.leveringer24}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Suksess</div>
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums">{r.suksess}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Latens</div>
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums font-mono">{r.latens}</div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-test-webhook-drawer">◎ Test</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-vis-logg-drawer">Vis logg</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid="btn-rediger-webhook">{t("webhookDetaljDrawer:rediger")}<//button>
        </div>
      </div>
    </div>
  );
}

export default function WebhookDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <WebhookDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
