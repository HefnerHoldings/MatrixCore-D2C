// Task #1865 — Mock-data for Kvitteringsmal-mockup-en. Tidligere bodde
// disse i `OrdreDetaljDrawer.tsx`, men selve drawer-en bruker dem ikke
// lenger (den henter ekte ordre-data eller viser tom/feil-tilstand).
// Denne fila eksisterer kun for `KvitteringMal.tsx`-mockup-siden, som
// fortsatt slår opp på hardkodede ordrenumre.
import type { OrdreRecord, OrdreDetalj, Linje } from "./OrdreDetaljDrawer";

export const standardOrdreRecord: OrdreRecord = {
  id: "#RT-10847",
  kunde: "—",
  tid: "24 apr 2026 — 14:23",
  belop: "kr 1 890",
  status: "Betalt",
  initialer: "—",
};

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
  const tidslinje = [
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
