import { useEscClose } from "../shared/_shell";
import { useTranslation } from "react-i18next";
import { useMemo } from "react";
import { useAdminWebhookDeliveries, formatRelative } from "@/hooks/useAdminApi";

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
  leveringer24: "—",
  suksess: "—",
  latens: "—",
  sist: "—",
  status: "ok",
};

const statusTone: Record<WebhookRecord["status"], { fg: string; label: string }> = {
  ok: { fg: "text-emerald-600", label: "● live" },
  warn: { fg: "text-amber-600", label: "▲ tregt" },
  crit: { fg: "text-rose-600", label: "! feilet" },
};

function deliveryToneClass(success: boolean, status: number | null): string {
  if (!success) return "bg-rose-50 text-rose-700 border-rose-200";
  if (status && status >= 200 && status < 300) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (status && status >= 400) return "bg-amber-50 text-amber-700 border-amber-200";
  return "bg-slate-50 text-slate-600 border-slate-200";
}

export function WebhookDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: WebhookRecord }) {
  useEscClose(onClose);
  useTranslation();
  const r = record ?? standardRecord;
  const tone = statusTone[r.status];
  // Task #2390 — vis ekte leveranse-historikk fra
  // /api/admin/webhooks/:id/deliveries istedenfor mock-tall.
  const deliveriesQ = useAdminWebhookDeliveries(record?.id ?? null);
  const deliveries = deliveriesQ.data ?? [];

  const stats = useMemo(() => {
    const last24Cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const last24 = deliveries.filter((d) => new Date(d.createdAt).getTime() >= last24Cutoff);
    const success24 = last24.filter((d) => d.success).length;
    const successRate = last24.length === 0 ? null : Math.round((success24 / last24.length) * 1000) / 10;
    return {
      total24: last24.length,
      successRate,
      attemptsTotal: deliveries.reduce((sum, d) => sum + (d.attemptCount ?? 1), 0),
    };
  }, [deliveries]);

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-webhook-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-webhook-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-webhook-detalj">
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
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums" data-testid="text-deliveries-24h">
                {deliveriesQ.isLoading ? "…" : stats.total24}
              </div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Suksess</div>
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums" data-testid="text-deliveries-success">
                {deliveriesQ.isLoading ? "…" : stats.successRate === null ? "—" : `${stats.successRate} %`}
              </div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Forsøk totalt</div>
              <div className="text-[20px] font-semibold text-slate-900 tabular-nums font-mono" data-testid="text-deliveries-attempts">
                {deliveriesQ.isLoading ? "…" : stats.attemptsTotal}
              </div>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">Siste leveranser</div>
              <div className="text-[11px] text-slate-400">{deliveries.length} totalt</div>
            </div>
            {deliveriesQ.isLoading && (
              <div className="text-[12px] text-slate-500" data-testid="state-deliveries-loading">Henter leveranser …</div>
            )}
            {deliveriesQ.isError && (
              <div className="text-[12px] text-rose-600" data-testid="state-deliveries-error">
                Klarte ikke hente leveranser: {(deliveriesQ.error as Error).message}
              </div>
            )}
            {!deliveriesQ.isLoading && !deliveriesQ.isError && deliveries.length === 0 && (
              <div className="text-[12px] text-slate-500 py-3 text-center border border-dashed border-slate-200 rounded" data-testid="empty-deliveries">
                Ingen leveranser registrert enda.
              </div>
            )}
            {deliveries.length > 0 && (
              <ul className="space-y-2" data-testid="list-deliveries">
                {deliveries.slice(0, 25).map((d) => (
                  <li
                    key={d.id}
                    className={`border rounded px-3 py-2 ${deliveryToneClass(d.success, d.responseStatus)}`}
                    data-testid={`row-delivery-${d.id}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[12px] font-mono truncate">
                        {d.event}
                      </div>
                      <div className="text-[11px] tabular-nums shrink-0">
                        {d.responseStatus ?? "—"} · {d.attemptCount ?? 1}× · {formatRelative(d.createdAt)}
                      </div>
                    </div>
                    {d.responseBody && (
                      <div className="text-[11px] font-mono opacity-80 mt-1 line-clamp-2 break-all" data-testid={`text-response-${d.id}`}>
                        {d.responseBody.slice(0, 240)}
                      </div>
                    )}
                    {d.payload && (
                      <details className="mt-1.5">
                        <summary className="text-[11px] text-slate-500 cursor-pointer hover:text-slate-700">
                          Payload
                        </summary>
                        <pre className="text-[10px] font-mono opacity-80 mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all bg-white/60 border border-slate-200 rounded p-2" data-testid={`text-payload-${d.id}`}>
                          {(() => {
                            const raw = typeof d.payload === "string" ? d.payload : JSON.stringify(d.payload, null, 2);
                            return raw.length > 2000 ? `${raw.slice(0, 2000)}\n… (${raw.length - 2000} tegn til)` : raw;
                          })()}
                        </pre>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-test-webhook-drawer">◎ Test</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-vis-logg-drawer">Vis logg</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid="btn-rediger-webhook">Rediger</button>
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
