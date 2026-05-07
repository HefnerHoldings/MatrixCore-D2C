// Hub-data lagres på serveren (se hubApiPlugin.ts) slik at notater, kommentarer
// og artikkel-utkast er synlige for andre brukere som åpner samme record.
// Tidligere ble dataene lagret i nettleserens localStorage og var derfor
// låst til én enhet/nettleser.

const HUB_BASE = "/__hub";

async function fetchJSON<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(HUB_BASE + path, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return fallback;
    const text = await res.text();
    if (!text) return fallback;
    const value = JSON.parse(text) as T | null;
    return (value === null ? fallback : value);
  } catch {
    return fallback;
  }
}

async function putJSON<T>(path: string, value: T): Promise<boolean> {
  try {
    const res = await fetch(HUB_BASE + path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function encodeId(id: string): string {
  return encodeURIComponent(id);
}

// Ordre-notater: liste med notater bundet til en ordre-id.
// Foretrukket nøkkel er den ekte DB-UUID-en (`orders.id`). Tidligere ble
// notater lagret under display-id (f.eks. "#4892"); for å unngå at gamle
// notater forsvinner aksepterer load/save en valgfri `legacyId` som brukes
// som fallback ved lesing og migreres én gang til UUID-nøkkelen.
export type OrdreNotat = { tekst: string; av: string; tid: string };

function notatNøkkel(n: OrdreNotat): string {
  return `${n.tid}\u0000${n.av}\u0000${n.tekst}`;
}

function flettNotater(
  primær: OrdreNotat[],
  legacy: OrdreNotat[],
): OrdreNotat[] {
  if (legacy.length === 0) return primær;
  if (primær.length === 0) return legacy;
  const sett = new Set(primær.map(notatNøkkel));
  const ekstra = legacy.filter((n) => !sett.has(notatNøkkel(n)));
  return ekstra.length === 0 ? primær : [...primær, ...ekstra];
}

export async function loadOrderNotes(
  orderId: string,
  legacyId?: string,
): Promise<OrdreNotat[]> {
  const primær = await fetchJSON<OrdreNotat[]>(
    `/order-notes/${encodeId(orderId)}`,
    [],
  );
  const harLegacy = !!legacyId && legacyId !== orderId;
  if (!harLegacy) return primær;
  const legacy = await fetchJSON<OrdreNotat[]>(
    `/order-notes/${encodeId(legacyId!)}`,
    [],
  );
  if (legacy.length === 0) return primær;
  // Slå sammen UUID- og legacy-notater for å unngå at gamle notater forblir
  // usynlige når begge nøkler har data.
  const flettet = flettNotater(primær, legacy);
  // Migrer kun hvis vi faktisk klarer å skrive den fullstendige listen til
  // UUID-nøkkelen. Først da er det trygt å tømme legacy-nøkkelen, slik at
  // notater aldri går tapt ved en mislykket skriving.
  const skrivOk = await putJSON(
    `/order-notes/${encodeId(orderId)}`,
    flettet,
  );
  if (skrivOk) {
    await putJSON(`/order-notes/${encodeId(legacyId!)}`, []);
  }
  return flettet;
}

export function saveOrderNotes(
  orderId: string,
  notater: OrdreNotat[],
): Promise<boolean> {
  return putJSON(`/order-notes/${encodeId(orderId)}`, notater);
}

// Refusjons-kommentarer: aktivt utkast + lagret historikk per refusjon.
export type RefusjonKommentarHistorikk = {
  tekst: string;
  av: string;
  tid: string;
};
export type RefusjonKommentarTilstand = {
  utkast: string;
  historikk: RefusjonKommentarHistorikk[];
};

export function loadRefundComment(
  refundId: string,
  fallback: RefusjonKommentarTilstand,
): Promise<RefusjonKommentarTilstand> {
  return fetchJSON<RefusjonKommentarTilstand>(
    `/refund-comments/${encodeId(refundId)}`,
    fallback,
  );
}

export function saveRefundComment(
  refundId: string,
  value: RefusjonKommentarTilstand,
): Promise<boolean> {
  return putJSON(`/refund-comments/${encodeId(refundId)}`, value);
}

// Artikkel-utkast: tittel + avsnitt + meta (sist lagret).
export type ArtikkelUtkast = { tittel: string; avsnitt: string[] };
export type ArtikkelUtkastLagring = {
  utkast: ArtikkelUtkast;
  meta: { tid: string };
};

export function loadArticleDraft(
  articleId: string,
): Promise<ArtikkelUtkastLagring | null> {
  return fetchJSON<ArtikkelUtkastLagring | null>(
    `/article-drafts/${encodeId(articleId)}`,
    null,
  );
}

export function saveArticleDraft(
  articleId: string,
  value: ArtikkelUtkastLagring,
): Promise<boolean> {
  return putJSON(`/article-drafts/${encodeId(articleId)}`, value);
}

// Lett localStorage-fallback for hub-data som ennå ikke har server-API
// (f.eks. artikkel-historikk og Aktivitet-fanens lokale lesning av notater
// og refusjons-kommentarer). Brukes kun av mockup-komponentene.
export function loadJSON<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const value = JSON.parse(raw) as T | null;
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

export function saveJSON<T>(key: string, value: T): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function nowHM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const MND = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];

export function nowDateTime(): string {
  const d = new Date();
  return `${d.getDate()} ${MND[d.getMonth()]} ${nowHM()}`;
}

export function nowTs(): number {
  return Date.now();
}

const MND_INDEX: Record<string, number> = MND.reduce((acc, m, i) => {
  acc[m] = i;
  return acc;
}, {} as Record<string, number>);

export function parseTidToTs(tekst: string, now: number = Date.now()): number {
  if (!tekst) return 0;
  const t = tekst.toLowerCase().trim();
  const hmEnd = t.match(/(\d{1,2}):(\d{2})$/);
  if (t.startsWith("i dag")) {
    const d = new Date(now);
    if (hmEnd) d.setHours(parseInt(hmEnd[1], 10), parseInt(hmEnd[2], 10), 0, 0);
    else d.setMinutes(d.getMinutes() - 1);
    return d.getTime();
  }
  if (t.startsWith("i går")) {
    const d = new Date(now - 86_400_000);
    if (hmEnd) d.setHours(parseInt(hmEnd[1], 10), parseInt(hmEnd[2], 10), 0, 0);
    return d.getTime();
  }
  const minMatch = t.match(/for\s+(\d+)\s*min/);
  if (minMatch) return now - parseInt(minMatch[1], 10) * 60_000;
  const dayMatch = t.match(/for\s+(\d+)\s*d(?:ager)?\b/);
  if (dayMatch) return now - parseInt(dayMatch[1], 10) * 86_400_000;
  const hourMatch = t.match(/for\s+(\d+)\s*t\b/);
  if (hourMatch) return now - parseInt(hourMatch[1], 10) * 3_600_000;
  const dateMatch = t.match(/(\d{1,2})\s+(jan|feb|mar|apr|mai|jun|jul|aug|sep|okt|nov|des)(?:\s+(\d{4}))?(?:\s+(\d{1,2}):(\d{2}))?/);
  if (dateMatch) {
    const day = parseInt(dateMatch[1], 10);
    const mo = MND_INDEX[dateMatch[2]];
    const year = dateMatch[3] ? parseInt(dateMatch[3], 10) : new Date(now).getFullYear();
    const hh = dateMatch[4] ? parseInt(dateMatch[4], 10) : 12;
    const mm = dateMatch[5] ? parseInt(dateMatch[5], 10) : 0;
    return new Date(year, mo, day, hh, mm).getTime();
  }
  return 0;
}

export function formatTidShort(ts: number, now: number = Date.now()): string {
  if (!ts) return "ukjent tid";
  const diff = now - ts;
  if (diff < 60_000) return "nå";
  if (diff < 3_600_000) return `for ${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return `for ${Math.floor(diff / 3_600_000)} t`;
  if (diff < 7 * 86_400_000) return `for ${Math.floor(diff / 86_400_000)} d`;
  const d = new Date(ts);
  return `${d.getDate()} ${MND[d.getMonth()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
