// Task #815 — Liten info-popover som viser hvilken regel/AI som
// genererte et inbox-signal. Brukes både i SmartInboxSection (på
// EcomKommandoSentral) og InboxAlt-siden.

import { useEffect, useRef, useState } from "react";

import { useTranslation } from "react-i18next";
export interface InboxSignalInfoData {
  id: string;
  type: string;
  generatedBy?: string;
  suggestionId?: string | null;
  context?: Record<string, unknown> | null;
}

const GENERATOR_LABELS: Record<string, string> = {
  subscription_at_risk: "Abo-risiko (subs-at-risk)",
  restock_needed: "Lager-fyll (restock)",
  low_ctr_campaign: "Annonse med lav CTR",
  drop_off_discount: "Drop-off rabatt",
  review_needs_response: "Anmeldelse uten svar",
};

function copySourceLabel(g?: string): { label: string; cls: string } {
  if (g === "ai") return { label: "AI-generert tekst", cls: "text-violet-700 bg-violet-50 border-violet-200" };
  if (g === "rule") return { label: "Fallback-tekst (regel)", cls: "text-slate-700 bg-slate-50 border-slate-200" };
  return { label: g ?? "ukjent", cls: "text-slate-600 bg-slate-50 border-slate-200" };
}

export function InboxSignalInfoButton({ signal }: { signal: InboxSignalInfoData }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const generatorLabel = GENERATOR_LABELS[signal.type] ?? signal.type;
  const copy = copySourceLabel(signal.generatedBy);
  const ctxJson = JSON.stringify(signal.context ?? {}, null, 2);

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        type="button"
        aria-label={"Vis kilde-info"}
        title="Vis kilde-info"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex items-center justify-center w-5 h-5 rounded-full border border-slate-200 text-[10px] font-mono text-slate-500 hover:bg-slate-100"
        data-testid={`button-signal-info-${signal.id}`}
      >
        i
      </button>
      {open ? (
        <div
          className="absolute right-0 z-40 mt-1 w-80 max-w-[90vw] bg-white border border-slate-200 rounded-lg shadow-xl p-3 text-left"
          data-testid={`popover-signal-info-${signal.id}`}
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">
            Kilde
          </div>
          <div className="text-[12px] text-slate-800 font-semibold" data-testid={`text-signal-generator-${signal.id}`}>
            {generatorLabel}
          </div>
          <div className="text-[10px] text-slate-400 font-mono mb-2" data-testid={`text-signal-type-${signal.id}`}>
            type: {signal.type}
          </div>
          <div className="mb-2">
            <span
              className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded border ${copy.cls}`}
              data-testid={`badge-signal-copy-${signal.id}`}
            >
              {copy.label}
            </span>
          </div>
          {signal.suggestionId ? (
            <div className="text-[11px] text-slate-600 mb-2" data-testid={`text-signal-suggestion-${signal.id}`}>
              <span className="text-slate-400 font-mono">suggestion:</span>{" "}
              <span className="font-mono break-all">{signal.suggestionId}</span>
              <a
                href={`/admin/matrixcore/audit?entityId=${encodeURIComponent(signal.suggestionId)}`}
                className="ml-2 inline-block text-[11px] font-mono text-blue-600 hover:underline"
                data-testid={`link-signal-suggestion-${signal.id}`}
              >
                {t("inboxSignalInfo.openSuggestion")}
              </a>
            </div>
          ) : (
            <div className="text-[11px] text-slate-500 mb-2" data-testid={`text-signal-no-suggestion-${signal.id}`}>
              Ingen tilknyttet handling
            </div>
          )}
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">
            Context
          </div>
          <pre
            className="text-[10px] leading-snug bg-slate-50 border border-slate-100 rounded p-2 max-h-48 overflow-auto whitespace-pre-wrap break-words"
            data-testid={`text-signal-context-${signal.id}`}
          >
            {ctxJson}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
