import { useEffect, useState } from "react";
import i18n from "@/i18n";

// Task #167 — Inline-editor for `low_stock_threshold` per SKU. Holder lokal
// `draft`-state slik at admin kan justere uten å trigge PATCH per tastetrykk;
// lagring skjer på blur eller Enter. Escape avbryter og tilbakestiller. Input-
// feltet er deaktivert mens lagring pågår.
export function ThresholdEditor({ sku, value, onSave }: { sku: string; value: number; onSave: (next: number) => Promise<unknown> }) {
  const [draft, setDraft] = useState<string>(String(value));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused && !saving) {
      setDraft(String(value));
    }
  }, [value, focused, saving]);

  const dirty = draft !== String(value);

  const commit = async () => {
    setError(null);
    const n = Number(draft);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
      setError(i18n.t("adminI18n.thresholdEditor.maaVareHeltall", "Må være et heltall ≥ 0"));
      setDraft(String(value));
      return;
    }
    if (n === value) return;
    setSaving(true);
    try {
      await onSave(n);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDraft(String(value));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="inline-flex items-center gap-1 justify-end">
      <input
        type="number"
        min={0}
        step={1}
        className="w-16 border border-slate-200 px-1.5 py-0.5 text-right text-xs tabular-nums disabled:opacity-50"
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); void commit(); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
          if (e.key === "Escape") { e.preventDefault(); setDraft(String(value)); (e.target as HTMLInputElement).blur(); }
        }}
        aria-label={`Lagerterskel for ${sku}`}
        title={error ?? (dirty ? i18n.t("adminI18n.thresholdEditor.trykkEnterLagre", "Trykk Enter eller klikk utenfor for å lagre") : i18n.t("adminI18n.thresholdEditor.lagerterskelVarsling", "Lagerterskel — varslingsgrense"))}
        data-testid={`input-threshold-${sku}`}
      />
      {saving && <span className="text-[10px] text-slate-400" data-testid={`state-threshold-saving-${sku}`}>…</span>}
      {error && !saving && <span className="text-[10px] text-rose-600" title={error} data-testid={`error-threshold-${sku}`}>!</span>}
    </div>
  );
}
