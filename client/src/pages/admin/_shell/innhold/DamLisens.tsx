// Task #2751 — DAM rights-administrasjon:
//  - Liste alle assets med lisens-info (type, holder, utløp).
//  - Filter: kun snart utløp (≤30 d) / kun utløpt.
//  - Rediger lisens pr. asset (skriver til /api/admin/dam/assets/:id/license).
//  - Vis lisens-historikk pr. asset.
// Backend: server/services/dam/asset-license.ts + scheduler dam-license-expiry.
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, innholdNav, Card, StatusPill } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.violet;

const LICENSE_TYPES = ["owned", "cc", "stockphoto", "licensed", "unknown"] as const;
type LicenseType = (typeof LICENSE_TYPES)[number];

interface LicenseAsset {
  id: string;
  filename: string | null;
  originalUrl: string;
  mimeType: string | null;
  licenseType: LicenseType;
  licenseHolder: string | null;
  licenseProofUrl: string | null;
  licenseNotes: string | null;
  licenseExpiresAt: string | null;
  licenseHiddenAt: string | null;
  licenseExpiryWarningSentAt: string | null;
  approvalStatus: string;
}

interface LicenseHistoryItem {
  id: string;
  assetId: string;
  changedBy: string | null;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  reason: string | null;
  createdAt: string;
}

type Filter = "alle" | "snart" | "utlopt" | "ukjent";

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

function statusFor(a: LicenseAsset): { tone: "ok" | "warn" | "crit" | "neutral"; label: string } {
  if (a.licenseHiddenAt) return { tone: "crit", label: "Skjult (utløpt)" };
  const d = daysUntil(a.licenseExpiresAt);
  if (d !== null) {
    if (d < 0) return { tone: "crit", label: `Utløpt for ${Math.abs(d)} d siden` };
    if (d <= 30) return { tone: "warn", label: `Utløp om ${d} d` };
    return { tone: "ok", label: `Gyldig ${d} d til` };
  }
  if (a.licenseType === "unknown") return { tone: "warn", label: "Mangler lisens-info" };
  return { tone: "neutral", label: "Ingen utløp" };
}

