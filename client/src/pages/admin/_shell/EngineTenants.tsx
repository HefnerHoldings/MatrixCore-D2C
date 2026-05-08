import { useEffect, useMemo, useState } from "react";
import { ACCENTS, Card, KpiCard, NerveShell, useEscClose } from "./_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import {
  EngineTenantAuditRow,
  EngineTenantPatch,
  EngineTenantRow,
  fetchEngineOneTimeKey,
  formatRelative,
  useEngineTenantAudit,
  useEngineTenants,
  useIssueEngineTenantOneTimeKey,
  usePatchEngineTenant,
  useRotateEngineTenantKey,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;

const SHARED_TENANT_ID = "shared";

type FilterMode = "all" | "active" | "inactive";

export function EngineTenantsPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const tenantsQuery = useEngineTenants();
  const [filter, setFilter] = useState<FilterMode>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealKey, setRevealKey] = useState<{ tenantId: string; apiKey: string; source: "rotate" | "issue" } | null>(null);

  const allRows = tenantsQuery.data?.rows ?? [];
  const visibleRows = useMemo(() => {
    return allRows.filter((row) => {
      if (filter === "active") return row.isActive;
      if (filter === "inactive") return !row.isActive;
      return true;
    });
  }, [allRows, filter]);

  const selectedRow = selectedId ? allRows.find((r) => r.id === selectedId) ?? null : null;

  const totals = useMemo(() => {
    const active = allRows.filter((r) => r.isActive && r.id !== SHARED_TENANT_ID).length;
    const inactive = allRows.filter((r) => !r.isActive).length;
    const totalRequests = allRows.reduce((sum, r) => sum + (r.totalRequests ?? 0), 0);
    const lastRequest = allRows.reduce<string | null>((latest, r) => {
      if (!r.lastRequestAt) return latest;
      if (!latest) return r.lastRequestAt;
      return new Date(r.lastRequestAt) > new Date(latest) ? r.lastRequestAt : latest;
    }, null);
    return { active, inactive, totalRequests, lastRequest };
  }, [allRows]);

  return (
    <>
      <div className={embedded ? "" : "px-6 py-5 space-y-5"} data-testid="panel-engine-tenants">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard label={"Aktive tenants"} value={String(totals.active)} accent={accent} testId="kpi-engine-aktive" />
          <KpiCard label="Inaktive" value={String(totals.inactive)} accent={accent} testId="kpi-engine-inaktive" />
          <KpiCard label="Lookups (totalt)" value={totals.totalRequests.toLocaleString("nb-NO")} accent={accent} testId="kpi-engine-lookups" />
          <KpiCard label="Siste API-kall" value={totals.lastRequest ? formatRelative(totals.lastRequest) : "—"} accent={accent} testId="kpi-engine-siste-kall" />
        </div>

        <Card
          title="Engine-tenants"
          subtitle="Behavioral fraud-engine — partner-integrasjoner og intern bruk"
          action={
            <div className="flex items-center gap-1.5">
              {(["all", "active", "inactive"] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setFilter(mode)}
                  className={`text-[11px] font-mono tracking-wider px-2.5 py-1 border rounded ${
                    filter === mode
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                  data-testid={`btn-filter-${mode}`}
                >
                  {mode === "all" ? "ALLE" : mode === "active" ? "AKTIVE" : "INAKTIVE"}
                </button>
              ))}
            </div>
          }
        >
          {tenantsQuery.isLoading ? (
            <div className="text-sm text-slate-500 py-6 text-center" data-testid="text-engine-laster">Laster tenants…</div>
          ) : tenantsQuery.error ? (
            <div className="text-sm text-rose-600 py-6 text-center" data-testid="text-engine-feil">
              Kunne ikke laste tenants. Sjekk admin-tilgang.
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="text-sm text-slate-500 py-6 text-center" data-testid="text-engine-tom">
              Ingen tenants matcher filteret.
            </div>
          ) : (
            <div className="overflow-x-auto -mx-3">
              <table className="min-w-full text-[12px]">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase bg-slate-50/60">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Tenant</th>
                    <th className="text-left px-3 py-2 font-medium">ID</th>
                    <th className="text-left px-3 py-2 font-medium">Status</th>
                    <th className="text-left px-3 py-2 font-medium">Hash-prefix</th>
                    <th className="text-right px-3 py-2 font-medium">Rate-limit</th>
                    <th className="text-right px-3 py-2 font-medium">Lookups</th>
                    <th className="text-left px-3 py-2 font-medium">Siste kall</th>
                    <th className="text-left px-3 py-2 font-medium">Opprettet</th>
                    <th className="text-right px-3 py-2 font-medium">Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/60" data-testid={`row-tenant-${row.id}`}>
                      <td className="px-3 py-2.5 font-medium text-slate-900" data-testid={`text-tenant-name-${row.id}`}>{row.displayName}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-600" data-testid={`text-tenant-id-${row.id}`}>{row.id}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`text-[10px] font-mono tracking-wider px-1.5 py-0.5 rounded ${
                            row.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                          }`}
                          data-testid={`status-tenant-${row.id}`}
                        >
                          {row.isActive ? "● AKTIV" : "○ INAKTIV"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600" data-testid={`text-hash-${row.id}`}>
                        {row.apiKeyHashPrefix ? `${row.apiKeyHashPrefix}…` : "—"}
                        {row.apiKeyHint ? <span className="text-slate-400 ml-1.5">···{row.apiKeyHint}</span> : null}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700" data-testid={`text-rate-${row.id}`}>{row.rateLimitPerMin}/min</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700" data-testid={`text-lookups-${row.id}`}>{row.totalRequests.toLocaleString("nb-NO")}</td>
                      <td className="px-3 py-2.5 text-slate-600" data-testid={`text-last-${row.id}`}>{row.lastRequestAt ? formatRelative(row.lastRequestAt) : "—"}</td>
                      <td className="px-3 py-2.5 text-slate-500" data-testid={`text-created-${row.id}`}>{row.createdAt ? formatRelative(row.createdAt) : "—"}</td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          onClick={() => setSelectedId(row.id)}
                          className={`text-[11px] ${accent.text} font-medium hover:underline`}
                          data-testid={`btn-open-tenant-${row.id}`}
                        >
                          {"Åpne →"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {selectedRow ? (
        <EngineTenantDrawer
          row={selectedRow}
          onClose={() => setSelectedId(null)}
          onRevealKey={(apiKey, source) => setRevealKey({ tenantId: selectedRow.id, apiKey, source })}
        />
      ) : null}

      {revealKey ? (
        <RevealKeyModal
          tenantId={revealKey.tenantId}
          apiKey={revealKey.apiKey}
          source={revealKey.source}
          onClose={() => setRevealKey(null)}
        />
      ) : null}
    </>
  );
}

function EngineTenantDrawer({
  row,
  onClose,
  onRevealKey,
}: {
  row: EngineTenantRow;
  onClose: () => void;
  onRevealKey: (apiKey: string, source: "rotate" | "issue") => void;
}) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const isShared = row.id === SHARED_TENANT_ID;
  const auditQuery = useEngineTenantAudit(row.id);
  const patchMutation = usePatchEngineTenant();
  const rotateMutation = useRotateEngineTenantKey();
  const issueMutation = useIssueEngineTenantOneTimeKey();

  const [displayName, setDisplayName] = useState(row.displayName);
  const [isActive, setIsActive] = useState(row.isActive);
  const [rateLimit, setRateLimit] = useState<number>(row.rateLimitPerMin);
  const [originsText, setOriginsText] = useState((row.allowedOrigins ?? []).join("\n"));
  const [weights, setWeights] = useState<Array<{ key: string; value: string }>>(
    Object.entries(row.scoringWeights ?? {}).map(([key, value]) => ({ key, value: String(value) })),
  );
  const [newWeightKey, setNewWeightKey] = useState("");
  const [newWeightValue, setNewWeightValue] = useState("");
  const [pickupError, setPickupError] = useState<string | null>(null);
  const [pickupBusy, setPickupBusy] = useState(false);

  // Re-sync local state hvis raden endres (f.eks. etter en mutation).
  useEffect(() => {
    setDisplayName(row.displayName);
    setIsActive(row.isActive);
    setRateLimit(row.rateLimitPerMin);
    setOriginsText((row.allowedOrigins ?? []).join("\n"));
    setWeights(Object.entries(row.scoringWeights ?? {}).map(([key, value]) => ({ key, value: String(value) })));
  }, [row.id, row.displayName, row.isActive, row.rateLimitPerMin, row.allowedOrigins, row.scoringWeights]);

  const cleanedOrigins = useMemo(
    () => originsText.split("\n").map((s) => s.trim()).filter((s) => s.length > 0),
    [originsText],
  );

  const cleanedWeights = useMemo(() => {
    const out: Record<string, number> = {};
    for (const { key, value } of weights) {
      const k = key.trim();
      if (!k) continue;
      const n = Number.parseFloat(value);
      if (Number.isFinite(n) && n >= 0 && n <= 1) out[k] = n;
    }
    return out;
  }, [weights]);

  const weightSum = useMemo(
    () => Object.values(cleanedWeights).reduce((sum, v) => sum + v, 0),
    [cleanedWeights],
  );

  const dirty = useMemo(() => {
    if (displayName !== row.displayName) return true;
    if (isActive !== row.isActive) return true;
    if (rateLimit !== row.rateLimitPerMin) return true;
    const cur = row.allowedOrigins ?? [];
    if (cur.length !== cleanedOrigins.length || cur.some((o, i) => o !== cleanedOrigins[i])) return true;
    const curW = row.scoringWeights ?? {};
    const sameKeys = Object.keys(curW).length === Object.keys(cleanedWeights).length
      && Object.keys(curW).every((k) => Math.abs((curW[k] ?? 0) - (cleanedWeights[k] ?? 0)) < 1e-9);
    if (!sameKeys) return true;
    return false;
  }, [displayName, isActive, rateLimit, cleanedOrigins, cleanedWeights, row]);

  const handleSave = async () => {
    if (isShared) return;
    const patch: EngineTenantPatch = {};
    if (displayName !== row.displayName) patch.displayName = displayName;
    if (isActive !== row.isActive) patch.isActive = isActive;
    if (rateLimit !== row.rateLimitPerMin) patch.rateLimitPerMin = rateLimit;
    const cur = row.allowedOrigins ?? [];
    if (cur.length !== cleanedOrigins.length || cur.some((o, i) => o !== cleanedOrigins[i])) {
      patch.allowedOrigins = cleanedOrigins;
    }
    const curW = row.scoringWeights ?? {};
    const sameKeys = Object.keys(curW).length === Object.keys(cleanedWeights).length
      && Object.keys(curW).every((k) => Math.abs((curW[k] ?? 0) - (cleanedWeights[k] ?? 0)) < 1e-9);
    if (!sameKeys) patch.scoringWeights = cleanedWeights;

    if (Object.keys(patch).length === 0) return;
    await patchMutation.mutateAsync({ id: row.id, patch });
  };

  const handleRotate = async () => {
    if (isShared) return;
    if (!confirm("Roter API-nøkkel? Den gamle nøkkelen slutter å virke umiddelbart.")) return;
    const result = await rotateMutation.mutateAsync(row.id);
    onRevealKey(result.api_key, "rotate");
  };

  const handleIssue = async () => {
    if (isShared) return;
    if (row.hasPendingOneTimeKey) {
      setPickupError(null);
      setPickupBusy(true);
      try {
        const result = await fetchEngineOneTimeKey(row.id);
        onRevealKey(result.api_key, "issue");
      } catch (err) {
        const code = err instanceof Error ? err.message : String(err);
        if (code === "gone") {
          setPickupError("Engang-nøkkelen er allerede vist eller utløpt. Generer en ny nedenfor.");
        } else if (code === "not_found") {
          setPickupError("Ingen ventende nøkkel. Generer en ny nedenfor.");
        } else {
          setPickupError( t("engineTenants.kunneIkkeHenteNoekkelCode", { code: code }));
        }
      } finally {
        setPickupBusy(false);
      }
      return;
    }
    if (!confirm("Generer ny engang-nøkkel? Dette overstyrer eksisterende hash, så gammel nøkkel slutter å virke.")) return;
    const result = await issueMutation.mutateAsync(row.id);
    onRevealKey(result.api_key, "issue");
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-engine-tenant">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-engine-tenant" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid={`drawer-engine-tenant-${row.id}`}>
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-base font-semibold text-slate-900" data-testid="text-drawer-tenant-name">{row.displayName}</div>
            <div className="text-[12px] mt-1 text-slate-500 font-mono">{row.id} · {row.isActive ? "aktiv" : "inaktiv"}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-close-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-6">
          {isShared ? (
            <div className="text-[12px] bg-amber-50 border border-amber-200 text-amber-800 rounded-md p-3">
              Den delte signatur-tenanten holder cross-tenant-signaturer. Den har ikke API-tilgang og kan ikke endres.
            </div>
          ) : null}

          {/* Identitet */}
          <section>
            <div className="text-[10px] tracking-[0.18em] text-slate-500 uppercase mb-2">Identitet</div>
            <div className="space-y-3">
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">Display-navn</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  disabled={isShared}
                  className="w-full text-sm px-2.5 py-1.5 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:bg-slate-50 disabled:text-slate-400"
                  data-testid="input-display-name"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Tenant-ID</label>
                  <input
                    type="text"
                    value={row.id}
                    disabled
                    className="w-full text-sm font-mono px-2.5 py-1.5 border border-slate-200 rounded-md bg-slate-50 text-slate-500"
                    data-testid="input-tenant-id"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Aktiv</label>
                  <button
                    type="button"
                    onClick={() => setIsActive((v) => !v)}
                    disabled={isShared}
                    className={`w-full text-sm px-2.5 py-1.5 border rounded-md font-mono tracking-wider ${
                      isActive
                        ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-slate-50 text-slate-500"
                    } disabled:opacity-60`}
                    data-testid="btn-toggle-active"
                  >
                    {isActive ? "● AKTIV" : "○ INAKTIV"}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Sikkerhet */}
          <section>
            <div className="text-[10px] tracking-[0.18em] text-slate-500 uppercase mb-2">Sikkerhet</div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 text-[12px]">
                <div>
                  <div className="text-[11px] text-slate-500 mb-0.5">Hash-prefix</div>
                  <div className="font-mono text-slate-700 bg-slate-50 border border-slate-100 rounded px-2 py-1.5" data-testid="text-hash-prefix">
                    {row.apiKeyHashPrefix ? `${row.apiKeyHashPrefix}…` : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 mb-0.5">Sist rotert</div>
                  <div className="text-slate-700 bg-slate-50 border border-slate-100 rounded px-2 py-1.5" data-testid="text-rotated">
                    {row.rotatedAt ? formatRelative(row.rotatedAt) : "Aldri"}
                  </div>
                </div>
              </div>

              {pickupError ? (
                <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1.5" data-testid="text-pickup-error">
                  {pickupError}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={handleIssue}
                  disabled={isShared || issueMutation.isPending || pickupBusy}
                  className="text-xs border border-slate-200 px-3 py-1.5 rounded-md hover:bg-slate-50 disabled:opacity-50"
                  data-testid="btn-generate-onetime-key"
                >
                  {row.hasPendingOneTimeKey ? "Hent ventende engang-nøkkel" : "Generer engang-nøkkel"}
                </button>
                <button
                  onClick={handleRotate}
                  disabled={isShared || rotateMutation.isPending}
                  className={`text-xs text-white px-3 py-1.5 rounded-md disabled:opacity-50`}
                  style={{ background: accent.hex }}
                  data-testid="btn-rotate-key"
                >
                  {"↻ Roter nøkkel"}
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                {"Nye nøkler vises kun én gang. Lagre dem i Secrets med det samme — vi lagrer kun hash + de siste 4 tegnene."}
              </div>
            </div>
          </section>

          {/* Tilgang */}
          <section>
            <div className="text-[10px] tracking-[0.18em] text-slate-500 uppercase mb-2">Tilgang</div>
            <div className="space-y-3">
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">Allowed origins (én per linje, tom = aksepter alle)</label>
                <textarea
                  value={originsText}
                  onChange={(e) => setOriginsText(e.target.value)}
                  disabled={isShared}
                  rows={4}
                  className="w-full text-[12px] font-mono px-2.5 py-1.5 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:bg-slate-50 disabled:text-slate-400"
                  placeholder="https://checkout.invoyo.no"
                  data-testid="textarea-allowed-origins"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">Rate-limit per minutt</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={rateLimit}
                  onChange={(e) => setRateLimit(Math.max(0, Math.min(10000, Number.parseInt(e.target.value, 10) || 0)))}
                  disabled={isShared}
                  className="w-32 text-sm px-2.5 py-1.5 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:bg-slate-50 disabled:text-slate-400"
                  data-testid="input-rate-limit"
                />
              </div>
            </div>
          </section>

          {/* Scoring */}
          <section>
            <div className="text-[10px] tracking-[0.18em] text-slate-500 uppercase mb-2 flex items-center justify-between">
              <span>Scoring-vekter</span>
              <span className={`text-[11px] font-mono ${Math.abs(weightSum - 1) < 0.001 ? "text-emerald-600" : "text-amber-600"}`} data-testid="text-weight-sum">
                Σ = {weightSum.toFixed(3)}
              </span>
            </div>
            <div className="space-y-2">
              {weights.length === 0 ? (
                <div className="text-[12px] text-slate-500 italic">Ingen vekter definert. Engine bruker default.</div>
              ) : (
                weights.map((w, i) => (
                  <div key={i} className="flex items-center gap-2" data-testid={`row-weight-${w.key || i}`}>
                    <input
                      type="text"
                      value={w.key}
                      onChange={(e) => {
                        const next = [...weights];
                        next[i] = { ...next[i], key: e.target.value };
                        setWeights(next);
                      }}
                      disabled={isShared}
                      placeholder="rule"
                      className="flex-1 text-[12px] font-mono px-2 py-1 border border-slate-200 rounded disabled:bg-slate-50"
                      data-testid={`input-weight-key-${i}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={1}
                      value={w.value}
                      onChange={(e) => {
                        const next = [...weights];
                        next[i] = { ...next[i], value: e.target.value };
                        setWeights(next);
                      }}
                      disabled={isShared}
                      className="w-24 text-[12px] font-mono px-2 py-1 border border-slate-200 rounded disabled:bg-slate-50"
                      data-testid={`input-weight-value-${i}`}
                    />
                    <button
                      onClick={() => setWeights(weights.filter((_, idx) => idx !== i))}
                      disabled={isShared}
                      className="text-[11px] text-rose-600 hover:underline px-1.5 disabled:opacity-50"
                      data-testid={`btn-delete-weight-${i}`}
                    >
                      {"Slett"}
                    </button>
                  </div>
                ))
              )}
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  value={newWeightKey}
                  onChange={(e) => setNewWeightKey(e.target.value)}
                  placeholder={"Ny nøkkel (f.eks. supervised)"}
                  disabled={isShared}
                  className="flex-1 text-[12px] font-mono px-2 py-1 border border-slate-200 rounded disabled:bg-slate-50"
                  data-testid="input-new-weight-key"
                />
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={1}
                  value={newWeightValue}
                  onChange={(e) => setNewWeightValue(e.target.value)}
                  placeholder="0.00"
                  disabled={isShared}
                  className="w-24 text-[12px] font-mono px-2 py-1 border border-slate-200 rounded disabled:bg-slate-50"
                  data-testid="input-new-weight-value"
                />
                <button
                  onClick={() => {
                    const k = newWeightKey.trim();
                    const n = Number.parseFloat(newWeightValue);
                    if (!k || !Number.isFinite(n)) return;
                    setWeights([...weights, { key: k, value: String(n) }]);
                    setNewWeightKey("");
                    setNewWeightValue("");
                  }}
                  disabled={isShared}
                  className="text-[11px] text-emerald-700 font-medium px-2 py-1 hover:underline disabled:opacity-50"
                  data-testid="btn-add-weight"
                >
                  + Legg til
                </button>
              </div>
            </div>
          </section>

          {/* Audit */}
          <section>
            <div className="text-[10px] tracking-[0.18em] text-slate-500 uppercase mb-2">Audit-historikk</div>
            <AuditLogList query={auditQuery} />
          </section>
        </div>

        <div className="flex justify-between items-center gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <div className="text-[11px] text-slate-500">
            {patchMutation.error ? (
              <span className="text-rose-600" data-testid="text-save-error">{"Kunne ikke lagre."}</span>
            ) : dirty ? (
              <span data-testid="text-dirty">Ulagrede endringer</span>
            ) : (
              <span data-testid="text-clean">Ingen endringer</span>
            )}
          </div>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="text-sm border border-slate-200 px-3 py-1.5 rounded-md hover:bg-slate-50"
              data-testid="btn-cancel-drawer"
            >
              {"Avbryt"}
            </button>
            <button
              onClick={handleSave}
              disabled={!dirty || isShared || patchMutation.isPending}
              className="text-sm text-white px-3 py-1.5 rounded-md disabled:opacity-50"
              style={{ background: accent.hex }}
              data-testid="btn-save-tenant"
            >
              {patchMutation.isPending ? "Lagrer…" : "Lagre"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AuditLogList({ query }: { query: ReturnType<typeof useEngineTenantAudit> }) {
  if (query.isLoading) {
    return <div className="text-[12px] text-slate-500" data-testid="text-audit-laster">Laster…</div>;
  }
  if (query.error) {
    return <div className="text-[12px] text-rose-600" data-testid="text-audit-feil">Kunne ikke laste audit-logg.</div>;
  }
  const rows = query.data?.rows ?? [];
  if (rows.length === 0) {
    return <div className="text-[12px] text-slate-500 italic" data-testid="text-audit-tom">{"Ingen rotasjoner eller konfig-endringer logget ennå."}</div>;
  }
  return (
    <div className="space-y-1.5" data-testid="list-audit">
      {rows.map((entry) => (
        <AuditEntry key={entry.id} entry={entry} />
      ))}
    </div>
  );
}

function AuditEntry({ entry }: { entry: EngineTenantAuditRow }) {
  const [open, setOpen] = useState(false);
  const label = ACTION_LABELS[entry.action] ?? entry.action;
  return (
    <div className="text-[12px] border border-slate-100 rounded px-2.5 py-1.5" data-testid={`audit-entry-${entry.id}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left"
        data-testid={`btn-toggle-audit-${entry.id}`}
      >
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono tracking-wider text-slate-400">{open ? "▾" : "▸"}</span>
          <span className="font-medium text-slate-700">{label}</span>
          <span className="text-slate-500 font-mono text-[11px]">{entry.adminUser.slice(0, 8)}…</span>
        </div>
        <span className="text-[11px] text-slate-500">{entry.createdAt ? formatRelative(entry.createdAt) : "—"}</span>
      </button>
      {open && entry.details ? (
        <pre className="mt-2 text-[10.5px] font-mono text-slate-600 bg-slate-50 border border-slate-100 rounded p-2 overflow-x-auto" data-testid={`audit-details-${entry.id}`}>
          {JSON.stringify(entry.details, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}

const ACTION_LABELS: Record<string, string> = {
  "engine_tenant.update": "Konfig oppdatert",
  "engine_tenant.rotate_key": "Nøkkel rotert",
  "engine_tenant.issue_onetime_key": "Engang-nøkkel utstedt",
};

function RevealKeyModal({
  tenantId,
  apiKey,
  source,
  onClose,
}: {
  tenantId: string;
  apiKey: string;
  source: "rotate" | "issue";
  onClose: () => void;
}) {
  useEscClose(onClose);
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(apiKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center" data-testid="modal-reveal-key">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} data-testid="backdrop-reveal-key" />
      <div className="relative bg-white border border-slate-200 rounded-lg shadow-2xl max-w-lg w-[90vw] p-6" data-testid="modal-reveal-key-content">
        <div className="text-base font-semibold text-slate-900" data-testid="text-reveal-title">
          {source === "rotate" ? "Ny API-nøkkel for" : "Engang-nøkkel for"} <span className="font-mono">{tenantId}</span>
        </div>
        <div className="mt-3 text-[12px] bg-amber-50 border border-amber-200 text-amber-800 rounded-md p-3" data-testid="text-reveal-warning">
          {"⚠ Denne nøkkelen vises kun én gang. Lagre den i Secrets eller passordhvelv nå — vi kan ikke vise den igjen."}
        </div>
        <div className="mt-4">
          <div className="text-[11px] text-slate-500 uppercase tracking-wider mb-1">{"API-nøkkel"}</div>
          <div className="font-mono text-[13px] text-slate-900 bg-slate-50 border border-slate-200 rounded p-3 break-all" data-testid="text-api-key">
            {apiKey}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={handleCopy}
            className="text-sm border border-slate-200 px-3 py-1.5 rounded-md hover:bg-slate-50"
            data-testid="btn-copy-key"
          >
            {copied ? "✓ Kopiert" : "Kopier"}
          </button>
          <button
            onClick={onClose}
            className="text-sm text-white px-3 py-1.5 rounded-md"
            style={{ background: accent.hex }}
            data-testid="btn-close-reveal"
          >
            Lukk
          </button>
        </div>
      </div>
    </div>
  );
}

export default function EngineTenants() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="KOBLINGER"
      pageCrumbs={["MatrixCore", "Koblinger", "Engine-tenants"]}
      pageTitle="Engine-tenants"
      pageSubtitle={"Behavioral fraud-engine — partner-nøkler, rate-limit, allowed-origins og scoring"}
      nav={useKoblingerNav("engine-tenants")}
      accent={accent}
      liveLabel="ENGINE"
    >
      <EngineTenantsPanel />
    </NerveShell>
  );
}
