/**
 * Task #2402 — Delt mock-modul for sandbox-ordre-drawer/kvittering.
 *
 * Tidligere lå `ordreOversiktByOrdre`, `detaljerByOrdre` og
 * `fallbackDetalj` inline i hvert `OrdreDetaljDrawer.tsx` (én pr.
 * variant-mappe under `admin-nerve-variants*`). Det førte til at samme
 * ordre kunne dukke opp med forskjellige tall avhengig av hvor i
 * sandboxen den ble åpnet, og gjorde det vanskelig å holde
 * sandbox-mock-API-et (`mock-api/orders.json`) og inline-data
 * synkronisert.
 *
 * Nå eier denne fila record-overview + den deterministiske
 * fallback-detaljen. `detaljerByOrdre` (full ordre-detalj) er flyttet ut
 * av sandboxen og kommer fra `/__mock-api/orders/:id` via
 * `useMockApiResource`. Kvitterings-previewet
 * (`KvitteringMal.tsx`) bruker samme mock-API som drawer-en, og faller
 * tilbake til `fallbackDetalj()` for ukjente id-er.
 */

export type OrdreRecord = {
  id: string;
  kunde: string;
  tid?: string;
  belop?: string;
  status?: string;
  initialer?: string;
};

export type Linje = { navn: string; antall: number; sum: string };
export type Tidssteg = { tid: string; tekst: string; ferdig: boolean };
export type Notat = { tekst: string; av: string; tid: string; id?: string; endret?: string; ts?: number };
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
  kunde: "Anna Bergersen",
  tid: "24 apr 2026 — 14:23",
  belop: "kr 1 890",
  status: "Betalt",
  initialer: "AB",
};

// Oppslag for OrdreRecord (rad-info: kunde, beløp, status, tid). Dekker både
// standard-eksempelet (RT-10847) og alle ordrene som dukker opp i Ordre-listen,
// slik at Kvitterings-mockupen kan vise riktige kunder og totaler ved oppslag på
// URL-paramet `?ordre=`.
export const ordreOversiktByOrdre: Record<string, OrdreRecord> = {
  "#RT-10847": standardOrdreRecord,
  "#4892": { id: "#4892", kunde: "Anna Bergersen",   tid: "24 apr 2026 — 14:23", belop: "kr 1 240", status: "Ny",        initialer: "AB" },
  "#4891": { id: "#4891", kunde: "Marius Olsen",     tid: "24 apr 2026 — 14:17", belop: "kr 689",   status: "Ny",        initialer: "MO" },
  "#4890": { id: "#4890", kunde: "Ingrid Halvorsen", tid: "24 apr 2026 — 14:11", belop: "kr 2 480", status: "Behandles", initialer: "IH" },
  "#4889": { id: "#4889", kunde: "Lars Pedersen",    tid: "24 apr 2026 — 14:03", belop: "kr 489",   status: "Behandles", initialer: "LP" },
  "#4888": { id: "#4888", kunde: "Kari Nordmann",    tid: "24 apr 2026 — 13:54", belop: "kr 1 890", status: "Behandles", initialer: "KN" },
  "#4887": { id: "#4887", kunde: "Solveig Eide",     tid: "24 apr 2026 — 13:37", belop: "kr 990",   status: "Sendt",     initialer: "SE" },
  "#4886": { id: "#4886", kunde: "Henrik Vatn",      tid: "24 apr 2026 — 13:14", belop: "kr 1 470", status: "Sendt",     initialer: "HV" },
  "#4885": { id: "#4885", kunde: "Marte Lie",        tid: "24 apr 2026 — 12:18", belop: "kr 690",   status: "Sendt",     initialer: "ML" },
  "#4884": { id: "#4884", kunde: "Jonas Strand",     tid: "23 apr 2026 — 14:11", belop: "kr 1 180", status: "Levert",    initialer: "JS" },
  "#4883": { id: "#4883", kunde: "Camilla Berg",     tid: "21 apr 2026 — 11:02", belop: "kr 2 010", status: "Returnert", initialer: "CB" },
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
  const tidslinje: Tidssteg[] = [
    { tid: r.tid ?? "i dag",        tekst: "Mottatt", ferdig: true },
    { tid: r.tid ?? "i dag",        tekst: "Betalt",  ferdig: true },
    { tid: status === "Ny" ? "—" : "i dag", tekst: "Plukket", ferdig: status !== "Ny" },
    { tid: status === "Sendt" || status === "Levert" || status === "Returnert" ? "i dag" : "—", tekst: "Sendt", ferdig: status === "Sendt" || status === "Levert" || status === "Returnert" },
  ];
  if (status === "Levert" || status === "Returnert") {
    tidslinje.push({ tid: "i går", tekst: status === "Returnert" ? "Retur registrert" : "Levert", ferdig: true });
  }
  const slugNavn = (r.kunde ?? "").toLowerCase().replace(/\s+/g, ".").replace(/[^a-z.]/g, "");
  const tlfRest = (1000000 + (hash(r.kunde) % 9000000)).toString();
  return {
    linjer: fallbackLinjer,
    tidslinje,
    notater: [],
    betaling: { metode: "Vipps", ref: `VPS-${(hash(r.id) % 9999).toString().padStart(4, "0")}` },
    adresse:  { gate: "Storgata 12", postnr: "0184", by: "Oslo", frakt: "Posten — pakke til døra" },
    kontakt:  { epost: `${slugNavn}@example.no`, tlf: `+47 ${tlfRest.slice(0, 3)} ${tlfRest.slice(3, 5)} ${tlfRest.slice(5, 7)}` },
  };
}
