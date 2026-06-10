import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, markedNav, runStatusPill } from "../shared/_shell";
import { useSmsFlows, useTwilioStatus, useSmsDlrByFlow, useSmsDlrByEntity, useSmsDlrTop, useAutomationRuns, useCommunicationLog, adminModulesApi, type SmsFlowRow, type AutomationRunRow } from "@/hooks/useAdminApi";

// Task #468 — Engasjement-nivå-filter for SMS-utboksen.
const SMS_ENGAGEMENT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Alle engasjements-nivå" },
  { value: "high", label: "Høyt (levert ifølge DLR)" },
  { value: "low", label: "Lavt (ikke levert / mangler DLR)" },
];

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function FlowDrawer({ open, onClose, onSaved, editing }: { open: boolean; onClose: () => void; onSaved: () => void; editing: SmsFlowRow | null }) {
  const [name, setName] = useState(editing?.name ?? "");
  const [trigger, setTrigger] = useState(editing?.trigger ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-sms-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[460px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{editing ? "Rediger SMS-flow" : "Ny SMS-flow"}</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-sms-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-sms-name" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Trigger</label>
            <input value={trigger} onChange={(e) => setTrigger(e.target.value)} placeholder="forlatt-handlevogn, ordre-bekreftelse …" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-sms-trigger" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Beskrivelse</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 min-h-[80px]" data-testid="input-sms-desc" />
          </div>
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} data-testid="checkbox-sms-active" />
            Aktivér flow
          </label>
          {error && <div className="text-[12px] text-rose-600">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">{"Avbryt"}</button>
            <button
              disabled={!name.trim() || !trigger.trim() || saving}
              onClick={async () => {
                setSaving(true); setError(null);
                try {
                  const body = { name: name.trim(), trigger: trigger.trim(), description: description || null, isActive };
                  if (editing) await adminModulesApi.updateSmsFlow(editing.id, body);
                  else await adminModulesApi.createSmsFlow(body);
                  onSaved(); onClose();
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
              }}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-sms"
            >{saving ? "Lagrer…" : editing ? "Lagre" : "Opprett SMS-flow"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SmsFlows() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const flowsQ = useSmsFlows({ page, search });
  const twilioQ = useTwilioStatus();
  const dlrQ = useSmsDlrByFlow("30d");
  // Task #468 — DLR per artikkel/kampanje + topp/bunn 5 siste 30d.
  const dlrByEntityQ = useSmsDlrByEntity("30d", { limit: 50 });
  const topBestQ = useSmsDlrTop("best", "30d", { limit: 5, minSent: 5 });
  const topWorstQ = useSmsDlrTop("worst", "30d", { limit: 5, minSent: 5 });
  // Task #468 — SMS-utboks-listing med engagementLevel-filter (krav fra
  // review). Bruker samme communication_logs-endepunkt som e-post-utboksen,
  // bare med channel=sms.
  const [smsEngagementFilter, setSmsEngagementFilter] = useState<string>("");
  const smsLogQ = useCommunicationLog({
    channel: "sms",
    engagementLevel: smsEngagementFilter === "high" || smsEngagementFilter === "low" ? smsEngagementFilter : undefined,
    limit: 50,
  });
  // Task #636 — sist-kjørt-status for hvert flow (én rad per referenceId).
  const runsQ = useAutomationRuns({ kind: "sms_flow", limit: 100 });
  const lastRunByFlow = new Map<string, AutomationRunRow>();
  for (const r of runsQ.data?.rows ?? []) {
    if (r.referenceId && !lastRunByFlow.has(r.referenceId)) lastRunByFlow.set(r.referenceId, r);
  }
  const flows = flowsQ.data?.rows ?? [];
  const total = flowsQ.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 25));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<SmsFlowRow | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/admin/sms/flows"] });

  const onDelete = async (f: SmsFlowRow) => {
    if (!confirm(`Slette SMS-flow «${f.name}»?`)) return;
    await adminModulesApi.deleteSmsFlow(f.id);
    refresh();
  };

  const twilioConnected = twilioQ.data?.connected ?? false;
  const activeCount = flows.filter((f) => f.isActive).length;

  return (
    <NerveShell
      activeHub="marked" brand="Ditt Produkt" productName="MATRIX"
      pageCrumbs={["Markedsføring", "SMS-flows"]}
      pageTitle="SMS-flows" pageSubtitle={twilioConnected ? "Twilio er tilkoblet — flowene kan sende ekte SMS" : "Twilio er ikke tilkoblet ennå"}
      nav={markedNav("sms")} accent={accent}
      headerActions={
        <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-sms-flow">+ Ny SMS-flow</button>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">SMS-automatisering</div>
        <div className="text-sm text-slate-500 mt-0.5">{total} {total === 1 ? "flow" : "flows"} totalt · {activeCount} aktive</div>
      </div>

      {twilioQ.isSuccess && !twilioConnected && (
        <div
          className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-[12px] text-amber-800"
          role="status"
          data-testid="banner-sms-twilio"
        >
          <span className="font-semibold">{"Twilio er ikke koblet til:"}</span> {"Koble Twilio-konnektoren via Innstillinger → Tjenester for å sende ekte SMS."}
          {twilioQ.data?.reason && <span className="ml-1 text-amber-700">({twilioQ.data.reason})</span>}
        </div>
      )}
      {twilioQ.isSuccess && twilioConnected && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-[12px] text-emerald-800" data-testid="banner-sms-twilio-ok">
          <span className="font-semibold">Twilio tilkoblet</span> — konto {twilioQ.data?.accountSid}. Flowene kan sende SMS.
        </div>
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE FLOWS" value={flowsQ.isSuccess ? String(activeCount) : "—"} sub={`av ${total} totalt`} icon="↻" />
        <KpiCard accent={accent} label="TWILIO-STATUS" value={twilioConnected ? "Koblet" : "Mangler"} sub={twilioConnected ? "kan sende SMS" : "trenger oppsett"} icon="◇" />
        <KpiCard accent={accent} label={"SØK / FILTER"} value={search ? "På" : "Av"} sub="filtrer i listen" icon="◎" />
        <KpiCard accent={accent} label="SIDE" value={`${page}/${totalPages}`} sub="paginering" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: twilioConnected ? "mulighet" : "advarsel", label: "TWILIO",
            text: twilioConnected ? "Twilio er klart for sending" : "Twilio må kobles før flows kan trigge",
            sub: twilioConnected ? "Test en flow med en testbruker først." : "Innstillinger → Tjenester → Twilio." },
          { tone: "mulighet", label: "OPPSETT", text: total === 0 ? "Ingen flows ennå" : `${total} flows opprettet`,
            sub: total === 0 ? "Forlatt-handlevogn er ofte den mest verdifulle starten." : "Vurder å pause flows som ikke gir CTR." },
        ]}
      />

      <Card title="SMS-flows" subtitle={`${total} ${total === 1 ? "flow" : "flows"}`}
        action={
          <input type="text" placeholder={"Søk flow…"} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-pink-500" data-testid="input-search-sms" />
        }
      >
        {flowsQ.isLoading && <StateNote testId="state-flows-loading">Henter flows…</StateNote>}
        {flowsQ.isError && <StateNote testId="state-flows-error" tone="warn">Feil: {(flowsQ.error as Error).message}</StateNote>}
        {flowsQ.isSuccess && flows.length === 0 && (
          <div className="py-10 text-center" data-testid="empty-sms-flows">
            <div className="text-sm text-slate-700 font-medium">{"Ingen SMS-flows ennå."}</div>
            <div className="text-[12px] text-slate-500 mt-1 mb-3">{"Opprett din første flow for å begynne å automatisere SMS-utsendelser."}</div>
            <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-create-sms">{"Opprett din første SMS-flow"}</button>
          </div>
        )}
        {flows.length > 0 && (
          <>
            <ul className="divide-y divide-slate-100">
              {flows.map((f, i) => (
                <li key={f.id} className="py-3.5 flex items-center gap-4 hover:bg-slate-50 -mx-3 px-3 rounded transition" data-testid={`row-sms-flow-${i}`}>
                  <div className="w-9 h-9 rounded-md bg-pink-50 text-pink-600 grid place-items-center text-sm shrink-0">◇</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-800" data-testid={`text-sms-name-${i}`}>{f.name}</span>
                      <StatusPill tone={f.isActive ? "ok" : "neutral"}>{f.isActive ? "Aktiv" : "Pauset"}</StatusPill>
                      {(() => {
                        // Task #636 — Felles ærlig sannhetstabell for sist-kjørt:
                        // gul "Aldri kjørt" når ingen run-history finnes ennå
                        // og flowet er aktivt, ellers grønn/rød/nøytral.
                        const last = lastRunByFlow.get(f.id);
                        const pill = runStatusPill({
                          isActive: f.isActive,
                          lastStatus: last?.status ?? null,
                          lastFinishedAt: last?.finishedAt ?? last?.startedAt ?? null,
                        });
                        if (!pill) return null;
                        return <span data-testid={`pill-sms-runstatus-${i}`}><StatusPill tone={pill.tone}>{pill.label}</StatusPill></span>;
                      })()}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1" data-testid={`text-sms-trigger-${i}`}>{"Utløser:"} {f.trigger}{f.description ? ` · ${f.description}` : ""}</div>
                  </div>
                  <button onClick={() => { setEditing(f); setDrawerOpen(true); }} className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700 shrink-0" data-testid={`btn-edit-sms-${i}`}>{"Rediger"}</button>
                  <button onClick={() => onDelete(f)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-sms-${i}`}>{"Slett"}</button>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100">
              <div className="text-[11px] text-slate-500" data-testid="text-pagination">Side {page} av {totalPages} · {total} totalt</div>
              <div className="flex gap-2">
                <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-prev-page">← Forrige</button>
                <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-next-page">Neste →</button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Task #448 — Twilio DLR-rapport per flyt-type (siste 30d) basert på sms_log
          + StatusCallback. Viser leveringsrate så vi raskt ser hvilke maler som
          rammes av carrier-filtrering eller ugyldige numre. */}
      <Card title="Leveringsstatus per flyt — siste 30d" subtitle="Hentet fra Twilio StatusCallback (DLR)">
        {dlrQ.isLoading ? (
          <StateNote testId="state-dlr-loading">Henter DLR-data…</StateNote>
        ) : dlrQ.isError ? (
          <StateNote testId="state-dlr-error" tone="warn">Klarte ikke hente DLR-data</StateNote>
        ) : (dlrQ.data?.rows.length ?? 0) === 0 ? (
          <StateNote testId="state-dlr-empty">
            {"Ingen leveringsstatus ennå. StatusCallback-URL aktiveres når TWILIO_STATUS_CALLBACK_URL eller PUBLIC_BASE_URL er satt."}
          </StateNote>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="text-left py-1.5 pr-3">Flyt</th>
                  <th className="text-right py-1.5 pr-3">Totalt</th>
                  <th className="text-right py-1.5 pr-3">Levert</th>
                  <th className="text-right py-1.5 pr-3">Feilet</th>
                  <th className="text-right py-1.5 pr-3">{"I kø"}</th>
                  <th className="text-right py-1.5">Leveringsrate</th>
                </tr>
              </thead>
              <tbody>
                {dlrQ.data!.rows.map((row) => (
                  <tr
                    key={row.type}
                    className="border-t border-slate-100"
                    data-testid={`row-dlr-${row.type}`}
                  >
                    <td className="py-1.5 pr-3 font-mono text-xs">{row.type}</td>
                    <td className="py-1.5 pr-3 text-right">{row.total}</td>
                    <td className="py-1.5 pr-3 text-right">{row.delivered}</td>
                    <td className="py-1.5 pr-3 text-right">{row.failed}</td>
                    <td className="py-1.5 pr-3 text-right">{row.queued}</td>
                    <td className="py-1.5 text-right">
                      <span className={row.deliveryRate >= 95 ? "text-emerald-600" : row.deliveryRate >= 80 ? "text-amber-600" : "text-rose-600"}>
                        {row.deliveryRate.toFixed(1)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Task #468 — Leveranse per artikkel/kampanje (per relatert objekt). */}
      <Card title="Leveranse per artikkel / kampanje — siste 30d" subtitle="DLR gruppert på relatert objekt (relatedEntityType + Id)">
        {dlrByEntityQ.isLoading ? (
          <StateNote testId="state-sms-entity-loading">Henter …</StateNote>
        ) : dlrByEntityQ.isError ? (
          <StateNote testId="state-sms-entity-error" tone="warn">Klarte ikke hente data</StateNote>
        ) : (dlrByEntityQ.data?.rows.length ?? 0) === 0 ? (
          <StateNote testId="state-sms-entity-empty">Ingen SMS med relatert objekt ennå.</StateNote>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="text-left py-1.5 pr-3">Objekt</th>
                  <th className="text-left py-1.5 pr-3">Flyt</th>
                  <th className="text-right py-1.5 pr-3">Totalt</th>
                  <th className="text-right py-1.5 pr-3">Levert</th>
                  <th className="text-right py-1.5 pr-3">Feilet</th>
                  <th className="text-right py-1.5 pr-3">{"I kø"}</th>
                  <th className="text-right py-1.5">Leveringsrate</th>
                </tr>
              </thead>
              <tbody>
                {dlrByEntityQ.data!.rows.map((row) => (
                  <tr
                    key={`${row.entityType}:${row.entityId}:${row.type}`}
                    className="border-t border-slate-100"
                    data-testid={`row-sms-entity-${row.entityType}-${row.entityId}`}
                  >
                    <td className="py-1.5 pr-3 font-mono text-xs">
                      <span className="text-slate-500">{row.entityType}</span>
                      <span className="text-slate-400">/</span>
                      <span>{row.entityId.slice(0, 8)}</span>
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-xs">{row.type}</td>
                    <td className="py-1.5 pr-3 text-right">{row.total}</td>
                    <td className="py-1.5 pr-3 text-right">{row.delivered}</td>
                    <td className="py-1.5 pr-3 text-right">{row.failed}</td>
                    <td className="py-1.5 pr-3 text-right">{row.queued}</td>
                    <td className="py-1.5 text-right">
                      <span className={row.deliveryRate >= 95 ? "text-emerald-600" : row.deliveryRate >= 80 ? "text-amber-600" : "text-rose-600"}>
                        {row.deliveryRate.toFixed(1)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Task #468 — Topp/bunn-presterende SMS (siste 30d, min 5 sendte). */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Best presterende SMS — siste 30d" subtitle="Topp 5 leveringsrate (min. 5 sendte)">
          {topBestQ.isLoading ? (
            <StateNote testId="state-sms-best-loading">Henter …</StateNote>
          ) : topBestQ.isError ? (
            <StateNote testId="state-sms-best-error" tone="warn">Klarte ikke hente data</StateNote>
          ) : (topBestQ.data?.rows.length ?? 0) === 0 ? (
            <StateNote testId="state-sms-best-empty">Ingen kvalifiserte SMS ennå.</StateNote>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="list-sms-best">
              {topBestQ.data!.rows.map((row) => (
                <li key={`${row.entityType}:${row.entityId}:${row.type}`} className="py-2 flex items-center gap-3 text-sm">
                  <span className="font-mono text-[11px] text-slate-500 truncate flex-1">
                    {row.type} · {row.entityType}/{row.entityId.slice(0, 8)}
                  </span>
                  <span className="text-emerald-600 font-semibold">{row.deliveryRate.toFixed(1)}%</span>
                  <span className="text-[11px] text-slate-400">({row.total} sendt)</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Dårligst presterende SMS — siste 30d" subtitle="Bunn 5 leveringsrate (min. 5 sendte)">
          {topWorstQ.isLoading ? (
            <StateNote testId="state-sms-worst-loading">Henter …</StateNote>
          ) : topWorstQ.isError ? (
            <StateNote testId="state-sms-worst-error" tone="warn">Klarte ikke hente data</StateNote>
          ) : (topWorstQ.data?.rows.length ?? 0) === 0 ? (
            <StateNote testId="state-sms-worst-empty">Ingen kvalifiserte SMS ennå.</StateNote>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="list-sms-worst">
              {topWorstQ.data!.rows.map((row) => (
                <li key={`${row.entityType}:${row.entityId}:${row.type}`} className="py-2 flex items-center gap-3 text-sm">
                  <span className="font-mono text-[11px] text-slate-500 truncate flex-1">
                    {row.type} · {row.entityType}/{row.entityId.slice(0, 8)}
                  </span>
                  <span className="text-rose-600 font-semibold">{row.deliveryRate.toFixed(1)}%</span>
                  <span className="text-[11px] text-slate-400">({row.total} sendt)</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="SMS-utboks (engasjement)" subtitle="Filtrer leverte vs. ikke-leverte SMS">
        <div className="flex items-center gap-3 mb-3">
          <label className="text-xs text-slate-500" htmlFor="sms-engagement-filter">Engasjement</label>
          <select
            id="sms-engagement-filter"
            data-testid="select-sms-engagement-filter"
            value={smsEngagementFilter}
            onChange={(e) => setSmsEngagementFilter(e.target.value)}
            className="border border-slate-200 rounded px-2 py-1 text-sm bg-white"
          >
            {SMS_ENGAGEMENT_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <span className="text-[11px] text-slate-400">{smsLogQ.data?.logs.length ?? 0} treff</span>
        </div>
        {smsLogQ.isLoading ? (
          <div className="text-sm text-slate-500">Laster…</div>
        ) : smsLogQ.isError ? (
          <div className="text-sm text-rose-600">Kunne ikke laste SMS-loggen.</div>
        ) : (smsLogQ.data?.logs.length ?? 0) === 0 ? (
          <div className="text-sm text-slate-400">Ingen SMS matcher valgt filter.</div>
        ) : (
          <ul className="divide-y divide-slate-100" data-testid="list-sms-engagement-rows">
            {smsLogQ.data!.logs.slice(0, 25).map((row) => (
              <li key={row.id} className="py-2 flex items-center justify-between gap-3 text-sm" data-testid={`row-sms-log-${row.id}`}>
                <div className="min-w-0">
                  <div className="truncate text-slate-700">{row.recipientName ?? row.recipientAddress ?? row.subject ?? "(uten mottaker)"}</div>
                  <div className="text-[11px] text-slate-400 truncate">{row.relatedEntityType ?? "—"} {row.relatedEntityId ?? ""}</div>
                </div>
                <span className={`text-[11px] uppercase tracking-wide ${row.status === "delivered" ? "text-emerald-600" : row.status === "failed" ? "text-rose-600" : "text-slate-500"}`}>{row.status}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <FlowDrawer key={editing?.id ?? "new"} open={drawerOpen} onClose={() => setDrawerOpen(false)} onSaved={refresh} editing={editing} />
    </NerveShell>
  );
}
