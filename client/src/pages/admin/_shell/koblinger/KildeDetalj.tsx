import { useMemo, useState } from "react";
import { useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ACCENTS, AiInsightRow, Card, NerveShell, StatusPill } from "../shared/_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import { useSourceHealth, adminModulesApi, useSourceConnectionDetail, type SourceHealthCheckRow, type SourceHealthTestResult } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function ConnRow({ label, value, mono, testId }: { label: string; value: string; mono?: boolean; testId: string }) {
  return (
    <div className="contents">
      <dt className="text-[11px] tracking-wider uppercase text-slate-500 self-center">{label}</dt>
      <dd className={`text-slate-800 ${mono ? "font-mono break-all" : ""}`} data-testid={testId}>{value}</dd>
    </div>
  );
}

function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO");
  } catch {
    return String(iso);
  }
}

function HealthDot({ tone }: { tone: "ok" | "warn" | "crit" }) {
  const color = tone === "ok" ? "#10B981" : tone === "warn" ? "#F59E0B" : "#F43F5E";
  return <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: color, boxShadow: `0 0 6px ${color}` }} aria-hidden="true" />;
}

function HealthCheckDrawer({ open, onClose, onSaved, sourceId }: { open: boolean; onClose: () => void; onSaved: () => void; sourceId: string }) {
  const [label, setLabel] = useState("");
  const [status, setStatus] = useState("ok");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-health-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[420px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Ny helse-sjekk</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-health-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Etikett</label>
            <input value={label} onChange={(e) => setLabel(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-health-label" placeholder="OAuth-token gyldig" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-health-status">
              <option value="ok">OK</option><option value="warn">Advarsel</option><option value="crit">Kritisk</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Notat</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-health-note" placeholder="fornyes automatisk om 28 dager" />
          </div>
          {error && <div className="text-[12px] text-rose-600">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">{"Avbryt"}</button>
            <button
              disabled={!label.trim() || saving}
              onClick={async () => {
                setSaving(true); setError(null);
                try {
                  await adminModulesApi.createSourceHealth(sourceId, { label: label.trim(), status, note: note || null });
                  onSaved(); onClose();
                  setLabel(""); setNote(""); setStatus("ok");
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
              }}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-health"
            >{saving ? "Lagrer…" : "Opprett sjekk"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function KildeDetalj() {
  const { t } = useTranslation();
  const search = useSearch();
  const sourceId = useMemo(() => {
    const params = new URLSearchParams(search);
    return params.get("sourceId") || "default";
  }, [search]);
  const qc = useQueryClient();

  const healthQ = useSourceHealth(sourceId);
  const checks = useMemo<SourceHealthCheckRow[]>(() => healthQ.data?.rows ?? [], [healthQ.data]);
  // Task #2390 — Ekte tilkoblings-detaljer (sites / ad_platform_connections).
  const detailQ = useSourceConnectionDetail(sourceId);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Task #393 — synkron "Test kobling nå" trigger jobb-funksjon for én kilde
  // og refresher både helse-listen og hub-sammendraget.
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<SourceHealthTestResult | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/admin/sources/health", sourceId] });

  const onTestNow = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await adminModulesApi.testSourceHealthNow(sourceId);
      setTestResult(result);
      await qc.invalidateQueries({ queryKey: ["/api/admin/sources/health", sourceId] });
      await qc.invalidateQueries({ queryKey: ["/api/admin/sources/health-summary"] });
      await qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    } catch (err) {
      setTestResult({
        sourceId,
        sourceName: sourceId,
        status: "crit",
        note: err instanceof Error ? err.message : String(err),
        durationMs: 0,
      });
    } finally {
      setTesting(false);
    }
  };

  const onDelete = async (h: SourceHealthCheckRow) => {
    if (!confirm(`Slette sjekk «${h.label}»?`)) return;
    await adminModulesApi.deleteSourceHealth(h.id);
    refresh();
  };

  const okCount = checks.filter((c) => c.status === "ok").length;
  const warnCount = checks.filter((c) => c.status !== "ok").length;
  const aiInsights = useMemo(() => {
    if (!healthQ.isSuccess) return [];
    if (checks.length === 0) {
      return [{ tone: "advarsel" as const, label: "INGEN DATA", text: "Ingen helse-sjekker registrert", sub: "Legg til sjekker for å overvåke tilkoblingen." }];
    }
    return [
      { tone: warnCount === 0 ? ("mulighet" as const) : ("advarsel" as const), label: warnCount === 0 ? "OK" : "ADVARSEL",
        text: warnCount === 0 ? "Alle sjekker er OK" : `${warnCount} sjekker krever oppmerksomhet`,
        sub: warnCount === 0 ? "Tilkoblingen er stabil." : "Vurder å re-syncher eller kontakte drift." },
      { tone: "mulighet" as const, label: "OPPETID", text: t("kildeDetalj.sjekkerGroenne", { okCount: okCount, checkslength: checks.length }), sub: t("kildeDetalj.sjekkeneOppdateres") },
    ];
  }, [healthQ.isSuccess, checks.length, okCount, warnCount]);

  return (
    <>
    <NerveShell
      activeHub="koblinger" brand="Ditt Produkt" productName="MATRIX"
      pageCrumbs={["Koblinger", "Kilder", sourceId]}
      pageTitle={`Kilde — ${sourceId}`}
      pageSubtitle="Tilkobling og helsestatus"
      nav={useKoblingerNav("butikker")} accent={accent}
      headerActions={
        <div className="flex items-center gap-2">
          <button
            onClick={onTestNow}
            disabled={testing}
            className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-test-now"
          >
            {testing ? "Tester…" : "⟳ Test kobling nå"}
          </button>
          <button onClick={() => setDrawerOpen(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-health-check">+ Ny helse-sjekk</button>
        </div>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Kilde — {sourceId}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-source-sub">
          {healthQ.isSuccess ? `${checks.length} helse-sjekker · ${okCount} OK · ${warnCount} ikke-OK` : "Henter helse-data…"}
        </div>
      </div>

      {testResult && (
        <div
          className={`text-[12px] px-3 py-2 rounded border ${
            testResult.status === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : testResult.status === "warn"
                ? "bg-amber-50 border-amber-200 text-amber-800"
                : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
          data-testid="text-test-now-result"
        >
          <span className="font-semibold">{testResult.sourceName}</span>: {testResult.status.toUpperCase()} — {testResult.note} ({testResult.durationMs} ms)
        </div>
      )}

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
        <Card
          className="col-span-12"
          title="Tilkoblings-detaljer"
          subtitle={detailQ.data?.kind === "site" ? "Butikk-kilde (sites)" : detailQ.data?.kind === "connection" ? "Markedsførings-kobling (ad_platform_connections)" : "Metadata fra kilde-registeret"}
        >
          {detailQ.isLoading && <StateNote testId="state-detail-loading">Henter tilkoblings-detaljer …</StateNote>}
          {detailQ.isError && (
            <StateNote testId="state-detail-error" tone="warn">
              Klarte ikke hente tilkoblings-detaljer: {(detailQ.error as Error).message}
            </StateNote>
          )}
          {detailQ.isSuccess && detailQ.data && (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px]" data-testid="dl-connection-detail">
              {detailQ.data.kind === "site" && (
                <>
                  <ConnRow label="Navn" value={detailQ.data.name ?? "—"} testId="detail-name" />
                  <ConnRow label="Type" value={detailQ.data.siteType ?? "—"} testId="detail-site-type" />
                  <ConnRow label="Base-URL" value={detailQ.data.baseUrl ?? "—"} mono testId="detail-base-url" />
                  <ConnRow label="Aktiv" value={detailQ.data.isActive ? "Ja" : "Nei"} testId="detail-active" />
                  <ConnRow label="Stripe" value={detailQ.data.stripeEnabled ? "På" : "Av"} testId="detail-stripe" />
                  <ConnRow label="Woo-credentials" value={detailQ.data.hasWooCredentials ? "Konfigurert" : "Mangler"} testId="detail-woo-creds" />
                  <ConnRow label="Opprettet" value={fmtDate(detailQ.data.createdAt)} testId="detail-created" />
                  <ConnRow label="Sist endret" value={fmtDate(detailQ.data.updatedAt)} testId="detail-updated" />
                </>
              )}
              {detailQ.data.kind === "connection" && (
                <>
                  <ConnRow label="Plattform" value={detailQ.data.platform ?? "—"} testId="detail-platform" />
                  <ConnRow label="Konto" value={detailQ.data.accountName ?? detailQ.data.accountId ?? "—"} testId="detail-account" />
                  <ConnRow label="Status" value={detailQ.data.status ?? "—"} testId="detail-status" />
                  <ConnRow label="Sync-frekvens" value={detailQ.data.syncFrequency ?? "—"} testId="detail-sync-freq" />
                  <ConnRow label="Sist synkronisert" value={fmtDate(detailQ.data.lastSyncAt)} testId="detail-last-sync" />
                  <ConnRow label="Sist vellykket" value={fmtDate(detailQ.data.lastSuccessfulSync)} testId="detail-last-success" />
                  <ConnRow label="Påfølgende feil" value={String(detailQ.data.consecutiveErrors ?? 0)} testId="detail-consecutive-errors" />
                  <ConnRow label="Token utløper" value={fmtDate(detailQ.data.tokenExpiresAt)} testId="detail-token-expires" />
                  <ConnRow label="Access-token" value={detailQ.data.hasAccessToken ? "Lagret" : "Mangler"} testId="detail-access-token" />
                  <ConnRow label="Refresh-token" value={detailQ.data.hasRefreshToken ? "Lagret" : "Mangler"} testId="detail-refresh-token" />
                  {detailQ.data.syncError && (
                    <div className="col-span-2 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1.5" data-testid="detail-sync-error">
                      Siste feil: {detailQ.data.syncError}
                    </div>
                  )}
                </>
              )}
            </dl>
          )}
          {detailQ.isSuccess && !detailQ.data && (
            <StateNote testId="state-detail-unknown">Ukjent kilde — ingen detaljer tilgjengelig.</StateNote>
          )}
        </Card>

        <Card
          className="col-span-12"
          title="Helsestatus"
          subtitle="Real-time sjekker fra databasen"
          action={<span className={`text-[11px] ${accent.text} font-mono tracking-wider`}>{okCount} OK · {warnCount} !</span>}
        >
          {healthQ.isLoading && <StateNote testId="state-health-loading">Henter helse-sjekker…</StateNote>}
          {healthQ.isError && <StateNote testId="state-health-error" tone="warn">Feil: {(healthQ.error as Error).message}</StateNote>}
          {healthQ.isSuccess && checks.length === 0 && (
            <div className="py-10 text-center" data-testid="empty-health-checks">
              <div className="text-sm text-slate-700 font-medium">{"Ingen helse-sjekker ennå."}</div>
              <div className="text-[12px] text-slate-500 mt-1 mb-3">{"Opprett din første helse-sjekk for denne kilden."}</div>
              <button onClick={() => setDrawerOpen(true)} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-create-health">{"Opprett din første helse-sjekk for denne kilden."}</button>
            </div>
          )}
          {checks.length > 0 && (
            <ul className="space-y-3">
              {checks.map((h) => (
                <li key={h.id} className="flex items-start gap-3" data-testid={`row-health-${h.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
                  <HealthDot tone={(h.status as "ok" | "warn" | "crit")} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800 leading-tight">{h.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{h.note ?? "—"} · sjekket {new Date(h.lastRunAt).toLocaleString("nb-NO")}</div>
                  </div>
                  <StatusPill tone={h.status === "ok" ? "ok" : h.status === "crit" ? "crit" : "warn"}>
                    {h.status === "ok" ? "OK" : h.status === "crit" ? "Kritisk" : "Treg"}
                  </StatusPill>
                  <button onClick={() => onDelete(h)} className="text-[11px] text-rose-600 hover:underline shrink-0" data-testid={`btn-delete-health-${h.id}`}>{"Slett"}</button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </NerveShell>
    <HealthCheckDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} onSaved={refresh} sourceId={sourceId} />
    </>
  );
}
