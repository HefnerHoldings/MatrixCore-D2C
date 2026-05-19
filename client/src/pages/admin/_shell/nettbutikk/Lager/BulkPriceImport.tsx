import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, StatusPill } from "../../shared/_shell";
import i18n from "@/i18n";

// Task #1884 — Two-step bulk price import med scroll-gated confirm + rollback
interface BulkPriceDiffEntry {
  sku: string;
  productName: string | null;
  oldPriceOre: number | null;
  newPriceOre: number | null;
  kind: "increase" | "decrease" | "new" | "unknown" | "unchanged";
}
interface BulkPriceDraft {
  id: string;
  filename: string | null;
  fileHash: string | null;
  status: "draft" | "applied" | "expired" | "cancelled" | "reversed";
  rowsTotal: number;
  rowsChanged: number;
  rowsApplied: number;
  diff: BulkPriceDiffEntry[];
  createdBy: string | null;
  expiresAt: string | null;
  appliedAt: string | null;
  rollbackUntil: string | null;
  reversesId: string | null;
  reversedById: string | null;
  notes: string | null;
  createdAt: string;
}

function fmtOreAsKr(ore: number | null): string {
  if (ore == null) return "—";
  return new Intl.NumberFormat("nb-NO", { style: "currency", currency: "NOK" }).format(ore / 100);
}

