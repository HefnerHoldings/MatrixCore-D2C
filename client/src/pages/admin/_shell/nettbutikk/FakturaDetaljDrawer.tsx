import { useMemo } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useEscClose } from "../shared/_shell";
import { formatHendelseTid, useFakturaHendelser } from "./fakturaHendelser";
import {
  useCompanyProfiles,
  usePlatformInvoice,
  type CompanyProfile,
  type PlatformInvoiceApi,
  type PlatformInvoiceLineApi,
} from "@/hooks/useAdminApi";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type FakturaRecord = {
  id: string;
  nr: string;
  periode: string;
  belop: string;
  status: "ok" | "warn" | "crit";
  statusLabel: string;
  forfall: string;
};

export type FakturaLinje = {
  beskrivelse: string;
  antall: number;
  pris: string;
  mva: string;
  sum: string;
};

export type FakturaPart = {
  navn: string;
  adresse1: string;
  adresse2: string;
  orgnr: string;
};

export type FakturaBetalingsInfo = {
  konto: string;
  bank: string;
};

// Avsender = MatrixCore som SaaS-leverandør. Plattform-info — ikke kunde-
// konfigurerbart, så holdes som konstant. Mottaker (kunde-firmaet) og
// betalings-info hentes fra `company_profiles` via `useFakturaParts()` slik at
// vi ikke hardkoder Ditt Produkt-data — fallback brukes hvis ingen
// company-profile finnes.
export const fakturaAvsender: FakturaPart = {
  navn: "MATRIXCORE AS",
  adresse1: "Akersgata 24",
  adresse2: "0158 Oslo, NO",
  orgnr: "Org.nr 918 332 410 MVA",
};

export const fakturaMottakerFallback: FakturaPart = {
  navn: "Kunde-firma",
  adresse1: "—",
  adresse2: "—",
  orgnr: "Org.nr —",
};

export const fakturaBetalingFallback: FakturaBetalingsInfo = {
  konto: "—",
  bank: "—",
};

function mapCompanyProfileToMottaker(p: CompanyProfile | null | undefined): FakturaPart {
  if (!p) return fakturaMottakerFallback;
  const navn = p.legalName?.trim() || p.name?.trim() || fakturaMottakerFallback.navn;
  const adresse1 = p.address?.trim() || fakturaMottakerFallback.adresse1;
  const postalParts = [p.postalCode?.trim(), p.city?.trim()].filter(Boolean).join(" ");
  const country = p.country?.trim();
  const adresse2 = postalParts
    ? country && country.toUpperCase() !== "NO"
      ? `${postalParts}, ${country.toUpperCase()}`
      : postalParts
    : fakturaMottakerFallback.adresse2;
  const orgRaw = p.orgNumber?.trim();
  const orgnr = orgRaw
    ? p.vatRegistered === false
      ? `Org.nr ${orgRaw}`
      : `Org.nr ${orgRaw} MVA`
    : fakturaMottakerFallback.orgnr;
  return { navn, adresse1, adresse2, orgnr };
}

function mapCompanyProfileToBetaling(p: CompanyProfile | null | undefined): FakturaBetalingsInfo {
  if (!p) return fakturaBetalingFallback;
  const konto = p.bankAccount?.trim() || p.iban?.trim() || fakturaBetalingFallback.konto;
  const bank = p.bic?.trim() || fakturaBetalingFallback.bank;
  return { konto, bank };
}

export function useFakturaParts(): {
  avsender: FakturaPart;
  mottaker: FakturaPart;
  betaling: FakturaBetalingsInfo;
} {
  const { data: profiles } = useCompanyProfiles();
  return useMemo(() => {
    const list = profiles ?? [];
    const def = list.find((p) => p.isDefault) ?? list[0] ?? null;
    return {
      avsender: fakturaAvsender,
      mottaker: mapCompanyProfileToMottaker(def),
      betaling: mapCompanyProfileToBetaling(def),
    };
  }, [profiles]);
}

