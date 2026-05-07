import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { HubTabs, OKONOMI_HUB_TABS } from "./HubTabs";
import { useDefaultFront } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;

type BnplMethod = "klarna_pay_now" | "klarna_pay_later" | "klarna_pay_over_time" | "vipps_senere";

interface BnplConfigRow {
  id: string;
  frontId: string;
  method: BnplMethod;
  label: string;
  enabled: boolean;
  minOrderMinor: number;
  maxOrderMinor: number;
  allowedSegments: string[];
  minOrderLines: number;
  installmentMonths: number;
  updatedBy: string | null;
  updatedAt: string | null;
}
interface ConfigsResponse { ok: true; frontId: string; configs: BnplConfigRow[] }
interface PulsRow { method: BnplMethod; label: string; count: number; successCount: number; failedCount: number; totalMinor: number }
interface PulsResponse { ok: true; windowDays: number; rows: PulsRow[]; totalCount: number; totalMinor: number }
interface AuditRow { id: string; method: string; action: string; actorId: string | null; createdAt: string }

function nokFromMinor(m: number): string {
  return (m / 100).toLocaleString("nb-NO", { style: "currency", currency: "NOK", maximumFractionDigits: 0 });
}

function MethodCard({ row, frontId }: { row: BnplConfigRow; frontId: string }) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(row.enabled);
  const [minMinor, setMinMinor] = useState(row.minOrderMinor);
  const [maxMinor, setMaxMinor] = useState(row.maxOrderMinor);
  const [installmentMonths, setInstallmentMonths] = useState(row.installmentMonths);
  const [minOrderLines, setMinOrderLines] = useState(row.minOrderLines);
  const [segmentsRaw, setSegmentsRaw] = useState(row.allowedSegments.join(","));
  const [msg, setMsg] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const allowedSegments = segmentsRaw.split(",").map((s) => s.trim()).filter(Boolean);
      const res = await fetch(`/api/admin/bnpl/configs/${row.method}?frontId=${encodeURIComponent(frontId)}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, minOrderMinor: minMinor, maxOrderMinor: maxMinor, allowedSegments, minOrderLines, installmentMonths }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      setMsg("Lagret");
      qc.invalidateQueries({ queryKey: ["/api/admin/bnpl/configs", frontId] });
      qc.invalidateQueries({ queryKey: ["/api/admin/bnpl/audit", frontId] });
    },
    onError: (e: Error) => setMsg( t("delbetalingOgSenere:feilEmessage", { emessage: e.message })),
  });

  const stub = row.method === "vipps_senere";

  return (
    <Card title={row.label}>
      <div className="space-y-3 text-sm" data-testid={`card-bnpl-${row.method}`}>
        {stub && (
          <div className="text-xs px-2 py-1 bg-amber-50 border border-amber-200 rounded text-amber-800" data-testid={`note-stub-${row.method}`}>
            {t("delbetalingOgSenere:stubVippsHarIkkeAapnet")}
          </div>
        )}
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} data-testid={`input-enabled-${row.method}`} />
          <span>Aktiv i kassen</span>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs">Min. ordre (NOK)
            <input type="number" min={0} className="w-full border rounded px-2 py-1" value={Math.round(minMinor / 100)} onChange={(e) => setMinMinor(Number(e.target.value) * 100)} data-testid={`input-min-${row.method}`} />
          </label>
          <label className="text-xs">Maks ordre (NOK, 0 = ingen)
            <input type="number" min={0} className="w-full border rounded px-2 py-1" value={Math.round(maxMinor / 100)} onChange={(e) => setMaxMinor(Number(e.target.value) * 100)} data-testid={`input-max-${row.method}`} />
          </label>
          <label className="text-xs">Min. antall linjer
            <input type="number" min={0} className="w-full border rounded px-2 py-1" value={minOrderLines} onChange={(e) => setMinOrderLines(Number(e.target.value))} data-testid={`input-lines-${row.method}`} />
          </label>
          <label className="text-xs">{t("delbetalingOgSenere:avbetalingsmaaneder")}
            <input type="number" min={0} max={60} className="w-full border rounded px-2 py-1" value={installmentMonths} onChange={(e) => setInstallmentMonths(Number(e.target.value))} data-testid={`input-months-${row.method}`} />
          </label>
        </div>
        <label className="block text-xs">Tillatte segmenter (komma-separert, tom = alle)
          <input type="text" className="w-full border rounded px-2 py-1" value={segmentsRaw} onChange={(e) => setSegmentsRaw(e.target.value)} placeholder="returning, vip" data-testid={`input-segments-${row.method}`} />
        </label>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => save.mutate()} disabled={save.isPending} className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs disabled:opacity-50" data-testid={`button-save-${row.method}`}>
            {save.isPending ? t("delbetalingOgSenere:lagrer") : t("delbetalingOgSenere:lagre")}
          </button>
          {msg && <span className="text-xs text-slate-600" data-testid={`text-save-msg-${row.method}`}>{msg}</span>}
          {row.updatedAt && <span className="text-[11px] text-slate-400">Oppdatert {new Date(row.updatedAt).toLocaleString("nb-NO")}</span>}
        </div>
      </div>
    </Card>
  );
}

export default function DelbetalingOgSenere() {
  const frontQ = useDefaultFront();
  const frontId = frontQ.front?.id ?? null;

  const cfgQ = useQuery<ConfigsResponse>({
    queryKey: ["/api/admin/bnpl/configs", frontId],
    queryFn: () => fetch(`/api/admin/bnpl/configs?frontId=${encodeURIComponent(frontId!)}`, { credentials: "include" }).then((r) => r.json()),
    enabled: !!frontId,
  });
  const pulsQ = useQuery<PulsResponse>({
    queryKey: ["/api/admin/bnpl/puls", 7],
    queryFn: () => fetch(`/api/admin/bnpl/puls?days=7`, { credentials: "include" }).then((r) => r.json()),
    refetchInterval: 60_000,
  });
  const auditQ = useQuery<{ ok: true; events: AuditRow[] }>({
    queryKey: ["/api/admin/bnpl/audit", frontId],
    queryFn: () => fetch(`/api/admin/bnpl/audit?frontId=${encodeURIComponent(frontId!)}&limit=15`, { credentials: "include" }).then((r) => r.json()),
    enabled: !!frontId,
  });

  const configs = cfgQ.data?.configs ?? [];
  const puls = pulsQ.data;
  const enabledCount = useMemo(() => configs.filter((c) => c.enabled).length, [configs]);
  // Task #1366 — Splitt puls i Klarna-familien vs. Vipps Senere så
  // dashbordet eksplisitt skiller dem (Senere er ny PSP og bør ikke
  // klumpes med Klarna).
  const pulsKlarnaRows = useMemo(
    () => (puls?.rows ?? []).filter((r) => r.method.startsWith("klarna_")),
    [puls],
  );
  const pulsSenereRow = useMemo(
    () => (puls?.rows ?? []).find((r) => r.method === "vipps_senere") ?? null,
    [puls],
  );
  const klarnaTotal = pulsKlarnaRows.reduce((s, r) => s + r.count, 0);
  const klarnaTotalMinor = pulsKlarnaRows.reduce((s, r) => s + r.totalMinor, 0);

  const METHOD_TINT: Record<BnplMethod, string> = {
    klarna_pay_now: "bg-pink-50 border-pink-200 text-pink-800",
    klarna_pay_later: "bg-pink-50 border-pink-200 text-pink-800",
    klarna_pay_over_time: "bg-pink-50 border-pink-200 text-pink-800",
    vipps_senere: "bg-orange-100 border-orange-300 text-orange-900",
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", t("delbetalingOgSenere:oekonomiDetaljer"), "Delbetaling og senere"]}
      pageTitle="Delbetaling og senere"
      pageSubtitle="Per-front BNPL: Klarna pay_later/pay_over_time + Vipps Senere (stub)"
      nav={nettbutikkNav("okonomi-detaljer")}
      accent={accent}
    >
      <HubTabs activeId="bnpl" tabs={OKONOMI_HUB_TABS} ariaLabel=t("delbetalingOgSenere:oekonomiDetaljerFaner") />
      <div data-testid="page-bnpl" className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <KpiCard accent={accent} label="AKTIVE METODER" value={String(enabledCount)} sub={`${configs.length} totalt`} testId="kpi-bnpl-enabled" />
          <KpiCard accent={accent} label="KLARNA (7d)" value={puls ? String(klarnaTotal) : "—"} sub={puls ? nokFromMinor(klarnaTotalMinor) : ""} testId="kpi-bnpl-klarna" />
          <KpiCard accent={accent} label="VIPPS SENERE (7d)" value={pulsSenereRow ? String(pulsSenereRow.count) : "—"} sub={pulsSenereRow ? nokFromMinor(pulsSenereRow.totalMinor) : t("delbetalingOgSenere:ingenOrdreEnnaa")} testId="kpi-bnpl-vipps-senere" />
        </div>

        {puls && (
          <Card title="BNPL-puls (7d)" subtitle="Klarna-familien vs. Vipps Senere">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="grid-bnpl-puls">
              <div className="border border-pink-200 rounded p-3 bg-pink-50/40" data-testid="puls-klarna">
                <div className="text-[10px] uppercase tracking-wider text-pink-700">Klarna</div>
                <div className="mt-1 text-lg font-semibold text-pink-900 tabular-nums" data-testid="puls-klarna-count">{klarnaTotal}</div>
                <div className="text-[11px] text-pink-700/80">{nokFromMinor(klarnaTotalMinor)}</div>
                <ul className="mt-2 space-y-1 text-[11px]">
                  {pulsKlarnaRows.map((r) => (
                    <li key={r.method} className="flex justify-between" data-testid={`puls-row-${r.method}`}>
                      <span className={`px-1.5 py-0.5 rounded border ${METHOD_TINT[r.method]}`}>{r.label}</span>
                      <span className="tabular-nums text-slate-700">{r.count} · {nokFromMinor(r.totalMinor)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="border border-orange-300 rounded p-3 bg-orange-50/60" data-testid="puls-vipps-senere">
                <div className="text-[10px] uppercase tracking-wider text-orange-800">Vipps Senere</div>
                <div className="mt-1 text-lg font-semibold text-orange-900 tabular-nums" data-testid="puls-vipps-senere-count">{pulsSenereRow?.count ?? 0}</div>
                <div className="text-[11px] text-orange-800/80">{nokFromMinor(pulsSenereRow?.totalMinor ?? 0)}</div>
                {pulsSenereRow ? (
                  <ul className="mt-2 space-y-1 text-[11px]">
                    <li className="flex justify-between" data-testid="puls-row-vipps_senere">
                      <span className={`px-1.5 py-0.5 rounded border ${METHOD_TINT.vipps_senere}`}>{pulsSenereRow.label}</span>
                      <span className="tabular-nums text-slate-700">
                        {pulsSenereRow.successCount} ok · {pulsSenereRow.failedCount} feil
                      </span>
                    </li>
                  </ul>
                ) : (
                  <div className="mt-2 text-[11px] text-orange-700/80">Ingen Senere-ordre i vinduet.</div>
                )}
              </div>
            </div>
          </Card>
        )}

        {!frontId && <div className="text-sm text-slate-500" data-testid="text-no-front">{t("delbetalingOgSenere:velgEnFrontForAa")}</div>}
        {frontId && cfgQ.isLoading && <div className="text-sm text-slate-500">Henter konfig…</div>}
        {frontId && cfgQ.data && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="grid-bnpl-methods">
            {configs.map((row) => (
              <MethodCard key={row.method} row={row} frontId={frontId} />
            ))}
          </div>
        )}

        <Card title="Siste endringer">
          {auditQ.data && auditQ.data.events.length > 0 ? (
            <ul className="text-xs divide-y divide-slate-100" data-testid="list-audit">
              {auditQ.data.events.map((ev) => (
                <li key={ev.id} className="py-1.5 flex items-center justify-between gap-2" data-testid={`row-audit-${ev.id}`}>
                  <span><strong>{ev.method}</strong> · {ev.action}</span>
                  <span className="text-slate-500">{new Date(ev.createdAt).toLocaleString("nb-NO")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-xs text-slate-500" data-testid="text-audit-empty">{t("delbetalingOgSenere:ingenEndringerEnnaa")}</div>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
