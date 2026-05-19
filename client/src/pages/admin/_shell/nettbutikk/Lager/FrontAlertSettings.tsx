import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FrontLite } from "./types";
import i18n from "@/i18n";

// Task #1024 — Per-front lavt-lager-konfig-rad.
interface LowStockAlert {
  frequency: "daily" | "weekly" | "off";
  osloHour: number;
  weeklyDay: number;
  minThresholdOverride: number | null;
  // Task #1475 — Per-front SKU-eksklusjoner.
  excludedSkus: string[];
}
interface InventorySkuLite { sku: string; productName: string | null; qty: number }
const getWeekdays = (): string[] => [
  i18n.t("adminI18n.frontAlertSettings.wdSon", "S\u00f8n"),
  i18n.t("adminI18n.frontAlertSettings.wdMan", "Man"),
  i18n.t("adminI18n.frontAlertSettings.wdTir", "Tir"),
  i18n.t("adminI18n.frontAlertSettings.wdOns", "Ons"),
  i18n.t("adminI18n.frontAlertSettings.wdTor", "Tor"),
  i18n.t("adminI18n.frontAlertSettings.wdFre", "Fre"),
  i18n.t("adminI18n.frontAlertSettings.wdLor", "L\u00f8r"),
];

export function FrontAlertSettingsRow({ front }: { front: FrontLite }) {
  const qc = useQueryClient();
  const cfgQ = useQuery<{ frontId: string; lowStock: LowStockAlert }>({
    queryKey: [`/api/admin/fronts/${front.id}/alert-settings`],
    queryFn: async () => {
      const r = await fetch(`/api/admin/fronts/${front.id}/alert-settings`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const [draft, setDraft] = useState<LowStockAlert | null>(null);
  const current = draft ?? cfgQ.data?.lowStock ?? null;
  const dirty = draft !== null && cfgQ.data && JSON.stringify(draft) !== JSON.stringify(cfgQ.data.lowStock);
  const saveMut = useMutation({
    mutationFn: async (next: LowStockAlert) => {
      const r = await fetch(`/api/admin/fronts/${front.id}/alert-settings`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lowStock: next }),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/fronts/${front.id}/alert-settings`] });
      setDraft(null);
    },
  });

  const update = (patch: Partial<LowStockAlert>) => {
    if (!current) return;
    setDraft({ ...current, ...patch });
  };

  return (
    <div className="border border-slate-200 px-3 py-2 flex flex-wrap items-center gap-3" data-testid={`row-alert-${front.slug}`}>
      <div className="min-w-[140px]">
        <div className="text-sm font-medium text-slate-800">{front.name}</div>
        <div className="text-[11px] text-slate-500 font-mono">
          {front.slug}{front.isDefault ? " · default" : ""}{front.isActive === false ? " · inaktiv" : ""}
        </div>
      </div>
      {cfgQ.isLoading && <div className="text-xs text-slate-500">Henter…</div>}
      {cfgQ.isError && <div className="text-xs text-rose-700">Feil: {(cfgQ.error as Error).message}</div>}
      {current && (
        <>
          <label className="text-xs text-slate-600 flex items-center gap-1.5">
            Frekvens
            <select
              className="border border-slate-200 px-2 py-1 text-xs"
              value={current.frequency}
              onChange={(e) => update({ frequency: e.target.value as LowStockAlert["frequency"] })}
              data-testid={`select-alert-freq-${front.slug}`}
            >
              <option value="daily">Daglig</option>
              <option value="weekly">Ukentlig</option>
              <option value="off">Av</option>
            </select>
          </label>
          <label className="text-xs text-slate-600 flex items-center gap-1.5">
            Time (Oslo)
            <select
              className="border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
              value={current.osloHour}
              disabled={current.frequency === "off"}
              onChange={(e) => update({ osloHour: Number(e.target.value) })}
              data-testid={`select-alert-hour-${front.slug}`}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-600 flex items-center gap-1.5">
            Ukedag
            <select
              className="border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
              value={current.weeklyDay}
              disabled={current.frequency !== "weekly"}
              onChange={(e) => update({ weeklyDay: Number(e.target.value) })}
              data-testid={`select-alert-day-${front.slug}`}
            >
              {getWeekdays().map((label, idx) => (
                <option key={idx} value={idx}>{label}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-600 flex items-center gap-1.5">
            Min. terskel
            <input
              type="number"
              min={0}
              max={10000}
              className="w-20 border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
              value={current.minThresholdOverride ?? ""}
              placeholder="—"
              disabled={current.frequency === "off"}
              onChange={(e) => {
                const v = e.target.value.trim();
                update({ minThresholdOverride: v === "" ? null : Math.max(0, Math.floor(Number(v) || 0)) });
              }}
              data-testid={`input-alert-threshold-${front.slug}`}
            />
          </label>
          <ExcludedSkusPicker
            front={front}
            value={current.excludedSkus ?? []}
            disabled={current.frequency === "off"}
            onChange={(next) => update({ excludedSkus: next })}
          />
          <div className="ml-auto flex items-center gap-2">
            {saveMut.isError && (
              <span className="text-[11px] text-rose-700" data-testid={`error-alert-${front.slug}`}>
                {(saveMut.error as Error).message}
              </span>
            )}
            <button
              type="button"
              className="text-xs border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
              onClick={() => setDraft(null)}
              disabled={!dirty || saveMut.isPending}
              data-testid={`btn-alert-cancel-${front.slug}`}
            >
              Forkast
            </button>
            <button
              type="button"
              className="text-xs bg-blue-600 text-white px-2 py-1 disabled:opacity-40"
              onClick={() => draft && saveMut.mutate(draft)}
              disabled={!dirty || saveMut.isPending}
              data-testid={`btn-alert-save-${front.slug}`}
            >
              {saveMut.isPending ? "Lagrer…" : "Lagre"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// Task #1475 — Multiselect for SKU-er som skal ekskluderes fra lavt-lager-
// varselet for fronten.
function ExcludedSkusPicker({
  front,
  value,
  disabled,
  onChange,
}: {
  front: FrontLite;
  value: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [manualSku, setManualSku] = useState("");
  const skusQ = useQuery<{ frontId: string; skus: InventorySkuLite[] }>({
    queryKey: [`/api/admin/fronts/${front.id}/inventory-skus`],
    queryFn: async () => {
      const r = await fetch(`/api/admin/fronts/${front.id}/inventory-skus`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
    enabled: open,
  });

  const selected = new Set(value);
  const skus = skusQ.data?.skus ?? [];
  const filtered = filter.trim()
    ? skus.filter((s) => {
        const q = filter.trim().toLowerCase();
        return (
          s.sku.toLowerCase().includes(q) ||
          (s.productName ?? "").toLowerCase().includes(q)
        );
      })
    : skus;

  const orphanSelected = value.filter((s) => !skus.some((k) => k.sku === s));

  const toggle = (sku: string) => {
    if (selected.has(sku)) onChange(value.filter((s) => s !== sku));
    else onChange([...value, sku]);
  };

  const addManual = () => {
    const trimmed = manualSku.trim();
    if (!trimmed) return;
    if (!selected.has(trimmed)) onChange([...value, trimmed]);
    setManualSku("");
  };

  return (
    <div className="text-xs text-slate-600 relative" data-testid={`excluded-skus-${front.slug}`}>
      <button
        type="button"
        className="border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        data-testid={`btn-excluded-skus-${front.slug}`}
      >
        Ekskluder SKU
        <span className="bg-slate-100 text-slate-700 text-[10px] px-1.5 py-0.5 rounded" data-testid={`count-excluded-skus-${front.slug}`}>
          {value.length}
        </span>
      </button>
      {open && (
        <div
          className="absolute z-20 top-full mt-1 right-0 bg-white border border-slate-200 shadow-lg w-80 max-h-96 flex flex-col"
          data-testid={`panel-excluded-skus-${front.slug}`}
        >
          <div className="p-2 border-b border-slate-100 flex items-center gap-2">
            <input
              type="text"
              className="flex-1 border border-slate-200 px-2 py-1 text-xs"
              placeholder={i18n.t("adminI18n.frontAlertSettings.phSokSku", "Søk SKU eller produkt…")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              data-testid={`input-search-skus-${front.slug}`}
            />
            <button
              type="button"
              className="text-[11px] text-slate-500 hover:text-slate-800 underline"
              onClick={() => setOpen(false)}
              data-testid={`btn-close-excluded-skus-${front.slug}`}
            >Lukk</button>
          </div>
          {value.length > 0 && (
            <div className="px-2 py-1.5 border-b border-slate-100 flex flex-wrap gap-1">
              {value.map((s) => (
                <span
                  key={s}
                  className="inline-flex items-center gap-1 bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-mono"
                  data-testid={`chip-excluded-${front.slug}-${s}`}
                >
                  {s}
                  <button
                    type="button"
                    className="text-amber-700 hover:text-amber-900"
                    onClick={() => toggle(s)}
                    data-testid={`btn-chip-remove-${front.slug}-${s}`}
                    aria-label={`Fjern ${s}`}
                  >×</button>
                </span>
              ))}
              <button
                type="button"
                className="text-[10px] text-slate-500 hover:text-rose-700 underline ml-1"
                onClick={() => onChange([])}
                data-testid={`btn-clear-excluded-${front.slug}`}
              >{i18n.t("adminI18n.frontAlertSettings.tom", "Tøm")}</button>
            </div>
          )}
          <div className="overflow-y-auto flex-1">
            {skusQ.isLoading && <div className="px-2 py-3 text-slate-500">Henter SKU-er…</div>}
            {skusQ.isError && <div className="px-2 py-3 text-rose-700">Kunne ikke hente SKU-er.</div>}
            {skusQ.data && filtered.length === 0 && (
              <div className="px-2 py-3 text-slate-400">Ingen SKU-er funnet.</div>
            )}
            {orphanSelected
              .filter((s) => !filter.trim() || s.toLowerCase().includes(filter.trim().toLowerCase()))
              .map((s) => (
                <label
                  key={`orphan-${s}`}
                  className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 cursor-pointer border-b border-slate-50"
                  data-testid={`option-sku-${front.slug}-${s}`}
                >
                  <input
                    type="checkbox"
                    checked
                    onChange={() => toggle(s)}
                  />
                  <span className="font-mono text-[11px] text-slate-700">{s}</span>
                  <span className="text-[10px] text-slate-400 italic ml-auto">manuell</span>
                </label>
              ))}
            {filtered.map((s) => (
              <label
                key={s.sku}
                className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 cursor-pointer border-b border-slate-50"
                data-testid={`option-sku-${front.slug}-${s.sku}`}
              >
                <input
                  type="checkbox"
                  checked={selected.has(s.sku)}
                  onChange={() => toggle(s.sku)}
                />
                <span className="font-mono text-[11px] text-slate-700">{s.sku}</span>
                <span className="text-[11px] text-slate-500 truncate flex-1">{s.productName ?? "—"}</span>
                <span className="text-[10px] text-slate-400 tabular-nums">{s.qty}</span>
              </label>
            ))}
          </div>
          <div className="p-2 border-t border-slate-100 flex items-center gap-1">
            <input
              type="text"
              className="flex-1 border border-slate-200 px-2 py-1 text-xs font-mono"
              placeholder="Legg til SKU manuelt…"
              value={manualSku}
              onChange={(e) => setManualSku(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addManual(); } }}
              data-testid={`input-manual-sku-${front.slug}`}
            />
            <button
              type="button"
              className="text-xs border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
              disabled={!manualSku.trim()}
              onClick={addManual}
              data-testid={`btn-add-manual-sku-${front.slug}`}
            >Legg til</button>
          </div>
        </div>
      )}
    </div>
  );
}
