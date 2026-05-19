// Task #1019 — Lokale UI-primitiver for integrasjoner-undermappen.
//
// `Card` og `StatusPill` er identiske kopier av variantene i `../_shell`,
// med samme klassenavn og samme markup. De er løftet ut hit slik at
// komponenter under `integrasjoner/` kan brukes i isolerte komponent-
// tester uten å mocke `./_shell` (som drar inn hele NerveShell og
// ADMIN_PAGE_CATALOG i et jsdom-miljø).

import type { ReactNode } from "react";

export function Card({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`bg-white rounded-lg border border-slate-200 ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div>
            {title && <div className="font-semibold text-slate-800 text-sm">{title}</div>}
            {subtitle && <div className="text-[11px] text-slate-500 mt-0.5">{subtitle}</div>}
          </div>
          {action}
        </div>
      )}
      <div className="p-5">{children}</div>
    </div>
  );
}

export function StatusPill({
  tone,
  children,
}: {
  tone: "ok" | "warn" | "crit" | "info" | "neutral";
  children: ReactNode;
}) {
  const map = {
    ok: "bg-emerald-50 text-emerald-700",
    warn: "bg-amber-50 text-amber-700",
    crit: "bg-rose-50 text-rose-700",
    info: "bg-blue-50 text-blue-700",
    neutral: "bg-slate-100 text-slate-600",
  };
  return (
    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${map[tone]}`}>
      {children}
    </span>
  );
}
