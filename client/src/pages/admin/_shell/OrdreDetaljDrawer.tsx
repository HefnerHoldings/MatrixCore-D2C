import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { useEscClose } from "./_shell";
import { ProductThumb } from "./_thumb";
import { ProduktDetaljDrawerOverlay, ProduktRecord, buildProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { loadOrderNotes, saveOrderNotes, nowHM, nowDateTime, nowTs } from "./_hubPersistence";
import { DemoRolleToggle, LaastForklaring, useDemoRolle } from "./_demoRolle";
import { useAdminMe } from "@/hooks/useAdminMe";
import {
  OrderNotFoundError,
  useOrderDetail,
  useOrderMargin,
  useCreateRefund,
  useRefreshOrderTracking,
  type RefundReason,
  type OrderDetailRateAtDate,
} from "@/hooks/useAdminApi";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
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

export type OrdreRecord = {
  id: string;
  /**
   * Task #804 — orders.id (UUID) når ordren er hentet fra databasen.
   * Drawer-en bruker dette for å hente ekte detaljer fra
   * /api/admin/orders/:id i stedet for å vise mock-data. Mangler for
   * standalone-page-en og demo-eksempler — da faller vi tilbake til mock.
   */
  dbId?: string;
  kunde: string;
  tid?: string;
  belop?: string;
  status?: string;
  initialer?: string;
  /** Task #829 — bokført regnskapsvaluta (orders.currency). */
  valuta?: string | null;
  /** Task #829 — valutaen kunden så i kassen (orders.display_currency). */
  visningsValuta?: string | null;
};

export type Linje = {
  /** Task #1092 — order_items.id; tilgjengelig når data er hentet fra DB. */
  id?: string;
  navn: string;
  antall: number;
  /** Task #1092 — enhetspris i øre (brukes i refusjons-modal). */
  unitPriceOre?: number;
  sum: string;
  /** Task #1561 — primær-bilde-URL for produktet (null hvis ingen). */
  bildeUrl?: string | null;
  /** Task #183 — snapshot-SKU fra order_items (null hvis ikke registrert). */
  sku?: string | null;
  /** Task #183 — pre-formatert enhetspris i kroner (f.eks. "kr 349,00"). */
  unitPrisFormatted?: string | null;
};
type Tidssteg = { tid: string; tekst: string; ferdig: boolean; kind?: "internal" | "carrier"; kilde?: string };
type Notat = { tekst: string; av: string; tid: string; id?: string; endret?: string; ts?: number };
export type Adresse = { gate: string; postnr: string; by: string; frakt: string };
export type Kontakt = { epost: string; tlf: string };
export type Betaling = { metode: string; ref: string };

export type OrdreDetalj = {
  linjer: Linje[];
  tidslinje: Tidssteg[];
  notater: Notat[];
  betaling: Betaling;
  adresse: Adresse;
  kontakt: Kontakt;
};

export const standardOrdreRecord: OrdreRecord = {
  id: "#RT-10847",
  kunde: "—",
  tid: "24 apr 2026 — 14:23",
  belop: "kr 1 890",
  status: "Betalt",
  initialer: "—",
};

const standardRecord = standardOrdreRecord;

// Oppslag for OrdreRecord (rad-info: kunde, beløp, status, tid). Dekker både
// standard-eksempelet (RT-10847) og alle ordrene som dukker opp i Ordre-listen,
// slik at Kvitterings-mockupen kan vise riktige kunder og totaler ved oppslag på
// URL-paramet `?ordre=`.
export const ordreOversiktByOrdre: Record<string, OrdreRecord> = {
  "#RT-10847": standardOrdreRecord,
  "#4892": { id: "#4892", kunde: "—",                tid: "24 apr 2026 — 14:23", belop: "kr 1 240", status: "Ny",        initialer: "—" },
  "#4891": { id: "#4891", kunde: "—",                tid: "24 apr 2026 — 14:17", belop: "kr 689",   status: "Ny",        initialer: "—" },
  "#4890": { id: "#4890", kunde: "—",                tid: "24 apr 2026 — 14:11", belop: "kr 2 480", status: "Behandles", initialer: "—" },
  "#4889": { id: "#4889", kunde: "Lars Pedersen",    tid: "24 apr 2026 — 14:03", belop: "kr 489",   status: "Behandles", initialer: "LP" },
  "#4888": { id: "#4888", kunde: "—",                tid: "24 apr 2026 — 13:54", belop: "kr 1 890", status: "Behandles", initialer: "—" },
  "#4887": { id: "#4887", kunde: "—",                tid: "24 apr 2026 — 13:37", belop: "kr 990",   status: "Sendt",     initialer: "—" },
  "#4886": { id: "#4886", kunde: "—",                tid: "24 apr 2026 — 13:14", belop: "kr 1 470", status: "Sendt",     initialer: "—" },
  "#4885": { id: "#4885", kunde: "Marte Lie",        tid: "24 apr 2026 — 12:18", belop: "kr 690",   status: "Sendt",     initialer: "ML" },
  "#4884": { id: "#4884", kunde: "Jonas Strand",     tid: "23 apr 2026 — 14:11", belop: "kr 1 180", status: "Levert",    initialer: "JS" },
  "#4883": { id: "#4883", kunde: "Camilla Berg",     tid: "21 apr 2026 — 11:02", belop: "kr 2 010", status: "Returnert", initialer: "CB" },
};

export const detaljerByOrdre: Record<string, OrdreDetalj> = {
  "#RT-10847": {
    linjer: [
      { navn: "Self-Tan Mousse Light", antall: 2, sum: "kr 698" },
      { navn: "Bronze Glow Drops",     antall: 1, sum: "kr 349" },
      { navn: "After-Sun Balm",        antall: 1, sum: "kr 489" },
    ],
    tidslinje: [
      { tid: "14:23", tekst: "Mottatt", ferdig: true },
      { tid: "14:24", tekst: "Betalt",  ferdig: true },
      { tid: "15:10", tekst: "Plukket", ferdig: true },
      { tid: "—",     tekst: "Sendt",   ferdig: false },
    ],
    notater: [
      { tekst: "«Kunden ba om ekstra innpakning — sett gavekort i pakken.»", av: "Demo-bruker", tid: "24 apr 14:48" },
    ],
    betaling: { metode: "Vipps", ref: "VPS-9F12" },
    adresse:  { gate: "Eksempelgata 1", postnr: "0184", by: "Oslo", frakt: "Posten — bedrift" },
    kontakt:  { epost: "anna.b@example.no", tlf: "+47 928 14 502" },
  },
  "#4892": {
    linjer: [
      { navn: "SPF50 Mineral",         antall: 1, sum: "kr 489" },
      { navn: "Self-Tan Mousse Light", antall: 1, sum: "kr 349" },
      { navn: "Tan Eraser Mitt",       antall: 1, sum: "kr 402" },
    ],
    tidslinje: [
      { tid: "i dag 10:48", tekst: "Mottatt", ferdig: true },
      { tid: "i dag 10:48", tekst: "Betalt",  ferdig: true },
      { tid: "—", tekst: "Plukket", ferdig: false },
      { tid: "—", tekst: "Sendt",   ferdig: false },
    ],
    notater: [
      { tekst: "Ny kunde — flagget for velkomstpakke i pakken.", av: "Demo-bruker", tid: "i dag 10:50" },
    ],
    betaling: { metode: "Vipps", ref: "VPS-A12F" },
    adresse:  { gate: "Tordenskiolds gate 4", postnr: "0160", by: "Oslo", frakt: "Posten — hjemlevering" },
    kontakt:  { epost: "anna.bergersen@gmail.com", tlf: "+47 928 14 502" },
  },
  "#4891": {
    linjer: [
      { navn: "Bronze Glow Drops", antall: 1, sum: "kr 349" },
      { navn: "After-Sun Balm",    antall: 1, sum: "kr 340" },
    ],
    tidslinje: [
      { tid: "i dag 10:42", tekst: "Mottatt", ferdig: true },
      { tid: "i dag 10:42", tekst: "Betalt",  ferdig: true },
      { tid: "—", tekst: "Plukket", ferdig: false },
      { tid: "—", tekst: "Sendt",   ferdig: false },
    ],
    notater: [],
    betaling: { metode: "Klarna", ref: "KLA-7821" },
    adresse:  { gate: "Bergensveien 22", postnr: "5003", by: "Bergen", frakt: "Posten — pakke i postkasse" },
    kontakt:  { epost: "marius.olsen@hotmail.no", tlf: "+47 415 22 901" },
  },
  "#4890": {
    linjer: [
      { navn: "Self-Tan Mousse Light", antall: 2, sum: "kr 698" },
      { navn: "SPF50 Mineral",         antall: 1, sum: "kr 489" },
      { navn: "Bronze Glow Drops",     antall: 1, sum: "kr 349" },
      { navn: "After-Sun Balm",        antall: 1, sum: "kr 489" },
      { navn: "Tinted Moisturizer",    antall: 1, sum: "kr 455" },
    ],
    tidslinje: [
      { tid: "i dag 10:36", tekst: "Mottatt", ferdig: true },
      { tid: "i dag 10:36", tekst: "Betalt",  ferdig: true },
      { tid: "i dag 11:02", tekst: "Plukket", ferdig: true },
      { tid: "—", tekst: "Sendt", ferdig: false },
    ],
    notater: [
      { tekst: "Stor ordre — pakk i to esker for å unngå skade på pumpe.", av: "Demo-bruker", tid: "i dag 11:05" },
    ],
    betaling: { metode: "Vipps", ref: "VPS-B991" },
    adresse:  { gate: "Sjøgata 18", postnr: "9008", by: "Tromsø", frakt: "PostNord — næringspakke" },
    kontakt:  { epost: "ingrid.h@royaltan.no", tlf: "+47 906 71 044" },
  },
  "#4889": {
    linjer: [
      { navn: "After-Sun Balm", antall: 1, sum: "kr 489" },
    ],
    tidslinje: [
      { tid: "i dag 10:28", tekst: "Mottatt", ferdig: true },
      { tid: "i dag 10:29", tekst: "Betalt",  ferdig: true },
      { tid: "i dag 10:55", tekst: "Plukket", ferdig: true },
      { tid: "—", tekst: "Sendt", ferdig: false },
    ],
    notater: [],
    betaling: { metode: "Kort (Visa)", ref: "VIS-5544" },
    adresse:  { gate: "Skippergata 7", postnr: "4006", by: "Stavanger", frakt: "Posten — pakkeboks" },
    kontakt:  { epost: "lars.pedersen@outlook.com", tlf: "+47 922 17 388" },
  },
  "#4888": {
    linjer: [
      { navn: "Spray Tan Original",    antall: 1, sum: "kr 790" },
      { navn: "Self-Tan Mousse Light", antall: 1, sum: "kr 349" },
      { navn: "Bronze Glow Drops",     antall: 1, sum: "kr 349" },
      { navn: "Tinted Moisturizer",    antall: 1, sum: "kr 402" },
    ],
    tidslinje: [
      { tid: "i dag 10:20", tekst: "Mottatt", ferdig: true },
      { tid: "i dag 10:20", tekst: "Betalt",  ferdig: true },
      { tid: "i dag 11:14", tekst: "Plukket", ferdig: true },
      { tid: "—", tekst: "Sendt", ferdig: false },
    ],
    notater: [
      { tekst: "Bedriftsordre — vedlegg PDF-faktura ved utsending.", av: "Demo-bruker", tid: "i dag 10:33" },
    ],
    betaling: { metode: "Faktura (14 dager)", ref: "FAK-22188" },
    adresse:  { gate: "Karl Johans gate 9", postnr: "0154", by: "Oslo", frakt: "Bring — bedrift" },
    kontakt:  { epost: "kari@nordmanngruppen.no", tlf: "+47 22 99 11 02" },
  },
  "#4887": {
    linjer: [
      { navn: "Bronze Glow Drops", antall: 1, sum: "kr 349" },
      { navn: "Solskin Oil",       antall: 1, sum: "kr 641" },
    ],
    tidslinje: [
      { tid: "i dag 09:55", tekst: "Mottatt", ferdig: true },
      { tid: "i dag 09:56", tekst: "Betalt",  ferdig: true },
      { tid: "i dag 10:30", tekst: "Plukket", ferdig: true },
      { tid: "i dag 11:48", tekst: "Sendt",   ferdig: true },
    ],
    notater: [
      { tekst: "Send sporings-SMS når PostNord scanner pakken.", av: "Demo-bruker", tid: "i dag 11:50" },
    ],
    betaling: { metode: "Vipps", ref: "VPS-CC04" },
    adresse:  { gate: "Vågsgaten 14", postnr: "5003", by: "Bergen", frakt: "PostNord — pakke til døra" },
    kontakt:  { epost: "solveig.eide@gmail.com", tlf: "+47 938 10 277" },
  },
  "#4886": {
    linjer: [
      { navn: "Self-Tan Mousse Light", antall: 1, sum: "kr 349" },
      { navn: "Tinted Moisturizer",    antall: 1, sum: "kr 590" },
      { navn: "After-Sun Balm",        antall: 1, sum: "kr 531" },
    ],
    tidslinje: [
      { tid: "i dag 09:32", tekst: "Mottatt", ferdig: true },
      { tid: "i dag 09:33", tekst: "Betalt",  ferdig: true },
      { tid: "i dag 10:11", tekst: "Plukket", ferdig: true },
      { tid: "i dag 11:24", tekst: "Sendt",   ferdig: true },
    ],
    notater: [],
    betaling: { metode: "Vipps", ref: "VPS-D102" },
    adresse:  { gate: "Strømsveien 88", postnr: "2010", by: "Strømmen", frakt: "Posten — hjemlevering" },
    kontakt:  { epost: "henrik.vatn@royaltan.no", tlf: "+47 911 02 718" },
  },
  "#4885": {
    linjer: [
      { navn: "Spray Tan Original", antall: 1, sum: "kr 690" },
    ],
    tidslinje: [
      { tid: "i dag 08:40", tekst: "Mottatt", ferdig: true },
      { tid: "i dag 08:40", tekst: "Betalt",  ferdig: true },
      { tid: "i dag 09:50", tekst: "Plukket", ferdig: true },
      { tid: "i dag 10:55", tekst: "Sendt",   ferdig: true },
    ],
    notater: [
      { tekst: "Kunden vil ha pakken i postkasse — ingen signatur.", av: "Marte Lie", tid: "i dag 08:42" },
    ],
    betaling: { metode: "Klarna", ref: "KLA-7912" },
    adresse:  { gate: "Møllergata 33", postnr: "0179", by: "Oslo", frakt: "Posten — uten signatur" },
    kontakt:  { epost: "marte.lie@gmail.com", tlf: "+47 932 88 401" },
  },
  "#4884": {
    linjer: [
      { navn: "After-Sun Balm",     antall: 1, sum: "kr 489" },
      { navn: "Self-Tan Mousse Light", antall: 1, sum: "kr 691" },
    ],
    tidslinje: [
      { tid: "i går 14:11", tekst: "Mottatt", ferdig: true },
      { tid: "i går 14:11", tekst: "Betalt",  ferdig: true },
      { tid: "i går 16:02", tekst: "Plukket", ferdig: true },
      { tid: "i går 17:48", tekst: "Sendt",   ferdig: true },
      { tid: "i dag 09:14", tekst: "Levert",  ferdig: true },
    ],
    notater: [],
    betaling: { metode: "Vipps", ref: "VPS-E518" },
    adresse:  { gate: "Stavanger torg 2", postnr: "4006", by: "Stavanger", frakt: "PostNord — levert i postkasse" },
    kontakt:  { epost: "jonas.strand@gmail.com", tlf: "+47 416 27 880" },
  },
  "#4883": {
    linjer: [
      { navn: "SPF50 Mineral",         antall: 2, sum: "kr 978" },
      { navn: "Self-Tan Mousse Light", antall: 1, sum: "kr 349" },
      { navn: "After-Sun Balm",        antall: 1, sum: "kr 489" },
      { navn: "Tinted Moisturizer",    antall: 1, sum: "kr 194" },
    ],
    tidslinje: [
      { tid: "for 3 d 11:02", tekst: "Mottatt", ferdig: true },
      { tid: "for 3 d 11:02", tekst: "Betalt",  ferdig: true },
      { tid: "for 3 d 14:18", tekst: "Plukket", ferdig: true },
      { tid: "for 3 d 16:30", tekst: "Sendt",   ferdig: true },
      { tid: "i går 09:20",   tekst: "Retur registrert", ferdig: true },
    ],
    notater: [
      { tekst: "SPF50 Mineral kom skadet — refusjon RET-1042 åpnet.", av: "Demo-bruker", tid: "i går 10:05" },
    ],
    betaling: { metode: "Vipps (delvis refundert)", ref: "VPS-F701" },
    adresse:  { gate: "Nordnesgaten 11", postnr: "5005", by: "Bergen", frakt: "Bring — returnert" },
    kontakt:  { epost: "camilla.berg@hotmail.no", tlf: "+47 988 02 145" },
  },
};

function statusToneClass(status?: string) {
  switch (status) {
    case "Ny":        return "bg-blue-50 text-blue-700";
    case "Behandles": return "bg-amber-50 text-amber-700";
    case "Sendt":     return "bg-emerald-50 text-emerald-700";
    case "Levert":    return "bg-slate-100 text-slate-700";
    case "Returnert": return "bg-rose-50 text-rose-700";
    case "Betalt":    return "bg-emerald-50 text-emerald-700";
    default:          return "bg-emerald-50 text-emerald-700";
  }
}

function initialer(navn: string) {
  return navn
    .split(" ")
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function hash(str: string) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function fallbackDetalj(r: OrdreRecord): OrdreDetalj {
  const fallbackLinjer: Linje[] = [
    { navn: "Self-Tan Mousse Light", antall: 1, sum: "kr 349" },
    { navn: "After-Sun Balm",        antall: 1, sum: "kr 489" },
  ];
  const status = r.status ?? "Betalt";
  const tidslinje: Tidssteg[] = [
    { tid: r.tid ?? "i dag",        tekst: "Mottatt", ferdig: true },
    { tid: r.tid ?? "i dag",        tekst: "Betalt",  ferdig: true },
    { tid: status === "Ny" ? "—" : "i dag", tekst: "Plukket", ferdig: status !== "Ny" },
    { tid: status === "Sendt" || status === "Levert" || status === "Returnert" ? "i dag" : "—", tekst: "Sendt", ferdig: status === "Sendt" || status === "Levert" || status === "Returnert" },
  ];
  if (status === "Levert" || status === "Returnert") {
    tidslinje.push({ tid: "i går", tekst: status === "Returnert" ? "Retur registrert" : "Levert", ferdig: true });
  }
  const slugNavn = r.kunde.toLowerCase().replace(/\s+/g, ".").replace(/[^a-z.]/g, "");
  const tlfRest = (1000000 + (hash(r.kunde) % 9000000)).toString();
  return {
    linjer: fallbackLinjer,
    tidslinje,
    notater: [],
    betaling: { metode: "Vipps", ref: `VPS-${(hash(r.id) % 9999).toString().padStart(4, "0")}` },
    adresse:  { gate: "Eksempelgata 1", postnr: "0184", by: "Oslo", frakt: "Posten — pakke til døra" },
    kontakt:  { epost: `${slugNavn}@example.no`, tlf: `+47 ${tlfRest.slice(0, 3)} ${tlfRest.slice(3, 5)} ${tlfRest.slice(5, 7)}` },
  };
}

export function OrdreDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: OrdreRecord }) {
  useEscClose(onClose);
  const { t } = useTranslation();
  const r: OrdreRecord = record ?? standardRecord;
  const init = r.initialer ?? initialer(r.kunde);
  const tidLinje = r.tid ? `${r.tid} — Royal Tan AS` : `${standardRecord.tid} — Royal Tan AS`;

  // Task #804 — hent ekte ordre-detaljer fra DB når dbId (orders.id) er
  // tilgjengelig. Mock-fallback brukes BARE i to scenarier (begge med
  // synlig "Demo-data"-badge):
  //   1) dbId mangler (standalone-page, KvitteringMal-prefiks-oppslag,
  //      demo-eksempler — det finnes ingen DB-rad å slå opp), eller
  //   2) serveren bekreftet 404 for denne id-en.
  // Loading og andre feil (500/nettverk) viser nøytrale tilstander
  // (skeleton/feilbanner) i stedet for å maskere problemet med mock-rader.
  const detailQ = useOrderDetail(r.dbId ?? null);
  const fallbackDetail = useMemo<OrdreDetalj>(
    () => detaljerByOrdre[r.id] ?? fallbackDetalj(r),
    [r],
  );
  // Tom placeholder for loading/error-tilstander når vi har dbId men
  // enda ikke ekte data. Renderer "—"-felter slik at brukeren skjønner
  // at innholdet ikke er klart, uten å låne mock-rader.
  const tomDetalj = useMemo<OrdreDetalj>(
    () => ({
      linjer: [],
      tidslinje: [],
      notater: [],
      betaling: { metode: "—", ref: "—" },
      adresse: { gate: "—", postnr: "—", by: "—", frakt: "—" },
      kontakt: { epost: "—", tlf: "—" },
    }),
    [],
  );
  // Task #1600 — Produkt-drawer kan åpnes fra linje-thumbnail. Vi har bare
  // navnet fra OrderDetailLine, så vi bruker det både som id og sku.
  const linjeNavn = useMemo(() => {
    return new Set((detailQ.data?.linjer ?? []).map((l) => l.navn).filter(Boolean));
  }, [detailQ.data]);
  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    if (!linjeNavn.has(id)) return null;
    return buildProduktRecord({ id, navn: id, sku: id });
  }, [linjeNavn]);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);
  const erEkteData = !!r.dbId && detailQ.isSuccess && !!detailQ.data;
  const erIkkeFunnet = detailQ.error instanceof OrderNotFoundError;
  // Demo-fallback aktiveres KUN i de to scenariene over.
  const erDemoData = !r.dbId || erIkkeFunnet;
  // Loading-skjelett: vi har dbId og venter på første respons.
  const erLasterEkte = !!r.dbId && detailQ.isLoading && !detailQ.data;
  // Hentefeil som IKKE er 404: vis feilbanner. Behold cachet svar hvis
  // det finnes (refetch som feiler), ellers nøytral tom visning.
  const erHentefeil = !!r.dbId && !!detailQ.error && !erIkkeFunnet;
  const detalj: OrdreDetalj = erEkteData
    ? {
        linjer: detailQ.data!.linjer.map((l) => ({
          id: l.id,
          navn: l.navn,
          antall: l.antall,
          unitPriceOre: l.unitPriceOre,
          sum: l.sum,
          bildeUrl: l.bildeUrl ?? null,
          sku: l.sku ?? null,
          unitPrisFormatted: l.unitPrisFormatted ?? null,
        })),
        tidslinje: detailQ.data!.tidslinje,
        // Notater hentes/lagres separat via loadOrderNotes/saveOrderNotes;
        // start tom og la persistens-effekten under fylle inn.
        notater: [],
        betaling: detailQ.data!.betaling,
        adresse: detailQ.data!.adresse,
        kontakt: detailQ.data!.kontakt,
      }
    : erDemoData
    ? fallbackDetail
    : tomDetalj;
  const refusjonNotat = r.status === "Returnert"
    ? t("orders.detail.notes.refundNote")
    : null;

  // Brukerlagrede notater per ordre-id (synkes mot serveren slik at andre
  // brukere ser samme notater når de åpner ordren).
  const { user: innloggetBruker } = useAdminMe();
  const NAVAERENDE_BRUKER = innloggetBruker?.name ?? "—";
  const [demoRolle] = useDemoRolle();
  const ER_ADMIN = demoRolle === "admin";
  const [notater, setNotater] = useState<Notat[]>([]);
  const [utkast, setUtkast] = useState("");
  const [sistLagret, setSistLagret] = useState<string | null>(null);
  const [lagringsFeil, setLagringsFeil] = useState<string | null>(null);
  const [redigerer, setRedigerer] = useState<string | null>(null);
  const [redigerUtkast, setRedigerUtkast] = useState("");
  const [bekreftSlett, setBekreftSlett] = useState<string | null>(null);
  // Task #1092 — refusjons-modal (linje-velger). Åpnes via "Refunder"-knappen
  // i footer-en. Kun aktiv når vi har ekte data fra DB (orderItem-id-er).
  const [refusjonAapen, setRefusjonAapen] = useState(false);

  useEffect(() => {
    let avbrutt = false;
    const seed: Notat[] = detalj.notater.map((n, i) => ({ ...n, id: `seed-${i}` }));
    setNotater(seed);
    setUtkast("");
    setSistLagret(null);
    setLagringsFeil(null);
    setRedigerer(null);
    setRedigerUtkast("");
    setBekreftSlett(null);
    // Foretrekk DB-UUID når den finnes; behold display-id som legacy-nøkkel
    // slik at notater skrevet før task #956 fortsatt vises (og migreres).
    const notatNøkkel = r.dbId ?? r.id;
    loadOrderNotes(notatNøkkel, r.id).then((lagret) => {
      if (avbrutt) return;
      if (lagret && lagret.length > 0) {
        setNotater(lagret as Notat[]);
      } else {
        setNotater(seed);
      }
    });
    return () => {
      avbrutt = true;
    };
    // detalj.notater er stabil per r.id/r.dbId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id, r.dbId]);

  const persisterNotater = async (oppdatert: Notat[]): Promise<boolean> => {
    const ok = await saveOrderNotes(r.dbId ?? r.id, oppdatert);
    if (!ok) {
      setLagringsFeil(t("orders.detail.notes.saveError"));
      return false;
    }
    setLagringsFeil(null);
    setNotater(oppdatert);
    setSistLagret(nowHM());
    return true;
  };

  const lagreNotat = async () => {
    const tekst = utkast.trim();
    if (!tekst) return;
    const nytt: Notat = {
      id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tekst,
      av: NAVAERENDE_BRUKER,
      tid: nowDateTime(),
      ts: nowTs(),
    };
    if (!(await persisterNotater([...notater, nytt]))) return;
    setUtkast("");
  };

  const startRediger = (id: string, tekst: string) => {
    setRedigerer(id);
    setRedigerUtkast(tekst);
    setBekreftSlett(null);
  };

  const avbrytRediger = () => {
    setRedigerer(null);
    setRedigerUtkast("");
  };

  const lagreRediger = async (id: string) => {
    const tekst = redigerUtkast.trim();
    if (!tekst) return;
    const oppdatert = notater.map((n) =>
      n.id === id ? { ...n, tekst, endret: nowHM() } : n
    );
    if (!(await persisterNotater(oppdatert))) return;
    avbrytRediger();
  };

  const slettNotat = async (id: string) => {
    const oppdatert = notater.filter((n) => n.id !== id);
    if (!(await persisterNotater(oppdatert))) return;
    setBekreftSlett(null);
  };

  const kanRedigere = (n: Notat) => ER_ADMIN || n.av === NAVAERENDE_BRUKER;
  const tidslinjeNotater = notater.filter((n) => n.av === NAVAERENDE_BRUKER);

  // Task #955 — del opp tidslinjen i interne milepæler og carrier-sporing slik
  // at lange tracking-lister ikke drukner Mottatt/Betalt/Sendt/Levert.
  const interneSteg = detalj.tidslinje.filter((t) => (t.kind ?? "internal") === "internal");
  const carrierSteg = detalj.tidslinje.filter((t) => t.kind === "carrier");
  const carrierKilde = carrierSteg.find((t) => !!t.kilde)?.kilde ?? null;
  const SYNLIGE_CARRIER = 3;
  const [carrierUtvidet, setCarrierUtvidet] = useState(false);
  useEffect(() => {
    setCarrierUtvidet(false);
  }, [r.id]);
  const synligeCarrier = carrierUtvidet ? carrierSteg : carrierSteg.slice(0, SYNLIGE_CARRIER);
  const skjulteCarrier = Math.max(0, carrierSteg.length - synligeCarrier.length);

  // Task #1568 — manuell carrier-poll. Knappen er kun aktiv når vi har
  // ekte DB-data (ikke demo) og når sporing er synlig. Backend rate-
  // limiter pr. shipment (60 sek) og returnerer 429 — vi viser
  // melding inline.
  const refreshTracking = useRefreshOrderTracking(r.dbId ?? null);
  const [trackingMelding, setTrackingMelding] = useState<{
    tone: "ok" | "info" | "feil";
    tekst: string;
  } | null>(null);
  // Task #1713 — lokal override av lastPolledAt etter manuell poll, slik at
  // "Sist hentet for X min siden"-indikatoren oppdateres umiddelbart uten å
  // måtte vente på at TanStack-invalideringen returnerer ny ordre-detalj.
  const [manuellPolledAt, setManuellPolledAt] = useState<string | null>(null);
  useEffect(() => {
    setTrackingMelding(null);
    setManuellPolledAt(null);
  }, [r.id]);
  // "Tikk" hvert 30. sekund slik at relativ-tid reflekterer at det går tid
  // selv om bruker holder drawer-en åpen.
  const [, setNuTikk] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNuTikk((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
  // Vis nyeste av manuell og server-rapportert poll. Bruker vi ren `??`
  // får manuell override permanent forrang, og en automatisk batch-poll som
  // skjer etter manuell poll vil ikke bli reflektert. Maks-valg sikrer at
  // server-data alltid kan ta over når den er ferskere.
  const sistPolledIso = (() => {
    const a = manuellPolledAt ? Date.parse(manuellPolledAt) : NaN;
    const b = detailQ.data?.lastPolledAt ? Date.parse(detailQ.data.lastPolledAt) : NaN;
    const aOk = Number.isFinite(a);
    const bOk = Number.isFinite(b);
    if (aOk && bOk) return a >= b ? manuellPolledAt! : detailQ.data!.lastPolledAt!;
    if (aOk) return manuellPolledAt!;
    if (bOk) return detailQ.data!.lastPolledAt!;
    return null;
  })();
  const sistPolledTekst = (() => {
    if (!sistPolledIso) return null;
    const ts = Date.parse(sistPolledIso);
    if (!Number.isFinite(ts)) return null;
    const diffMs = Date.now() - ts;
    if (diffMs < 0) return "Sist hentet nå nettopp";
    const sek = Math.floor(diffMs / 1000);
    if (sek < 45) return "Sist hentet nå nettopp";
    const min = Math.floor(sek / 60);
    if (min < 60) return `Sist hentet for ${min} min siden`;
    const tim = Math.floor(min / 60);
    if (tim < 24) return `Sist hentet for ${tim} ${tim === 1 ? "time" : "timer"} siden`;
    const dgn = Math.floor(tim / 24);
    return `Sist hentet for ${dgn} ${dgn === 1 ? "dag" : "dager"} siden`;
  })();
  const sistPolledAbsolutt = (() => {
    if (!sistPolledIso) return null;
    const d = new Date(sistPolledIso);
    if (Number.isNaN(d.getTime())) return null;
    try {
      return new Intl.DateTimeFormat("nb-NO", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(d);
    } catch {
      return d.toISOString();
    }
  })();
  const trackingKnappAktiv = !!r.dbId && !erDemoData && carrierSteg.length > 0 && !refreshTracking.isPending;
  const oppdaterSporing = async () => {
    if (!r.dbId) return;
    setTrackingMelding(null);
    try {
      const resp = await refreshTracking.mutateAsync();
      // Task #1713 — selv om carrier-API-et feilet (resp.ok=false) har vi
      // gjort et reelt poll-forsøk; vi flytter likevel ikke "Sist hentet"-
      // stempelet siden det skal speile vellykkede poller. Sett bare ved ok.
      if (resp.ok && resp.polledAt) {
        setManuellPolledAt(resp.polledAt);
      }
      if (!resp.ok) {
        setTrackingMelding({
          tone: "feil",
          tekst: resp.error
            ? t("ordreDetaljDrawer.kunneIkkeNaaTransportoerResperror", { resperror: resp.error })
            : "Kunne ikke nå transportør",
        });
        return;
      }
      if (resp.newEvents > 0) {
        setTrackingMelding({
          tone: "ok",
          tekst: `${resp.newEvents} ${resp.newEvents === 1 ? "ny hendelse" : "nye hendelser"} hentet`,
        });
      } else {
        setTrackingMelding({ tone: "info", tekst: "Ingen nye hendelser hos transportør ennå" });
      }
    } catch (err: unknown) {
      const msg = String((err as Error)?.message ?? err);
      // Backend sender 429 ved cooldown — vi ekstraherer en lesbar
      // melding uten å avsløre rå feil-tekster i UI-en.
      if (/429/.test(msg) || /retryAfter/i.test(msg)) {
        setTrackingMelding({
          tone: "info",
          tekst: "Sporing ble nettopp oppdatert — vent et minutt før neste forsøk",
        });
      } else {
        setTrackingMelding({ tone: "feil", tekst: "Kunne ikke oppdatere sporing" });
      }
    }
  };

  const orderIdForMargin = r.id.startsWith("#") ? r.id.slice(1) : r.id;
  const marginQ = useOrderMargin(orderIdForMargin);
  const margin = marginQ.data;
  const marginValue = marginQ.isLoading
    ? "—"
    : margin?.available && margin.marginPercent !== null
    ? `${margin.marginPercent.toFixed(1)} %`
    : "—";
  const marginSub = marginQ.isLoading
    ? t("orders.detail.payment.marginLoading")
    : marginQ.isError
    ? t("orders.detail.payment.marginError")
    : margin?.available
    ? t("orders.detail.payment.marginSub", {
        revenue: (margin.revenueOre / 100).toLocaleString("nb-NO", { maximumFractionDigits: 0 }),
        cogs: (margin.cogsOre / 100).toLocaleString("nb-NO", { maximumFractionDigits: 0 }),
      })
    : t("orders.detail.payment.marginNotRegistered");

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-ordre-detalj">
      <DemoRolleToggle navaerendeBruker={NAVAERENDE_BRUKER} />
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-ordre-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-ordre-detalj">
        <div className="px-6 py-4 border-b border-slate-200">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <div className="text-base font-semibold text-slate-900 font-mono" data-testid="text-ordre-nr">{t("orders.detail.orderLabel", { id: r.id })}</div>
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${statusToneClass(r.status)}`} data-testid="status-ordre">{r.status ?? "Betalt"}</span>
                {erDemoData && (
                  <span
                    className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300"
                    title={r.dbId ? t("orders.detail.demoTooltipMissingDb") : t("orders.detail.demoTooltipStandalone")}
                    data-testid="badge-demo-data"
                  >
                    {t("orders.detail.demoBadge")}
                  </span>
                )}
              </div>
              <div className="text-[12px] text-slate-500 mt-1">{tidLinje}</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">{t("orders.detail.footer.close")}</button>
          </div>
          <div className="mt-3 flex items-center gap-3 p-3 rounded-md bg-slate-50 border border-slate-200">
            <div className="w-8 h-8 rounded-full bg-amber-100 grid place-items-center text-amber-700 text-xs font-semibold">{init}</div>
            <div className="flex-1">
              <div className="text-sm font-medium text-slate-800" data-testid="text-kunde">{r.kunde}</div>
              <div className="text-[11px] text-slate-500" data-testid="text-kontakt">{detalj.kontakt.epost} — {detalj.kontakt.tlf}</div>
            </div>
            <button className="text-[11px] text-slate-600 hover:underline" data-testid="link-kunde360">{t("orders.detail.viewCustomer360")}</button>
          </div>
          {erLasterEkte && (
            <div
              className="mt-3 p-3 rounded-md bg-slate-50 border border-slate-200 flex items-center gap-3"
              data-testid="banner-laster"
            >
              <div className="w-3 h-3 rounded-full border-2 border-slate-300 border-t-slate-600 animate-spin" />
              <div className="text-[12px] text-slate-700">
                {t("orders.detail.loadingBanner")}
              </div>
            </div>
          )}
          {erHentefeil && (
            <div
              className="mt-3 p-3 rounded-md bg-rose-50 border border-rose-200 flex items-start justify-between gap-3"
              data-testid="banner-hentefeil"
            >
              <div className="text-[12px] text-rose-800">
                <div className="font-semibold">{t("orders.detail.errorBanner.title")}</div>
                <div className="text-rose-700 mt-0.5">
                  {t("orders.detail.errorBanner.subtitle")}
                </div>
              </div>
              <button
                onClick={() => detailQ.refetch()}
                className="text-[11px] font-medium px-2 py-1 rounded border border-rose-300 text-rose-800 hover:bg-rose-100"
                data-testid="btn-prov-igjen"
              >
                {t("orders.detail.errorBanner.retry")}
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("orders.detail.sections.lines")}</div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {detalj.linjer.length === 0 ? (
                <li className="px-3 py-3 text-[12px] text-slate-500" data-testid="row-linje-tom">
                  {erLasterEkte
                    ? t("orders.detail.lines.loading")
                    : erHentefeil
                    ? t("orders.detail.lines.error")
                    : t("orders.detail.lines.none")}
                </li>
              ) : (
                detalj.linjer.map((l, i) => (
                  <li key={i} className="flex items-center justify-between px-3 py-2.5 gap-3" data-testid={`row-linje-${i}`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <ProductThumb
                        url={l.bildeUrl}
                        name={l.navn}
                        fallbackKey={l.navn}
                        size="w-10 h-10"
                        testIdPrefix="linje"
                        testIdSuffix={String(i)}
                        onActivate={() => setValgtProdukt(buildProduktRecord({ id: l.navn, navn: l.navn, sku: l.navn }), l.navn)}
                      />
                      <div className="min-w-0">
                        <div className="text-sm text-slate-800 truncate" data-testid={`text-linje-navn-${i}`}>{l.navn}</div>
                        {/* Task #183 — SKU og enhetspris pr. linje slik at admin/CS ser
                            den eksakte produktmiksen (variabler/multi-SKU), ikke bare
                            navnet og linjetotalen. */}
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                          <span data-testid={`text-linje-antall-${i}`}>{t("orders.detail.lines.qtyUnit", { count: l.antall })}</span>
                          {l.sku && (
                            <span className="font-mono text-slate-400" data-testid={`text-linje-sku-${i}`}>SKU {l.sku}</span>
                          )}
                          {l.unitPrisFormatted && (
                            <span className="tabular-nums text-slate-500" data-testid={`text-linje-enhetspris-${i}`}>
                              {l.unitPrisFormatted} / stk
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-sm font-semibold tabular-nums shrink-0" data-testid={`text-linje-sum-${i}`}>{l.sum}</div>
                  </li>
                ))
              )}
            </ul>
          </section>

          <div className="grid grid-cols-2 gap-4">
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("orders.detail.sections.payment")}</div>
              <div className="rounded-md border border-slate-200 p-3 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">{t("orders.detail.payment.method")}</span><span className="font-medium text-slate-800" data-testid="text-betalingsmetode">{detalj.betaling.metode}</span></div>
                <div className="flex justify-between mt-1">
                  <span className="text-slate-500">{t("orders.detail.payment.sum")}</span>
                  <span className="font-semibold tabular-nums" data-testid="text-belop">
                    {/* Task #183 — når vi har ekte order_items fra DB, beregner vi
                        sum-fra-linjer (qty × unitPriceOre) i stedet for å vise
                        orders.order_value-snapshotet fra rad-info. Det fanger
                        opp variabler/multi-SKU-ordrer der totalbeløpet alene
                        ikke avslører produktmiksen. */}
                    {(() => {
                      // Task #183 — bruk linjedata-summen når vi har ekte
                      // order_items (også for kr 0-ordrer slik som rene
                      // gavekort-/kampanje-ordrer). Faller tilbake til
                      // ordre-totalen fra rad-info når linjer mangler.
                      if (erEkteData && detalj.linjer.length > 0) {
                        const sumOre = detalj.linjer.reduce(
                          (acc, l) => acc + (l.unitPriceOre ?? 0) * l.antall,
                          0,
                        );
                        return `kr ${(sumOre / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                      }
                      return r.belop ?? "kr 1 890";
                    })()}
                    <span className="ml-1 text-[11px] font-normal text-slate-500" data-testid="text-belop-valuta">
                      {(r.valuta ?? "NOK").toUpperCase()}
                    </span>
                  </span>
                </div>
                {r.visningsValuta && r.visningsValuta.toUpperCase() !== (r.valuta ?? "NOK").toUpperCase() && (
                  <div className="flex justify-between mt-1" data-testid="row-belop-visning">
                    <span className="text-slate-500">{t("orders.detail.payment.displayedAtCheckout")}</span>
                    <span className="text-[12px] text-slate-600 tabular-nums" data-testid="text-belop-visning">
                      {r.visningsValuta.toUpperCase()}
                    </span>
                  </div>
                )}
                {/* Task #1438 — kurs aktiv på ordrens createdAt for orderCurrency → displayCurrency. */}
                {erEkteData && detailQ.data?.kursPaaOrdreDato && (() => {
                  const k = detailQ.data!.kursPaaOrdreDato!;
                  const histParams = new URLSearchParams({
                    base: k.base,
                    quote: k.quote,
                    from: k.effectiveDate,
                    to: k.effectiveDate,
                    highlight: k.rateId,
                  }).toString();
                  return (
                    <div className="mt-1" data-testid="row-kurs-paa-ordre-dato">
                      <div className="flex justify-between">
                        <span className="text-slate-500">{t("orders.detail.payment.rateOnDate")}</span>
                        <span className="text-[12px] text-slate-700 tabular-nums" data-testid="text-kurs-paa-ordre-dato">
                          1 {k.base} = {Number(k.rate).toFixed(4)} {k.quote}
                        </span>
                      </div>
                      {/* Task #1595 — bokført sum × kurs i begge valutaer. */}
                      {k.orderAmountFormatted && k.convertedAmountFormatted && (
                        <div className="flex justify-between mt-0.5" data-testid="row-bokfort-sum-konvertert">
                          <span className="text-slate-500">{t("orders.detail.payment.bookedSum")}</span>
                          <span
                            className="text-[12px] text-slate-700 tabular-nums"
                            data-testid="text-bokfort-sum-konvertert"
                          >
                            {k.orderAmountFormatted} ≈ {k.convertedAmountFormatted}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-[11px] text-slate-500">
                        <span>
                          {k.isExactDate
                            ? `${k.effectiveDate} · ${k.source}`
                            : (
                              <span data-testid="text-kurs-fallback-notis">
                                {t("orders.detail.payment.fxFallbackNote", { orderDate: k.orderDate, effectiveDate: k.effectiveDate, source: k.source })}
                              </span>
                            )}
                        </span>
                        <Link
                          to={`/admin/matrixcore/valuta-sprak?${histParams}#rate-${k.rateId}`}
                          className="text-[11px] text-cyan-700 hover:underline"
                          data-testid="link-kurs-historikk"
                        >
                          {t("orders.detail.payment.viewInHistory")}
                        </Link>
                      </div>
                    </div>
                  );
                })()}
                <div className="flex justify-between mt-1"><span className="text-slate-500">{t("orders.detail.payment.ref")}</span><span className="font-mono text-[12px] text-slate-700" data-testid="text-betalingsref">{detalj.betaling.ref}</span></div>
                <div className="flex justify-between mt-1 pt-1 border-t border-slate-100">
                  <span className="text-slate-500">{t("orders.detail.payment.margin")}</span>
                  <span className="font-semibold tabular-nums text-slate-800" data-testid="text-margin">{marginValue}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5" data-testid="text-margin-sub">{marginSub}</div>
              </div>
            </section>
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("orders.detail.sections.address")}</div>
              <div className="rounded-md border border-slate-200 p-3 text-sm leading-snug text-slate-700" data-testid="text-leveringsadresse">
                <div className="font-medium text-slate-900">{r.kunde}</div>
                <div>{detalj.adresse.gate}</div>
                <div>{detalj.adresse.postnr} {detalj.adresse.by}</div>
                <div className="text-[11px] text-slate-500 mt-1">{detalj.adresse.frakt}</div>
              </div>
            </section>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("orders.detail.sections.timeline")}</div>
            {detalj.tidslinje.length === 0 && tidslinjeNotater.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid="step-tom">
                {erLasterEkte
                  ? t("orders.detail.timeline.loading")
                  : erHentefeil
                  ? t("orders.detail.timeline.error")
                  : t("orders.detail.timeline.none")}
              </div>
            ) : (
              <div className="space-y-4">
                {(interneSteg.length > 0 || tidslinjeNotater.length > 0) && (
                  <div data-testid="gruppe-interne">
                    <div className="text-[10px] tracking-wider text-slate-400 uppercase mb-1.5">{t("orders.detail.timeline.internalMilestones")}</div>
                    <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
                      {interneSteg.map((step, i) => (
                        <li key={`step-${i}`} className="relative" data-testid={`step-${i}`}>
                          <span className={`absolute -left-[22px] top-0.5 w-3 h-3 rounded-full grid place-items-center text-[8px] ${step.ferdig ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-500"}`}>
                            {step.ferdig ? "✓" : "◯"}
                          </span>
                          <div className="text-sm text-slate-800 flex items-center gap-2">
                            {step.tekst}
                            {!step.ferdig && <span className="text-[11px] text-slate-500">{t("orders.detail.timeline.waiting")}</span>}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">{step.tid}</div>
                        </li>
                      ))}
                      {tidslinjeNotater.map((n, i) => (
                        <li key={`tidslinje-notat-${n.id ?? i}`} className="relative" data-testid={`step-notat-${i}`}>
                          <span className="absolute -left-[22px] top-0.5 w-3 h-3 rounded-full grid place-items-center text-[8px] bg-amber-500 text-white">✎</span>
                          <div className="text-sm text-slate-800">{t("orders.detail.timeline.internalNoteAdded")}</div>
                          <div className="text-[11px] text-slate-500">
                            {n.av} — {n.tid}
                            {n.endret && <span className="ml-1 text-slate-400">· {t("orders.detail.timeline.edited", { time: n.endret })}</span>}
                          </div>
                          <div className="text-[12px] text-slate-600 mt-0.5 italic">«{n.tekst}»</div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {carrierSteg.length > 0 && (
                  <div data-testid="gruppe-carrier">
                    <div className="text-[10px] tracking-wider text-slate-400 uppercase mb-1.5 flex items-center gap-2">
                      <span>{t("orders.detail.timeline.trackingFrom", { carrier: carrierKilde ?? t("orders.detail.timeline.trackingFromGeneric") })}</span>
                      <span className="text-[10px] font-normal normal-case text-slate-400">
                        {t("orders.detail.timeline.events", { count: carrierSteg.length })}
                      </span>
                      <button
                        type="button"
                        onClick={oppdaterSporing}
                        disabled={!trackingKnappAktiv}
                        className="ml-auto text-[11px] font-normal normal-case px-2 py-0.5 rounded border border-sky-200 text-sky-700 hover:bg-sky-50 disabled:opacity-50 disabled:cursor-not-allowed"
                        data-testid="button-refresh-tracking"
                        title={
                          erDemoData
                            ? "Tilgjengelig kun for ekte ordrer"
                            : "Hent siste sporings-events fra transportør nå"
                        }
                      >
                        {refreshTracking.isPending ? "Henter…" : "Oppdater sporing nå"}
                      </button>
                    </div>
                    {sistPolledTekst && (
                      <div
                        className="mb-1 ml-2 text-[11px] font-normal normal-case text-slate-500"
                        title={
                          sistPolledAbsolutt
                            ? `Dekker både automatiske og manuelle sporings-poller. Siste poll: ${sistPolledAbsolutt}.`
                            : "Dekker både automatiske og manuelle sporings-poller."
                        }
                        data-testid="text-tracking-last-polled"
                      >
                        {sistPolledTekst}
                      </div>
                    )}
                    {trackingMelding && (
                      <div
                        className={`mb-2 ml-2 text-[11px] ${
                          trackingMelding.tone === "ok"
                            ? "text-emerald-700"
                            : trackingMelding.tone === "feil"
                            ? "text-rose-700"
                            : "text-slate-600"
                        }`}
                        data-testid="text-refresh-tracking-status"
                      >
                        {trackingMelding.tekst}
                      </div>
                    )}
                    <ol className="relative border-l border-sky-200 ml-2 space-y-3 pl-4">
                      {synligeCarrier.map((ev, i) => (
                        <li key={`carrier-step-${i}`} className="relative" data-testid={`step-carrier-${i}`}>
                          <span className="absolute -left-[22px] top-0.5 w-3 h-3 rounded-full grid place-items-center text-[8px] bg-sky-500 text-white">●</span>
                          <div className="text-sm text-slate-800">{ev.tekst}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">{ev.tid}</div>
                        </li>
                      ))}
                    </ol>
                    {carrierSteg.length > SYNLIGE_CARRIER && (
                      <button
                        type="button"
                        onClick={() => setCarrierUtvidet((v) => !v)}
                        className="mt-2 ml-2 text-[12px] text-sky-700 hover:text-sky-900 underline"
                        data-testid="button-carrier-toggle"
                      >
                        {carrierUtvidet ? t("orders.detail.timeline.hideOlder") : t("orders.detail.timeline.showMore", { count: skjulteCarrier })}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("orders.detail.sections.notes")}</div>
              {sistLagret && (
                <div className="text-[11px] text-emerald-700 flex items-center gap-1" data-testid="text-notat-lagret">
                  <span>✓</span> {t("orders.detail.notes.savedAt", { time: sistLagret })}
                </div>
              )}
            </div>
            {notater.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-notat-tom">
                {t("orders.detail.notes.none")}
              </div>
            ) : (
              <div className="space-y-2">
                {notater.map((n, i) => {
                  const id = n.id ?? `idx-${i}`;
                  const erRediger = redigerer === id;
                  const erBekreft = bekreftSlett === id;
                  const visKnapper = kanRedigere(n);
                  return (
                    <div key={id} className="rounded-md border border-slate-200 p-3 text-sm space-y-2" data-testid={`notat-${i}`}>
                      {erRediger ? (
                        <>
                          <textarea
                            rows={2}
                            value={redigerUtkast}
                            onChange={(e) => setRedigerUtkast(e.target.value)}
                            className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
                            data-testid={`textarea-rediger-notat-${i}`}
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={avbrytRediger}
                              className="text-[12px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                              data-testid={`btn-avbryt-rediger-notat-${i}`}
                            >
                              {t("orders.detail.notes.cancel")}
                            </button>
                            <button
                              type="button"
                              onClick={() => lagreRediger(id)}
                              disabled={redigerUtkast.trim().length === 0}
                              className="text-[12px] bg-slate-900 text-white rounded px-2 py-1 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                              data-testid={`btn-lagre-rediger-notat-${i}`}
                            >
                              {t("orders.detail.notes.saveEdit")}
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-slate-700" data-testid={`text-notat-tekst-${i}`}>{n.tekst}</div>
                          <div className="flex items-center justify-between">
                            <div className="text-[11px] text-slate-500">
                              {n.av} — {n.tid}
                              {n.endret && (
                                <span className="ml-1 text-slate-400" data-testid={`text-notat-redigert-${i}`}>
                                  · {t("orders.detail.timeline.edited", { time: n.endret })}
                                </span>
                              )}
                            </div>
                            {visKnapper && !erBekreft && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => startRediger(id, n.tekst)}
                                  className="text-[11px] text-slate-600 hover:text-slate-900 hover:underline"
                                  data-testid={`btn-rediger-notat-${i}`}
                                >
                                  {t("orders.detail.notes.edit")}
                                </button>
                                <span className="text-slate-300">·</span>
                                <button
                                  type="button"
                                  onClick={() => setBekreftSlett(id)}
                                  className="text-[11px] text-rose-600 hover:text-rose-800 hover:underline"
                                  data-testid={`btn-slett-notat-${i}`}
                                >
                                  {t("orders.detail.notes.delete")}
                                </button>
                              </div>
                            )}
                            {!visKnapper && (
                              <LaastForklaring forfatter={n.av} testid={`laast-notat-${i}`} />
                            )}
                          </div>
                          {erBekreft && (
                            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700 flex items-center justify-between" data-testid={`bekreft-slett-notat-${i}`}>
                              <span>{t("orders.detail.notes.confirmDelete")}</span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setBekreftSlett(null)}
                                  className="text-[12px] border border-rose-200 rounded px-2 py-1 hover:bg-rose-100"
                                  data-testid={`btn-avbryt-slett-notat-${i}`}
                                >
                                  {t("orders.detail.notes.cancel")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => slettNotat(id)}
                                  className="text-[12px] bg-rose-600 text-white rounded px-2 py-1 hover:bg-rose-700"
                                  data-testid={`btn-bekreft-slett-notat-${i}`}
                                >
                                  {t("orders.detail.notes.delete")}
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {refusjonNotat && (
              <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-refusjon-notat">
                {refusjonNotat}
              </div>
            )}
            <textarea
              rows={2}
              value={utkast}
              onChange={(e) => setUtkast(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  lagreNotat();
                }
              }}
              placeholder={t("orders.detail.notes.placeholder")}
              className="mt-2 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              data-testid="textarea-notat"
            />
            {lagringsFeil && (
              <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-notat-feil">
                {lagringsFeil}
              </div>
            )}
            <div className="flex justify-end mt-2">
              <button
                type="button"
                onClick={lagreNotat}
                disabled={utkast.trim().length === 0}
                className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                data-testid="btn-lagre-notat"
              >
                {t("orders.detail.notes.save")}
              </button>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button
            type="button"
            onClick={() => setRefusjonAapen(true)}
            disabled={!erEkteData || detalj.linjer.every((l) => !l.id)}
            title={!erEkteData ? t("orders.detail.footer.refundDisabledNoData") : t("orders.detail.footer.refundEnabledTooltip")}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="btn-refunder"
          >
            {t("orders.detail.footer.refund")}
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-paa-nytt">{t("orders.detail.footer.resend")}</button>
          <Link
            href={`/admin/p/KvitteringMal?ordre=${encodeURIComponent(r.id.replace(/^#/, ""))}`}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-vis-kvittering"
          >
            {t("orders.detail.footer.viewReceipt")}
          </Link>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">{t("orders.detail.footer.close")}</button>
        </div>
        {refusjonAapen && r.dbId && (
          <RefusjonModal
            ordreId={r.dbId}
            ordreVisningsId={r.id}
            linjer={detalj.linjer.filter((l): l is Linje & { id: string } => !!l.id)}
            kursPaaOrdreDato={erEkteData ? detailQ.data?.kursPaaOrdreDato ?? null : null}
            onClose={() => setRefusjonAapen(false)}
          />
        )}
      </div>
      {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
    </div>
  );
}

// =====================================================================
// Task #1092 — Refusjons-modal: linje-velger som POST-er til
// /api/admin/refunds (type: 'partial' eller 'full' med lines).
// =====================================================================
const REFUSJON_AARSAKER: { value: RefundReason; key: string }[] = [
  { value: "damaged", key: "damaged" },
  { value: "wrong_item", key: "wrong_item" },
  { value: "not_as_described", key: "not_as_described" },
  { value: "late_delivery", key: "late_delivery" },
  { value: "duplicate", key: "duplicate" },
  { value: "fraudulent", key: "fraudulent" },
  { value: "requested_by_customer", key: "requested_by_customer" },
  { value: "other", key: "other" },
];

function RefusjonModal({
  ordreId,
  ordreVisningsId,
  linjer,
  kursPaaOrdreDato,
  onClose,
}: {
  ordreId: string;
  ordreVisningsId: string;
  linjer: Array<Linje & { id: string }>;
  /** Task #1612 — samme `kursPaaOrdreDato` (samme rateId) som detalj-drawer-en
   *  bruker, slik at refusjons-modalen viser hver linjes pris og total i begge
   *  valutaer ("kr 698 ≈ €60,72"). Null når orderCurrency = displayCurrency
   *  eller når vi ikke har ekte ordre-data. */
  kursPaaOrdreDato: OrderDetailRateAtDate | null;
  onClose: () => void;
}) {
  useEscClose(onClose);
  const { t } = useTranslation();
  const createRefund = useCreateRefund();
  const [valgt, setValgt] = useState<Record<string, number>>(() =>
    Object.fromEntries(linjer.map((l) => [l.id, 0])),
  );
  const [aarsak, setAarsak] = useState<RefundReason>("requested_by_customer");
  const [notat, setNotat] = useState("");
  const [feil, setFeil] = useState<string | null>(null);

  const oppsummering = useMemo(() => {
    let antallStk = 0;
    let totalOre = 0;
    const valgteLinjer: Array<{ orderItemId: string; quantity: number }> = [];
    for (const l of linjer) {
      const q = valgt[l.id] ?? 0;
      if (q > 0) {
        antallStk += q;
        totalOre += (l.unitPriceOre ?? 0) * q;
        valgteLinjer.push({ orderItemId: l.id, quantity: q });
      }
    }
    return { antallStk, totalOre, valgteLinjer };
  }, [valgt, linjer]);

  const settAntall = (id: string, maks: number, raw: string) => {
    const n = Math.max(0, Math.min(maks, Math.floor(Number(raw) || 0)));
    setValgt((prev) => ({ ...prev, [id]: n }));
  };

  const lagre = async () => {
    setFeil(null);
    if (oppsummering.valgteLinjer.length === 0) {
      setFeil(t("orders.refundModal.errors.selectAtLeastOne"));
      return;
    }
    try {
      await createRefund.mutateAsync({
        orderId: ordreId,
        type: "partial",
        amountOre: oppsummering.totalOre,
        reason: aarsak,
        adminNote: notat.trim() ? notat.trim() : null,
        lines: oppsummering.valgteLinjer,
      });
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : t("orders.refundModal.errors.generic");
      setFeil(msg);
    }
  };

  const formaterKr = (ore: number) =>
    `kr ${(ore / 100).toLocaleString("nb-NO", { maximumFractionDigits: 0 })}`;

  // Task #1612 — formaterer beløp i quote-valutaen ved å gange ore-beløpet
  // (i orderCurrency) med samme `kursPaaOrdreDato.rate` som detalj-drawer-en
  // bruker. Returnerer null når kursen mangler eller orderCurrency =
  // displayCurrency, slik at vi ikke viser «≈ …» når det ikke er noe å vise.
  const rateNumber = kursPaaOrdreDato ? Number(kursPaaOrdreDato.rate) : NaN;
  const visTilleggsValuta = !!kursPaaOrdreDato && Number.isFinite(rateNumber);
  const formaterKonvertert = (ore: number): string | null => {
    if (!visTilleggsValuta || !kursPaaOrdreDato) return null;
    try {
      return new Intl.NumberFormat("nb-NO", {
        style: "currency",
        currency: kursPaaOrdreDato.quote,
        maximumFractionDigits: 2,
      }).format((ore / 100) * rateNumber);
    } catch {
      return null;
    }
  };
  const totalKonvertertFormatert = formaterKonvertert(oppsummering.totalOre);

  return (
    <div className="absolute inset-0 z-10 grid place-items-center bg-black/40" data-testid="overlay-refusjons-modal">
      <div className="bg-white rounded-lg shadow-xl border border-slate-200 w-[560px] max-h-[88%] flex flex-col" data-testid="dialog-refusjons-modal">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <div className="text-base font-semibold text-slate-900" data-testid="text-modal-tittel">{t("orders.refundModal.title")}</div>
            <div className="text-[12px] text-slate-500 font-mono">{t("orders.refundModal.orderLabel", { id: ordreVisningsId })}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
            data-testid="btn-lukk-refusjon"
          >
            {t("orders.refundModal.close")}
          </button>
        </div>

        <div className="flex-1 overflow-auto px-5 py-4 space-y-4">
          <div>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("orders.refundModal.linesHeader")}</div>
            {linjer.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid="text-ingen-linjer">
                {t("orders.refundModal.noLines")}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {linjer.map((l) => {
                  const q = valgt[l.id] ?? 0;
                  const linjeSum = (l.unitPriceOre ?? 0) * q;
                  const enhetKonvertert = l.unitPriceOre != null
                    ? formaterKonvertert(l.unitPriceOre)
                    : null;
                  const linjeSumKonvertert = formaterKonvertert(linjeSum);
                  return (
                    <li key={l.id} className="px-3 py-2.5 flex items-center gap-3" data-testid={`row-refusjon-linje-${l.id}`}>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-slate-800 truncate">{l.navn}</div>
                        <div className="text-[11px] text-slate-500">
                          {t("orders.refundModal.boughtPieces", { count: l.antall })}{l.unitPriceOre != null ? ` — ${formaterKr(l.unitPriceOre)} ${t("orders.refundModal.perPiece")}` : ""}
                          {enhetKonvertert && (
                            <span className="ml-1 text-slate-400" data-testid={`text-enhet-konvertert-${l.id}`}>
                              ≈ {enhetKonvertert} {t("orders.refundModal.perPiece")}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => settAntall(l.id, l.antall, String(Math.max(0, q - 1)))}
                          disabled={q <= 0}
                          className="text-sm w-7 h-7 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                          data-testid={`btn-minus-${l.id}`}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={l.antall}
                          value={q}
                          onChange={(e) => settAntall(l.id, l.antall, e.target.value)}
                          className="w-14 text-center text-sm border border-slate-200 rounded px-1 py-1 tabular-nums"
                          data-testid={`input-antall-${l.id}`}
                        />
                        <button
                          type="button"
                          onClick={() => settAntall(l.id, l.antall, String(Math.min(l.antall, q + 1)))}
                          disabled={q >= l.antall}
                          className="text-sm w-7 h-7 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                          data-testid={`btn-pluss-${l.id}`}
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() => settAntall(l.id, l.antall, String(l.antall))}
                          className="text-[11px] text-slate-600 hover:text-slate-900 hover:underline ml-1"
                          data-testid={`btn-alle-${l.id}`}
                        >
                          {t("orders.refundModal.all")}
                        </button>
                      </div>
                      <div className="w-24 text-right tabular-nums">
                        <div className="text-sm font-semibold" data-testid={`text-linjesum-${l.id}`}>
                          {l.unitPriceOre != null ? formaterKr(linjeSum) : "—"}
                        </div>
                        {linjeSumKonvertert && q > 0 && (
                          <div className="text-[11px] text-slate-400" data-testid={`text-linjesum-konvertert-${l.id}`}>
                            ≈ {linjeSumKonvertert}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div>
            <label className="text-[11px] tracking-wider text-slate-500 uppercase mb-1 block" htmlFor="refusjon-aarsak">
              {t("orders.refundModal.reasonLabel")}
            </label>
            <select
              id="refusjon-aarsak"
              value={aarsak}
              onChange={(e) => setAarsak(e.target.value as RefundReason)}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
              data-testid="select-refusjon-aarsak"
            >
              {REFUSJON_AARSAKER.map((a) => (
                <option key={a.value} value={a.value}>{t(`orders.refundModal.reasons.${a.key}`)}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] tracking-wider text-slate-500 uppercase mb-1 block" htmlFor="refusjon-notat">
              {t("orders.refundModal.noteLabel")}
            </label>
            <textarea
              id="refusjon-notat"
              rows={2}
              value={notat}
              onChange={(e) => setNotat(e.target.value)}
              placeholder={t("orders.refundModal.notePlaceholder")}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              data-testid="textarea-refusjon-notat"
            />
          </div>

          {feil && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-refusjon-feil">
              {feil}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 flex items-center justify-between">
          <div className="text-[12px] text-slate-600" data-testid="text-refusjon-oppsummering">
            <span className="font-semibold text-slate-800 tabular-nums">{oppsummering.antallStk}</span> {t("orders.refundModal.summary.piecesUnit")}
            <span className="mx-2 text-slate-300">·</span>
            {t("orders.refundModal.summary.totalLabel")} <span className="font-semibold text-slate-800 tabular-nums" data-testid="text-refusjon-total">{formaterKr(oppsummering.totalOre)}</span>
            {totalKonvertertFormatert && oppsummering.totalOre > 0 && (
              <span className="ml-1 text-slate-500 tabular-nums" data-testid="text-refusjon-total-konvertert">
                ≈ {totalKonvertertFormatert}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-100"
              data-testid="btn-avbryt-refusjon"
            >
              {t("orders.refundModal.cancel")}
            </button>
            <button
              type="button"
              onClick={lagre}
              disabled={createRefund.isPending || oppsummering.valgteLinjer.length === 0}
              className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="btn-opprett-refusjon"
            >
              {createRefund.isPending ? t("orders.refundModal.submitting") : t("orders.refundModal.submit")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OrdreDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <OrdreDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
