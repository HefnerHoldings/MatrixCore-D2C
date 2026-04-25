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
export type OrdreNotat = { tekst: string; av: string; tid: string };

export function loadOrderNotes(orderId: string): Promise<OrdreNotat[]> {
  return fetchJSON<OrdreNotat[]>(`/order-notes/${encodeId(orderId)}`, []);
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

export function nowHM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const MND = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];

export function nowDateTime(): string {
  const d = new Date();
  return `${d.getDate()} ${MND[d.getMonth()]} ${nowHM()}`;
}
