// Task #2512 — Lett drawer for booking- og billett-rader i den unified
// salg-listen. Vi har ingen full booking/ticket-detaljside enda, så denne
// viser nøkkelinfo fra UnifiedOrderRow + dyplenker til BookingKalender /
// Events for full håndtering.

import { Link } from "wouter";
import { useEscClose } from "../shared/_shell";
import { formatCurrency, formatRelative, type UnifiedOrderRow } from "@/hooks/useAdminApi";

export type SalgRecord = UnifiedOrderRow;

const KIND_LABEL: Record<UnifiedOrderRow["kind"], string> = {
  product: "Vare",
  booking: "Booking",
  ticket: "Billett",
};

const KIND_TONE: Record<UnifiedOrderRow["kind"], string> = {
  product: "bg-slate-100 text-slate-700",
  booking: "bg-emerald-100 text-emerald-800",
  ticket: "bg-violet-100 text-violet-800",
};

export function SalgDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record: SalgRecord }) {
  useEscClose(onClose);
  const kindLabel = KIND_LABEL[record.kind];
  const followUp = record.kind === "booking"
    ? { href: "/admin/nettbutikk/booking-kalender", label: "Åpne booking-kalender" }
    : record.kind === "ticket"
      ? { href: "/admin/nettbutikk/events", label: "Åpne event-oversikt" }
      : null;
  return (
    <div className="fixed inset-0 z-50" data-testid={`overlay-salg-${record.kind}`}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-salg-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[520px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid={`drawer-salg-${record.kind}`}>
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className={`inline-block text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${KIND_TONE[record.kind]}`} data-testid="text-salg-kind">{kindLabel}</span>
              <span className="font-mono text-[12px] text-slate-500" data-testid="text-salg-ref">{record.reference.slice(0, 12)}</span>
            </div>
            <div className="text-base font-semibold text-slate-900 mt-1" data-testid="text-salg-product">{record.productOrServiceName}</div>
            <div className="text-[12px] text-slate-500 mt-0.5">{formatRelative(record.createdAt)} · status: <span className="text-slate-700" data-testid="text-salg-status">{record.status}</span></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-salg-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Kunde</div>
              <div className="text-[13px] text-slate-700" data-testid="text-salg-customer-name">{record.customerName || "—"}</div>
              {record.customerEmail && (
                <div className="text-[12px] text-slate-500" data-testid="text-salg-customer-email">{record.customerEmail}</div>
              )}
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Beløp</div>
              <div className="text-[13px] text-slate-900 font-semibold tabular-nums" data-testid="text-salg-amount">
                {formatCurrency(record.totalOre, record.currency)}
              </div>
            </div>
            {record.scheduledFor && (
              <div className="col-span-2">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">
                  {record.kind === "booking" ? "Avtalt tid" : "Event-start"}
                </div>
                <div className="text-[13px] text-slate-700 tabular-nums" data-testid="text-salg-scheduled">
                  {new Date(record.scheduledFor).toLocaleString("nb-NO")}
                </div>
              </div>
            )}
            <div className="col-span-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Referanse</div>
              <div className="text-[12px] text-slate-700 font-mono break-all" data-testid="text-salg-ref-full">{record.reference}</div>
            </div>
          </section>

          <section className="text-[12px] text-slate-500 bg-slate-50 border border-slate-100 rounded p-3">
            Dette er et lett sammendrag fra den unified salg-listen. For full håndtering — endre status, omplanlegg, refundér — bruk den dedikerte siden.
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          {followUp && (
            <Link
              href={followUp.href}
              className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 hover:bg-blue-700"
              data-testid="link-salg-followup"
              onClick={onClose}
            >{followUp.label}</Link>
          )}
        </div>
      </div>
    </div>
  );
}
