import { useEscClose } from "../shared/_shell";
import { useEffect, useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  useSegmentHistory,
  useRecomputeSegment,
  useFreezeSegment,
  useSegmentComparison,
  useSegmentTimeseries,
  useSegmentUsedIn,
  useSegmentTriggers,
  useCreateSegmentTrigger,
  useDeleteSegmentTrigger,
  useImportSegmentCsv,
  useSyncCostEstimate,
  useSyncSegment,
  type AudienceChannel,
  type SyncCostEstimate,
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

// Task #2000 (S-4) — utvidet til 6 kanaler.
const platformBg: Record<string, string> = {
  M: "#0668E1",
  G: "#4285F4",
  K: "#FF6900",
  T: "#000000",
  S: "#FFFC00",
  P: "#E60023",
};
const platformLabel: Record<string, string> = {
  M: "Meta",
  G: "Google",
  K: "Klaviyo",
  T: "TikTok",
  S: "Snapchat",
  P: "Pinterest",
};

type Tab = "detaljer" | "historikk" | "sammenligning" | "tidsserie" | "bruktI" | "triggers" | "eksport";

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: "detaljer", label: "Oversikt" },
  { id: "historikk", label: "Historikk" },
  { id: "sammenligning", label: "Sammenligning" },
  { id: "tidsserie", label: "Tidsserie" },
  { id: "bruktI", label: "Brukt i" },
  { id: "triggers", label: "Triggers" },
  { id: "eksport", label: "Eksport / Import" },
];

function fmtMultiple(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(2)}×`;
}
function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)} %`;
}
function fmtNum(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return "—";
  return v.toLocaleString("no-NO", { maximumFractionDigits: digits });
}

