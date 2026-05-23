import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "../shared/_shell";
import { loadRefundComment, saveRefundComment, nowHM, nowDateTime, nowTs } from "../shared/_hubPersistence";
import { LaastForklaring } from "../shared/_laastForklaring";
import { useAdminMe } from "@/hooks/useAdminMe";
import { useAdminRole } from "@/hooks/useAdminRole";

type RefundReasonCode = "duplicate" | "fraudulent" | "requested_by_customer" | "other";

function mapArsakTilReason(arsak: string): RefundReasonCode | undefined {
  if (!arsak || arsak === "Velg årsak") return undefined;
  if (arsak === "Ombestemt") return "requested_by_customer";
  return "other";
}

function parseBelopTilOre(belop: string): number | undefined {
  if (!belop) return undefined;
  const digits = belop.replace(/[^\d]/g, "");
  if (!digits) return undefined;
  const kr = parseInt(digits, 10);
  if (!Number.isFinite(kr) || kr <= 0) return undefined;
  return kr * 100;
}

type RefundResponse = {
  ok: boolean;
  refund?: { id: string; amount: number; status: string };
  error?: string;
  message?: string;
};

async function postRefund(
  ordreId: string,
  body: { amount?: number; reason?: RefundReasonCode },
): Promise<RefundResponse> {
  const res = await fetch(`/api/admin/orders/${encodeURIComponent(ordreId)}/refund`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  let json: RefundResponse | null = null;
  try {
    json = (await res.json()) as RefundResponse;
  } catch {
    json = null;
  }
  if (!res.ok || !json?.ok) {
    const code = json?.error || `${res.status}`;
    const msg = json?.message || res.statusText || "Ukjent feil";
    const err = new Error(msg);
    (err as Error & { code?: string; status?: number }).code = code;
    (err as Error & { code?: string; status?: number }).status = res.status;
    throw err;
  }
  return json;
}

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="h-32 bg-white rounded border border-slate-200" />
          <div className="h-48 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

const arsaker = ["Velg årsak", "Defekt produkt", "Feilbestilling", "Ombestemt", "Allergi", "Feil farge", "Feil størrelse", "Annet"];
const ARSAK_I18N_KEYS: Record<string, string> = {
  "Velg årsak":      "refunds.wizard.reasons.choose",
  "Defekt produkt":  "refunds.wizard.reasons.defective",
  "Feilbestilling":  "refunds.wizard.reasons.wrongOrder",
  "Ombestemt":       "refunds.wizard.reasons.changedMind",
  "Allergi":         "refunds.wizard.reasons.allergy",
  "Feil farge":      "refunds.wizard.reasons.wrongColor",
  "Feil størrelse":  "refunds.wizard.reasons.wrongSize",
  "Annet":           "refunds.wizard.reasons.other",
};

type Linje = { id: string; navn: string; maxAnt: number; antall: string; belop: string; valgt: boolean };
type MetodeId = "vipps" | "kort" | "kreditt";

type RefusjonDetalj = {
  linjer: Linje[];
  refusjonSum: string;
  arsakValgt: string;
  metodeValgt: MetodeId;
  steg: 1 | 2 | 3;
  kommentar: string;
};

export type RefusjonRecord = {
  id: string;
  ordre: string;
  kunde: string;
  belop: string;
  arsak?: string;
  produkt?: string;
  // Task #3098 — orderId må følge med så wizarden kan hente ekte
  // ordrelinjer via /api/admin/orders/:id. Mangler den (f.eks. manuell
  // refusjon uten ordre) viser wizarden "Velg ordre først".
  orderId?: string;
  // Task #3098 — eksakt refusjons-beløp i øre, slik at sendTilApi
  // slipper å re-parse den formaterte `belop`-strengen (som ikke
  // håndterer desimal-komma korrekt).
  amountOre?: number;
};

// Task #3098 — fjernet legacy `detaljerByRefusjon`-seed (RET-1042 etc.)
// og `fallbackDetalj`-placeholderen. Wizarden henter nå ekte ordrelinjer
// fra /api/admin/orders/:id når `record.orderId` er satt, og viser ellers
// "Velg ordre først".

// Shape returnert fra GET /api/admin/orders/:id (kun feltene vi bruker her).
type OrdreDetaljLinjeApi = {
  id: string;
  navn: string;
  antall: number;
  unitPriceOre: number;
  sum: string;
  unitPrisFormatted: string;
};
type OrdreDetaljApi = { linjer: OrdreDetaljLinjeApi[] };

async function fetchOrdreDetalj(orderId: string): Promise<OrdreDetaljApi> {
  const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const METODE_IDS: MetodeId[] = ["vipps", "kort", "kreditt"];

type KommentarHistorikk = { id: string; tekst: string; av: string; tid: string; endret?: string; ts?: number };

export function RefusjonsWizardOverlay({ onClose, record }: { onClose: () => void; record?: RefusjonRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  // Task #3098 — ingen `standardRecord`-demo-default lenger. Hvis wizarden
  // åpnes uten record (preview-side, manuell knapp), behandles det som
  // "Velg ordre først".
  const r: RefusjonRecord = record ?? {
    id: "Ny",
    ordre: "—",
    kunde: "—",
    belop: "—",
  };
  const metodeMeta: Record<MetodeId, { navn: string; sub: string }> = {
    vipps:   { navn: t("refunds.wizard.methodMeta.vipps.name"),   sub: t("refunds.wizard.methodMeta.vipps.sub") },
    kort:    { navn: t("refunds.wizard.methodMeta.kort.name"),    sub: t("refunds.wizard.methodMeta.kort.sub") },
    kreditt: { navn: t("refunds.wizard.methodMeta.kreditt.name"), sub: t("refunds.wizard.methodMeta.kreditt.sub") },
  };

  // Task #3098 — ekte ordrelinjer hentes fra /api/admin/orders/:id når
  // record.orderId er satt. Ingen placeholder-linjer lenger.
  const erEkteOrdre = !!r.orderId;
  const ordreQ = useQuery<OrdreDetaljApi>({
    queryKey: [`/api/admin/orders/${r.orderId ?? ""}`],
    queryFn: () => fetchOrdreDetalj(r.orderId!),
    enabled: erEkteOrdre,
  });

  const apiLinjer: Linje[] = useMemo(() => {
    const items = ordreQ.data?.linjer ?? [];
    return items.map((it) => ({
      id: it.id,
      navn: it.navn,
      maxAnt: it.antall,
      antall: String(it.antall),
      belop: it.sum,
      valgt: true,
    }));
  }, [ordreQ.data]);

  // Vist beløp = refusjons-recordens egen sum (it.refund.amountOre /
  // formatert som r.belop). Vi summerer bevisst IKKE order-linjene,
  // siden checkbox/antall ikke er kontrollert input — å avlede beløpet
  // fra ordren ville risikert å over-refundere.

  const detalj: RefusjonDetalj = {
    linjer: apiLinjer,
    refusjonSum: r.belop,
    arsakValgt: r.arsak ?? "Velg årsak",
    metodeValgt: "vipps",
    steg: 3,
    kommentar: "",
  };
  const stegTekst = t("refunds.wizard.stepLabel", { step: detalj.steg });

  // Persistert per refusjon-id på serveren: aktivt utkast + lagret historikk.
  // Andre brukere som åpner samme refusjon ser samme utkast og kommentarer.
  const { user: innloggetBruker } = useAdminMe();
  const NAVAERENDE_BRUKER = innloggetBruker?.name ?? "—";
  const { erAdmin: ER_ADMIN } = useAdminRole();
  const [kommentar, setKommentar] = useState<string>(detalj.kommentar);
  const [historikk, setHistorikk] = useState<KommentarHistorikk[]>([]);
  const [sistLagret, setSistLagret] = useState<string | null>(null);
  const [lagringsFeil, setLagringsFeil] = useState<string | null>(null);
  const [redigerer, setRedigerer] = useState<string | null>(null);
  const [redigerUtkast, setRedigerUtkast] = useState("");
  const [bekreftSlett, setBekreftSlett] = useState<string | null>(null);
  const [klarLastet, setKlarLastet] = useState<boolean>(false);
  const [bekreftet, setBekreftet] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const refundMutation = useMutation({
    mutationFn: async (body: { amount?: number; reason?: RefundReasonCode }) => {
      // Task #3098 — endepunktet er /api/admin/orders/:id/refund og
      // forventer ORDER-id, ikke refusjons-id. Knappen er disabled når
      // !erEkteOrdre (se under), så orderId er garantert satt her.
      if (!r.orderId) {
        throw new Error("Mangler ordre-ID — kan ikke sende refusjon.");
      }
      return postRefund(r.orderId, body);
    },
    onSuccess: () => {
      // Invalider relevante react-query-cacher slik at admin-UIet viser
      // oppdatert ordre-status og refusjon-historikk uten manuell refresh.
      queryClient.invalidateQueries({
        predicate: (q) => {
          const key = q.queryKey?.[0];
          if (typeof key !== "string") return false;
          return (
            key.startsWith("/api/orders") ||
            key.startsWith("/api/admin/orders") ||
            key.startsWith("/api/admin/payments") ||
            key.startsWith("/api/admin/customers")
          );
        },
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });
  const refundError = refundMutation.error as
    | (Error & { code?: string; status?: number })
    | null;

  useEffect(() => {
    let avbrutt = false;
    setKommentar(detalj.kommentar);
    // Tom historikk som default — ekte kommentarer hentes fra serveren via
    // loadRefundComment under når andre brukere har skrevet noe.
    const seedHistorikk: KommentarHistorikk[] = [];
    setHistorikk(seedHistorikk);
    setSistLagret(null);
    setLagringsFeil(null);
    setRedigerer(null);
    setRedigerUtkast("");
    setBekreftSlett(null);
    setKlarLastet(false);
    setBekreftet(null);
    refundMutation.reset();
    loadRefundComment(r.id, { utkast: detalj.kommentar, historikk: seedHistorikk }).then(
      (data) => {
        if (avbrutt) return;
        // Migrer evt. eldre poster uten id slik at rediger/slett kan adressere dem unikt.
        const medId: KommentarHistorikk[] = (data.historikk as KommentarHistorikk[]).map(
          (h, i) => (h.id ? h : { ...h, id: `k-${i}-${h.tid}` }),
        );
        setKommentar(data.utkast);
        setHistorikk(medId);
        setKlarLastet(true);
      },
    );
    return () => {
      avbrutt = true;
    };
    // detalj.kommentar er stabil per r.id; trygt å utelate fra deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id]);

  // Auto-lagre utkast (debounced) slik at det overlever lukking av wizard
  // og blir synlig for andre brukere som åpner samme refusjon.
  useEffect(() => {
    if (!klarLastet) return;
    let avbrutt = false;
    const timer = setTimeout(async () => {
      const ok = await saveRefundComment(r.id, { utkast: kommentar, historikk });
      if (avbrutt) return;
      if (!ok) {
        setLagringsFeil(t("refunds.wizard.commentSaveError"));
      }
    }, 500);
    return () => {
      avbrutt = true;
      clearTimeout(timer);
    };
  }, [r.id, kommentar, historikk, klarLastet]);

  const persisterHistorikk = async (oppdatert: KommentarHistorikk[]): Promise<boolean> => {
    const ok = await saveRefundComment(r.id, { utkast: kommentar, historikk: oppdatert });
    if (!ok) {
      setLagringsFeil(t("refunds.wizard.commentPersistError"));
      return false;
    }
    setLagringsFeil(null);
    setHistorikk(oppdatert);
    setSistLagret(nowHM());
    return true;
  };

  // Server-endepunktet returnerer feil på rot-nivå (`error` + `message`),
  // ikke per felt — vis derfor en tydelig generell feilmelding i wizarden.
  const apiKommentarFeil: string | null = null;
  const apiLinjerFeil: string | null = null;
  const apiArsakFeil: string | null = null;
  const apiGenerellFeil =
    refundMutation.isError && refundError
      ? refundError.message || refundError.code || t("refunds.wizard.fallbackError")
      : null;

  const sendTilApi = async () => {
    setBekreftet(null);
    const body: { amount?: number; reason?: RefundReasonCode } = {};
    // Bruk eksakt refusjons-beløp fra refusjons-recorden når mulig
    // (it.refund.amountOre). Faller tilbake til parser-strengen ved
    // legacy-record uten amountOre. Vi summerer IKKE hele ordren —
    // linje-checkbox/antall er enda ikke kontrollert input, så det
    // ville risikert å over-refundere mot operatørens intensjon.
    const amount =
      typeof r.amountOre === "number" && r.amountOre > 0
        ? r.amountOre
        : parseBelopTilOre(r.belop);
    if (amount && amount > 0) body.amount = amount;
    const reason = mapArsakTilReason(detalj.arsakValgt);
    if (reason) body.reason = reason;
    try {
      await refundMutation.mutateAsync(body);
      setBekreftet(t("refunds.wizard.confirmedAt", { time: nowHM() }));
    } catch {
      // Feilen vises via apiGenerellFeil — refundMutation.error inneholder
      // PSP-koden og meldingen returnert fra serveren.
    }
  };


  const lagreKommentar = async () => {
    const tekst = kommentar.trim();
    if (!tekst) return;
    const ny: KommentarHistorikk = {
      id: `k-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tekst,
      av: NAVAERENDE_BRUKER,
      tid: nowDateTime(),
      ts: nowTs(),
    };
    await persisterHistorikk([...historikk, ny]);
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
    const oppdatert = historikk.map((h) =>
      h.id === id ? { ...h, tekst, endret: nowHM() } : h
    );
    if (!(await persisterHistorikk(oppdatert))) return;
    avbrytRediger();
  };

  const slettKommentar = async (id: string) => {
    const oppdatert = historikk.filter((h) => h.id !== id);
    if (!(await persisterHistorikk(oppdatert))) return;
    setBekreftSlett(null);
  };

  const kanRedigere = (h: KommentarHistorikk) => ER_ADMIN || h.av === NAVAERENDE_BRUKER;

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-refusjon-wizard">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-refusjon-wizard" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-2xl border border-slate-200 pointer-events-auto" data-testid="modal-refusjon-wizard">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900" data-testid="text-refusjon-tittel">
                {t("refunds.wizard.title")} <span className="font-mono">{r.id}</span> — {stegTekst}
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5">
                <span className="font-mono">{r.ordre}</span> — {r.kunde} — totalsum {r.belop}
              </div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">{t("refunds.wizard.close")}</button>
          </div>

          <div className="px-6 py-5 space-y-5">
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("refunds.wizard.lines")}</div>
              {!erEkteOrdre ? (
                <div
                  className="border border-amber-200 bg-amber-50 rounded-md px-3 py-4 text-[13px] text-amber-900"
                  data-testid="text-velg-ordre-forst"
                >
                  <div className="font-semibold mb-1">{t("refunds.wizard.chooseOrderFirst")}</div>
                  <div className="text-[12px] text-amber-800">{t("refunds.wizard.chooseOrderHint")}</div>
                </div>
              ) : ordreQ.isLoading ? (
                <div
                  className="border border-slate-200 rounded-md px-3 py-4 text-[12px] text-slate-500 text-center"
                  data-testid="text-linjer-laster"
                >
                  {t("refunds.wizard.loadingLines")}
                </div>
              ) : ordreQ.isError ? (
                <div
                  className="border border-rose-200 bg-rose-50 rounded-md px-3 py-3 text-[12px] text-rose-700"
                  data-testid="text-linjer-feil"
                >
                  {t("refunds.wizard.linesLoadError")}
                </div>
              ) : detalj.linjer.length === 0 ? (
                <div
                  className="border border-slate-200 rounded-md px-3 py-4 text-[12px] text-slate-500 text-center"
                  data-testid="text-linjer-tom"
                >
                  {t("refunds.wizard.noLines")}
                </div>
              ) : (
                <>
                  <ul className={`border rounded-md divide-y divide-slate-100 ${apiLinjerFeil ? "border-rose-300" : "border-slate-200"}`}>
                    {detalj.linjer.map((l) => (
                      <li key={l.id} className="flex items-center gap-3 px-3 py-2.5" data-testid={`row-linje-${l.id}`}>
                        <input type="checkbox" defaultChecked={l.valgt} className="w-4 h-4 rounded border-slate-300" data-testid={`checkbox-${l.id}`} />
                        <div className="flex-1">
                          <div className="text-sm text-slate-800">{l.navn}</div>
                          <div className="text-[11px] text-slate-500">{t("refunds.wizard.maxQty", { count: l.maxAnt })}</div>
                        </div>
                        <input type="text" defaultValue={l.antall} className="w-12 text-center text-sm border border-slate-200 rounded px-1 py-0.5 tabular-nums" data-testid={`input-antall-${l.id}`} />
                        <div className="w-20 text-right text-sm font-semibold tabular-nums">{l.belop}</div>
                      </li>
                    ))}
                  </ul>
                  {apiLinjerFeil && (
                    <div className="mt-1 text-[12px] text-rose-700" data-testid="text-linjer-feil">{apiLinjerFeil}</div>
                  )}
                  <div className="flex items-center justify-between mt-3 px-3 py-2 rounded-md bg-slate-50 border border-slate-200">
                    <span className="text-sm text-slate-700">{t("refunds.wizard.calculatedRefund")}</span>
                    <span className="text-base font-semibold text-slate-900 tabular-nums" data-testid="text-refusjon-sum">{detalj.refusjonSum}</span>
                  </div>
                </>
              )}
            </section>

            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("refunds.wizard.reasonLabel")}</div>
              <select key={r.id} defaultValue={detalj.arsakValgt} className={`w-full text-sm border rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 ${apiArsakFeil ? "border-rose-300 bg-rose-50/40" : "border-slate-200"}`} data-testid="select-arsak">
                {arsaker.map((a) => <option key={a} value={a}>{t(ARSAK_I18N_KEYS[a] ?? a)}</option>)}
              </select>
              {apiArsakFeil && (
                <div className="mt-1 text-[12px] text-rose-700" data-testid="text-arsak-feil">{apiArsakFeil}</div>
              )}
            </section>

            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("refunds.wizard.method")}</div>
              <div className="space-y-2">
                {(Object.keys(metodeMeta) as MetodeId[]).map((id) => {
                  const m = metodeMeta[id];
                  const valgt = detalj.metodeValgt === id;
                  return (
                    <label key={id} className={`flex items-center gap-3 p-2.5 rounded-md border cursor-pointer ${valgt ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:bg-slate-50"}`} data-testid={`radio-metode-${id}`}>
                      <span className={`w-3.5 h-3.5 rounded-full border ${valgt ? "border-slate-900" : "border-slate-300"} grid place-items-center`}>
                        {valgt && <span className="w-2 h-2 rounded-full bg-slate-900" />}
                      </span>
                      <div className="flex-1">
                        <div className="text-sm text-slate-800">{m.navn}</div>
                        <div className="text-[11px] text-slate-500">{m.sub}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>

            <section>
              <div className="flex items-center justify-between mb-2">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("refunds.wizard.commentLabel")}</div>
                {sistLagret && (
                  <div className="text-[11px] text-emerald-700 flex items-center gap-1" data-testid="text-kommentar-lagret">
                    <span>✓</span> {t("refunds.wizard.savedAt", { time: sistLagret })}
                  </div>
                )}
              </div>
              <textarea
                rows={2}
                value={kommentar}
                onChange={(e) => setKommentar(e.target.value)}
                placeholder={t("refunds.wizard.commentPlaceholder")}
                className={`w-full text-sm border rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none ${apiKommentarFeil ? "border-rose-300 bg-rose-50/40" : "border-slate-200"}`}
                data-testid="textarea-kommentar"
              />
              {(lagringsFeil || apiKommentarFeil) && (
                <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-kommentar-feil">
                  {lagringsFeil ?? apiKommentarFeil}
                </div>
              )}
              <div className="flex justify-end mt-2">
                <button
                  type="button"
                  onClick={lagreKommentar}
                  disabled={kommentar.trim().length === 0}
                  className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                  data-testid="btn-lagre-kommentar"
                >
                  {t("refunds.wizard.saveComment")}
                </button>
              </div>

              {historikk.length > 0 && (
                <div className="mt-3">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("refunds.wizard.history")}</div>
                  <div className="space-y-2">
                    {historikk.map((h, i) => {
                      const erRediger = redigerer === h.id;
                      const erBekreft = bekreftSlett === h.id;
                      const visKnapper = kanRedigere(h);
                      return (
                        <div key={h.id} className="rounded-md border border-slate-200 p-3 text-sm space-y-2" data-testid={`historikk-kommentar-${i}`}>
                          {erRediger ? (
                            <>
                              <textarea
                                rows={2}
                                value={redigerUtkast}
                                onChange={(e) => setRedigerUtkast(e.target.value)}
                                className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
                                data-testid={`textarea-rediger-kommentar-${i}`}
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={avbrytRediger}
                                  className="text-[12px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                                  data-testid={`btn-avbryt-rediger-kommentar-${i}`}
                                >
                                  {t("refunds.wizard.cancel")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => lagreRediger(h.id)}
                                  disabled={redigerUtkast.trim().length === 0}
                                  className="text-[12px] bg-slate-900 text-white rounded px-2 py-1 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                                  data-testid={`btn-lagre-rediger-kommentar-${i}`}
                                >
                                  {t("refunds.wizard.saveEdit")}
                                </button>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-slate-700" data-testid={`text-kommentar-tekst-${i}`}>{h.tekst}</div>
                              <div className="flex items-center justify-between">
                                <div className="text-[11px] text-slate-500">
                                  {h.av} — {h.tid}
                                  {h.endret && (
                                    <span className="ml-1 text-slate-400" data-testid={`text-kommentar-redigert-${i}`}>
                                      {t("refunds.wizard.editedAt", { time: h.endret })}
                                    </span>
                                  )}
                                </div>
                                {visKnapper && !erBekreft && (
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => startRediger(h.id, h.tekst)}
                                      className="text-[11px] text-slate-600 hover:text-slate-900 hover:underline"
                                      data-testid={`btn-rediger-kommentar-${i}`}
                                    >
                                      {t("refunds.wizard.edit")}
                                    </button>
                                    <span className="text-slate-300">·</span>
                                    <button
                                      type="button"
                                      onClick={() => setBekreftSlett(h.id)}
                                      className="text-[11px] text-rose-600 hover:text-rose-800 hover:underline"
                                      data-testid={`btn-slett-kommentar-${i}`}
                                    >
                                      {t("refunds.wizard.delete")}
                                    </button>
                                  </div>
                                )}
                                {!visKnapper && (
                                  <LaastForklaring forfatter={h.av} testid={`laast-kommentar-${i}`} />
                                )}
                              </div>
                              {erBekreft && (
                                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700 flex items-center justify-between" data-testid={`bekreft-slett-kommentar-${i}`}>
                                  <span>{t("refunds.wizard.confirmDeletePrompt")}</span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setBekreftSlett(null)}
                                      className="text-[12px] border border-rose-200 rounded px-2 py-1 hover:bg-rose-100"
                                      data-testid={`btn-avbryt-slett-kommentar-${i}`}
                                    >
                                      {t("refunds.wizard.cancel")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => slettKommentar(h.id)}
                                      className="text-[12px] bg-rose-600 text-white rounded px-2 py-1 hover:bg-rose-700"
                                      data-testid={`btn-bekreft-slett-kommentar-${i}`}
                                    >
                                      {t("refunds.wizard.confirmDelete")}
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
                </div>
              )}
            </section>
          </div>

          {(apiGenerellFeil || bekreftet) && (
            <div className="px-6 pb-3">
              {apiGenerellFeil && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-api-feil">
                  {apiGenerellFeil}
                </div>
              )}
              {bekreftet && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700" data-testid="text-bekreftelse">
                  ✓ {bekreftet}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="flex items-center gap-2 text-slate-400" data-testid="progress-steps">
              <span className={`text-sm ${detalj.steg >= 1 ? "text-slate-900" : ""}`}>{detalj.steg > 1 ? "✓" : detalj.steg === 1 ? "●" : "◯"}</span>
              <span className={`text-sm ${detalj.steg >= 2 ? "text-slate-900" : ""}`}>{detalj.steg > 2 ? "✓" : detalj.steg === 2 ? "●" : "◯"}</span>
              <span className={`text-sm ${detalj.steg >= 3 ? "text-slate-900" : ""}`}>{detalj.steg === 3 ? "●" : "◯"}</span>
              <span className="text-[11px] text-slate-500 ml-2">{stegTekst}</span>
            </div>
            <div className="flex gap-2">
              <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-tilbake">{t("refunds.wizard.back")}</button>
              <button
                type="button"
                onClick={detalj.steg === 3 ? sendTilApi : undefined}
                disabled={refundMutation.isPending || (detalj.steg === 3 && !erEkteOrdre)}
                className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
                data-testid="btn-neste"
                title={detalj.steg === 3 && !erEkteOrdre ? t("refunds.wizard.manualRequiresOrder") : undefined}
              >
                {refundMutation.isPending ? t("refunds.wizard.sending") : detalj.steg === 3 ? t("refunds.wizard.confirmRefund") : t("refunds.wizard.next")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RefusjonsWizard() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <RefusjonsWizardOverlay onClose={() => {}} />
    </div>
  );
}
