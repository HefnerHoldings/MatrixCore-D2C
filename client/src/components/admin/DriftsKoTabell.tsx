import type { ReactNode } from "react";

// Task #429 — Felles tabell-skall for Driftskø-fanene (video / innhold / synk).
// Tabellen er bevisst "dum": data + render-funksjoner sendes inn av kallstedet
// så vi kan gjenbruke layout, tom-tilstand, hover-style og footer-ribbon på
// tvers av de tre fanene uten å duplisere markup.

export type DriftJobStatus =
  | "running"
  | "queued"
  | "succeeded"
  | "failed"
  | "cancelled";

export type DriftKind = "video" | "schedule" | "sync";

export interface DriftColumn {
  key: string;
  label: string;
  /** Tailwind width-klasse, f.eks `w-[140px]`. Ingen verdi = flex. */
  w?: string;
  align?: "left" | "right" | "center";
}

const STATUS_LABEL: Record<DriftJobStatus, string> = {
  running: "Kjører",
  queued: "I kø",
  succeeded: "OK",
  failed: "Feilet",
  cancelled: "Avbrutt",
};

const STATUS_COLOR: Record<DriftJobStatus, { bg: string; text: string; dot: string }> = {
  running: { bg: "bg-blue-100", text: "text-blue-800", dot: "bg-blue-500" },
  queued: { bg: "bg-stone-200", text: "text-stone-800", dot: "bg-stone-500" },
  succeeded: { bg: "bg-green-100", text: "text-green-800", dot: "bg-green-500" },
  failed: { bg: "bg-red-100", text: "text-red-800", dot: "bg-red-500" },
  cancelled: { bg: "bg-stone-100", text: "text-stone-500", dot: "bg-stone-400" },
};

export function DriftStatusChip({ status }: { status: DriftJobStatus }) {
  const c = STATUS_COLOR[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 ${c.bg} ${c.text} text-[10px] font-medium uppercase tracking-wider`}
      data-testid={`status-chip-${status}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${c.dot} ${status === "running" ? "animate-pulse" : ""}`}
      />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function DriftQualityBar({ q }: { q: number }) {
  const color = q >= 85 ? "bg-green-500" : q >= 70 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-2 w-20">
      <div className="flex-1 h-1 bg-stone-200">
        <div className={`h-full ${color}`} style={{ width: `${Math.max(0, Math.min(100, q))}%` }} />
      </div>
      <span className="text-[10px] tabular-nums text-stone-700 font-medium">{Math.round(q)}</span>
    </div>
  );
}

export interface DriftsKoTabellProps<T extends { id: string; status: DriftJobStatus }> {
  rows: T[];
  columns: DriftColumn[];
  statusFilter: DriftJobStatus | "all";
  kind: DriftKind;
  render: (row: T) => ReactNode[];
  emptyHint: string;
  apiPath: string;
}

export function DriftsKoTabell<T extends { id: string; status: DriftJobStatus }>({
  rows,
  columns,
  statusFilter,
  kind,
  render,
  emptyHint,
  apiPath,
}: DriftsKoTabellProps<T>) {
  const filtered = rows.filter((r) => statusFilter === "all" || r.status === statusFilter);
  return (
    <div className="bg-white border border-stone-200" data-testid={`table-driftko-${kind}`}>
      <table className="w-full text-[11px] tabular-nums">
        <thead className="bg-stone-50 border-b border-stone-200">
          <tr className="text-[9px] uppercase tracking-wider text-stone-500">
            {columns.map((c) => (
              <th
                key={c.key}
                className={`px-3 py-2 font-medium ${
                  c.align === "right"
                    ? "text-right"
                    : c.align === "center"
                      ? "text-center"
                      : "text-left"
                } ${c.w ?? ""}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 && (
            <tr>
              <td
                colSpan={columns.length}
                className="px-3 py-8 text-center text-[11px] text-stone-500"
                data-testid={`empty-driftko-${kind}`}
              >
                {emptyHint}
              </td>
            </tr>
          )}
          {filtered.map((row) => {
            const cells = render(row);
            return (
              <tr
                key={row.id}
                className="border-b border-stone-100 hover:bg-stone-50 group"
                data-testid={`row-driftko-${kind}-${row.id}`}
              >
                {cells.map((cell, j) => (
                  <td
                    key={j}
                    className={`px-3 py-2 align-top ${
                      columns[j]?.align === "right"
                        ? "text-right"
                        : columns[j]?.align === "center"
                          ? "text-center"
                          : ""
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="px-3 py-2 border-t border-stone-100 bg-stone-50/50 flex items-center justify-between text-[10px] text-stone-500">
        <span data-testid={`count-driftko-${kind}`}>
          {filtered.length} av {rows.length} jobber
        </span>
        <span className="font-mono">{apiPath}</span>
      </div>
    </div>
  );
}
