import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "./_shell";
import { loadRefundComment, saveRefundComment, nowHM, nowDateTime, nowTs } from "./_hubPersistence";
import { DemoRolleToggle, LaastForklaring, useDemoRolle } from "./_demoRolle";
import { useAdminMe } from "@/hooks/useAdminMe";

type RefundReasonCode = "duplicate" | "fraudulent" | "requested_by_customer" | "other";

function mapArsakTilReason(arsak: string): RefundReasonCode | undefined {
  if (!arsak || arsak === t("refusjonsWizard:velgAarsak")) return undefined;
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

const arsaker = [t("refusjonsWizard:velgAarsak"), "Defekt produkt", "Feilbestilling", "Ombestemt", "Allergi", "Feil farge", t("refusjonsWizard:feilStoerrelse"), "Annet"];
const ARSAK_I18N_KEYS: Record<string, string> = {
  t("refusjonsWizard:velgAarsak"):      "refunds.wizard.reasons.choose",
  "Defekt produkt":  "refunds.wizard.reasons.defective",
  "Feilbestilling":  "refunds.wizard.reasons.wrongOrder",
  "Ombestemt":       "refunds.wizard.reasons.changedMind",
  "Allergi":         "refunds.wizard.reasons.allergy",
  "Feil farge":      "refunds.wizard.reasons.wrongColor",
  t("refusjonsWizard:feilStoerrelse"):  "refunds.wizard.reasons.wrongSize",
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
};

const standardRecord: RefusjonRecord = {
  id: "RET-1042",
  ordre: "#RT-10847",
  kunde: "—",
  belop: "kr 1 890",
};

const detaljerByRefusjon: Record<string, RefusjonDetalj> = {
  "RET-1042": {
    linjer: [
      { id: "l1", navn: "SPF50 Mineral",         maxAnt: 1, antall: "1", belop: "kr 489", valgt: true  },
      { id: "l2", navn: "Self-Tan Mousse Light", maxAnt: 1, antall: "0", belop: "kr 0",   valgt: false },
      { id: "l3", navn: "Tan Eraser Mitt",       maxAnt: 1, antall: "0", belop: "kr 0",   valgt: false },
    ],
    refusjonSum: "kr 489",
    arsakValgt: "Defekt produkt",
    metodeValgt: "vipps",
    steg: 2,
    kommentar: "Vi beklager — pumpen var skadet ved levering. Full refusjon utbetales i dag.",
  },
  "RET-1041": {
    linjer: [
      { id: "l1", navn: "Self-Tan Mousse Light", maxAnt: 1, antall: "1", belop: "kr 690", valgt: true },
      { id: "l2", navn: "Bronze Glow Drops",     maxAnt: 1, antall: "0", belop: "kr 0",   valgt: false },
    ],
    refusjonSum: "kr 690",
    arsakValgt: "Feil farge",
    metodeValgt: "vipps",
    steg: 2,
    kommentar: "Du kan bytte til Bronze Glow Drops uten frakt — gi beskjed innen fredag.",
  },
  "RET-1040": {
    linjer: [
      { id: "l1", navn: "Bronze Glow Drops", maxAnt: 1, antall: "1", belop: "kr 990", valgt: true },
    ],
    refusjonSum: "kr 990",
    arsakValgt: "Ombestemt",
    metodeValgt: "kreditt",
    steg: 3,
    kommentar: "Kreditnota lagt til konto — gjelder neste ordre.",
  },
  "RET-1039": {
    linjer: [
      { id: "l1", navn: "After-Sun Balm", maxAnt: 1, antall: "1", belop: "kr 489", valgt: true },
    ],
    refusjonSum: "kr 489",
    arsakValgt: "Allergi",
    metodeValgt: "vipps",
    steg: 2,
    kommentar: "Vi beklager hud-reaksjonen — full refusjon utbetales og produktet kasseres.",
  },
  "RET-1038": {
    linjer: [
      { id: "l1", navn: "Tinted Moisturizer", maxAnt: 1, antall: "1", belop: "kr 590", valgt: true },
    ],
    refusjonSum: "kr 590",
    arsakValgt: "Feil farge",
    metodeValgt: "vipps",
    steg: 3,
    kommentar: "Refundert til Vipps 23 apr.",
  },
  "RET-1037": {
    linjer: [
      { id: "l1", navn: "SPF50 Mineral", maxAnt: 1, antall: "1", belop: "kr 489", valgt: true },
    ],
    refusjonSum: "kr 489",
    arsakValgt: "Defekt produkt",
    metodeValgt: "vipps",
    steg: 3,
    kommentar: "Refundert — produktet kassert pga. brudd i emballasje.",
  },
  "RET-1036": {
    linjer: [
      { id: "l1", navn: "Spray Tan Original", maxAnt: 1, antall: "1", belop: "kr 790", valgt: true },
    ],
    refusjonSum: "kr 790",
    arsakValgt: "Ombestemt",
    metodeValgt: "vipps",
    steg: 3,
    kommentar: "Angrerett innenfor 14 dager — full refusjon.",
  },
  "RET-1035": {
    linjer: [
      { id: "l1", navn: "Tan Eraser Mitt", maxAnt: 1, antall: "1", belop: "kr 290", valgt: true },
    ],
    refusjonSum: "kr 290",
    arsakValgt: t("refusjonsWizard:feilStoerrelse"),
    metodeValgt: "kreditt",
    steg: 3,
    kommentar: "Erstatningsprodukt sendt — kreditnota brukt.",
  },
  "RET-1034": {
    linjer: [
      { id: "l1", navn: "Solskin Oil Travel", maxAnt: 1, antall: "1", belop: "kr 380", valgt: true },
    ],
    refusjonSum: "kr 0",
    arsakValgt: "Defekt produkt",
    metodeValgt: "kort",
    steg: 2,
    kommentar: "Avvist — produkt ikke i originalemballasje. Kontakt kunde for avklaring.",
  },
  "RET-1033": {
    linjer: [
      { id: "l1", navn: "After-Sun Balm Refill", maxAnt: 1, antall: "1", belop: "kr 320", valgt: true },
    ],
    refusjonSum: "kr 320",
    arsakValgt: "Ombestemt",
    metodeValgt: "vipps",
    steg: 3,
    kommentar: "Refundert 22 apr.",
  },
};

function fallbackDetalj(r: RefusjonRecord): RefusjonDetalj {
  const linje: Linje = {
    id: "l1",
    navn: r.produkt ?? "Produktlinje",
    maxAnt: 1,
    antall: "1",
    belop: r.belop,
    valgt: true,
  };
  return {
    linjer: [linje],
    refusjonSum: r.belop,
    arsakValgt: r.arsak ?? t("refusjonsWizard:velgAarsak"),
    metodeValgt: "vipps",
    // Ekte ordrer har ingen lagret wizard-state — start på «klar til å bekrefte»
    // slik at admin kan trigge refusjonen direkte mot PSP-en.
    steg: 3,
    kommentar: "",
  };
}

const METODE_IDS: MetodeId[] = ["vipps", "kort", "kreditt"];

type KommentarHistorikk = { id: string; tekst: string; av: string; tid: string; endret?: string; ts?: number };

export function RefusjonsWizardOverlay({ onClose, record }: { onClose: () => void; record?: RefusjonRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const metodeMeta: Record<MetodeId, { navn: string; sub: string }> = {
    vipps:   { navn: t("refunds.wizard.methodMeta.vipps.name"),   sub: t("refunds.wizard.methodMeta.vipps.sub") },
    kort:    { navn: t("refunds.wizard.methodMeta.kort.name"),    sub: t("refunds.wizard.methodMeta.kort.sub") },
    kreditt: { navn: t("refunds.wizard.methodMeta.kreditt.name"), sub: t("refunds.wizard.methodMeta.kreditt.sub") },
  };
  // Initial-data hentes fra prop-en som åpner wizarden (RefusjonRecord) og
  // suppleres av en lokal seed-tabell for legacy demo-IDer. Selve refusjonen
  // utføres mot ekte PSP via POST /api/admin/orders/:id/refund (se
  // refundMutation under).
  const detalj: RefusjonDetalj =
    detaljerByRefusjon[r.id] ?? fallbackDetalj(r);
  const stegTekst = t("refunds.wizard.stepLabel", { step: detalj.steg });
  const erEkteOrdre = r.id !== "Ny" && !r.id.startsWith("RET-");

  // Persistert per refusjon-id på serveren: aktivt utkast + lagret historikk.
  // Andre brukere som åpner samme refusjon ser samme utkast og kommentarer.
  const { user: innloggetBruker } = useAdminMe();
  const NAVAERENDE_BRUKER = innloggetBruker?.name ?? "—";
  const [demoRolle] = useDemoRolle();
  const ER_ADMIN = demoRolle === "admin";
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
      return postRefund(r.id, body);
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
    const amount = parseBelopTilOre(detalj.refusjonSum);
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
      <DemoRolleToggle navaerendeBruker={NAVAERENDE_BRUKER} />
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
                                  data-testid={ t("refusjonsWizard:btnAvbrytRedigerKommentarI", { i: i })}
                                >
                                  {t("refunds.wizard.cancel")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => lagreRediger(h.id)}
                                  disabled={redigerUtkast.trim().length === 0}
                                  className="text-[12px] bg-slate-900 text-white rounded px-2 py-1 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                                  data-testid={ t("refusjonsWizard:btnLagreRedigerKommentarI", { i: i })}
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
                                      data-testid={ t("refusjonsWizard:btnSlettKommentarI", { i: i })}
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
                                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700 flex items-center justify-between" data-testid={ t("refusjonsWizard:bekreftSlettKommentarI", { i: i })}>
                                  <span>{t("refunds.wizard.confirmDeletePrompt")}</span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setBekreftSlett(null)}
                                      className="text-[12px] border border-rose-200 rounded px-2 py-1 hover:bg-rose-100"
                                      data-testid={ t("refusjonsWizard:btnAvbrytSlettKommentarI", { i: i })}
                                    >
                                      {t("refunds.wizard.cancel")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => slettKommentar(h.id)}
                                      className="text-[12px] bg-rose-600 text-white rounded px-2 py-1 hover:bg-rose-700"
                                      data-testid={ t("refusjonsWizard:btnBekreftSlettKommentarI", { i: i })}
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
