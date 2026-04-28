import type { ReactNode } from "react";
import type { NerveAccent } from "./_shell";

export function LoadingPanel({ label = "Laster …" }: { label?: string }) {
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
            ↻ Prøv på nytt
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyPanel({
  title = "Ingen data å vise",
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

export function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}
