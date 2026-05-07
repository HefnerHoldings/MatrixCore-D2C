import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "./_shell";
import type { DiscountCodeRow } from "@/hooks/useAdminApi";
import { RabattSkaperOverlay } from "./RabattSkaper";

import { useTranslation } from "react-i18next";
function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const TYPE_LABEL: Record<DiscountCodeRow["discountType"], string> = {
  percentage: "%",
  fixed_amount: "kr",
  free_shipping: "Frakt-fri",
};

const TYPE_CHIP: Record<DiscountCodeRow["discountType"], string> = {
  percentage: "bg-blue-50 text-blue-700",
  fixed_amount: "bg-emerald-50 text-emerald-700",
  free_shipping: "bg-cyan-50 text-cyan-700",
};

function statusFor(r: DiscountCodeRow): { label: string; tone: string } {
  const now = Date.now();
  if (!r.isActive) return { label: "Pauset", tone: "text-amber-600" };
  if (r.expiresAt && new Date(r.expiresAt).getTime() < now) return { label: t("rabattKodeDetaljDrawer:utloept"), tone: "text-slate-500" };
  if (r.startsAt && new Date(r.startsAt).getTime() > now) return { label: "Planlagt", tone: "text-blue-600" };
  return { label: "Aktiv", tone: "text-emerald-600" };
}

function formatVerdi(r: DiscountCodeRow): string {
  if (r.discountType === "percentage") return `${r.discountValue} %`;
  if (r.discountType === "fixed_amount") return `kr ${r.discountValue}`;
  return "Frakt gratis";
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
}

interface DrawerProps {
  onClose: () => void;
  record: DiscountCodeRow;
}

export function RabattKodeDetaljDrawerOverlay({ onClose, record }: DrawerProps) {
  useEscClose(onClose);
  const queryClient = useQueryClient();
  const [visEditor, setVisEditor] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const status = statusFor(record);

  const togglePauseMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/discount-codes/${record.id}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !record.isActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Kunne ikke oppdatere status");
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] }),
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/discount-codes/${record.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Kunne ikke slette kode");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      onClose();
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const usesLabel = record.maxUses != null ? `${record.usesCount} / ${record.maxUses}` : `${record.usesCount}`;

  return (
    <>
      <div className="fixed inset-0 z-50" data-testid="overlay-rabatt-detalj">
        <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-rabatt-detalj" />
        <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-rabatt-detalj">
          <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-base font-semibold text-slate-900" data-testid="text-rabatt-kode">{record.code}</span>
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${TYPE_CHIP[record.discountType]}`}>{TYPE_LABEL[record.discountType]}</span>
              </div>
              <div className={`text-[12px] mt-1 ${status.tone}`} data-testid="text-rabatt-status">
                {status.label} · {t("rabattKodeDetaljDrawer:utloeper")} {formatDate(record.expiresAt)}
              </div>
              {record.description && (
                <div className="text-[12px] text-slate-500 mt-1" data-testid="text-rabatt-beskrivelse">{record.description}</div>
              )}
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>

          <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
            {errorMsg && (
              <div className="text-[12px] px-3 py-2 border border-rose-200 bg-rose-50 text-rose-700 rounded" data-testid="text-detalj-error">{errorMsg}</div>
            )}

            <section className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Verdi</div>
                <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-rabatt-verdi">{formatVerdi(record)}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Bruk</div>
                <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-rabatt-bruk">{usesLabel}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Min. ordre</div>
                <div className="text-[14px] text-slate-700 tabular-nums">{record.minOrderValue ? `kr ${record.minOrderValue}` : "—"}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Maks per kunde</div>
                <div className="text-[14px] text-slate-700 tabular-nums">{record.maxUsesPerCustomer ?? "—"}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Gyldig fra</div>
                <div className="text-[14px] text-slate-700">{formatDate(record.startsAt)}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Gyldig til</div>
                <div className="text-[14px] text-slate-700">{formatDate(record.expiresAt)}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Stables</div>
                <div className="text-[14px] text-slate-700">{record.stackable ? "Ja" : "Nei"}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("rabattKodeDetaljDrawer:maalgruppe")}</div>
                <div className="text-[14px] text-slate-700">{record.audience ?? "—"}</div>
              </div>
            </section>

            {(record.channels ?? []).length > 0 && (
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Kanaler</div>
                <div className="flex flex-wrap gap-1">
                  {(record.channels ?? []).map((c) => (
                    <span key={c} className="text-[11px] px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700">{c}</span>
                  ))}
                </div>
              </section>
            )}

            <section className="text-[11px] text-slate-400 border-t border-slate-100 pt-3">
              Opprettet {formatDate(record.createdAt)} · Sist endret {formatDate(record.updatedAt)}
            </section>
          </div>

          <div className="flex justify-between gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
            <button
              type="button"
              onClick={() => {
                if (confirm( t("rabattKodeDetaljDrawer:slettRabattkodenRecordcode", { recordcode: record.code }))) deleteMutation.mutate();
              }}
              disabled={deleteMutation.isPending}
              className="text-sm border border-rose-200 text-rose-700 rounded-md px-3 py-1.5 hover:bg-rose-50 disabled:opacity-50"
              data-testid="btn-slett-rabatt"
            >
              {deleteMutation.isPending ? t("rabattKodeDetaljDrawer:sletter") : t("rabattKodeDetaljDrawer:slett")}
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => togglePauseMutation.mutate()}
                disabled={togglePauseMutation.isPending}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
                data-testid="btn-pause-rabatt"
              >
                {record.isActive ? "Pause" : "Aktiver"}
              </button>
              <button
                type="button"
                onClick={() => setVisEditor(true)}
                className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 hover:bg-blue-700"
                data-testid="btn-rediger-rabatt"
              >
                {t("rabattKodeDetaljDrawer:redigerKode")}
              </button>
            </div>
          </div>
        </div>
      </div>
      {visEditor && (
        <RabattSkaperOverlay
          record={record}
          onClose={() => setVisEditor(false)}
          onSaved={() => setVisEditor(false)}
        />
      )}
    </>
  );
}

export type RabattKodeRecord = DiscountCodeRow;

export default function RabattKodeDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
    </div>
  );
}