export function BulkPriceImportCard() {
  const qc = useQueryClient();
  const [draftPreview, setDraftPreview] = useState<{
    id: string;
    fileHash: string;
    diff: BulkPriceDiffEntry[];
    rowsTotal: number;
    rowsChanged: number;
    expiresAt: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draftsQ = useQuery<{ drafts: BulkPriceDraft[] }>({
    queryKey: ["/api/admin/inventory/bulk-price-imports"],
    queryFn: async () => {
      const r = await fetch("/api/admin/inventory/bulk-price-imports", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const uploadMut = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/admin/inventory/bulk-price-imports", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `${r.status}`);
      return r.json() as Promise<{
        id: string;
        fileHash: string;
        diff: BulkPriceDiffEntry[];
        rowsTotal: number;
        rowsChanged: number;
        expiresAt: string;
      }>;
    },
    onSuccess: (d) => {
      setError(null);
      setDraftPreview(d);
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/bulk-price-imports"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const onFile = useCallback((file: File | undefined) => {
    if (!file) return;
    setError(null);
    uploadMut.mutate(file);
  }, [uploadMut]);

  const rollbackMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/inventory/bulk-price-imports/${id}/rollback`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `${r.status}`);
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/inventory/bulk-price-imports"] }),
    onError: (e: Error) => setError(e.message),
  });

  const drafts = draftsQ.data?.drafts ?? [];

  return (
    <Card
      title="Bulk-pris-import"
      subtitle={i18n.t("adminI18n.bulkPriceImport.subtitle", "Last opp Excel/CSV → forhåndsvis diff → bekreft. 7 dagers rollback-vindu.")}
      className="col-span-12"
    >
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <label
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs border border-slate-300 rounded bg-white hover:bg-slate-50 cursor-pointer"
            data-testid="button-bulk-price-upload"
          >
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
              disabled={uploadMut.isPending}
              data-testid="input-bulk-price-file"
            />
            {uploadMut.isPending ? "Laster opp …" : "Last opp prisfil"}
          </label>
          <a
            href="/api/admin/inventory/bulk-price/export"
            className="text-xs text-slate-600 underline"
            data-testid="link-bulk-price-export"
          >
            Last ned mal (gjeldende priser)
          </a>
          {error && (
            <span className="text-xs text-rose-600" data-testid="text-bulk-price-error">{error}</span>
          )}
        </div>

        {drafts.length === 0 ? (
          <div className="text-xs text-slate-500" data-testid="state-bulk-price-empty">Ingen tidligere imports.</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-1.5">Fil</th>
                <th className="text-left">Status</th>
                <th className="text-right">Rader</th>
                <th className="text-right">Endret</th>
                <th className="text-right">Applied</th>
                <th className="text-left">Av</th>
                <th className="text-right">Tid</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {drafts.map((d) => {
                const canRollback =
                  d.status === "applied" &&
                  !d.reversedById &&
                  !d.reversesId &&
                  d.rollbackUntil != null &&
                  new Date(d.rollbackUntil).getTime() > Date.now();
                return (
                  <tr key={d.id} className="border-b border-slate-50" data-testid={`row-bulk-price-${d.id}`}>
                    <td className="py-1.5 font-mono text-[10px]">{d.filename ?? d.id.slice(0, 8)}</td>
                    <td>
                      <StatusPill
                        tone={
                          d.status === "applied"
                            ? "ok"
                            : d.status === "draft"
                              ? "info"
                              : d.status === "reversed"
                                ? "warn"
                                : "neutral"
                        }
                      >
                        {d.status}
                      </StatusPill>
                    </td>
                    <td className="text-right tabular-nums">{d.rowsTotal}</td>
                    <td className="text-right tabular-nums">{d.rowsChanged}</td>
                    <td className="text-right tabular-nums">{d.rowsApplied}</td>
                    <td className="text-slate-500">{d.createdBy ?? "—"}</td>
                    <td className="text-right text-slate-500">{new Date(d.createdAt).toLocaleString("nb-NO")}</td>
                    <td className="text-right">
                      {canRollback && (
                        <button
                          className="text-rose-600 hover:underline disabled:opacity-50"
                          onClick={() => {
                            if (confirm("Rull tilbake denne pris-importen?")) rollbackMut.mutate(d.id);
                          }}
                          disabled={rollbackMut.isPending}
                          data-testid={`button-rollback-${d.id}`}
                        >
                          Rull tilbake
                        </button>
                      )}
                      {d.reversedById && <span className="text-[10px] text-slate-400">rullet tilbake</span>}
                      {d.reversesId && <span className="text-[10px] text-slate-400">reverse</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {draftPreview && (
          <BulkPriceConfirmModal
            preview={draftPreview}
            onClose={() => setDraftPreview(null)}
            onApplied={() => {
              setDraftPreview(null);
              qc.invalidateQueries({ queryKey: ["/api/admin/inventory/bulk-price-imports"] });
              qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
            }}
          />
        )}
      </div>
    </Card>
  );
}

function BulkPriceConfirmModal({
  preview,
  onClose,
  onApplied,
}: {
  preview: { id: string; fileHash: string; diff: BulkPriceDiffEntry[]; rowsTotal: number; rowsChanged: number; expiresAt: string };
  onClose: () => void;
  onApplied: () => void;
}) {
  const [scrolledToBottom, setScrolledToBottom] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const groups: Record<BulkPriceDiffEntry["kind"], BulkPriceDiffEntry[]> = {
      increase: [], decrease: [], new: [], unknown: [], unchanged: [],
    };
    for (const d of preview.diff) groups[d.kind].push(d);
    return groups;
  }, [preview.diff]);

  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setScrolledToBottom(true);
    }, { threshold: 0.5 });
    obs.observe(node);
  }, []);

  const onConfirm = async () => {
    setConfirming(true);
    setErr(null);
    try {
      const r = await fetch(`/api/admin/inventory/bulk-price-imports/${preview.id}/confirm`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileHash: preview.fileHash }),
      });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        throw new Error(e.error || `${r.status}`);
      }
      onApplied();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setConfirming(false);
    }
  };

  const exportDiff = () => {
    const headers = ["SKU", "Produktnavn", "Gammel pris", "Ny pris", "Type"];
    const rows = preview.diff.map((d) => [
      d.sku,
      d.productName ?? "",
      d.oldPriceOre != null ? (d.oldPriceOre / 100).toFixed(2) : "",
      d.newPriceOre != null ? (d.newPriceOre / 100).toFixed(2) : "",
      d.kind,
    ]);
    const csv = [headers, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bulk-pris-diff-${preview.id.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderGroup = (label: string, kind: BulkPriceDiffEntry["kind"], tone: string) => {
    const items = grouped[kind];
    if (items.length === 0) return null;
    return (
      <div className="space-y-1" data-testid={`group-${kind}`}>
        <div className={`text-xs font-semibold uppercase tracking-wider ${tone}`}>{label} ({items.length})</div>
        <table className="w-full text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left py-1">SKU</th>
              <th className="text-left">Produkt</th>
              <th className="text-right">{i18n.t("adminI18n.bulkPriceImport.for", "Før")}</th>
              <th className="text-right">Etter</th>
            </tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={`${kind}-${d.sku}`} className="border-b border-slate-50" data-testid={`row-diff-${d.sku}`}>
                <td className="py-1 font-mono text-[10px]">{d.sku}</td>
                <td>{d.productName ?? <span className="text-slate-400">(ukjent)</span>}</td>
                <td className="text-right tabular-nums">{fmtOreAsKr(d.oldPriceOre)}</td>
                <td className="text-right tabular-nums font-medium">{fmtOreAsKr(d.newPriceOre)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
      data-testid="overlay-bulk-price-confirm"
    >
      <div
        className="bg-white rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Bekreft pris-import</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {preview.rowsTotal} {i18n.t("adminI18n.bulkPriceImport.rader", "rader")}, {preview.rowsChanged} {i18n.t("adminI18n.bulkPriceImport.endringerUtloper", "endringer · utløper")}{" "}
              {new Date(preview.expiresAt).toLocaleString("nb-NO")}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" data-testid="button-bulk-price-close">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5" data-testid="scroll-bulk-price-diff">
          {renderGroup("Pris opp", "increase", "text-rose-700")}
          {renderGroup("Pris ned", "decrease", "text-emerald-700")}
          {renderGroup("Ny SKU", "new", "text-sky-700")}
          {renderGroup("Ukjent SKU (ignoreres)", "unknown", "text-amber-700")}
          {grouped.unchanged.length > 0 && (
            <div className="text-[11px] text-slate-400">
              {grouped.unchanged.length} rader uendret (vises ikke).
            </div>
          )}
          <div ref={sentinelRef} className="h-1" data-testid="sentinel-bulk-price-bottom" />
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between bg-slate-50">
          <button onClick={exportDiff} className="text-xs text-slate-600 underline" data-testid="button-bulk-price-export-diff">
            Eksporter diff (CSV)
          </button>
          <div className="flex items-center gap-3">
            {!scrolledToBottom && (
              <span className="text-[11px] text-slate-500" data-testid="text-bulk-price-scroll-hint">
                {i18n.t("adminI18n.bulkPriceImport.scrollTilBunnen", "Scroll til bunnen for å bekrefte")}
              </span>
            )}
            {err && <span className="text-xs text-rose-600" data-testid="text-bulk-price-confirm-error">{err}</span>}
            <button
              onClick={onClose}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded hover:bg-white"
              data-testid="button-bulk-price-cancel"
            >
              Avbryt
            </button>
            <button
              onClick={onConfirm}
              disabled={!scrolledToBottom || confirming}
              className="px-3 py-1.5 text-xs bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="button-bulk-price-confirm"
            >
              {confirming ? "Aktiverer …" : `Bekreft ${preview.rowsChanged} endringer`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