export default function DamLisens() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>("alle");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const query = useMemo<Record<string, string>>(() => {
    const q: Record<string, string> = { limit: "300" };
    if (filter === "snart") q.expiringWithinDays = "30";
    if (filter === "utlopt") q.expiredOnly = "true";
    if (filter === "ukjent") q.licenseType = "unknown";
    return q;
  }, [filter]);
  const qs = new URLSearchParams(query).toString();

  const listQ = useQuery<{ items: LicenseAsset[] }>({
    queryKey: [`/api/admin/dam/license/assets?${qs}`],
  });
  const items = listQ.data?.items ?? [];
  const selected = items.find((a) => a.id === selectedId) ?? null;

  const stats = useMemo(() => {
    let snart = 0, utlopt = 0, ukjent = 0, skjult = 0;
    for (const a of items) {
      const d = daysUntil(a.licenseExpiresAt);
      if (a.licenseHiddenAt) skjult++;
      if (d !== null && d < 0) utlopt++;
      else if (d !== null && d <= 30) snart++;
      if (a.licenseType === "unknown") ukjent++;
    }
    return { snart, utlopt, ukjent, skjult, total: items.length };
  }, [items]);

  const saveM = useMutation({
    mutationFn: async (payload: { id: string; body: Record<string, unknown> }) =>
      (await apiRequest("PUT", `/api/admin/dam/assets/${payload.id}/license`, payload.body)).json(),
    onSuccess: () => {
      toast({ title: "Lisens lagret" });
      qc.invalidateQueries({ queryKey: [`/api/admin/dam/license/assets?${qs}`] });
      if (selectedId) qc.invalidateQueries({ queryKey: [`/api/admin/dam/assets/${selectedId}/license/history`] });
    },
    onError: (e: Error) => toast({ title: "Lagring feilet", description: e.message, variant: "destructive" }),
  });

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["Innhold & SEO", "DAM-lisenser"]}
      pageTitle="DAM-lisenser"
      pageSubtitle="Rettigheter, lisens-type, utløp og publiserings-blokk for bilder og video"
      nav={innholdNav("dam-lisens")}
      accent={accent}
    >
      <div className="col-span-12 grid grid-cols-12 gap-4" data-testid="container-dam-lisens">
        <Card className="col-span-12">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="text-xs uppercase tracking-wider text-stone-500">Oversikt</div>
            <div className="flex flex-wrap gap-3 text-xs">
              <span data-testid="text-stat-total">Totalt: <b>{stats.total}</b></span>
              <span className="text-amber-700" data-testid="text-stat-snart">Snart utløp: <b>{stats.snart}</b></span>
              <span className="text-rose-700" data-testid="text-stat-utlopt">Utløpt: <b>{stats.utlopt}</b></span>
              <span className="text-rose-700" data-testid="text-stat-skjult">Skjult: <b>{stats.skjult}</b></span>
              <span className="text-stone-600" data-testid="text-stat-ukjent">Mangler info: <b>{stats.ukjent}</b></span>
            </div>
          </div>
          <div className="flex gap-1 mt-3" data-testid="tabs-filter">
            {([
              { id: "alle", label: "Alle" },
              { id: "snart", label: "Snart utløp (≤30 d)" },
              { id: "utlopt", label: "Utløpt" },
              { id: "ukjent", label: "Mangler lisens-info" },
            ] as Array<{ id: Filter; label: string }>).map((f) => (
              <button
                key={f.id}
                onClick={() => { setFilter(f.id); setSelectedId(null); }}
                data-testid={`button-filter-${f.id}`}
                className={`px-3 py-1 text-xs rounded ${filter === f.id ? "bg-violet-600 text-white" : "bg-stone-100 hover:bg-stone-200 text-stone-700"}`}
              >{f.label}</button>
            ))}
          </div>
        </Card>

        <Card className="col-span-7">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Bilder & video ({items.length})</div>
          {listQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          {!listQ.isLoading && items.length === 0 && <div className="text-sm text-stone-500">Ingen assets matcher filteret.</div>}
          <div className="max-h-[70vh] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="text-stone-500 bg-stone-50 sticky top-0">
                <tr>
                  <th className="text-left py-1 px-2">Fil</th>
                  <th className="text-left px-2">Lisens</th>
                  <th className="text-left px-2">Innehaver</th>
                  <th className="text-left px-2">Utløp</th>
                  <th className="text-left px-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((a) => {
                  const st = statusFor(a);
                  return (
                    <tr
                      key={a.id}
                      onClick={() => setSelectedId(a.id)}
                      className={`border-t border-stone-100 cursor-pointer hover:bg-violet-50 ${selectedId === a.id ? "bg-violet-50" : ""}`}
                      data-testid={`row-license-${a.id}`}
                    >
                      <td className="px-2 py-1 truncate max-w-[180px]" title={a.filename ?? a.id}>{a.filename ?? a.id.slice(0, 8)}</td>
                      <td className="px-2"><span className="font-mono uppercase text-[10px]">{a.licenseType}</span></td>
                      <td className="px-2 truncate max-w-[120px]" title={a.licenseHolder ?? ""}>{a.licenseHolder ?? "—"}</td>
                      <td className="px-2 text-stone-600">{a.licenseExpiresAt ? new Date(a.licenseExpiresAt).toLocaleDateString("nb-NO") : "—"}</td>
                      <td className="px-2"><StatusPill tone={st.tone}>{st.label}</StatusPill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="col-span-5">
          {!selected && <div className="text-sm text-stone-500">Velg en asset for å redigere lisens-info.</div>}
          {selected && (
            <LicenseEditor
              asset={selected}
              onSave={(body) => saveM.mutate({ id: selected.id, body })}
              isSaving={saveM.isPending}
            />
          )}
        </Card>
      </div>
    </NerveShell>
  );
}

