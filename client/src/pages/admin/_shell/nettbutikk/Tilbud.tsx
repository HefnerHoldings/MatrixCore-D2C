// Task #451 + Task #1941. Salgs-tilbud-listing med React Query, detalj-
// drawer, server-side pagination og sortering. Bytter fra rå
// useState/useEffect/fetch til hookene i useAdminApi.ts slik at siden
// deler cache med Ordre-siden og refetcher automatisk etter Send/
// Konverter/Kanseller.

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronUp } from "lucide-react";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { EmptyState } from "@/components/admin/EmptyState";
import { getEmptyState } from "@/lib/admin-empty-states";
import { useToast } from "@/hooks/use-toast";
import {
  formatCurrency,
  useSalesOffers,
  useSendSalesOffer,
  useConvertSalesOffer,
  type SalesOfferRow,
  type SalesOfferStatus,
} from "@/hooks/useAdminApi";
import { OfferDetaljDrawerOverlay } from "./OfferDetaljDrawer";
import { NyOrdreModalOverlay } from "./NyOrdreModal";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("tilbud");
const PAGE_SIZE = 50;

type SortBy = "createdAt" | "expiresAt" | "totalIncVat";
type SortDir = "asc" | "desc";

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
    expired: "Utløpt",
    cancelled: "Kansellert",
    declined: "Avvist",
  } as const)[s] ?? s;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "—";
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

