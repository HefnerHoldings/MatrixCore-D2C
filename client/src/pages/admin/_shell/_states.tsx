import { createContext, useContext, type ReactNode } from "react";
import type { NerveAccent } from "./_shell";
import { EmptyState, type EmptyStateProps } from "@/components/admin/EmptyState";
import { getEmptyState } from "@/lib/admin-empty-states";

import { useTranslation } from "react-i18next";
/**
 * Task #638 — Lar AdminEmptyState slå opp riktig oppføring i
 * `ADMIN_EMPTY_STATES` automatisk basert på hvilken admin-side som er aktiv,
 * uten at hver side må sende inn `pageKey` selv. `Page.tsx` populerer denne
 * konteksten med komponent-navnet (som er nøkkelen i lookup-tabellen).
 */
export const AdminPageNameContext = createContext<string | null>(null);

export function useAdminPageName(): string | null {
  return useContext(AdminPageNameContext);
}

export function LoadingPanel({ label={t("_states:laster")} }: { label?: string }) {
  return (
    <div
      className="rounded-lg border border-slate-200 bg-white p-6 text-center text-[12px] text-slate-500"
      role="status"
      aria-live="polite"
      data-testid="state-loading"
    >
      <span className="inline-block w-3 h-3 rounded-full bg-slate-300 animate-pulse mr-2 align-middle" />
      {label}
    </div>
  );
}

export function ErrorBanner({
  title = "Kunne ikke laste data",
  detail,
  onRetry,
}: {
  title?: string;
  detail?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-800"
      role="alert"
      aria-live="assertive"
      data-testid="state-error"
    >
      <div className="flex items-start gap-3">
        <span className="text-lg leading-none mt-0.5" aria-hidden>!</span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold">{title}</div>
          {detail && (
            <div className="text-[12px] mt-1 break-words font-mono" data-testid="state-error-detail">
              {detail}
            </div>
          )}
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="text-[11px] border border-rose-300 rounded-md px-2.5 py-1 hover:bg-rose-100"
            data-testid="btn-retry"
          >
            {t("_states:proevPaaNytt")}
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyPanel({
  title = t("_states:ingenDataAaVise"),
  detail,
  testId = "state-empty",
}: {
  title?: string;
  detail?: string;
  testId?: string;
}) {
  return (
    <div
      className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-[12px] text-slate-500"
      data-testid={testId}
    >
      <div className="text-sm font-medium text-slate-700">{title}</div>
      {detail && <div className="mt-1">{detail}</div>}
    </div>
  );
}

export function MockDataDisclaimer({
  accent,
  children,
}: {
  accent: NerveAccent;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-md border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-900 flex items-start gap-2`}
      role="note"
      data-testid="banner-mock-data"
    >
      <span className={`inline-block w-2 h-2 rounded-full ${accent.bg} mt-1.5 shrink-0`} aria-hidden />
      <div>
        <span className="font-semibold tracking-wider uppercase text-[10px] mr-1.5">Demo-data</span>
        <span>{children}</span>
      </div>
    </div>
  );
}

/**
 * Task #638 — Self-dokumenterende tom-tilstand for admin-flater.
 *
 * Bruk dette i stedet for `<EmptyPanel>` når du vil vise en rik forklaring
 * av hva siden er, hva den brukes til, og hvordan komme i gang. Komponenten
 * leser komponent-navnet fra `AdminPageNameContext` (Page.tsx setter den)
 * og slår opp innhold i `ADMIN_EMPTY_STATES`. Du kan også overstyre med
 * `pageKey` eller sende inn enkelt-felter.
 */
export function AdminEmptyState({
  pageKey,
  primaryAction,
  secondaryActions,
  footer,
  override,
  testIdPrefix,
}: {
  pageKey?: string;
  primaryAction?: EmptyStateProps["primaryAction"];
  secondaryActions?: EmptyStateProps["secondaryActions"];
  footer?: ReactNode;
  override?: Partial<EmptyStateProps>;
  testIdPrefix?: string;
}) {
  const ctxName = useAdminPageName();
  const key = pageKey ?? ctxName ?? "Ukjent";
  const content = getEmptyState(key);
  return (
    <EmptyState
      {...content}
      {...(override ?? {})}
      primaryAction={primaryAction ?? override?.primaryAction}
      secondaryActions={secondaryActions ?? override?.secondaryActions}
      footer={footer ?? override?.footer}
      testIdPrefix={testIdPrefix ?? `empty-state-${key.toLowerCase()}`}
    />
  );
}

export function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}