// Task #2248 — mock-arrays fjernet. FakturaAbo, drawer og PDF leser nå fra
// `/api/admin/platform/invoices` via `usePlatformInvoices`/`usePlatformInvoice`
// (se `client/src/hooks/useAdminApi.ts`). `fakturaLinjerFor` og adapter-
// helpers nedenfor mapper API-data → eksisterende `FakturaRecord`/`FakturaLinje`-
// shape så UI-komponentene kan beholde samme markup.

const monthsNb = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];

function formatNorskDatoKort(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getUTCFullYear()}`;
}

function formatPeriodeLabel(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${monthsNb[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function formatOreSomKr(oer: number): string {
  // Task #2248 — bevar øre-presisjon: pricing for API-/e-post-overage
  // bruker 1–5 øre per enhet, så avrunding til hele kroner skjuler
  // faktiske beløp. Vis to desimaler når øre-restleddet er > 0.
  const kr = oer / 100;
  const harDesimaler = oer % 100 !== 0;
  const formatted = kr.toLocaleString("nb-NO", {
    minimumFractionDigits: harDesimaler ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `kr ${formatted}`;
}

const STATUS_TO_TONE: Record<PlatformInvoiceApi["status"], { tone: FakturaRecord["status"]; label: string }> = {
  draft: { tone: "warn", label: "Utkast" },
  issued: { tone: "warn", label: "Skyldig" },
  paid: { tone: "ok", label: "Betalt" },
  overdue: { tone: "crit", label: "Forfalt" },
  void: { tone: "ok", label: "Annullert" },
};

export function apiInvoiceToFakturaRecord(invoice: PlatformInvoiceApi): FakturaRecord {
  const tone = STATUS_TO_TONE[invoice.status] ?? STATUS_TO_TONE.issued;
  return {
    id: invoice.id,
    nr: invoice.invoiceNumber,
    periode: formatPeriodeLabel(invoice.periodStart),
    belop: formatOreSomKr(invoice.totalOre),
    status: tone.tone,
    statusLabel: tone.label,
    forfall: formatNorskDatoKort(invoice.dueAt ?? invoice.periodEnd),
  };
}

export function apiLinesToFakturaLinjer(lines: PlatformInvoiceLineApi[]): FakturaLinje[] {
  return lines.map((l) => ({
    beskrivelse: l.description,
    antall: l.quantity,
    pris: formatOreSomKr(l.unitPriceOre),
    mva: `${l.vatRate} %`,
    sum: formatOreSomKr(l.amountOre),
  }));
}

// Rene utility-funksjoner brukt av PDF-rendereren. parseBelopTallNok må
// fortsatt jobbe på "kr 18 400"-strengen vi bygger via `apiInvoiceToFakturaRecord`.
function parseBelopTallNok(belop: string): number {
  const tall = belop.replace(/[^\d]/g, "");
  return tall ? parseInt(tall, 10) : 0;
}

// Beholdt for bakoverkompatibilitet — bygger en plan-linje fra record når
// faktiske API-linjer ikke er tilgjengelige (placeholder-rendering).
export function fakturaLinjerFor(r: FakturaRecord): FakturaLinje[] {
  const total = parseBelopTallNok(r.belop);
  return [
    {
      beskrivelse: `MatrixCore-plan ${r.periode}`,
      antall: 1,
      pris: `kr ${total.toLocaleString("nb-NO").replace(/,/g, " ")}`,
      mva: "25 %",
      sum: `kr ${total.toLocaleString("nb-NO").replace(/,/g, " ")}`,
    },
  ];
}

// Tom placeholder-record brukt av standalone-mockup-previewen og som fallback
// når URL refererer en ukjent faktura.
export const placeholderFakturaRecord: FakturaRecord = {
  id: "",
  nr: "—",
  periode: "—",
  belop: "kr 0",
  status: "warn",
  statusLabel: "Mangler",
  forfall: "—",
};

const statusTone: Record<FakturaRecord["status"], string> = {
  ok: "text-emerald-600",
  warn: "text-amber-600",
  crit: "text-rose-600",
};

export function FakturaDetaljDrawerOverlay({
  onClose,
  record,
  lines,
}: {
  onClose: () => void;
  record?: FakturaRecord;
  lines?: FakturaLinje[];
}) {
  useEscClose(onClose);
  const { t } = useTranslation();
  const r = record ?? placeholderFakturaRecord;
  // Hent linjer fra API hvis vi har en faktura-id og kalleren ikke har sendt
  // dem inn allerede. Faller tilbake på `fakturaLinjerFor(r)` for placeholder.
  const detailQuery = usePlatformInvoice(lines ? null : r.id || null);
  const apiLines = detailQuery.data?.lines;
  const linjer = lines
    ?? (apiLines && apiLines.length > 0 ? apiLinesToFakturaLinjer(apiLines) : fakturaLinjerFor(r));
  const hendelser = useFakturaHendelser(r.nr);
  const translatedStatus = t(`invoices.dataLabel.${r.statusLabel}`, r.statusLabel);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-faktura-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-faktura-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-faktura-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="font-mono text-base font-semibold text-slate-900" data-testid="text-faktura-nr">{r.nr}</div>
            <div className={`text-[12px] mt-1 ${statusTone[r.status]}`}>{t("invoices.drawer.statusDueLine", { status: translatedStatus, due: r.forfall })}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">{t("common.close")}</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("adminPages.fakturaDetalj.sectionAmount")}</div>
            <div className="text-[28px] font-semibold text-slate-900 tabular-nums" data-testid="text-faktura-belop">{r.belop}</div>
          </section>

          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("adminPages.fakturaDetalj.sectionPeriod")}</div>
              <div className="text-[13px] text-slate-700">{r.periode}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("adminPages.fakturaDetalj.sectionDueDate")}</div>
              <div className="text-[13px] text-slate-700 font-mono">{r.forfall}</div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("adminPages.fakturaDetalj.sectionLines")}</div>
            <ul className="text-[12px] divide-y divide-slate-100 border border-slate-100 rounded-md">
              {linjer.map((l, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2" data-testid={`row-fakturalinje-${i}`}>
                  <span className="text-slate-600">{l.beskrivelse}</span>
                  <span className="font-semibold tabular-nums text-slate-800">{l.sum}</span>
                </li>
              ))}
            </ul>
          </section>

          <section data-testid="section-hendelser">
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("adminPages.fakturaDetalj.sectionEvents")}</div>
              <div className="text-[10px] text-slate-400 tabular-nums">{hendelser.length} {hendelser.length === 1 ? t("adminPages.fakturaDetalj.entries") : t("adminPages.fakturaDetalj.entriesPlural")}</div>
            </div>
            {hendelser.length === 0 ? (
              <div className="text-[12px] text-slate-500 border border-dashed border-slate-200 rounded-md px-3 py-3 bg-slate-50/60" data-testid="text-hendelser-tom">
                {t("adminPages.fakturaDetalj.noEvents")}
              </div>
            ) : (
              <ul className="text-[12px] divide-y divide-slate-100 border border-slate-100 rounded-md">
                {hendelser.map((h, i) => (
                  <li key={h.id} className="flex items-start gap-3 px-3 py-2.5" data-testid={`drawer-hendelse-${i}`}>
                    <span className="w-5 h-5 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center text-[11px] shrink-0 mt-0.5" aria-hidden>✓</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-slate-800">{h.tekst}</div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">{formatHendelseTid(h.tidspunkt)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          {r.id ? (
            <a
              href={`/api/admin/platform/invoices/${encodeURIComponent(r.id)}/pdf`}
              target="_blank"
              rel="noreferrer"
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700"
              data-testid="btn-last-pdf-drawer"
            >
              {t("invoices.drawer.pdfButton")}
            </a>
          ) : (
            <Link
              href={`/admin/p/FakturaPdfMal?nr=${encodeURIComponent(r.nr)}`}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700"
              data-testid="btn-last-pdf-drawer"
            >
              {t("invoices.drawer.pdfButton")}
            </Link>
          )}
          <button className="text-sm bg-cyan-600 text-white rounded-md px-3 py-1.5 hover:bg-cyan-700" data-testid="btn-betal-faktura">{t("adminPages.fakturaDetalj.payNow")}</button>
        </div>
      </div>
    </div>
  );
}

export default function FakturaDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <FakturaDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
