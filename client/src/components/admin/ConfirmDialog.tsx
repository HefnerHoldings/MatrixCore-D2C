import { useCallback, useState } from "react";

export type ConfirmTone = "default" | "danger";

export interface ConfirmRequest {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
}

interface PendingConfirm extends ConfirmRequest {
  resolve: (value: boolean) => void;
}

export function useConfirm(): {
  confirm: (req: ConfirmRequest) => Promise<boolean>;
  dialog: React.ReactNode;
} {
  const [pending, setPending] = useState<PendingConfirm | null>(null);

  const confirm = useCallback((req: ConfirmRequest): Promise<boolean> => {
    return new Promise((resolve) => {
      setPending({ ...req, resolve });
    });
  }, []);

  const finish = (value: boolean) => {
    if (!pending) return;
    pending.resolve(value);
    setPending(null);
  };

  const dialog = pending ? (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40"
      onKeyDown={(e) => {
        if (e.key === "Escape") finish(false);
      }}
      data-testid="overlay-confirm-dialog"
    >
      <div className="w-[420px] max-w-[90vw] bg-white rounded-lg shadow-2xl border border-slate-200 p-5">
        <div className="text-[15px] font-semibold text-slate-900" data-testid="text-confirm-title">
          {pending.title}
        </div>
        {pending.description && (
          <div className="mt-2 text-[13px] text-slate-600" data-testid="text-confirm-description">
            {pending.description}
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => finish(false)}
            className="text-[12px] px-3 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
            data-testid="btn-confirm-cancel"
            autoFocus
          >
            {pending.cancelLabel ?? "Avbryt"}
          </button>
          <button
            type="button"
            onClick={() => finish(true)}
            className={`text-[12px] px-3 py-1.5 rounded-md text-white ${
              pending.tone === "danger"
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-slate-900 hover:bg-slate-800"
            }`}
            data-testid="btn-confirm-ok"
          >
            {pending.confirmLabel ?? "Bekreft"}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return { confirm, dialog };
}