export function MalgruppeSegmentDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: MalgruppeSegmentRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const isRealSegment = UUID_RE.test(r.id);
  const [tab, setTab] = useState<Tab>("detaljer");
  const segIdForTab = isRealSegment ? r.id : null;
  const historyQ = useSegmentHistory(tab === "historikk" ? segIdForTab : null);
  const compareQ = useSegmentComparison(tab === "sammenligning" ? segIdForTab : null);
  const tsQ = useSegmentTimeseries(tab === "tidsserie" ? segIdForTab : null, 30);
  const usedInQ = useSegmentUsedIn(tab === "bruktI" ? segIdForTab : null);
  const triggersQ = useSegmentTriggers(tab === "triggers" ? segIdForTab : null);
  const recomputeMut = useRecomputeSegment();
  const freezeMut = useFreezeSegment();
  const createTriggerMut = useCreateSegmentTrigger();
  const deleteTriggerMut = useDeleteSegmentTrigger();
  const importCsvMut = useImportSegmentCsv();

  const [newTrigger, setNewTrigger] = useState<{
    eventType: "entered" | "exited";
    flowKind: "marketing" | "automation";
    flowId: string;
  }>({ eventType: "entered", flowKind: "automation", flowId: "" });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importName, setImportName] = useState("");
  const [importResult, setImportResult] = useState<{ matched: number; total: number } | null>(null);

  const [syncModalOpen, setSyncModalOpen] = useState(false);

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-malgruppe-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-malgruppe-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-malgruppe-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-base font-semibold text-slate-900" data-testid="text-segment-navn">{r.navn}</div>
            <div className="text-[12px] text-slate-500 mt-1">Sist sync <span className="font-mono">{r.sist}</span></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        {/* Task #1997/1999 — fane-veksler vises kun for ekte segmenter. */}
        {isRealSegment && (
          <div className="px-6 pt-3 border-b border-slate-100 flex gap-1 flex-wrap">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`text-[12px] px-3 py-1.5 rounded-t-md ${tab === id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                data-testid={`tab-${id}`}
              >
                {label}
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

          {tab === "triggers" && isRealSegment && (
            <TriggersTab segmentId={r.id} />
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

          {tab === "sammenligning" && isRealSegment && (
            <section data-testid="section-segment-sammenligning">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Segment vs. hele kundebasen</div>
              {compareQ.isLoading && <div className="text-[12px] text-slate-500">Laster sammenligning …</div>}
              {compareQ.isError && <div className="text-[12px] text-rose-600">Kunne ikke hente sammenligning.</div>}
              {compareQ.data && (
                <div className="space-y-3">
                  <div className="text-[11px] text-slate-500">
                    Segment: {compareQ.data.segmentSize.toLocaleString("no-NO")} kunder · Base: {compareQ.data.baseSize.toLocaleString("no-NO")} kunder
                  </div>
                  <table className="w-full text-[12px]">
                    <thead className="text-slate-500 text-left">
                      <tr>
                        <th className="py-1.5">Måltall</th>
                        <th className="py-1.5 text-right">Segment</th>
                        <th className="py-1.5 text-right">Base</th>
                        <th className="py-1.5 text-right">Multipler</th>
                      </tr>
                    </thead>
                    <tbody className="text-slate-800">
                      {([
                        { key: "aov", label: "AOV (kr)" },
                        { key: "clv", label: "CLV (kr)" },
                        { key: "orders", label: "Ordrer / kunde" },
                      ] as const).map(({ key, label }) => (
                        <tr key={key} className="border-t border-slate-100" data-testid={`row-compare-${key}`}>
                          <td className="py-1.5">{label}</td>
                          <td className="py-1.5 text-right tabular-nums">{fmtNum(compareQ.data!.segment[key])}</td>
                          <td className="py-1.5 text-right tabular-nums text-slate-500">{fmtNum(compareQ.data!.base[key])}</td>
                          <td className="py-1.5 text-right tabular-nums font-semibold">{fmtMultiple(compareQ.data!.multiples[key])}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-slate-100" data-testid="row-compare-churnRate">
                        <td className="py-1.5">Churn-andel (90 dager)</td>
                        <td className="py-1.5 text-right tabular-nums">{fmtPct(compareQ.data.segment.churnRate)}</td>
                        <td className="py-1.5 text-right tabular-nums text-slate-500">{fmtPct(compareQ.data.base.churnRate)}</td>
                        <td className="py-1.5 text-right tabular-nums font-semibold">{fmtMultiple(compareQ.data.multiples.churnRate)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="text-[11px] text-slate-500">
                    Churn-andel = kunder uten ordre siste 90 dager. Multiplene viser segment / base.
                  </div>
                </div>
              )}
            </section>
          )}

          {tab === "tidsserie" && isRealSegment && (
            <section data-testid="section-segment-tidsserie">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Medlemmer per dag (siste 30)</div>
              {tsQ.isLoading && <div className="text-[12px] text-slate-500">Laster tidsserie …</div>}
              {tsQ.isError && <div className="text-[12px] text-rose-600">Kunne ikke hente tidsserie.</div>}
              {tsQ.data && tsQ.data.points.length === 0 && (
                <div className="text-[12px] text-slate-500">Ingen daglige snapshots ennå. Vent til neste daglige tikk.</div>
              )}
              {tsQ.data && tsQ.data.points.length > 0 && (
                <SparkBars points={tsQ.data.points} />
              )}
            </section>
          )}

          {tab === "bruktI" && isRealSegment && (
            <section data-testid="section-segment-bruktI">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Referanser i kampanjer / flows / sends</div>
              {usedInQ.isLoading && <div className="text-[12px] text-slate-500">Søker …</div>}
              {usedInQ.isError && <div className="text-[12px] text-rose-600">Kunne ikke søke.</div>}
              {usedInQ.data && (
                <div className="space-y-3 text-[12px]">
                  <UsedInGroup title="Cross-channel sends" rows={usedInQ.data.crossChannelSends.map(c => ({ id: c.id, name: c.name, sub: c.status, href: `/admin/markedsforing/sendinger?id=${c.id}` }))} />
                  <UsedInGroup title="Marketing flows" rows={usedInQ.data.marketingFlows.map(c => ({ id: c.id, name: c.name, sub: c.status, href: `/admin/markedsforing/flows?id=${c.id}` }))} />
                  <UsedInGroup title="Automation flows" rows={usedInQ.data.automationFlows.map(c => ({ id: c.id, name: c.name, sub: c.isActive ? "aktiv" : "pauset", href: `/admin/matrixcore/auto?flowId=${c.id}` }))} />
                  <UsedInGroup title="Ad-kampanjer" rows={usedInQ.data.adCampaigns.map(c => ({ id: c.id, name: c.name, sub: c.status, href: `/admin/markedsforing/kampanjer?id=${c.id}` }))} />
                  <UsedInGroup title="Konfigurerte triggers" rows={usedInQ.data.triggers.map(tr => ({ id: tr.id, name: `${tr.eventType} → ${tr.flowKind}:${tr.flowId}`, sub: tr.isActive ? "aktiv" : "pauset", href: tr.flowKind === "marketing" ? `/admin/markedsforing/flows?id=${tr.flowId}` : `/admin/matrixcore/auto?flowId=${tr.flowId}` }))} />
                </div>
              )}
            </section>
          )}

          {tab === "triggers" && isRealSegment && (
            <section data-testid="section-segment-triggers">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Entry / exit-triggers</div>
              {triggersQ.isLoading && <div className="text-[12px] text-slate-500">Laster triggers …</div>}
              {triggersQ.data && triggersQ.data.length === 0 && (
                <div className="text-[12px] text-slate-500">Ingen triggers konfigurert.</div>
              )}
              <ul className="space-y-2 mb-4">
                {(triggersQ.data ?? []).map((tr) => (
                  <li key={tr.id} className="border border-slate-200 rounded-md p-2.5 flex items-center justify-between" data-testid={`row-trigger-${tr.id}`}>
                    <div>
                      <div className="text-[12px] font-medium text-slate-800">
                        Når kunde <span className="font-mono">{tr.eventType}</span> → kjør {tr.flowKind} <span className="font-mono">{tr.flowId.slice(0, 8)}…</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Kjørt {tr.consumedCount.toLocaleString("no-NO")} ganger · {tr.lastConsumedAt ? `sist ${new Date(tr.lastConsumedAt).toLocaleString("no-NO")}` : "aldri"}
                      </div>
                    </div>
                    <button
                      onClick={() => deleteTriggerMut.mutate({ segmentId: r.id, triggerId: tr.id })}
                      className="text-[11px] text-rose-600 hover:bg-rose-50 px-2 py-1 rounded"
                      data-testid={`btn-delete-trigger-${tr.id}`}
                    >
                      Slett
                    </button>
                  </li>
                ))}
              </ul>

              <form
                className="space-y-2 border-t border-slate-100 pt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newTrigger.flowId.trim()) return;
                  createTriggerMut.mutate(
                    { segmentId: r.id, ...newTrigger },
                    { onSuccess: () => setNewTrigger({ eventType: "entered", flowKind: "automation", flowId: "" }) },
                  );
                }}
                data-testid="form-create-trigger"
              >
                <div className="text-[11px] tracking-wider text-slate-500 uppercase">Legg til ny</div>
                <div className="flex gap-2">
                  <select
                    value={newTrigger.eventType}
                    onChange={(e) => setNewTrigger((s) => ({ ...s, eventType: e.target.value as "entered" | "exited" }))}
                    className="text-[12px] border border-slate-200 rounded px-2 py-1"
                    data-testid="select-trigger-event"
                  >
                    <option value="entered">entered</option>
                    <option value="exited">exited</option>
                  </select>
                  <select
                    value={newTrigger.flowKind}
                    onChange={(e) => setNewTrigger((s) => ({ ...s, flowKind: e.target.value as "marketing" | "automation" }))}
                    className="text-[12px] border border-slate-200 rounded px-2 py-1"
                    data-testid="select-trigger-flow-kind"
                  >
                    <option value="automation">automation</option>
                    <option value="marketing">marketing</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Flow ID (UUID)"
                    value={newTrigger.flowId}
                    onChange={(e) => setNewTrigger((s) => ({ ...s, flowId: e.target.value }))}
                    className="text-[12px] border border-slate-200 rounded px-2 py-1 flex-1 font-mono"
                    data-testid="input-trigger-flow-id"
                  />
                  <button
                    type="submit"
                    disabled={createTriggerMut.isPending || !newTrigger.flowId.trim()}
                    className="text-[12px] bg-slate-900 text-white rounded px-3 py-1 disabled:opacity-50"
                    data-testid="btn-add-trigger"
                  >
                    Legg til
                  </button>
                </div>
                {createTriggerMut.isError && (
                  <div className="text-[11px] text-rose-600">{createTriggerMut.error?.message ?? "Feil"}</div>
                )}
              </form>
            </section>
          )}

          {tab === "eksport" && isRealSegment && (
            <section data-testid="section-segment-eksport" className="space-y-5">
              <ExportPanel segmentId={r.id} />

              <div className="border-t border-slate-100 pt-4">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Import — opprett frosset segment fra liste</div>
                <p className="text-[12px] text-slate-600 mb-2">
                  Last opp en CSV med e-post eller telefonnummer (én per rad eller komma-separert). Kjente kunder matches mot kunderegisteret.
                </p>
                <input
                  type="text"
                  placeholder="Navn på nytt segment"
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                  className="text-[12px] border border-slate-200 rounded px-2 py-1 w-full mb-2"
                  data-testid="input-import-name"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  className="text-[12px] mb-2"
                  data-testid="input-import-file"
                />
                <button
                  type="button"
                  disabled={importCsvMut.isPending}
                  onClick={() => {
                    const file = fileInputRef.current?.files?.[0];
                    if (!file || !importName.trim()) return;
                    importCsvMut.mutate(
                      { name: importName.trim(), file },
                      {
                        onSuccess: (d) => {
                          setImportResult({ matched: d.report.matchedCount, total: d.report.totalInput });
                          if (fileInputRef.current) fileInputRef.current.value = "";
                          setImportName("");
                        },
                      },
                    );
                  }}
                  className="block text-[12px] bg-slate-900 text-white rounded px-3 py-1.5 disabled:opacity-50"
                  data-testid="btn-upload-csv"
                >
                  {importCsvMut.isPending ? "Laster opp …" : "Importer CSV"}
                </button>
                {importCsvMut.isError && (
                  <div className="text-[11px] text-rose-600 mt-2">{importCsvMut.error?.message ?? "Importen feilet"}</div>
                )}
                {importResult && (
                  <div className="text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-2 py-1.5 mt-2" data-testid="text-import-result">
                    Importert: {importResult.matched.toLocaleString("no-NO")} av {importResult.total.toLocaleString("no-NO")} matchet kjente kunder.
                  </div>
                )}
              </div>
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
          <button
            onClick={() => setSyncModalOpen(true)}
            disabled={!isRealSegment}
            className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50"
            data-testid="btn-sync-segment"
          >
            {t("malgruppeSegmentDetalj.syncNow")}
          </button>
        </div>
      </div>
      {syncModalOpen && isRealSegment && (
        <SyncConfirmModal
          segmentId={r.id}
          defaultPlatforms={r.plattformer
            .map((p) => CODE_TO_CHANNEL[p])
            .filter((c): c is AudienceChannel => Boolean(c))}
          onClose={() => setSyncModalOpen(false)}
        />
      )}
    </div>
  );
}

const CODE_TO_CHANNEL: Record<string, AudienceChannel> = {
  M: "meta",
  G: "google",
  K: "klaviyo",
  T: "tiktok",
  S: "snapchat",
  P: "pinterest",
};

const ALL_CHANNELS: ReadonlyArray<{ value: AudienceChannel; label: string }> = [
  { value: "meta", label: "Meta" },
  { value: "google", label: "Google" },
  { value: "klaviyo", label: "Klaviyo" },
  { value: "tiktok", label: "TikTok" },
  { value: "snapchat", label: "Snapchat" },
  { value: "pinterest", label: "Pinterest" },
];

function fmtNok(n: number): string {
  return n.toLocaleString("no-NO", { maximumFractionDigits: 2 }) + " kr";
}

function SyncConfirmModal({
  segmentId,
  defaultPlatforms,
  onClose,
}: {
  segmentId: string;
  defaultPlatforms: AudienceChannel[];
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<AudienceChannel[]>(
    defaultPlatforms.length > 0 ? defaultPlatforms : ["meta"],
  );
  const [estimate, setEstimate] = useState<SyncCostEstimate | null>(null);
  const [estError, setEstError] = useState<string | null>(null);
  const estimateMut = useSyncCostEstimate();
  const syncMut = useSyncSegment();

  // Egen Esc-handler i capture-fasen som stopper propagering, slik at
  // drawer-ens `useEscClose` ikke også lukkes når modalen ligger over.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onClose]);

  const lastReqRef = useRef(0);
  const fetchEstimate = (platforms: AudienceChannel[]) => {
    if (platforms.length === 0) {
      setEstimate(null);
      setEstError(null);
      return;
    }
    const reqId = ++lastReqRef.current;
    estimateMut.mutate(
      { id: segmentId, platforms },
      {
        onSuccess: (data) => {
          if (reqId !== lastReqRef.current) return;
          setEstimate(data);
          setEstError(null);
        },
        onError: (err) => {
          if (reqId !== lastReqRef.current) return;
          setEstimate(null);
          setEstError(err.message || "Kunne ikke hente estimat");
        },
      },
    );
  };

  // Hent estimat ved mount (med initial-utvalg).
  useEffect(() => {
    fetchEstimate(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePlatform = (ch: AudienceChannel) => {
    const next = selected.includes(ch)
      ? selected.filter((c) => c !== ch)
      : [...selected, ch];
    setSelected(next);
    fetchEstimate(next);
  };

  const onConfirm = () => {
    if (selected.length === 0) return;
    syncMut.mutate(
      { id: segmentId, platforms: selected },
      { onSuccess: () => onClose() },
    );
  };

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center" data-testid="modal-sync-confirm">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} data-testid="backdrop-sync-confirm" />
      <div className="relative bg-white rounded-lg shadow-2xl w-[480px] max-w-[92vw] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200">
          <div className="text-base font-semibold text-slate-900">Bekreft synkronisering</div>
          <div className="text-[12px] text-slate-500 mt-0.5">
            Velg kanaler og se estimert kostnad før synken kjøres.
          </div>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Kanaler</div>
            <div className="grid grid-cols-2 gap-2">
              {ALL_CHANNELS.map(({ value, label }) => {
                const checked = selected.includes(value);
                return (
                  <label
                    key={value}
                    className={`flex items-center gap-2 text-[13px] border rounded px-2.5 py-1.5 cursor-pointer ${checked ? "border-slate-900 bg-slate-50" : "border-slate-200"}`}
                    data-testid={`label-channel-${value}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePlatform(value)}
                      data-testid={`checkbox-channel-${value}`}
                    />
                    <span className="text-slate-800">{label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="border border-slate-200 rounded-md p-3 bg-slate-50/60" data-testid="panel-cost-estimate">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Estimert kostnad</div>
            {estimateMut.isPending && (
              <div className="text-[12px] text-slate-500">Beregner …</div>
            )}
            {!estimateMut.isPending && estError && (
              <div className="text-[12px] text-rose-600" data-testid="text-estimate-error">{estError}</div>
            )}
            {!estimateMut.isPending && !estError && selected.length === 0 && (
              <div className="text-[12px] text-slate-500">Velg minst én kanal for å se estimat.</div>
            )}
            {!estimateMut.isPending && !estError && estimate && selected.length > 0 && (
              <>
                <div className="text-[12px] text-slate-500 mb-2">
                  {estimate.memberCount.toLocaleString("no-NO")} medlemmer · {selected.length} kanal{selected.length === 1 ? "" : "er"}
                </div>
                <table className="w-full text-[12px]">
                  <tbody>
                    {estimate.breakdown.map((b) => (
                      <tr key={b.channel} className="border-t border-slate-100" data-testid={`row-cost-${b.channel}`}>
                        <td className="py-1 capitalize text-slate-700">{b.channel}</td>
                        <td className="py-1 text-right text-slate-500 tabular-nums">CPM {fmtNok(b.cpmNok)}</td>
                        <td className="py-1 text-right tabular-nums text-slate-900">{fmtNok(b.estimatedNok)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-slate-300">
                      <td className="py-1.5 text-slate-900 font-semibold" colSpan={2}>Totalt</td>
                      <td className="py-1.5 text-right tabular-nums text-slate-900 font-semibold" data-testid="text-cost-total">
                        {fmtNok(estimate.totalNok)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </>
            )}
          </div>

          {syncMut.isError && (
            <div className="text-[12px] text-rose-600" data-testid="text-sync-error">
              {syncMut.error?.message ?? "Synken feilet"}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50/60">
          <button
            onClick={onClose}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700"
            data-testid="btn-cancel-sync"
          >
            Avbryt
          </button>
          <button
            onClick={onConfirm}
            disabled={selected.length === 0 || syncMut.isPending}
            className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50"
            data-testid="btn-confirm-sync"
          >
            {syncMut.isPending ? "Synker …" : "Bekreft og synk"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ExportPanel({ segmentId }: { segmentId: string }) {
  const [format, setFormat] = useState<"hashed" | "plaintext">("hashed");
  const [purpose, setPurpose] = useState("");
  const url = `/api/admin/segments/${segmentId}/export-csv?format=${format}&purpose=${encodeURIComponent(purpose || `segment_csv_export_${format}`)}`;
  const canDownload = format === "hashed" || purpose.trim().length > 0;
  return (
    <div data-testid="panel-export">
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Eksport (CSV)</div>
      <p className="text-[12px] text-slate-600 mb-2">
        Hashed-formatet er trygt for ad-plattformer. Plaintext krever marketing-samtykke per kunde og obligatorisk formål — alle eksporter logges i audit.
      </p>
      <div className="flex flex-col gap-2 mb-2">
        <label className="text-[12px] text-slate-700 flex items-center gap-2">
          <input type="radio" name="export-format" value="hashed" checked={format === "hashed"} onChange={() => setFormat("hashed")} data-testid="radio-format-hashed" />
          Hashed (SHA-256 av e-post + telefon)
        </label>
        <label className="text-[12px] text-slate-700 flex items-center gap-2">
          <input type="radio" name="export-format" value="plaintext" checked={format === "plaintext"} onChange={() => setFormat("plaintext")} data-testid="radio-format-plaintext" />
          Plaintext (kun kunder med marketing-samtykke)
        </label>
        <input
          type="text"
          placeholder={format === "plaintext" ? "Formål (påkrevd) — f.eks. 'CRM-import 2026-Q2'" : "Formål (valgfritt) — vises i audit-logg"}
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          className="text-[12px] border border-slate-200 rounded px-2 py-1"
          data-testid="input-export-purpose"
        />
      </div>
      <a
        href={canDownload ? url : undefined}
        onClick={(e) => { if (!canDownload) e.preventDefault(); }}
        className={`inline-block text-[12px] rounded px-3 py-1.5 ${canDownload ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-400 cursor-not-allowed"}`}
        data-testid="btn-download-csv"
      >
        Last ned CSV
      </a>
    </div>
  );
}

function UsedInGroup({ title, rows }: { title: string; rows: Array<{ id: string; name: string; sub: string; href: string }> }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1">{title} ({rows.length})</div>
      {rows.length === 0 && <div className="text-[11px] text-slate-400">Ingen treff.</div>}
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.id} className="border border-slate-100 rounded" data-testid={`row-usedin-${r.id}`}>
            <a
              href={r.href}
              className="flex items-center justify-between px-2 py-1 hover:bg-slate-50 group"
              data-testid={`link-usedin-${r.id}`}
            >
              <span className="text-slate-800 group-hover:text-slate-900 group-hover:underline">{r.name}</span>
              <span className="text-[11px] text-slate-500">{r.sub} →</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SparkBars({ points }: { points: Array<{ day: string; memberCount: number }> }) {
  const max = Math.max(1, ...points.map((p) => p.memberCount));
  return (
    <div data-testid="chart-sparkbars">
      <div className="flex items-end gap-1 h-28">
        {points.map((p) => (
          <div
            key={p.day}
            className="flex-1 bg-slate-800 rounded-sm"
            style={{ height: `${Math.max(2, (p.memberCount / max) * 100)}%` }}
            title={`${p.day}: ${p.memberCount.toLocaleString("no-NO")}`}
          />
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-slate-500 mt-1">
        <span>{points[0]?.day}</span>
        <span className="tabular-nums">Maks: {max.toLocaleString("no-NO")}</span>
        <span>{points[points.length - 1]?.day}</span>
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
