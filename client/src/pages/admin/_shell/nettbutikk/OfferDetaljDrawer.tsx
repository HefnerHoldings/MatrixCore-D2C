import i18n from "@/i18n";
// Task #1941 — Detalj-drawer for et salgs-tilbud. Brukes fra Tilbud-siden
// når admin klikker en rad. Speiler stilen fra MedlemDetaljDrawer (samme
// "fixed inset-0 z-50 + 560px right-drawer"-mønster, ESC-lukk) slik at
// admin-flatene ser konsistente ut.

import { useToast } from "@/hooks/use-toast";
import { useEscClose, StatusPill } from "../shared/_shell";
import {
  formatCurrency,
  useSalesOfferDetail,
  useSendSalesOffer,
  useCancelSalesOffer,
  useConvertSalesOffer,
  type SalesOfferLine,
  type SalesOfferStatus,
} from "@/hooks/useAdminApi";

function statusTone(s: SalesOfferStatus): "info" | "warn" | "ok" | "neutral" | "crit" {
  if (s === "accepted") return "ok";
  if (s === "sent" || s === "viewed") return "info";
  if (s === "draft") return "warn";
  if (s === "expired" || s === "declined") return "crit";
  return "neutral";
}

function statusLabel(s: SalesOfferStatus): string {
  return ({
    draft: "Utkast",
    sent: "Sendt",
    viewed: "Sett",
    accepted: "Akseptert",
    expired: i18n.t("adminI18n.offerDetaljDrawer.expired", "Utløpt"),
    cancelled: "Kansellert",
    declined: "Avvist",
  } as const)[s] ?? s;
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function lineQty(l: SalesOfferLine): number {
  const n = Number(l.qty);
  return Number.isFinite(n) ? n : 0;
}

function lineUnit(l: SalesOfferLine): number {
  const n = Number(l.unitPriceExVat);
  return Number.isFinite(n) ? n : 0;
}

function lineVatRate(l: SalesOfferLine): number {
  const n = Number(l.vatRate);
  return Number.isFinite(n) ? n : 0;
}

function lineSumExVat(l: SalesOfferLine): number {
  return lineUnit(l) * lineQty(l);
}

interface Props {
  offerId: string;
  onClose: () => void;
}

export function OfferDetaljDrawerOverlay({ offerId, onClose }: Props) {
  useEscClose(onClose);
  const { toast } = useToast();
  const detailQ = useSalesOfferDetail(offerId);
  const sendM = useSendSalesOffer();
  const cancelM = useCancelSalesOffer();
  const convertM = useConvertSalesOffer();

  const offer = detailQ.data?.offer ?? null;
  const publicUrl = detailQ.data?.publicUrl ?? null;

  const onSend = () => {
    sendM.mutate(offerId, {
      onSuccess: (res) => {
        toast({
          title: "Tilbud sendt",
          description: res.publicUrl ?? "Lenke generert",
        });
      },
      onError: (err) => toast({
        title: "Kunne ikke sende",
        description: err.message,
        variant: "destructive",
      }),
    });
  };

  const onCancel = () => {
    if (!window.confirm("Kansellere dette tilbudet?")) return;
    cancelM.mutate(offerId, {
      onSuccess: () => toast({ title: "Tilbud kansellert" }),
      onError: (err) => toast({
        title: "Kunne ikke kansellere",
        description: err.message,
        variant: "destructive",
      }),
    });
  };

  const onConvert = () => {
    convertM.mutate(
      { id: offerId, issueInvoice: true },
      {
        onSuccess: (res) => {
          toast({
            title: "Konvertert til ordre",
            description: res.alreadyConverted
              ? `Allerede konvertert (${res.orderId ?? ""})`
              : `Ordre ${res.orderId ?? ""} opprettet`,
          });
        },
        onError: (err) => toast({
          title: "Konvertering feilet",
          description: err.message,
          variant: "destructive",
        }),
      },
    );
  };

  const onCopyLink = async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      toast({ title: "Lenke kopiert" });
    } catch {
      toast({
        title: "Kunne ikke kopiere",
        description: "Kopier manuelt fra adresselinjen.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-offer-detalj">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        data-testid="backdrop-offer-detalj"
      />
      <div
        className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col"
        data-testid="drawer-offer-detalj"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase">
              Tilbud
            </div>
            <div className="flex items-center gap-2 mt-1">
              <span
                className="text-base font-semibold text-slate-900 font-mono"
                data-testid="text-offer-id"
              >
                {offer ? `#${offer.id.slice(0, 8)}` : "…"}
              </span>
              {offer && (
                <StatusPill tone={statusTone(offer.status)}>
                  {statusLabel(offer.status)}
                </StatusPill>
              )}
            </div>
            {offer && (
              <div className="text-[12px] text-slate-500 mt-0.5">
                Opprettet {fmtDateTime(offer.createdAt)}
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
            data-testid="btn-lukk-offer-drawer"
          >
            Lukk
          </button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          {detailQ.isLoading && (
            <div
              className="text-[12px] text-slate-500 px-3 py-4 border border-dashed border-slate-200 rounded-md text-center"
              data-testid="state-offer-loading"
            >
              Henter tilbud…
            </div>
          )}
          {detailQ.isError && (
            <div
              className="text-[12px] text-rose-600 px-3 py-2 border border-rose-200 bg-rose-50 rounded-md"
              data-testid="state-offer-error"
            >
              Feil: {(detailQ.error as Error).message}
            </div>
          )}
          {offer && (
            <>
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
                  Kunde
                </div>
                <div className="border border-slate-100 rounded-md p-3 text-[13px] space-y-0.5">
                  <div className="font-semibold text-slate-900" data-testid="text-offer-customer-name">
                    {offer.customerCompanyName || offer.customerName || "—"}
                  </div>
                  {offer.customerCompanyName && offer.customerName && (
                    <div className="text-slate-600">{offer.customerName}</div>
                  )}
                  {offer.customerOrgNumber && (
                    <div className="text-slate-500 font-mono text-[12px]">
                      Org.nr {offer.customerOrgNumber}
                    </div>
                  )}
                  {offer.customerEmail && (
                    <div className="text-slate-600">{offer.customerEmail}</div>
                  )}
                  {offer.customerPhone && (
                    <div className="text-slate-600">{offer.customerPhone}</div>
                  )}
                  {(offer.customerAddress || offer.customerZipCode || offer.customerCity) && (
                    <div className="text-slate-500 text-[12px] pt-1">
                      {[offer.customerAddress, [offer.customerZipCode, offer.customerCity].filter(Boolean).join(" "), offer.customerCountryCode]
                        .filter(Boolean)
                        .join(", ")}
                    </div>
                  )}
                </div>
              </section>

              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
                  Linjer
                </div>
                <div className="border border-slate-100 rounded-md overflow-hidden">
                  <table className="w-full text-[12px]">
                    <thead className="bg-slate-50 text-slate-500 text-[11px]">
                      <tr>
                        <th className="text-left px-3 py-2">Produkt</th>
                        <th className="text-right px-3 py-2">Antall</th>
                        <th className="text-right px-3 py-2">Pris eks. mva</th>
                        <th className="text-right px-3 py-2">MVA</th>
                        <th className="text-right px-3 py-2">Sum eks. mva</th>
                      </tr>
                    </thead>
                    <tbody>
                      {offer.lines.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-3 py-3 text-center text-slate-400">
                            Ingen linjer.
                          </td>
                        </tr>
                      )}
                      {offer.lines.map((l, i) => (
                        <tr
                          key={i}
                          className="border-t border-slate-100"
                          data-testid={`row-offer-line-${i}`}
                        >
                          <td className="px-3 py-2 text-slate-800">
                            {String(l.productName ?? "—")}
                            {l.sku ? (
                              <span className="text-slate-400 text-[11px] ml-2 font-mono">{String(l.sku)}</span>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{lineQty(l)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatCurrency(lineUnit(l), offer.currency)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{lineVatRate(l)}%</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatCurrency(lineSumExVat(l), offer.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex flex-col items-end gap-1 text-[12px]">
                  <div className="flex gap-6">
                    <span className="text-slate-500">Subtotal eks. mva</span>
                    <span className="tabular-nums w-32 text-right" data-testid="text-offer-subtotal">
                      {formatCurrency(offer.subtotalExVat, offer.currency)}
                    </span>
                  </div>
                  <div className="flex gap-6">
                    <span className="text-slate-500">MVA</span>
                    <span className="tabular-nums w-32 text-right" data-testid="text-offer-vat">
                      {formatCurrency(offer.vatTotal, offer.currency)}
                    </span>
                  </div>
                  <div className="flex gap-6 font-semibold text-slate-900">
                    <span>Totalt inkl. mva</span>
                    <span className="tabular-nums w-32 text-right" data-testid="text-offer-total">
                      {formatCurrency(offer.totalIncVat, offer.currency)}
                    </span>
                  </div>
                  {(offer.ossScheme || offer.vatTreatment !== "standard") && (
                    <div className="text-[11px] text-slate-500 mt-1">
                      MVA-behandling: <span className="font-mono">{offer.vatTreatment}</span>
                      {offer.ossScheme ? (
                        <span className="ml-2 px-1.5 py-0.5 bg-violet-50 text-violet-700 rounded uppercase tracking-wider text-[10px]">
                          {offer.ossScheme}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
              </section>

              <section className="grid grid-cols-2 gap-3 text-[12px]">
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Betaling</div>
                  <div className="text-slate-700">
                    {offer.paymentMethod ?? "—"}
                    {offer.paymentTerms ? ` · ${offer.paymentTerms}` : ""}
                  </div>
                  {offer.paymentLinkUrl && (
                    <a
                      href={offer.paymentLinkUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 underline text-[11px] break-all"
                      data-testid="link-offer-payment"
                    >
                      {offer.paymentLinkUrl}
                    </a>
                  )}
                </div>
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Frist</div>
                  <div className="text-slate-700">{fmtDateTime(offer.expiresAt)}</div>
                </div>
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Sendt</div>
                  <div className="text-slate-700">{fmtDateTime(offer.sentAt)}</div>
                </div>
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Sett av kunde</div>
                  <div className="text-slate-700">{fmtDateTime(offer.viewedAt)}</div>
                </div>
              </section>

              {(offer.notes || offer.internalNotes) && (
                <section className="space-y-2">
                  {offer.notes && (
                    <div>
                      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">
                        Notat til kunde
                      </div>
                      <div
                        className="text-[12px] text-slate-700 whitespace-pre-wrap border border-slate-100 rounded-md p-3"
                        data-testid="text-offer-notes"
                      >
                        {offer.notes}
                      </div>
                    </div>
                  )}
                  {offer.internalNotes && (
                    <div>
                      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">
                        Internt notat
                      </div>
                      <div
                        className="text-[12px] text-slate-700 whitespace-pre-wrap border border-amber-200 bg-amber-50/40 rounded-md p-3"
                        data-testid="text-offer-internal-notes"
                      >
                        {offer.internalNotes}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {offer.convertedOrderId && (
                <section
                  className="border border-emerald-200 bg-emerald-50/50 rounded-md p-3 text-[12px]"
                  data-testid="banner-offer-converted"
                >
                  Konvertert til ordre{" "}
                  <a
                    href={`/admin/nettbutikk/ordre/${offer.convertedOrderId}`}
                    className="font-mono text-emerald-700 underline"
                    data-testid="link-offer-converted-order"
                  >
                    {offer.convertedOrderId.slice(0, 8)}…
                  </a>
                </section>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          {publicUrl && (
            <button
              type="button"
              onClick={() => void onCopyLink()}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-white text-slate-700"
              data-testid="btn-offer-copy-link"
            >
              Kopier lenke
            </button>
          )}
          {offer && (offer.status === "draft" || offer.status === "viewed") && (
            <button
              type="button"
              onClick={onSend}
              disabled={sendM.isPending}
              className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 hover:bg-blue-700 disabled:opacity-50"
              data-testid="btn-offer-send"
            >
              {sendM.isPending ? "Sender…" : "Send"}
            </button>
          )}
          {offer && offer.status !== "cancelled" && offer.status !== "accepted" && (
            <button
              type="button"
              onClick={onCancel}
              disabled={cancelM.isPending}
              className="text-sm border border-rose-200 text-rose-700 rounded-md px-3 py-1.5 hover:bg-rose-50 disabled:opacity-50"
              data-testid="btn-offer-cancel"
            >
              {cancelM.isPending ? "Kansellerer…" : "Kanseller"}
            </button>
          )}
          {offer && !offer.convertedOrderId && (offer.status === "sent" || offer.status === "accepted" || offer.status === "viewed") && (
            <button
              type="button"
              onClick={onConvert}
              disabled={convertM.isPending}
              className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700 disabled:opacity-50"
              data-testid="btn-offer-convert"
            >
              {convertM.isPending ? "Konverterer…" : "Til ordre"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