function LicenseEditor({ asset, onSave, isSaving }: {
  asset: LicenseAsset;
  onSave: (body: Record<string, unknown>) => void;
  isSaving: boolean;
}) {
  const [licenseType, setLicenseType] = useState<LicenseType>(asset.licenseType);
  const [holder, setHolder] = useState(asset.licenseHolder ?? "");
  const [proofUrl, setProofUrl] = useState(asset.licenseProofUrl ?? "");
  const [notes, setNotes] = useState(asset.licenseNotes ?? "");
  const [expires, setExpires] = useState(asset.licenseExpiresAt ? asset.licenseExpiresAt.slice(0, 10) : "");
  const [reason, setReason] = useState("");

  // Sync når valgt asset endrer seg.
  const key = asset.id + ":" + asset.licenseType + ":" + (asset.licenseExpiresAt ?? "");
  const [lastKey, setLastKey] = useState(key);
  if (lastKey !== key) {
    setLastKey(key);
    setLicenseType(asset.licenseType);
    setHolder(asset.licenseHolder ?? "");
    setProofUrl(asset.licenseProofUrl ?? "");
    setNotes(asset.licenseNotes ?? "");
    setExpires(asset.licenseExpiresAt ? asset.licenseExpiresAt.slice(0, 10) : "");
    setReason("");
  }

  const histQ = useQuery<{ items: LicenseHistoryItem[] }>({
    queryKey: [`/api/admin/dam/assets/${asset.id}/license/history`],
  });
  const history = histQ.data?.items ?? [];

  const handleSave = () => {
    const body: Record<string, unknown> = {
      licenseType,
      licenseHolder: holder.trim() || null,
      licenseProofUrl: proofUrl.trim() || null,
      licenseNotes: notes.trim() || null,
      licenseExpiresAt: expires ? new Date(expires + "T00:00:00.000Z").toISOString() : null,
    };
    if (reason.trim()) body.reason = reason.trim();
    onSave(body);
  };

  const st = statusFor(asset);

  return (
    <div className="space-y-3" data-testid="panel-license-editor">
      <div>
        <div className="text-xs uppercase tracking-wider text-stone-500">Asset</div>
        <div className="text-sm font-semibold truncate" data-testid="text-selected-asset">{asset.filename ?? asset.id}</div>
        <div className="mt-1"><StatusPill tone={st.tone}>{st.label}</StatusPill></div>
        {asset.licenseHiddenAt && (
          <div className="text-[11px] text-rose-700 mt-1" data-testid="text-hidden-warning">
            Skjult automatisk {new Date(asset.licenseHiddenAt).toLocaleString("nb-NO")} — publisering blokkert. Sett ny utløp og lagre for å gjeninnsette.
          </div>
        )}
      </div>

      <div>
        <div className="text-xs text-stone-500 mb-0.5">Lisens-type</div>
        <select
          className="border border-stone-300 rounded px-2 py-1 text-sm w-full"
          value={licenseType}
          onChange={(e) => setLicenseType(e.target.value as LicenseType)}
          data-testid="select-license-type"
        >
          {LICENSE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      <div>
        <div className="text-xs text-stone-500 mb-0.5">Innehaver / kilde</div>
        <input
          className="border border-stone-300 rounded px-2 py-1 text-sm w-full"
          value={holder}
          onChange={(e) => setHolder(e.target.value)}
          placeholder="F.eks. Getty Images, fotograf Ola"
          data-testid="input-license-holder"
        />
      </div>

      <div>
        <div className="text-xs text-stone-500 mb-0.5">URL til lisens-bevis</div>
        <input
          type="url"
          className="border border-stone-300 rounded px-2 py-1 text-sm w-full"
          value={proofUrl}
          onChange={(e) => setProofUrl(e.target.value)}
          placeholder="https://…"
          data-testid="input-license-proof-url"
        />
      </div>

      <div>
        <div className="text-xs text-stone-500 mb-0.5">Utløpsdato</div>
        <input
          type="date"
          className="border border-stone-300 rounded px-2 py-1 text-sm w-full"
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
          data-testid="input-license-expires"
        />
        <div className="text-[10px] text-stone-500 mt-0.5">Scheduler varsler 30 dager før, skjuler automatisk ved utløp.</div>
      </div>

      <div>
        <div className="text-xs text-stone-500 mb-0.5">Notater</div>
        <textarea
          className="border border-stone-300 rounded px-2 py-1 text-sm w-full h-16"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          data-testid="input-license-notes"
        />
      </div>

      <div>
        <div className="text-xs text-stone-500 mb-0.5">Endringsbegrunnelse (logges)</div>
        <input
          className="border border-stone-300 rounded px-2 py-1 text-sm w-full"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Valgfri — vises i historikk-loggen"
          data-testid="input-license-reason"
        />
      </div>

      <button
        className="w-full px-3 py-1.5 text-sm rounded bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50"
        onClick={handleSave}
        disabled={isSaving}
        data-testid="button-save-license"
      >Lagre lisens</button>

      <div className="pt-2 border-t border-stone-200">
        <div className="text-xs uppercase tracking-wider text-stone-500 mb-1">Historikk ({history.length})</div>
        {histQ.isLoading && <div className="text-[11px] text-stone-500">Laster…</div>}
        {!histQ.isLoading && history.length === 0 && <div className="text-[11px] text-stone-500">Ingen endringer registrert.</div>}
        <ul className="text-[11px] divide-y divide-stone-200 max-h-[200px] overflow-y-auto" data-testid="list-license-history">
          {history.map((h) => (
            <li key={h.id} className="py-1" data-testid={`row-history-${h.id}`}>
              <div className="text-stone-600">{new Date(h.createdAt).toLocaleString("nb-NO")} · {h.changedBy ?? "system"}</div>
              {h.reason && <div className="text-stone-500 italic">{h.reason}</div>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
