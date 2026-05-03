import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { useDefaultFront } from "@/hooks/useAdminApi";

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
    onError: (e: Error) => setMsg(`Feil: ${e.message}`),
  });

  const stub = row.method === "vipps_senere";

  return (
    <Card title={row.label}>
      <div className="space-y-3 text-sm" data-testid={`card-bnpl-${row.method}`}>
        {stub && (
          <div className="text-xs px-2 py-1 bg-amber-50 border border-amber-200 rounded text-amber-800" data-testid={`note-stub-${row.method}`}>
            Stub — Vipps har ikke åpnet «Senere» for vår merchant ennå. Kall mot adapteren returnerer 501.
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
          <label className="text-xs">Avbetalingsmåneder
            <input type="number" min={0} max={60} className="w-full border rounded px-2 py-1" value={installmentMonths} onChange={(e) => setInstallmentMonths(Number(e.target.value))} data-testid={`input-months-${row.method}`} />
          </label>
        </div>
        <label className="block text-xs">Tillatte segmenter (komma-separert, tom = alle)
          <input type="text" className="w-full border rounded px-2 py-1" value={segmentsRaw} onChange={(e) => setSegmentsRaw(e.target.value)} placeholder="returning, vip" data-testid={`input-segments-${row.method}`} />
        </label>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => save.mutate()} disabled={save.isPending} className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs disabled:opacity-50" data-testid={`button-save-${row.method}`}>
            {save.isPending ? "Lagrer…" : "Lagre"}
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

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Delbetaling og senere"]}
      pageTitle="Delbetaling og senere"
      pageSubtitle="Per-front BNPL: Klarna pay_later/pay_over_time + Vipps Senere (stub)"
      nav={nettbutikkNav("bnpl")}
      accent={accent}
    >
      <div data-testid="page-bnpl" className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <KpiCard accent={accent} label="AKTIVE METODER" value={String(enabledCount)} sub={`${configs.length} totalt`} testId="kpi-bnpl-enabled" />
          <KpiCard accent={accent} label="BNPL-ORDRE (7d)" value={puls ? String(puls.totalCount) : "—"} sub={puls ? nokFromMinor(puls.totalMinor) : ""} testId="kpi-bnpl-orders" />
          <KpiCard accent={accent} label="VIPPS SENERE" value="Stub" sub="venter på Vipps merchant-godkjenning" testId="kpi-bnpl-vipps-stub" />
        </div>

        {!frontId && <div className="text-sm text-slate-500" data-testid="text-no-front">Velg en front for å konfigurere BNPL.</div>}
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
            <div className="text-xs text-slate-500" data-testid="text-audit-empty">Ingen endringer ennå.</div>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
