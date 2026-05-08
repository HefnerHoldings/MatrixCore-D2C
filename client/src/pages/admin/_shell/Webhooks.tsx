import { useCallback, useMemo, useState } from "react";
import { Redirect } from "wouter";
import { ACCENTS, AiInsightRow, Card, KpiCard, StatusPill } from "./_shell";
import { WebhookSkaperModalOverlay } from "./WebhookSkaperModal";
import { WebhookDetaljDrawerOverlay, WebhookRecord } from "./WebhookDetaljDrawer";
import { AdminEmptyState } from "./_states";
import { useOverlayParam } from "./useOverlayParam";
import { useTranslation } from "react-i18next";
import {
  AdminWebhookRow,
  formatRelative,
  useAdminWebhookDeliveries,
  useAdminWebhooks,
  useIntegrationsStats,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.emerald;

type WebhookTone = "ok" | "warn" | "crit";

function bucketTone(w: AdminWebhookRow): WebhookTone {
  const failures = w.failureCount ?? 0;
  if (!w.isActive) return "crit";
  if (failures >= 3) return "crit";
  if (failures > 0) return "warn";
  return "ok";
}

function statusLabel(tone: WebhookTone): string {
  if (tone === "ok") return "● live";
  if (tone === "warn") return "▲ feiler";
  return "! av";
}

export function WebhooksPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation();
  const [showSkaper, setShowSkaper] = useState(false);
  const webhooksQ = useAdminWebhooks();
  const statsQ = useIntegrationsStats();

  const rows: AdminWebhookRow[] = webhooksQ.data ?? [];
  const isLoading = webhooksQ.isLoading;
  const error = webhooksQ.error;

  const totals = useMemo(() => {
    const aktive = rows.filter((r) => r.isActive).length;
    const feilede = rows.filter((r) => (r.failureCount ?? 0) > 0).length;
    const platformer = new Set(
      rows.map((r) => {
        try {
          return new URL(r.url).hostname;
        } catch {
          return r.url;
        }
      }),
    ).size;
    return { aktive, feilede, platformer };
  }, [rows]);

  const buildHook = (idx: number): WebhookRecord | null => {
    const r = rows[idx];
    if (!r) return null;
    const tone = bucketTone(r);
    return {
      id: r.id,
      navn: r.name,
      url: r.url,
      events: r.events ?? [],
      leveringer24: "—",
      suksess: "—",
      latens: "—",
      sist: formatRelative(r.lastTriggeredAt),
      status: tone,
    };
  };

  const resolveHook = useCallback(
    (id: string): WebhookRecord | null => {
      const idx = rows.findIndex((r) => r.id === id);
      if (idx < 0) return null;
      return buildHook(idx);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows],
  );
  const [valgtHook, setValgtHook] = useOverlayParam<WebhookRecord>("webhook", resolveHook);

  const subtitle = isLoading
    ? "Laster webhook-konfigurasjon …"
    : error
      ? "Klarte ikke hente webhooks fra serveren."
      : rows.length === 0
        ? "Ingen webhooks registrert i systemet."
        : t("webhooks.totalsaktiveAktiveEndepunkterTotalsplatformerPlatt", { totalsaktive: totals.aktive, totalsplatformer: totals.platformer, totalsfeilede: totals.feilede });

  return (
    <>
      {embedded && (
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[22px] font-semibold text-slate-900">Webhooks</div>
            <div className="text-sm text-slate-500 mt-0.5" data-testid="text-webhooks-subtitle">{subtitle}</div>
          </div>
          <div className="flex items-center gap-2">
            <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-test-webhook">◎ Test webhook</button>
            <button onClick={() => setShowSkaper(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-webhook">+ Ny webhook</button>
          </div>
        </div>
      )}
      {!embedded && (
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Webhooks</div>
          <div className="text-sm text-slate-500 mt-0.5" data-testid="text-webhooks-subtitle">{subtitle}</div>
        </div>
      )}
      <WebhooksPanelBody
        rows={rows}
        isLoading={isLoading}
        errorMessage={error ? String((error as Error).message ?? error) : null}
        totals={totals}
        webhooksTotal={statsQ.data?.webhooksTotal ?? null}
        statsBuckets={statsQ.data?.webhookStatusCounts ?? null}
        statsError={statsQ.error ? String((statsQ.error as Error).message ?? statsQ.error) : null}
        buildHook={buildHook}
        setValgtHook={setValgtHook}
      />
      {showSkaper && <WebhookSkaperModalOverlay onClose={() => setShowSkaper(false)} />}
      {valgtHook && <WebhookDetaljDrawerOverlay record={valgtHook} onClose={() => setValgtHook(null)} />}
    </>
  );
}

function WebhooksPanelBody({
  rows,
  isLoading,
  errorMessage,
  totals,
  webhooksTotal,
  statsBuckets,
  statsError,
  buildHook,
  setValgtHook,
}: {
  rows: AdminWebhookRow[];
  isLoading: boolean;
  errorMessage: string | null;
  totals: { aktive: number; feilede: number; platformer: number };
  webhooksTotal: number | null;
  statsBuckets: { live: number; ok: number; warn: number; down: number } | null;
  statsError: string | null;
  buildHook: (idx: number) => WebhookRecord | null;
  setValgtHook: (rec: WebhookRecord, id: string) => void;
}) {
  const { t } = useTranslation();
  const aktiveValue = isLoading ? "…" : String(totals.aktive);
  const feiledeValue = isLoading ? "…" : String(totals.feilede);
  const platformValue = isLoading ? "…" : String(totals.platformer);
  const liveValue =
    statsBuckets ? String(statsBuckets.live) : isLoading ? "…" : "—";

  const aiItems: Parameters<typeof AiInsightRow>[0]["items"] = [];
  if (errorMessage) {
    aiItems.push({
      tone: "kritisk",
      label: "DATAFEIL",
      text: "Klarte ikke å hente webhook-listen fra serveren.",
      sub: errorMessage,
    });
  } else if (rows.length === 0 && !isLoading) {
    aiItems.push({
      tone: "advarsel",
      label: "INGEN WEBHOOKS",
      text: "Ingen webhook-endepunkter er konfigurert ennå.",
      sub: "Opprett et endepunkt for å motta sanntids-events fra koblede plattformer.",
    });
  } else {
    if (totals.feilede > 0) {
      aiItems.push({
        tone: "advarsel",
        label: "FEILER",
        text: t("webhooks.totalsfeiledeWebhookTotalsfeilede1SHar", { totalsfeilede: totals.feilede, totalsfeilede1__s: totals.feilede === 1 ? "" : "s" }),
        sub: "Sjekk endepunkts-signatur og at mottakeren svarer 2xx innen 5 sekunder.",
      });
    }
    if (statsBuckets && statsBuckets.down > 0) {
      aiItems.push({
        tone: "kritisk",
        label: "NEDE",
        text: t("webhooks.statsBucketsdownWebhookStatsbucketsdown1ErNede", { statsBucketsdown: statsBuckets.down, statsBucketsdown1_er: statsBuckets.down === 1 ? " er" : "s er" }),
        sub: "Backoff er aktivt — undersøk og reaktiver manuelt når årsaken er løst.",
      });
    }
    if (aiItems.length === 0) {
      aiItems.push({
        tone: "mulighet",
        label: "ALT GRØNT",
        text: "Alle aktive webhooks svarer normalt.",
        sub: "Ingen feilede leveringer registrert i kontrollintervallet.",
      });
    }
  }

  return (
    <>
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE WEBHOOKS"   value={aktiveValue} sub={`av ${webhooksTotal ?? rows.length} totalt`} icon="⊕" />
        <KpiCard accent={accent} label="PLATTFORMER"        value={platformValue} sub="unike domener" icon="≡" />
        <KpiCard accent={accent} label={"MED FEIL"}           value={feiledeValue} sub="failureCount > 0" deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="LIVE STATUS"        value={liveValue}    sub={statsBuckets ? `${statsBuckets.warn} treg · ${statsBuckets.down} nede` : "fra integrasjons-stats"} icon="↻" />
      </div>

      {(aiItems.length > 0 || statsError) && (
        <AiInsightRow
          items={
            statsError && aiItems.length === 0
              ? [{ tone: "kritisk", label: "DATAFEIL", text: "Klarte ikke å hente integrasjons-statistikk.", sub: statsError }]
              : aiItems
          }
        />
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Webhooks"
          subtitle={
            isLoading
              ? "Henter konfigurasjon …"
              : errorMessage
                ? "Kunne ikke laste data."
                : rows.length === 0
                  ? "Ingen endepunkter registrert."
                  : t("webhooks.rowslengthRegistrerteEndepunkterSortertEtter", { rowslength: rows.length })
          }
          className="col-span-12"
          action={
            <button
              className={`text-[11px] ${accent.text} font-mono tracking-wider`}
              data-testid="btn-export-webhooks"
              disabled={rows.length === 0}
            >
              ↧ EKSPORTER LISTE
            </button>
          }
        >
          {isLoading && (
            <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-loading-webhooks">
              Laster webhook-konfigurasjon …
            </div>
          )}
          {!isLoading && errorMessage && (
            <div className="py-6 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="text-error-webhooks">
              <div className="font-semibold">Klarte ikke hente webhooks</div>
              <div className="font-mono text-[11px] mt-1">{errorMessage}</div>
            </div>
          )}
          {!isLoading && !errorMessage && rows.length === 0 && (
            <AdminEmptyState pageKey="Webhooks" testIdPrefix="empty-webhooks" />
          )}
          {!isLoading && !errorMessage && rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Navn</th>
                    <th className="text-left py-2 font-medium">Endepunkt</th>
                    <th className="text-left py-2 font-medium">Hendelser</th>
                    <th className="text-right py-2 font-medium">Feil-teller</th>
                    <th className="text-left pl-4 py-2 font-medium">Sist trigget</th>
                    <th className="text-left py-2 font-medium">Status</th>
                    <th className="text-right py-2 font-medium">Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r, i) => {
                    const tone = bucketTone(r);
                    return (
                      <tr
                        key={r.id}
                        className="cursor-pointer hover:bg-slate-50 transition"
                        onClick={() => {
                          const rec = buildHook(i);
                          if (rec) setValgtHook(rec, r.id);
                        }}
                        data-testid={`row-webhook-${r.id}`}
                      >
                        <td className="py-2.5 font-medium text-slate-800" data-testid={`text-webhook-name-${r.id}`}>{r.name}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500 max-w-[260px] truncate" data-testid={`text-webhook-url-${r.id}`}>{r.url}</td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {(r.events ?? []).length === 0 && (
                              <span className="text-[11px] text-slate-400 italic">ingen</span>
                            )}
                            {(r.events ?? []).map((ev) => (
                              <span key={ev} className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${accent.soft} ${accent.text}`} data-testid={`chip-event-${r.id}-${ev}`}>{ev}</span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 text-right tabular-nums font-semibold text-slate-800" data-testid={`text-webhook-failures-${r.id}`}>{r.failureCount ?? 0}</td>
                        <td className="pl-4 py-2.5 text-[11px] text-slate-500 font-mono whitespace-nowrap" data-testid={`text-webhook-sist-${r.id}`}>{formatRelative(r.lastTriggeredAt)}</td>
                        <td className="py-2.5">
                          <StatusPill tone={tone}>{statusLabel(tone)}</StatusPill>
                        </td>
                        <td className="py-2.5 text-right">
                          <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-view-log-${r.id}`}>Vis logg →</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {rows.length > 0 && <RecentDeliveriesCard webhookId={rows[0].id} webhookName={rows[0].name} />}
    </>
  );
}

function RecentDeliveriesCard({ webhookId, webhookName }: { webhookId: string; webhookName: string }) {
  const dq = useAdminWebhookDeliveries(webhookId);
  const deliveries = dq.data ?? [];

  return (
    <div className="grid grid-cols-12 gap-4">
      <Card
        className="col-span-12"
        title="Siste leveringer"
        subtitle={`Endepunkt: ${webhookName} · 50 nyeste`}
        action={
          <span className={`text-[11px] ${accent.text} font-mono tracking-wider`}>
            {dq.isLoading ? "LASTER …" : `${deliveries.length} REGISTRERT`}
          </span>
        }
      >
        {dq.isLoading && (
          <div className="py-6 text-center text-[12px] text-slate-500" data-testid="text-loading-deliveries">
            Laster leveranser …
          </div>
        )}
        {dq.error && (
          <div className="py-6 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="text-error-deliveries">
            <div className="font-semibold">Klarte ikke hente leveranser</div>
            <div className="font-mono text-[11px] mt-1">{String((dq.error as Error).message ?? dq.error)}</div>
          </div>
        )}
        {!dq.isLoading && !dq.error && deliveries.length === 0 && (
          <EmptyState
            title="Ingen leveringer registrert"
            body="Når dette endepunktet trigges vil leveranse-historikk dukke opp her."
            testId="empty-deliveries"
          />
        )}
        {deliveries.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {deliveries.map((d) => {
              const tone: "ok" | "warn" | "crit" = d.success ? "ok" : (d.responseStatus ?? 0) >= 500 ? "crit" : "warn";
              return (
                <li key={d.id} className="py-2.5 grid grid-cols-12 gap-3 items-center" data-testid={`row-delivery-${d.id}`}>
                  <div className="col-span-2 text-[11px] font-mono text-slate-500 tabular-nums">{formatRelative(d.createdAt)}</div>
                  <div className="col-span-4 min-w-0">
                    <div className="text-[12px] font-medium text-slate-800 truncate">{d.event}</div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">{"forsøk"}: {d.attemptCount}</div>
                  </div>
                  <div className="col-span-2">
                    <StatusPill tone={tone}>
                      {d.success ? "● levert" : d.responseStatus ? `! ${d.responseStatus}` : "! feilet"}
                    </StatusPill>
                  </div>
                  <div className="col-span-1 text-right font-mono text-[11px] tabular-nums text-slate-600">{d.responseStatus ?? "—"}</div>
                  <div className="col-span-3 text-right text-[10px] font-mono text-slate-400 truncate" title={d.payload}>{d.payload.slice(0, 60)}</div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

function EmptyState({ title, body, testId }: { title: string; body: string; testId: string }) {
  return (
    <div
      className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center"
      data-testid={testId}
    >
      <div className="text-[13px] font-semibold text-slate-700">{title}</div>
      <div className="text-[12px] text-slate-500 mt-1">{body}</div>
      <div className="text-[10px] font-mono tracking-wider text-slate-400 mt-2">IKKE AKTIVERT</div>
    </div>
  );
}

// Task #731: Standalone-wrapperen er fjernet for å unngå duplisering med
// hub-fanen i KoblingerHub. Selve siden rendres kun som embedded fane via
// /admin/koblinger/webhooks. Default-eksporten under er kun en redirect
// som lar legacy /admin/p/Webhooks-URL-er fortsatt lande riktig.
// Query-string blir med slik at f.eks. ?webhook=… åpner samme detalj-drawer.
export default function Webhooks() {
  const search = typeof window !== "undefined" ? window.location.search : "";
  return <Redirect to={`/admin/koblinger/webhooks${search}`} />;
}
