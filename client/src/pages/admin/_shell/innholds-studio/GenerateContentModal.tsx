import { useState } from "react";
import { useLocation } from "wouter";
import { useEscClose } from "../_shell";
import { useTriggerAutopilot } from "@/hooks/useAdminApi";

type GenerateKind = "article" | "landing" | "image";

interface KindOption {
  value: GenerateKind;
  label: string;
  sub: string;
  available: boolean;
  unavailableReason?: string;
  ctaHref?: string;
  ctaLabel?: string;
}

const KIND_OPTIONS: KindOption[] = [
  {
    value: "article",
    label: "Artikkel",
    sub: "Full SEO-artikkel via autopilot-pipelinen (SEO-radar → utkast → review).",
    available: true,
  },
  {
    value: "landing",
    label: "Landingsside",
    sub: "Konverterende kampanje-side med tone, vinkel og produkt-profil.",
    available: false,
    unavailableReason: "Krever produkt-/kampanje-kontekst — startes fra Sider-verktøyet.",
    ctaHref: "/admin/sider",
    ctaLabel: "Åpne Sider →",
  },
  {
    value: "image",
    label: "Bilde / hero",
    sub: "Hero-/AI-bilde for valgt artikkel eller kampanje.",
    available: false,
    unavailableReason: "Genereres fra en konkret artikkel eller kampanje.",
    ctaHref: "/admin/innhold/review",
    ctaLabel: "Åpne Review →",
  },
];

export function GenerateContentModal({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  const [, navigate] = useLocation();
  const [kind, setKind] = useState<GenerateKind>("article");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const triggerAutopilot = useTriggerAutopilot();

  const selected = KIND_OPTIONS.find((o) => o.value === kind)!;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!selected.available) {
      if (selected.ctaHref) {
        navigate(selected.ctaHref);
        onClose();
      }
      return;
    }
    try {
      await triggerAutopilot.mutateAsync();
      setSuccess("Autopilot startet — pipeline plukker neste emne fra SEO-radar.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-generate-content">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        data-testid="backdrop-generate-content"
      />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div
          className="bg-white rounded-lg shadow-2xl w-full max-w-lg border border-slate-200 pointer-events-auto"
          data-testid="modal-generate-content"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Generer innhold</div>
              <div className="text-[12px] text-slate-500 mt-0.5">
                Velg type og start en pipeline-kjøring.
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
              data-testid="btn-close-generate-content"
            >
              Lukk
            </button>
          </div>

          <form onSubmit={submit} className="p-6 space-y-4" data-testid="form-generate-content">
            <div>
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">Type</span>
              <div className="mt-2 grid grid-cols-1 gap-2">
                {KIND_OPTIONS.map((opt) => {
                  const active = kind === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setKind(opt.value)}
                      className={`text-left border rounded-md px-3 py-2 transition-colors ${
                        active
                          ? "border-violet-500 bg-violet-50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                      data-testid={`btn-generate-kind-${opt.value}`}
                      aria-pressed={active}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-medium text-slate-800">{opt.label}</div>
                        {!opt.available && (
                          <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                            Eget verktøy
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {!selected.available && selected.unavailableReason && (
              <div
                className="text-[12px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-2"
                data-testid="text-generate-unavailable"
              >
                {selected.unavailableReason}
              </div>
            )}

            {error && (
              <div
                className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2"
                data-testid="text-generate-error"
              >
                {error}
              </div>
            )}
            {success && (
              <div
                className="text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2"
                data-testid="text-generate-success"
              >
                {success}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="text-sm text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded hover:bg-slate-100"
                data-testid="btn-cancel-generate"
              >
                Avbryt
              </button>
              <button
                type="submit"
                disabled={selected.available && triggerAutopilot.isPending}
                className="text-sm bg-violet-600 text-white px-3 py-1.5 rounded disabled:opacity-50"
                data-testid="btn-submit-generate"
              >
                {selected.available
                  ? triggerAutopilot.isPending
                    ? "Starter…"
                    : "Start generering"
                  : (selected.ctaLabel ?? "Åpne verktøy")}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
