// Task #2547 — Fullverdig detalj-side for billett-rader fra unified salg-listen.
// Henter /api/admin/tickets/:id og lar operatør refundere, sende på nytt,
// markere skannet/uskannet og blokkere billetten. Viser også QR-koden så
// inngangskontroll kan godkjenne manuelt om scanner-en svikter.

import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { useEscClose } from "../shared/_shell";
import { apiRequest } from "@/lib/queryClient";
import { formatCurrency, formatRelative, type UnifiedOrderRow } from "@/hooks/useAdminApi";

interface TicketDetailResponse {
  ticket: {
    id: string;
    ticketTypeId: string;
    eventId: string;
    customerId: string | null;
    holderName: string;
    holderEmail: string;
    qrToken: string;
    status: string;
    scannedAt: string | null;
    scannedByUserId: string | null;
    pricePaidOre: number;
    stripePaymentIntentId: string | null;
    createdAt: string;
  };
  ticketType: {
    id: string;
    name: string;
    description: string | null;
    priceOre: number;
  };
  event: {
    id: string;
    name: string;
    venueName: string | null;
    venueAddress: string | null;
    startsAt: string;
    endsAt: string;
    status: string;
  };
  customer: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
  } | null;
}

const STATUS_TONE: Record<string, string> = {
  valid: "bg-emerald-100 text-emerald-800",
  scanned: "bg-slate-100 text-slate-700",
  refunded: "bg-amber-100 text-amber-800",
  cancelled: "bg-rose-100 text-rose-800",
};

const STATUS_LABEL: Record<string, string> = {
  valid: "Gyldig",
  scanned: "Skannet",
  refunded: "Refundert",
  cancelled: "Blokkert",
};

function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_TONE[status] ?? "bg-slate-100 text-slate-700";
  return (
    <span
      className={`inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ${tone}`}
      data-testid="text-billett-status"
    >
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

function QrPanel({ token }: { token: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(token, { width: 240, margin: 1 })
      .then((url) => { if (!cancelled) setDataUrl(url); })
      .catch((e) => { if (!cancelled) setErr(String(e)); });
    return () => { cancelled = true; };
  }, [token]);
  if (err) return <div className="text-[12px] text-rose-700" data-testid="text-qr-error">Kunne ikke vise QR: {err}</div>;
  if (!dataUrl) return <div className="text-[12px] text-slate-500">Genererer QR…</div>;
  return (
    <div className="flex flex-col items-center gap-2">
      <img src={dataUrl} alt="QR-kode" width={240} height={240} className="border border-slate-200 rounded" data-testid="img-billett-qr" />
      <div className="font-mono text-[10px] text-slate-500 break-all px-3 text-center" data-testid="text-billett-qr-token">{token}</div>
    </div>
  );
}