function SortHeader({
  label,
  align = "left",
  column,
  sortBy,
  sortDir,
  onChange,
}: {
  label: string;
  align?: "left" | "right";
  column: SortBy;
  sortBy: SortBy;
  sortDir: SortDir;
  onChange: (col: SortBy) => void;
}) {
  const isActive = sortBy === column;
  return (
    <th className={`${align === "right" ? "text-right" : "text-left"} px-2 py-2`}>
      <button
        type="button"
        onClick={() => onChange(column)}
        className={`inline-flex items-center gap-1 hover:text-slate-700 ${isActive ? "text-slate-700 font-semibold" : ""}`}
        data-testid={`sort-${column}`}
      >
        <span>{label}</span>
        {isActive ? (sortDir === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : null}
      </button>
    </th>
  );
}

export default function Tilbud() {
  const { t } = useTranslation();
  const { toast } = useToast();

  const [statusFilter, setStatusFilter] = useState<string>("");
  const [page, setPage] = useState(0);
  const [sortBy, setSortBy] = useState<SortBy>("createdAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [openId, setOpenId] = useState<string | null>(null);
  const [showNyOrdre, setShowNyOrdre] = useState(false);

  const offset = page * PAGE_SIZE;

  const offersQ = useSalesOffers({
    status: statusFilter || undefined,
    limit: PAGE_SIZE,
    offset,
    sortBy,
    sortDir,
  });

  const sendM = useSendSalesOffer();
  const convertM = useConvertSalesOffer();

  const rows = offersQ.data?.offers ?? [];
  const total = offersQ.data?.total ?? 0;
  const loading = offersQ.isLoading;

  // KPI-er regnes på siden vi ser. (Siden pagination er server-side viser
  // tellerne for åpne/sendte/akseptert kun for det aktuelle vinduet — det
  // er bevisst, og samsvarer med Ordre-siden sin filter-baserte KPI.)
  const stats = useMemo(() => {
    const drafts = rows.filter((r) => r.status === "draft").length;
    const sent = rows.filter((r) => r.status === "sent").length;
    const accepted = rows.filter((r) => r.status === "accepted").length;
    // Task #1940 — 'viewed' inkluderes i åpen-verdi (samme behandling som sent/draft).
    const valueOpen = rows
      .filter((r) => r.status === "draft" || r.status === "sent" || r.status === "viewed")
      .reduce((s, r) => s + (r.totalIncVatOre ?? 0), 0);
    return { drafts, sent, accepted, valueOpen };
  }, [rows]);

  const onSortChange = (col: SortBy) => {
    if (col === sortBy) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortBy(col);
      setSortDir(col === "totalIncVat" ? "desc" : "desc");
    }
    setPage(0);
  };

  const onSend = (id: string) => {
    sendM.mutate(id, {
      onSuccess: (res) => toast({
        title: "Tilbud sendt",
        description: res.publicUrl ?? "Lenke generert",
      }),
      onError: (err) => toast({
        title: "Kunne ikke sende",
        description: err.message,
        variant: "destructive",
      }),
    });
  };

  const onConvert = (id: string) => {
    convertM.mutate(
      { id, issueInvoice: true },
      {
        onSuccess: (res) => toast({
          title: "Konvertert til ordre",
          description: res.alreadyConverted
            ? `Allerede konvertert (${res.orderId ?? ""})`
            : `Ordre ${res.orderId ?? ""} opprettet`,
        }),
        onError: (err) => toast({
          title: "Konvertering feilet",
          description: err.message,
          variant: "destructive",
        }),
      },
    );
  };

  const onCopyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Lenke kopiert" });
    } catch {
      toast({
        title: "Kunne ikke kopiere",
        description: "Kopier manuelt fra adresselinjen.",
        variant: "destructive",
      });
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const showEmpty = !loading && rows.length === 0 && !statusFilter;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Tilbud"]}
      pageTitle="Tilbud / Drafts"
      pageSubtitle="Salgs-tilbud med betalingslenke (Task #451)"
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-3 mb-4">
        <KpiCard label="Utkast" value={String(stats.drafts)} accent={accent} testId="kpi-drafts" />
        <KpiCard label="Sendt" value={String(stats.sent)} accent={accent} testId="kpi-sent" />
        <KpiCard label="Akseptert" value={String(stats.accepted)} accent={ACCENTS.emerald ?? accent} testId="kpi-accepted" />
        <KpiCard
          label={t("tilbud.aapenVerdi")}
          value={formatCurrency(stats.valueOpen, "NOK")}
          accent={accent}
          testId="kpi-open-value"
        />
      </div>

      {showEmpty ? (
        <EmptyState
          {...getEmptyState("Tilbud")}
          primaryAction={{
            label: "Opprett tilbud",
            onClick: () => setShowNyOrdre(true),
            testId: "btn-empty-create-offer",
          }}
          testIdPrefix="empty-state-tilbud"
        />
      ) : (
        <Card
          title="Tilbud"
          subtitle={loading ? "Laster…" : `${total} totalt · viser ${rows.length}`}
          action={
            <button
              type="button"
              onClick={() => setShowNyOrdre(true)}
              className="text-[12px] bg-slate-900 text-white px-3 py-1 rounded hover:bg-slate-700"
              data-testid="btn-create-offer"
            >
              + Nytt tilbud
            </button>
          }
        >
          <div className="flex gap-2 mb-3">
            <select
              data-testid="select-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(0);
              }}
              className="px-2 py-1 border border-slate-200 rounded text-sm"
            >
              <option value="">Alle statuser</option>
              <option value="draft">Utkast</option>
              <option value="sent">Sendt</option>
              <option value="viewed">Sett</option>
              <option value="accepted">Akseptert</option>
              <option value="expired">Utløpt</option>
              <option value="cancelled">Kansellert</option>
              <option value="declined">Avvist</option>
            </select>
            {offersQ.isError && (
              <span className="text-xs self-center text-red-700" data-testid="text-offers-error">
                {(offersQ.error as Error).message}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="text-left py-2 px-2">Tilbud</th>
                  <th className="text-left px-2">Kunde</th>
                  <th className="text-left px-2">Org.nr</th>
                  <SortHeader
                    label="Beløp inkl. mva"
                    align="right"
                    column="totalIncVat"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onChange={onSortChange}
                  />
                  <SortHeader
                    label="Opprettet"
                    column="createdAt"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onChange={onSortChange}
                  />
                  <SortHeader
                    label="Utløper"
                    column="expiresAt"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onChange={onSortChange}
                  />
                  <th className="text-left px-2">Status</th>
                  <th className="text-left px-2">Handling</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r: SalesOfferRow) => {
                  const isConverted = !!r.convertedOrderId;
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-slate-50 hover:bg-slate-50 cursor-pointer"
                      onClick={() => setOpenId(r.id)}
                      data-testid={`row-offer-${r.id}`}
                    >
                      <td className="py-2 px-2 font-mono text-xs">{r.id.slice(0, 8)}…</td>
                      <td className="px-2 text-xs">
                        <div>{r.companyName ?? r.customerName ?? "—"}</div>
                        <div className="text-slate-400">{r.email ?? ""}</div>
                      </td>
                      <td className="px-2 font-mono text-xs">{r.orgNumber ?? "—"}</td>
                      <td className="px-2 text-right font-mono text-xs">
                        {formatCurrency(r.totalIncVatOre, r.currency ?? "NOK")}
                      </td>
                      <td className="px-2 text-xs">{fmtDate(r.createdAt)}</td>
                      <td className="px-2 text-xs">{fmtDate(r.expiresAt)}</td>
                      <td className="px-2">
                        <StatusPill tone={statusTone(r.status)}>{statusLabel(r.status)}</StatusPill>
                      </td>
                      <td className="px-2 flex gap-1" onClick={(e) => e.stopPropagation()}>
                        {r.status === "draft" && (
                          <button
                            data-testid={`button-send-${r.id}`}
                            onClick={() => onSend(r.id)}
                            disabled={sendM.isPending}
                            className="text-[11px] px-2 py-0.5 bg-blue-600 text-white rounded disabled:opacity-50"
                          >
                            Send
                          </button>
                        )}
                        {r.publicUrl && (
                          <button
                            data-testid={`button-copy-${r.id}`}
                            onClick={() => void onCopyLink(r.publicUrl!)}
                            className="text-[11px] px-2 py-0.5 border border-slate-200 rounded hover:bg-slate-50"
                          >
                            Kopier link
                          </button>
                        )}
                        {isConverted ? (
                          <a
                            data-testid={`link-see-order-${r.id}`}
                            href={`/admin/nettbutikk/ordre/${r.convertedOrderId}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-[11px] px-2 py-0.5 border border-emerald-200 bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100"
                          >
                            Se ordre →
                          </a>
                        ) : (
                          (r.status === "sent" || r.status === "viewed" || r.status === "accepted") && (
                            <button
                              data-testid={`button-convert-${r.id}`}
                              onClick={() => onConvert(r.id)}
                              disabled={convertM.isPending}
                              className="text-[11px] px-2 py-0.5 bg-green-600 text-white rounded disabled:opacity-50"
                            >
                              Til ordre
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && !loading && (
                  <tr>
                    <td colSpan={8} className="text-center py-6 text-slate-400 text-xs">
                      {"Ingen tilbud i denne visningen."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-3 mt-3 border-t border-slate-100 text-xs text-slate-500">
            <div data-testid="text-page-info">
              Side {page + 1} av {totalPages} · {total} totalt
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPage(Math.max(0, page - 1))}
                disabled={page === 0 || loading}
                className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-white"
                data-testid="btn-prev-page"
              >
                ← Forrige
              </button>
              <button
                type="button"
                onClick={() => setPage(Math.min(totalPages - 1, page + 1))}
                disabled={page >= totalPages - 1 || loading}
                className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-white"
                data-testid="btn-next-page"
              >
                Neste →
              </button>
            </div>
          </div>
        </Card>
      )}

      {openId && (
        <OfferDetaljDrawerOverlay offerId={openId} onClose={() => setOpenId(null)} />
      )}
      {showNyOrdre && <NyOrdreModalOverlay onClose={() => setShowNyOrdre(false)} />}
    </NerveShell>
  );
}
