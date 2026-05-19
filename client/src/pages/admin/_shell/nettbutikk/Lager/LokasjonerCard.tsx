import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, StatusPill } from "../../shared/_shell";
import type { FrontLite, MatrixResponse } from "./types";
import i18n from "@/i18n";

// Task #727 + #1973 — Lokasjoner & fronter (3PL-flagg + kapasitet).
// Hentet ut fra Lager.tsx for å holde fane-filen lesbar.
export function LokasjonerCard({ matrix, fronts, onRefetch }: { matrix: MatrixResponse; fronts: FrontLite[]; onRefetch?: () => void }) {
  const qc = useQueryClient();
  const [frontFilter, setFrontFilter] = useState<string>("");
  const [frontSortDir, setFrontSortDir] = useState<"asc" | "desc">("asc");
  const [threeplFilter, setThreeplFilter] = useState<"" | "3pl" | "own">("");

  const frontById = useMemo(() => {
    const m = new Map<string, FrontLite>();
    for (const f of fronts) m.set(f.id, f);
    return m;
  }, [fronts]);

  const setFrontMut = useMutation({
    mutationFn: async ({ warehouseId, frontId }: { warehouseId: string; frontId: string | null }) => {
      const r = await fetch(`/api/admin/warehouses/${warehouseId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frontId }),
      });
      if (!r.ok) throw new Error(await r.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/warehouses"] });
    },
  });
  const patchWarehouseMut = useMutation({
    mutationFn: async ({ warehouseId, patch }: { warehouseId: string; patch: Record<string, unknown> }) => {
      const r = await fetch(`/api/admin/warehouses/${warehouseId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error(await r.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/warehouses"] });
    },
  });

  const visibleWarehouses = useMemo(() => {
    let filtered = frontFilter
      ? matrix.warehouses.filter((w) => (frontFilter === "__none__" ? !w.frontId : w.frontId === frontFilter))
      : matrix.warehouses;
    if (threeplFilter === "3pl") filtered = filtered.filter((w) => w.isThreepl === true);
    if (threeplFilter === "own") filtered = filtered.filter((w) => w.isThreepl !== true);
    return [...filtered].sort((a, b) => {
      const an = (a.frontName ?? "").toLocaleLowerCase("no");
      const bn = (b.frontName ?? "").toLocaleLowerCase("no");
      if (an === bn) return a.name.localeCompare(b.name, "no");
      if (!an) return 1;
      if (!bn) return -1;
      return frontSortDir === "asc" ? an.localeCompare(bn, "no") : bn.localeCompare(an, "no");
    });
  }, [matrix, frontFilter, frontSortDir, threeplFilter]);

  return (
    <Card
      title="Lokasjoner & fronter"
      subtitle={`${matrix.warehouses.length} lokasjon(er) — knytt hver til en partner-front, sett 3PL og kapasitet`}
      className="col-span-12"
    >
      {matrix.warehouses.length === 0 && (
        <CreateFirstWarehouse onCreated={() => { qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] }); qc.invalidateQueries({ queryKey: ["/api/admin/warehouses"] }); onRefetch?.(); }} />
      )}
      {matrix.warehouses.length > 0 && (
        <>
          <div className="flex items-center gap-3 mb-3 text-sm flex-wrap">
            <label className="flex items-center gap-2">
              <span className="text-slate-500">{i18n.t("adminI18n.lokasjonerCard.filtrerPaFront", "Filtrer på front:")}</span>
              <select
                className="border border-slate-200 px-2 py-1"
                value={frontFilter}
                onChange={(e) => setFrontFilter(e.target.value)}
                data-testid="select-warehouses-filter-front"
              >
                <option value="">Alle fronter</option>
                <option value="__none__">— Uten front —</option>
                {fronts.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <span className="text-slate-500">3PL:</span>
              <select
                className="border border-slate-200 px-2 py-1"
                value={threeplFilter}
                onChange={(e) => setThreeplFilter(e.target.value as "" | "3pl" | "own")}
                data-testid="select-warehouses-filter-3pl"
              >
                <option value="">Alle</option>
                <option value="3pl">Kun 3PL</option>
                <option value="own">Kun egne</option>
              </select>
            </label>
            {(frontFilter || threeplFilter) && (
              <button
                type="button"
                className="text-[11px] text-slate-500 hover:text-slate-800 underline"
                onClick={() => { setFrontFilter(""); setThreeplFilter(""); }}
                data-testid="btn-warehouses-filter-clear"
              >Nullstill</button>
            )}
            <span className="text-[11px] text-slate-400 ml-auto" data-testid="text-warehouses-count">
              {visibleWarehouses.length} av {matrix.warehouses.length}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Kode</th>
                  <th className="text-left">Navn</th>
                  <th className="text-left">Status</th>
                  <th className="text-left" title="3PL = ekstern partner pakker fra dette lageret">3PL</th>
                  <th className="text-left">
                    <button
                      type="button"
                      className="uppercase tracking-wider hover:text-slate-800 inline-flex items-center gap-1"
                      onClick={() => setFrontSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                      data-testid="btn-sort-warehouses-front"
                      title="Sorter etter front-navn"
                    >
                      Front <span aria-hidden>{frontSortDir === "asc" ? "▲" : "▼"}</span>
                    </button>
                  </th>
                  <th className="text-left">Tilordning</th>
                  <th className="text-right" title="Maks volum (ml) — varsler ved overskridelse">Volum (ml)</th>
                  <th className="text-right" title="Maks vekt (g) — varsler ved overskridelse">Vekt (g)</th>
                </tr>
              </thead>
              <tbody>
                {visibleWarehouses.map((w) => {
                  const linkedFront = w.frontId ? frontById.get(w.frontId) : null;
                  return (
                    <tr key={w.id} className="border-b border-slate-50" data-testid={`row-warehouse-${w.code}`}>
                      <td className="py-2 font-mono text-xs">{w.code}</td>
                      <td className="font-medium text-slate-800">
                        {w.name}
                        {w.isDefault && <span className="ml-2 text-[10px] uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5">default</span>}
                      </td>
                      <td>
                        <StatusPill tone={w.isActive ? "ok" : "neutral"}>{w.isActive ? "Aktiv" : "Inaktiv"}</StatusPill>
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={w.isThreepl === true}
                          onChange={(e) => patchWarehouseMut.mutate({ warehouseId: w.id, patch: { isThreepl: e.target.checked } })}
                          disabled={patchWarehouseMut.isPending}
                          data-testid={`checkbox-warehouse-3pl-${w.code}`}
                          aria-label={`3PL ${w.name}`}
                        />
                      </td>
                      <td data-testid={`cell-warehouse-frontname-${w.code}`}>
                        {w.frontName ? (
                          <span className="text-slate-800">{w.frontName}</span>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">— ingen —</span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <select
                            className="border border-slate-200 px-2 py-1 text-sm min-w-[180px] disabled:opacity-50"
                            value={w.frontId ?? ""}
                            disabled={setFrontMut.isPending && setFrontMut.variables?.warehouseId === w.id}
                            onChange={(e) => {
                              const next = e.target.value || null;
                              setFrontMut.mutate({ warehouseId: w.id, frontId: next });
                            }}
                            data-testid={`select-warehouse-front-${w.code}`}
                          >
                            <option value="">— Default-front (arves) —</option>
                            {fronts.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}{f.isDefault ? " (default)" : ""}{f.isActive === false ? " — inaktiv" : ""}
                              </option>
                            ))}
                          </select>
                          {linkedFront && (
                            <span className="text-[11px] text-slate-500" data-testid={`text-warehouse-front-${w.code}`}>
                              → {linkedFront.slug}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-right">
                        <CapacityInput
                          value={w.capacityVolumeMl ?? null}
                          onSave={(next) => patchWarehouseMut.mutateAsync({ warehouseId: w.id, patch: { capacityVolumeMl: next } })}
                          testIdSuffix={`vol-${w.code}`}
                        />
                      </td>
                      <td className="text-right">
                        <CapacityInput
                          value={w.capacityWeightG ?? null}
                          onSave={(next) => patchWarehouseMut.mutateAsync({ warehouseId: w.id, patch: { capacityWeightG: next } })}
                          testIdSuffix={`weight-${w.code}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {(setFrontMut.isError || patchWarehouseMut.isError) && (
        <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 mt-2" data-testid="error-warehouse-front">
          Kunne ikke oppdatere lager: {((setFrontMut.error ?? patchWarehouseMut.error) as Error).message}
        </div>
      )}
    </Card>
  );
}

// Task #2240 — Eksplisitt empty-state med "Opprett lokasjon"-CTA. Erstatter
// den generiske `AdminEmptyState`. Posterer minimum (kode + navn) til
// `/api/admin/warehouses`; resten kan redigeres etterpå i tabellen.
function CreateFirstWarehouse({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const createMut = useMutation({
    mutationFn: async () => {
      const r = await fetch(`/api/admin/warehouses`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim(), name: name.trim() }),
      });
      if (!r.ok) throw new Error(await r.text());
    },
    onSuccess: () => {
      setOpen(false);
      setCode("");
      setName("");
      onCreated();
    },
  });
  const canSubmit = code.trim().length > 0 && name.trim().length > 0 && !createMut.isPending;
  return (
    <div className="px-3 py-6 text-center" data-testid="state-locations-empty">
      <div className="text-sm font-medium text-slate-700 mb-1">Ingen lokasjoner registrert</div>
      <div className="text-[12px] text-slate-500 mb-3">
        Opprett din første lager-lokasjon for å begynne å spore beholdning.
      </div>
      {!open ? (
        <button
          type="button"
          className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800"
          onClick={() => setOpen(true)}
          data-testid="btn-opprett-lokasjon"
        >+ Opprett lokasjon</button>
      ) : (
        <form
          className="inline-flex flex-col gap-2 items-stretch text-left max-w-sm mx-auto"
          onSubmit={(e) => { e.preventDefault(); if (canSubmit) createMut.mutate(); }}
        >
          <label className="text-[11px] text-slate-500">
            Kode
            <input
              className="block w-full border border-slate-200 px-2 py-1 text-sm mt-1"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="OSL-01"
              data-testid="input-warehouse-code"
              autoFocus
            />
          </label>
          <label className="text-[11px] text-slate-500">
            Navn
            <input
              className="block w-full border border-slate-200 px-2 py-1 text-sm mt-1"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Hovedlager Oslo"
              data-testid="input-warehouse-name"
            />
          </label>
          <div className="flex gap-2 justify-end">
            <button
              type="button"
              className="text-sm border border-slate-200 px-3 py-1.5 rounded-md hover:bg-slate-50"
              onClick={() => { setOpen(false); }}
              data-testid="btn-opprett-lokasjon-cancel"
            >Avbryt</button>
            <button
              type="submit"
              className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50"
              disabled={!canSubmit}
              data-testid="btn-opprett-lokasjon-submit"
            >{createMut.isPending ? "Lagrer…" : "Lagre"}</button>
          </div>
          {createMut.isError && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-2 py-1.5" data-testid="error-create-warehouse">
              {(createMut.error as Error).message}
            </div>
          )}
        </form>
      )}
    </div>
  );
}

// Inline-editor for warehouse capacity (volum/vekt).
function CapacityInput({
  value,
  onSave,
  testIdSuffix,
}: {
  value: number | null;
  onSave: (next: number | null) => Promise<unknown>;
  testIdSuffix: string;
}) {
  const [draft, setDraft] = useState<string>(value == null ? "" : String(value));
  const [saving, setSaving] = useState(false);
  const commit = async () => {
    const trimmed = draft.trim();
    const next = trimmed === "" ? null : Math.max(0, Math.floor(Number(trimmed) || 0));
    if ((next ?? null) === (value ?? null)) return;
    setSaving(true);
    try {
      await onSave(next);
    } catch {
      setDraft(value == null ? "" : String(value));
    } finally {
      setSaving(false);
    }
  };
  return (
    <input
      type="number"
      min={0}
      step={1}
      className="w-24 border border-slate-200 px-1.5 py-0.5 text-right text-xs tabular-nums disabled:opacity-50"
      value={draft}
      placeholder="—"
      disabled={saving}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { void commit(); }}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
        if (e.key === "Escape") { e.preventDefault(); setDraft(value == null ? "" : String(value)); (e.target as HTMLInputElement).blur(); }
      }}
      data-testid={`input-capacity-${testIdSuffix}`}
    />
  );
}