export function BillettDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record: UnifiedOrderRow }) {
  useEscClose(onClose);
  const qc = useQueryClient();
  const url = `/api/admin/tickets/${record.id}`;
  const detailQ = useQuery<TicketDetailResponse>({
    queryKey: [url],
    queryFn: async () => {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) throw new Error(`Kunne ikke hente billett (${r.status})`);
      return r.json();
    },
  });

  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; msg: string } | null>(null);
  function showFeedback(tone: "ok" | "err", msg: string) {
    setFeedback({ tone, msg });
    window.setTimeout(() => setFeedback((f) => (f && f.msg === msg ? null : f)), 4000);
  }

  function useTicketActionMutation(path: string, okMsg: string) {
    return useMutation({
      mutationFn: async () => {
        const res = await apiRequest("POST", `/api/admin/tickets/${record.id}/${path}`);
        return res.json();
      },
      onSuccess: () => {
        showFeedback("ok", okMsg);
        qc.invalidateQueries({ queryKey: [url] });
        qc.invalidateQueries({ queryKey: ["/api/admin/orders/unified?limit=200"] });
      },
      onError: (err: Error) => showFeedback("err", err.message || "Handling feilet"),
    });
  }
  const refundM = useTicketActionMutation("refund", "Billetten er refundert");
  const resendM = useTicketActionMutation("resend", "E-post sendt på nytt");
  const markScannedM = useTicketActionMutation("mark-scanned", "Markert som skannet");
  const markUnscannedM = useTicketActionMutation("mark-unscanned", "Skanning angret");
  const blockM = useTicketActionMutation("block", "Billetten er blokkert");

  const d = detailQ.data;
  const status = d?.ticket.status ?? record.status;
  const isInactive = status === "refunded" || status === "cancelled";
  const isScanned = status === "scanned";
  const eventStart = d ? new Date(d.event.startsAt).toLocaleString("nb-NO") : record.scheduledFor ? new Date(record.scheduledFor).toLocaleString("nb-NO") : "—";

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-billett">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-billett" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-billett">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-block text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-violet-100 text-violet-800">Billett</span>
              <StatusBadge status={status} />
              <span className="font-mono text-[12px] text-slate-500" data-testid="text-billett-id">{record.id.slice(0, 12)}</span>
            </div>
            <div className="text-base font-semibold text-slate-900 mt-1" data-testid="text-billett-event">
              {d?.event.name ?? record.productOrServiceName}
            </div>
            <div className="text-[12px] text-slate-500 mt-0.5">
              Utstedt {formatRelative(record.createdAt)} · Event-start <span className="text-slate-700" data-testid="text-billett-event-start">{eventStart}</span>
            </div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-billett">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          {detailQ.isLoading && <div className="text-[13px] text-slate-500" data-testid="text-billett-laster">Henter billett-detaljer…</div>}
          {detailQ.error && <div className="text-[13px] text-rose-700 bg-rose-50 border border-rose-100 rounded p-3" data-testid="text-billett-feil">{(detailQ.error as Error).message}</div>}

          {d && (
            <>
              <section className="grid grid-cols-2 gap-x-6 gap-y-4">
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Billett-type</div>
                  <div className="text-[13px] text-slate-700" data-testid="text-billett-type">{d.ticketType.name}</div>
                  {d.ticketType.description && (
                    <div className="text-[12px] text-slate-500 mt-0.5">{d.ticketType.description}</div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Pris betalt</div>
                  <div className="text-[13px] text-slate-900 font-semibold tabular-nums" data-testid="text-billett-pris">
                    {formatCurrency(d.ticket.pricePaidOre, "NOK")}
                  </div>
                  {d.ticket.pricePaidOre !== d.ticketType.priceOre && (
                    <div className="text-[11px] text-slate-500 mt-0.5">Listepris: {formatCurrency(d.ticketType.priceOre, "NOK")}</div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Holder</div>
                  <div className="text-[13px] text-slate-700" data-testid="text-billett-holder">{d.ticket.holderName || "—"}</div>
                  {d.ticket.holderEmail && (
                    <div className="text-[12px] text-slate-500" data-testid="text-billett-holder-email">{d.ticket.holderEmail}</div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Kjøper</div>
                  {d.customer ? (
                    <>
                      <div className="text-[13px] text-slate-700" data-testid="text-billett-customer-name">
                        {[d.customer.firstName, d.customer.lastName].filter(Boolean).join(" ") || d.customer.email || "—"}
                      </div>
                      {d.customer.email && <div className="text-[12px] text-slate-500">{d.customer.email}</div>}
                      {d.customer.phone && <div className="text-[12px] text-slate-500">{d.customer.phone}</div>}
                    </>
                  ) : (
                    <div className="text-[12px] text-slate-500" data-testid="text-billett-customer-none">Ingen registrert kunde</div>
                  )}
                </div>
                <div className="col-span-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Event</div>
                  <div className="text-[13px] text-slate-700" data-testid="text-billett-event-name">{d.event.name}</div>
                  <div className="text-[12px] text-slate-500">
                    {d.event.venueName ?? "—"}{d.event.venueAddress ? ` · ${d.event.venueAddress}` : ""}
                  </div>
                  <div className="text-[12px] text-slate-500 mt-0.5">
                    {new Date(d.event.startsAt).toLocaleString("nb-NO")} – {new Date(d.event.endsAt).toLocaleString("nb-NO")}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Skanning</div>
                  {d.ticket.scannedAt ? (
                    <div className="text-[13px] text-slate-700" data-testid="text-billett-skannet-tid">
                      Skannet {new Date(d.ticket.scannedAt).toLocaleString("nb-NO")}
                    </div>
                  ) : (
                    <div className="text-[12px] text-slate-500" data-testid="text-billett-skannet-tom">Ikke skannet</div>
                  )}
                </div>
              </section>

              <section className="border-t border-slate-100 pt-4">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">QR-kode for inngang</div>
                <QrPanel token={d.ticket.qrToken} />
                <div className="text-[11px] text-slate-500 mt-2 text-center">
                  Refundering roterer tokenet — den gamle koden blir umiddelbart ugyldig.
                </div>
              </section>

              {feedback && (
                <div
                  className={`text-[12px] rounded p-2 border ${feedback.tone === "ok" ? "bg-emerald-50 border-emerald-100 text-emerald-800" : "bg-rose-50 border-rose-100 text-rose-800"}`}
                  data-testid="text-billett-feedback"
                >{feedback.msg}</div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <Link
            href="/admin/nettbutikk/events"
            className="text-sm bg-white border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-100"
            data-testid="link-billett-events"
            onClick={onClose}
          >Åpne event-oversikt</Link>
          {d && (
            <>
              {isScanned ? (
                <button
                  onClick={() => markUnscannedM.mutate()}
                  disabled={markUnscannedM.isPending}
                  className="text-sm bg-white border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
                  data-testid="btn-billett-unscan"
                >Angre skanning</button>
              ) : (
                <button
                  onClick={() => markScannedM.mutate()}
                  disabled={markScannedM.isPending || isInactive}
                  className="text-sm bg-white border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
                  data-testid="btn-billett-scan"
                >Marker skannet</button>
              )}
              <button
                onClick={() => resendM.mutate()}
                disabled={resendM.isPending || !d.ticket.holderEmail}
                className="text-sm bg-white border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
                data-testid="btn-billett-resend"
              >Send på nytt</button>
              <button
                onClick={() => { if (window.confirm("Blokker billetten? QR-koden vil bli avvist ved inngang.")) blockM.mutate(); }}
                disabled={blockM.isPending || isInactive}
                className="text-sm bg-amber-600 text-white rounded-md px-3 py-1.5 hover:bg-amber-700 disabled:opacity-50"
                data-testid="btn-billett-block"
              >Blokker</button>
              <button
                onClick={() => { if (window.confirm("Refundere billetten? Kapasiteten frigjøres og QR-koden roteres.")) refundM.mutate(); }}
                disabled={refundM.isPending || status === "refunded"}
                className="text-sm bg-rose-600 text-white rounded-md px-3 py-1.5 hover:bg-rose-700 disabled:opacity-50"
                data-testid="btn-billett-refund"
              >Refunder</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
