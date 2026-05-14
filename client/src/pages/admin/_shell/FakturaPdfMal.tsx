import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useEscClose } from "./_shell";
import {
  appendHendelse,
  formatHendelseTid,
  useFakturaHendelser,
  type FakturaHendelse,
} from "./fakturaHendelser";
import {
  apiInvoiceToFakturaRecord,
  apiLinesToFakturaLinjer,
  placeholderFakturaRecord,
  useFakturaParts,
  type FakturaLinje,
  type FakturaRecord,
} from "./FakturaDetaljDrawer";
import { useOrgSettings, usePlatformInvoices, usePlatformInvoice, type InvoiceRecipient } from "@/hooks/useAdminApi";

type FakturaMottaker = { navn: string; epost: string; type: "Faktura" | "Kvittering"; paa: boolean };

function readFakturaNrFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("nr");
  if (raw && raw.trim().length > 0) return raw.trim();
  return placeholderFakturaRecord.nr;
}

function parseBelopTallNok(belop: string): number {
  const tall = belop.replace(/[^\d]/g, "");
  return tall ? parseInt(tall, 10) : 0;
}

function formatKr(verdi: number): string {
  return `kr ${verdi.toLocaleString("nb-NO").replace(/,/g, " ")}`;
}

// Bygg en stabil 9-sifret KID fra faktura-nr (luhn-stil sjekksiffer for ekstra
// realisme). Samme nr gir alltid samme KID, slik at PDF-en matcher drawer-en.
function buildKid(nr: string): string {
  const sifre = nr.replace(/[^\d]/g, "");
  const grunn = (sifre + "0").slice(0, 8).padStart(8, "0");
  let sum = 0;
  for (let i = 0; i < grunn.length; i++) {
    const tall = parseInt(grunn[i], 10);
    sum += i % 2 === 0 ? tall * 2 : tall;
  }
  const sjekk = (10 - (sum % 10)) % 10;
  return grunn + sjekk;
}

// Trekker fakturadato fra forfall (forfall - 14 dager). Holder oss til samme
// dd.mm.yyyy-format som drawer-en bruker.
function fakturaDatoFra(forfall: string): string {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(forfall);
  if (!m) return forfall;
  const [, dd, mm, yyyy] = m;
  const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
  d.setDate(d.getDate() - 14);
  const dd2 = String(d.getDate()).padStart(2, "0");
  const mm2 = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd2}.${mm2}.${d.getFullYear()}`;
}

const EPOST_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const KUNDE_ID = "kunde";
const PAUSE_MS = 400;
const SEND_LATENCY_MIN_MS = 700;
const SEND_LATENCY_MAX_MS = 900;

type SendMottaker = {
  id: string;
  navn: string;
  epost: string;
  rolle: "Kunde" | "Intern";
};

type ResultatStatus = "ventende" | "aktiv" | "sendt" | "feilet";

type Resultat = SendMottaker & { status: ResultatStatus };

type SendStatus =
  | { kind: "idle" }
  | { kind: "validering"; melding: string }
  | { kind: "sending"; resultater: Resultat[] }
  | { kind: "feil"; melding: string; resultater: Resultat[] }
  | { kind: "ferdig"; resultater: Resultat[] };

type SekvensResultat = {
  sendte: SendMottaker[];
  feilede: SendMottaker[];
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function mockSend(epost: string): Promise<void> {
  const latency = SEND_LATENCY_MIN_MS + Math.random() * (SEND_LATENCY_MAX_MS - SEND_LATENCY_MIN_MS);
  return new Promise((resolve, reject) => {
    window.setTimeout(() => {
      // Demo-regel for å vise feil-flyten: e-poster som inneholder "fail" feiler.
      if (/fail/i.test(epost)) {
        reject(new Error(`Mailserveren avviste adressen ${epost}.`));
      } else {
        resolve();
      }
    }, latency);
  });
}

function SendEpostModal({
  fakturaNr,
  mottakerNavn,
  defaultEpost,
  interneFakturaMottakere,
  onClose,
  onMottakerSendt,
  onMottakerFeilet,
  onSekvensFerdig,
}: {
  fakturaNr: string;
  mottakerNavn: string;
  defaultEpost: string;
  interneFakturaMottakere: FakturaMottaker[];
  onClose: () => void;
  onMottakerSendt: (m: SendMottaker) => void;
  onMottakerFeilet: (m: SendMottaker, feilmelding: string) => void;
  onSekvensFerdig: (resultat: SekvensResultat) => void;
}) {
  const [kundeEpost, setKundeEpost] = useState(defaultEpost);
  const [valgteIder, setValgteIder] = useState<Set<string>>(() => {
    const s = new Set<string>([KUNDE_ID]);
    interneFakturaMottakere.forEach((m, i) => {
      if (m.paa) s.add(`intern-${i}`);
    });
    return s;
  });
  const [fortsettVedFeil, setFortsettVedFeil] = useState(true);
  const [status, setStatus] = useState<SendStatus>({ kind: "idle" });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);

  const sender = status.kind === "sending";
  const senderRef = useRef(sender);
  senderRef.current = sender;

  // Hold en stabil ref til lukke-handleren slik at Esc og backdrop alltid
  // kjører `handleLukkFerdig` når sekvensen er ferdig med feil — ellers ville
  // brukeren miste advarsel-toasten ved å trykke Esc eller klikke utenfor.
  const lukkRef = useRef<() => void>(onClose);

  // Block Esc-close mens vi sender, slik at en mock-utsending ikke avbrytes.
  useEscClose(() => {
    if (senderRef.current) return;
    lukkRef.current();
  });

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const trimmetKundeEpost = kundeEpost.trim();
  const kundeEpostGyldig = EPOST_REGEX.test(trimmetKundeEpost);
  const kundeValgt = valgteIder.has(KUNDE_ID);

  function toggleValgt(id: string) {
    setValgteIder((prev) => {
      const neste = new Set(prev);
      if (neste.has(id)) neste.delete(id);
      else neste.add(id);
      return neste;
    });
    if (status.kind === "validering") setStatus({ kind: "idle" });
  }

  function byggMottakerListe(): SendMottaker[] {
    const liste: SendMottaker[] = [];
    if (valgteIder.has(KUNDE_ID)) {
      liste.push({ id: KUNDE_ID, navn: mottakerNavn, epost: trimmetKundeEpost, rolle: "Kunde" });
    }
    interneFakturaMottakere.forEach((m, i) => {
      const id = `intern-${i}`;
      if (valgteIder.has(id)) {
        liste.push({ id, navn: m.navn, epost: m.epost, rolle: "Intern" });
      }
    });
    return liste;
  }

  async function kjorSekvens(initiale: Resultat[], stoppVedFeil: boolean) {
    cancelledRef.current = false;
    let arbeidsliste = initiale;
    setStatus({ kind: "sending", resultater: arbeidsliste });

    for (let i = 0; i < arbeidsliste.length; i++) {
      if (cancelledRef.current) return;
      const aktiv = arbeidsliste[i];
      if (aktiv.status === "sendt") continue;
      arbeidsliste = arbeidsliste.map((r, idx) => (idx === i ? { ...r, status: "aktiv" as const } : r));
      setStatus({ kind: "sending", resultater: arbeidsliste });

      try {
        await mockSend(aktiv.epost);
      } catch (err) {
        if (cancelledRef.current) return;
        const melding = err instanceof Error ? err.message : "Ukjent feil under utsending.";
        arbeidsliste = arbeidsliste.map((r, idx) => (idx === i ? { ...r, status: "feilet" as const } : r));
        onMottakerFeilet(
          { id: aktiv.id, navn: aktiv.navn, epost: aktiv.epost, rolle: aktiv.rolle },
          melding,
        );
        if (stoppVedFeil) {
          setStatus({ kind: "feil", melding, resultater: arbeidsliste });
          return;
        }
        // Hopp over og fortsett: marker som feilet, gå videre til neste mottaker.
        setStatus({ kind: "sending", resultater: arbeidsliste });
        const harFlereEtter = arbeidsliste.some((r, idx) => idx > i && r.status === "ventende");
        if (harFlereEtter) {
          await sleep(PAUSE_MS);
          if (cancelledRef.current) return;
        }
        continue;
      }
      if (cancelledRef.current) return;

      arbeidsliste = arbeidsliste.map((r, idx) => (idx === i ? { ...r, status: "sendt" as const } : r));
      onMottakerSendt({ id: aktiv.id, navn: aktiv.navn, epost: aktiv.epost, rolle: aktiv.rolle });
      setStatus({ kind: "sending", resultater: arbeidsliste });

      const finnesGjenstaende = arbeidsliste.some((r) => r.status === "ventende");
      if (finnesGjenstaende) {
        await sleep(PAUSE_MS);
        if (cancelledRef.current) return;
      }
    }

    const sendte = arbeidsliste
      .filter((r) => r.status === "sendt")
      .map(({ status: _s, ...rest }) => rest);
    const feilede = arbeidsliste
      .filter((r) => r.status === "feilet")
      .map(({ status: _s, ...rest }) => rest);

    if (feilede.length > 0) {
      // Hold modalen åpen så brukeren kan se hvilke som feilet og prøve på nytt.
      setStatus({ kind: "ferdig", resultater: arbeidsliste });
      return;
    }
    onSekvensFerdig({ sendte, feilede });
  }

  function handleSend() {
    if (sender) return;
    if (kundeValgt && !kundeEpostGyldig) {
      setStatus({ kind: "validering", melding: "Skriv inn en gyldig e-postadresse for kunden." });
      inputRef.current?.focus();
      return;
    }
    const liste = byggMottakerListe();
    if (liste.length === 0) {
      setStatus({ kind: "validering", melding: "Velg minst én mottaker." });
      return;
    }
    void kjorSekvens(liste.map((m) => ({ ...m, status: "ventende" as const })), !fortsettVedFeil);
  }

  function handleProvPaaNytt() {
    if (status.kind !== "feil" && status.kind !== "ferdig") return;
    const gjenstaende = status.resultater.filter((r) => r.status === "feilet" || r.status === "ventende");
    if (gjenstaende.length === 0) return;
    // Behold de allerede sendte i resultatlisten slik at brukeren ser hele bildet,
    // men kjør kun de gjenstående på nytt.
    const sendteFra = status.resultater.filter((r) => r.status === "sendt");
    const ny: Resultat[] = [
      ...sendteFra,
      ...gjenstaende.map((r) => ({ ...r, status: "ventende" as const })),
    ];
    void kjorSekvens(ny, !fortsettVedFeil);
  }

  function handleLukkFerdig() {
    if (status.kind !== "ferdig") return;
    const sendte = status.resultater
      .filter((r) => r.status === "sendt")
      .map(({ status: _s, ...rest }) => rest);
    const feilede = status.resultater
      .filter((r) => r.status === "feilet")
      .map(({ status: _s, ...rest }) => rest);
    onSekvensFerdig({ sendte, feilede });
  }

  // Hold lukke-ref-en synkronisert med tilstanden, slik at Esc og backdrop
  // bruker `handleLukkFerdig` (som sender med sendte/feilede) når sekvensen
  // har fullført med feil, men `onClose` ellers.
  lukkRef.current = status.kind === "ferdig" ? handleLukkFerdig : onClose;

  const valgtAntall = valgteIder.size;
  const sendKnappTekst = valgtAntall <= 1 ? "Send faktura" : `Send til ${valgtAntall} mottakere`;
  const harFeil = status.kind === "feil";
  const erFerdigMedFeil = status.kind === "ferdig";
  const visResultater = status.kind === "sending" || status.kind === "feil" || status.kind === "ferdig";
  const aktivResultat = status.kind === "sending" ? status.resultater.find((r) => r.status === "aktiv") : null;
  const sendtAntallVisning = visResultater
    ? status.resultater.filter((r) => r.status === "sendt").length
    : 0;
  const feiletAntallVisning = visResultater
    ? status.resultater.filter((r) => r.status === "feilet").length
    : 0;
  const totalAntallVisning = visResultater ? status.resultater.length : 0;
  const aktivIndeks = visResultater && aktivResultat
    ? status.resultater.findIndex((r) => r.id === aktivResultat.id) + 1
    : 0;
  const ferdigeAntall = sendtAntallVisning + feiletAntallVisning;
  const progressPct = totalAntallVisning > 0
    ? Math.round((ferdigeAntall / totalAntallVisning) * 100)
    : 0;

  return (
    <div className="fixed inset-0 z-[60]" data-testid="overlay-send-epost">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={sender ? undefined : () => lukkRef.current()}
        data-testid="backdrop-send-epost"
      />
      <div className="relative z-10 min-h-screen grid place-items-center p-6 pointer-events-none">
        <div
          className="bg-white rounded-lg shadow-2xl w-full max-w-md border border-slate-200 pointer-events-auto"
          data-testid="modal-send-epost"
          role="dialog"
          aria-modal="true"
          aria-labelledby="send-epost-tittel"
        >
          <div className="px-5 py-4 border-b border-slate-200">
            <div id="send-epost-tittel" className="text-base font-semibold text-slate-900">
              Send faktura via e-post
            </div>
            <div className="text-[12px] text-slate-500 mt-0.5">
              Faktura <span className="font-mono" data-testid="text-modal-faktura-nr">{fakturaNr}</span> sendes som PDF-vedlegg.
            </div>
          </div>

          <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1.5">Mottakere</div>
              <ul className="rounded-md border border-slate-200 divide-y divide-slate-100 bg-white" data-testid="list-mottakere">
                <li className="px-3 py-2.5 flex items-start gap-2.5" data-testid="row-mottaker-kunde">
                  <input
                    type="checkbox"
                    checked={kundeValgt}
                    disabled={sender}
                    onChange={() => toggleValgt(KUNDE_ID)}
                    className="mt-1 accent-cyan-600"
                    data-testid="checkbox-mottaker-kunde"
                    aria-label={`Velg kunde ${mottakerNavn}`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-slate-900" data-testid="text-mottaker-navn">{mottakerNavn}</span>
                      <span className="text-[10px] tracking-wider uppercase text-cyan-700 bg-cyan-50 border border-cyan-100 rounded px-1.5 py-0.5">Kunde</span>
                    </div>
                    <input
                      ref={inputRef}
                      type="email"
                      value={kundeEpost}
                      disabled={sender || !kundeValgt}
                      onChange={(e) => {
                        setKundeEpost(e.target.value);
                        if (status.kind === "validering") setStatus({ kind: "idle" });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                      className={`mt-1.5 w-full text-[12px] border rounded-md px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-200 font-mono ${
                        status.kind === "validering" && kundeValgt && !kundeEpostGyldig
                          ? "border-rose-400 bg-rose-50"
                          : "border-slate-200"
                      } ${sender || !kundeValgt ? "opacity-60" : ""}`}
                      data-testid="input-mottaker-epost"
                      aria-invalid={status.kind === "validering" && kundeValgt && !kundeEpostGyldig}
                    />
                    <div className="text-[10px] text-slate-500 mt-1">Du kan overstyre adressen før utsending.</div>
                  </div>
                </li>

                {interneFakturaMottakere.map((m, i) => {
                  const id = `intern-${i}`;
                  const valgt = valgteIder.has(id);
                  return (
                    <li
                      key={id}
                      className="px-3 py-2.5 flex items-center gap-2.5"
                      data-testid={`row-mottaker-intern-${i}`}
                    >
                      <input
                        type="checkbox"
                        checked={valgt}
                        disabled={sender}
                        onChange={() => toggleValgt(id)}
                        className="accent-cyan-600"
                        data-testid={`checkbox-mottaker-intern-${i}`}
                        aria-label={`Velg ${m.navn}`}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] text-slate-900 truncate">{m.navn}</div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">{m.epost}</div>
                      </div>
                      <span className="text-[10px] tracking-wider uppercase text-slate-500 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">Intern</span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="flex items-start gap-2.5 px-1" data-testid="row-fortsett-ved-feil">
              <input
                id="toggle-fortsett-feil"
                type="checkbox"
                checked={fortsettVedFeil}
                disabled={sender}
                onChange={(e) => setFortsettVedFeil(e.target.checked)}
                className="mt-0.5 accent-cyan-600"
                data-testid="checkbox-fortsett-ved-feil"
              />
              <label htmlFor="toggle-fortsett-feil" className="text-[12px] text-slate-700 leading-snug select-none">
                <span className="font-medium text-slate-900">Hopp over feil og fortsett</span>
                <span className="block text-slate-500 text-[11px] mt-0.5">
                  {fortsettVedFeil
                    ? "Sekvensen kjører videre selv om noen mottakere feiler. Feilede samles i en oppsummering."
                    : "Sekvensen stopper ved første feil slik at du kan rette opp før resten sendes."}
                </span>
              </label>
            </div>

            {status.kind === "validering" && (
              <div
                className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2"
                data-testid="text-send-feil"
                role="alert"
              >
                {status.melding}
              </div>
            )}

            {visResultater && (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-3" data-testid="panel-send-progresjon">
                {status.kind === "sending" && aktivResultat && (
                  <div className="flex items-center gap-2 text-[12px] text-slate-700" data-testid="text-aktiv-mottaker">
                    <span
                      aria-hidden
                      className="inline-block w-3 h-3 border-2 border-cyan-200 border-t-cyan-600 rounded-full animate-spin"
                    />
                    <span>
                      Sender til <span className="font-medium text-slate-900">{aktivResultat.navn}</span>
                      {" "}<span className="tabular-nums text-slate-500">({aktivIndeks}/{totalAntallVisning})</span>…
                    </span>
                  </div>
                )}
                {status.kind === "feil" && (
                  <div
                    className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2 py-1.5 mb-2"
                    data-testid="text-sekvens-feil"
                    role="alert"
                  >
                    {status.melding}
                  </div>
                )}
                {status.kind === "ferdig" && (
                  <div
                    className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5 mb-2"
                    data-testid="text-sekvens-oppsummering"
                    role="status"
                  >
                    Sekvens fullført med feil.{" "}
                    <span className="font-semibold text-emerald-700" data-testid="text-oppsummering-sendt">
                      {sendtAntallVisning} sendt
                    </span>
                    {", "}
                    <span className="font-semibold text-rose-700" data-testid="text-oppsummering-feilet">
                      {feiletAntallVisning} feilet
                    </span>
                    . Trykk «Prøv på nytt» for å sende på nytt til de feilede.
                  </div>
                )}
                <div className="mt-2 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${erFerdigMedFeil ? "bg-amber-500" : "bg-cyan-500"}`}
                    style={{ width: `${progressPct}%` }}
                    data-testid="progress-bar"
                  />
                </div>
                <ul className="mt-3 space-y-1" data-testid="list-resultater">
                  {status.resultater.map((r, i) => {
                    const ikon = r.status === "sendt" ? "✓" : r.status === "feilet" ? "✗" : r.status === "aktiv" ? "…" : "○";
                    const farge = r.status === "sendt"
                      ? "text-emerald-700 bg-emerald-50 border-emerald-100"
                      : r.status === "feilet"
                        ? "text-rose-700 bg-rose-50 border-rose-200"
                        : r.status === "aktiv"
                          ? "text-cyan-700 bg-cyan-50 border-cyan-100"
                          : "text-slate-500 bg-white border-slate-200";
                    const etikett = r.status === "sendt" ? "Sendt" : r.status === "feilet" ? "Feilet" : r.status === "aktiv" ? "Sender" : "Venter";
                    return (
                      <li key={r.id} className="flex items-center gap-2 text-[12px]" data-testid={`resultat-${i}`}>
                        <span className={`w-5 h-5 grid place-items-center rounded-full border ${farge} text-[11px]`} aria-hidden>{ikon}</span>
                        <span className="text-slate-800 font-medium">{r.navn}</span>
                        <span className="text-slate-500 font-mono truncate">{r.epost}</span>
                        <span className="ml-auto text-[10px] tracking-wider uppercase text-slate-500" data-testid={`resultat-status-${i}`}>{etikett}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50/60">
            <button
              type="button"
              onClick={erFerdigMedFeil ? handleLukkFerdig : onClose}
              disabled={sender}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
              data-testid="btn-avbryt-send"
            >
              {erFerdigMedFeil ? "Lukk" : "Avbryt"}
            </button>
            {harFeil || erFerdigMedFeil ? (
              <button
                type="button"
                onClick={handleProvPaaNytt}
                className="text-[12px] bg-cyan-600 text-white rounded-md px-3 py-1.5 hover:bg-cyan-700 flex items-center gap-1.5"
                data-testid="btn-prov-paa-nytt"
              >
                <span aria-hidden>↻</span>{" "}
                {erFerdigMedFeil
                  ? `Prøv på nytt (${feiletAntallVisning})`
                  : "Prøv på nytt"}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSend}
                disabled={sender || valgtAntall === 0}
                className="text-[12px] bg-cyan-600 text-white rounded-md px-3 py-1.5 hover:bg-cyan-700 disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-1.5"
                data-testid="btn-bekreft-send"
              >
                {sender ? (
                  <>
                    <span
                      aria-hidden
                      className="inline-block w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin"
                    />
                    Sender …
                  </>
                ) : (
                  <>
                    <span aria-hidden>✉</span> {sendKnappTekst}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function HendelserPanel({ hendelser }: { hendelser: FakturaHendelse[] }) {
  if (hendelser.length === 0) return null;
  return (
    <div className="max-w-[680px] mx-auto mt-4 bg-white rounded-md border border-slate-200 shadow-sm" data-testid="panel-hendelser">
      <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">Hendelser</div>
        <div className="text-[10px] text-slate-400 tabular-nums">{hendelser.length} oppføring{hendelser.length === 1 ? "" : "er"}</div>
      </div>
      <ul className="divide-y divide-slate-100">
        {hendelser.map((h, i) => {
          const erFeil = h.type === "epost-feilet";
          const ikonKlasse = erFeil
            ? "bg-rose-50 text-rose-600 border border-rose-200"
            : "bg-emerald-50 text-emerald-600";
          const ikon = erFeil ? "!" : "✓";
          const radKlasse = erFeil ? "px-4 py-2.5 flex items-start gap-3 bg-rose-50/40" : "px-4 py-2.5 flex items-start gap-3";
          const tekstKlasse = erFeil ? "text-[12px] text-rose-800 font-medium" : "text-[12px] text-slate-800";
          return (
            <li
              key={h.id}
              className={radKlasse}
              data-testid={`hendelse-${i}`}
              data-hendelse-type={h.type}
            >
              <span
                className={`w-6 h-6 rounded-full grid place-items-center text-[12px] shrink-0 ${ikonKlasse}`}
                aria-hidden
              >
                {ikon}
              </span>
              <div className="flex-1 min-w-0">
                <div className={tekstKlasse} data-testid={`text-hendelse-tekst-${i}`}>{h.tekst}</div>
                {erFeil && h.feilmelding && (
                  <div
                    className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1 mt-1"
                    data-testid={`text-hendelse-feilmelding-${i}`}
                  >
                    {h.feilmelding}
                  </div>
                )}
                <div className="text-[10px] text-slate-400 font-mono mt-0.5" data-testid={`text-hendelse-tid-${i}`}>
                  {formatHendelseTid(h.tidspunkt)}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SuksessToast({
  sendte,
  feilede,
  onClose,
}: {
  sendte: SendMottaker[];
  feilede: SendMottaker[];
  onClose: () => void;
}) {
  const harFeil = feilede.length > 0;
  useEffect(() => {
    const t = window.setTimeout(onClose, harFeil ? 6500 : 4000);
    return () => window.clearTimeout(t);
  }, [onClose, harFeil]);
  const flereMottakere = sendte.length > 1;
  const ingenSendt = sendte.length === 0;
  const accentBg = harFeil ? "bg-amber-500" : "bg-emerald-500";
  const accentBorder = harFeil ? "border-amber-200" : "border-emerald-100";
  const tittel = ingenSendt
    ? "Faktura ikke sendt"
    : harFeil
      ? "Faktura delvis sendt"
      : "Faktura sendt";
  return (
    <div
      className={`fixed right-6 bottom-6 z-[70] flex items-stretch gap-3 bg-white rounded-lg shadow-xl border w-[380px] overflow-hidden ${accentBorder}`}
      data-testid={harFeil ? "toast-send-advarsel" : "toast-send-suksess"}
      role="status"
      aria-live="polite"
    >
      <div className={`w-10 grid place-items-center text-white text-base font-semibold ${accentBg}`}>
        <span aria-hidden>{harFeil ? "!" : "✓"}</span>
      </div>
      <div className="flex-1 py-2.5 pr-2 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div className="text-[13px] font-semibold text-slate-900" data-testid="text-toast-tittel">
            {tittel}
          </div>
          <button
            onClick={onClose}
            className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-0.5 rounded hover:bg-slate-100"
            data-testid="btn-lukk-toast-suksess"
          >
            Lukk
          </button>
        </div>
        {harFeil ? (
          <div className="text-[12px] text-slate-600 mt-0.5" data-testid="text-toast-melding">
            <span className="font-medium text-emerald-700" data-testid="text-toast-antall-sendt">
              {sendte.length} sendt
            </span>
            {", "}
            <span className="font-medium text-rose-700" data-testid="text-toast-antall-feilet">
              {feilede.length} feilet
            </span>
            .
          </div>
        ) : flereMottakere ? (
          <div className="text-[12px] text-slate-600 mt-0.5" data-testid="text-toast-melding">
            Faktura sendt til{" "}
            <span className="font-medium text-slate-800" data-testid="text-toast-antall">{sendte.length} mottakere</span>.
          </div>
        ) : (
          <div className="text-[12px] text-slate-600 mt-0.5" data-testid="text-toast-melding">
            PDF sendt til{" "}
            <span className="font-medium text-slate-800" data-testid="text-toast-mottaker">
              {sendte[0]?.epost ?? ""}
            </span>
            .
          </div>
        )}
      </div>
    </div>
  );
}

async function lastNedFakturaPdf(opts: {
  fakturaNr: string;
  record: FakturaRecord;
  linjer: FakturaLinje[];
  subtotalEksMva: number;
  mvaInkl: number;
  total: number;
  kid: string;
  fakturaDato: string;
  mottakerNavn: string;
  mottakerEpost: string;
}) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });

  const pageW = 210;
  const margin = 18;
  const slate900: [number, number, number] = [15, 23, 42];
  const slate800: [number, number, number] = [30, 41, 59];
  const slate700: [number, number, number] = [51, 65, 85];
  const slate600: [number, number, number] = [71, 85, 105];
  const slate500: [number, number, number] = [100, 116, 139];
  const slate200: [number, number, number] = [226, 232, 240];
  const white: [number, number, number] = [255, 255, 255];

  let y = margin;

  doc.setFillColor(...slate900);
  doc.roundedRect(margin, y, 9, 9, 1.2, 1.2, "F");
  doc.setTextColor(...white);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("M", margin + 4.5, y + 6.2, { align: "center" });

  doc.setTextColor(...slate900);
  doc.setFontSize(12);
  doc.text("MATRIXCORE AS", margin + 13, y + 4.5);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...slate600);
  doc.setFontSize(8.5);
  doc.text("Akersgata 24", margin + 13, y + 9);
  doc.text("0158 Oslo, NO", margin + 13, y + 12.5);
  doc.text("Org.nr 918 332 410 MVA", margin + 13, y + 16);

  doc.setTextColor(...slate900);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(24);
  doc.text("FAKTURA", pageW - margin, y + 6, { align: "right" });

  doc.setFontSize(8.5);
  const labelX = pageW - margin - 32;
  const valueX = pageW - margin;
  doc.setTextColor(...slate500);
  doc.text("Faktura-nr", labelX, y + 13, { align: "left" });
  doc.text("Periode", labelX, y + 17, { align: "left" });
  doc.text("Fakturadato", labelX, y + 21, { align: "left" });
  doc.text("Forfallsdato", labelX, y + 25, { align: "left" });
  doc.setTextColor(...slate900);
  doc.setFont("courier", "normal");
  doc.text(opts.fakturaNr, valueX, y + 13, { align: "right" });
  doc.text(opts.record.periode, valueX, y + 17, { align: "right" });
  doc.text(opts.fakturaDato, valueX, y + 21, { align: "right" });
  doc.text(opts.record.forfall, valueX, y + 25, { align: "right" });

  y += 40;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...slate500);
  doc.text("TIL", margin, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...slate900);
  doc.text(opts.mottakerNavn, margin, y + 5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...slate600);
  doc.text("Storgata 1", margin, y + 9.5);
  doc.text("0184 Oslo", margin, y + 13);
  doc.text("Org.nr 923 456 789 MVA", margin, y + 16.5);

  y += 26;

  const colBeskX = margin;
  const colAntallX = pageW - margin - 70;
  const colPrisX = pageW - margin - 48;
  const colMvaX = pageW - margin - 26;
  const colSumX = pageW - margin;

  doc.setFontSize(7.5);
  doc.setTextColor(...slate500);
  doc.text("BESKRIVELSE", colBeskX, y);
  doc.text("ANTALL", colAntallX, y, { align: "right" });
  doc.text("PRIS", colPrisX, y, { align: "right" });
  doc.text("MVA", colMvaX, y, { align: "right" });
  doc.text("SUM", colSumX, y, { align: "right" });

  doc.setDrawColor(...slate900);
  doc.setLineWidth(0.5);
  doc.line(margin, y + 1.5, pageW - margin, y + 1.5);

  y += 6;
  doc.setFontSize(9.5);
  doc.setDrawColor(...slate200);
  doc.setLineWidth(0.2);
  for (const l of opts.linjer) {
    doc.setTextColor(...slate800);
    doc.setFont("helvetica", "normal");
    doc.text(l.beskrivelse, colBeskX, y);
    doc.setTextColor(...slate700);
    doc.text(String(l.antall), colAntallX, y, { align: "right" });
    doc.text(l.pris, colPrisX, y, { align: "right" });
    doc.setTextColor(...slate500);
    doc.text(l.mva, colMvaX, y, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...slate900);
    doc.text(l.sum, colSumX, y, { align: "right" });
    doc.line(margin, y + 2.5, pageW - margin, y + 2.5);
    y += 7;
  }

  y += 4;
  const totalsLabelX = pageW - margin - 50;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...slate500);
  doc.text("Subtotal eks. MVA", totalsLabelX, y);
  doc.setTextColor(...slate700);
  doc.text(formatKr(opts.subtotalEksMva), colSumX, y, { align: "right" });
  y += 5;
  doc.setTextColor(...slate500);
  doc.text("MVA 25 %", totalsLabelX, y);
  doc.setTextColor(...slate700);
  doc.text(formatKr(opts.mvaInkl), colSumX, y, { align: "right" });
  y += 3;

  doc.setDrawColor(...slate900);
  doc.setLineWidth(0.5);
  doc.line(totalsLabelX, y, pageW - margin, y);
  y += 5;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...slate900);
  doc.text("Total", totalsLabelX, y);
  doc.setFontSize(14);
  doc.text(opts.record.belop, colSumX, y + 0.5, { align: "right" });

  y += 12;

  doc.setDrawColor(...slate200);
  doc.setFillColor(248, 250, 252);
  doc.setLineWidth(0.2);
  doc.roundedRect(margin, y, pageW - 2 * margin, 18, 1.5, 1.5, "FD");

  const piX1 = margin + 5;
  const piX2 = margin + (pageW - 2 * margin) / 3 + 5;
  const piX3 = margin + (2 * (pageW - 2 * margin)) / 3 + 5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...slate500);
  doc.text("KONTO", piX1, y + 6);
  doc.text("KID", piX2, y + 6);
  doc.text("BANK", piX3, y + 6);
  doc.setFont("courier", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...slate800);
  doc.text("1234.56.78901", piX1, y + 12);
  doc.text(opts.kid, piX2, y + 12);
  doc.setFont("helvetica", "normal");
  doc.text("Sparebank 1", piX3, y + 12);

  y += 30;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...slate700);
  doc.text("Takk for at du bruker MatrixCore", pageW / 2, y, { align: "center" });
  doc.setTextColor(...slate500);
  doc.text("Spørsmål: faktura@matrixcore.no", pageW / 2, y + 4.5, { align: "center" });
  doc.setFont("courier", "normal");
  doc.text("matrixcore.no", pageW / 2, y + 9, { align: "center" });

  doc.save(`Faktura-${opts.fakturaNr}.pdf`);
}

export default function FakturaPdfMal() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const [modalApen, setModalApen] = useState(false);
  const [toast, setToast] = useState<SekvensResultat | null>(null);
  const { data: org } = useOrgSettings();
  const { avsender: fakturaAvsender, mottaker: fakturaMottaker, betaling: fakturaBetaling } = useFakturaParts();
  const interneFakturaMottakere = useMemo<FakturaMottaker[]>(
    () =>
      (org?.invoiceRecipients ?? [])
        .filter((m: InvoiceRecipient) => m.type === "Faktura")
        .map((m: InvoiceRecipient) => ({
          navn: m.name || m.email,
          epost: m.email,
          type: m.type,
          paa: m.enabled,
        })),
    [org?.invoiceRecipients],
  );
  const defaultKundeEpost = (org?.contactEmail ?? "").trim() || "faktura@kunde.no";

  useEffect(() => {
    const styleId = "faktura-print-style";
    if (document.getElementById(styleId)) return;
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      @media print {
        @page { size: A4; margin: 0; }
        html, body { background: #ffffff !important; margin: 0 !important; padding: 0 !important; }
        body * { visibility: hidden !important; }
        [data-testid="paper-faktura"], [data-testid="paper-faktura"] * { visibility: visible !important; }
        [data-testid="paper-faktura"] {
          position: absolute !important;
          left: 0 !important;
          top: 0 !important;
          width: 210mm !important;
          min-height: 297mm !important;
          margin: 0 !important;
          padding: 18mm !important;
          box-shadow: none !important;
          border: 0 !important;
          background: #ffffff !important;
        }
      }
    `;
    document.head.appendChild(style);
    return () => {
      const existing = document.getElementById(styleId);
      if (existing) existing.remove();
    };
  }, []);

  const fakturaNrFromUrl = useMemo(() => readFakturaNrFromSearch(search), [search]);
  const platformInvoicesQuery = usePlatformInvoices();
  const matchedInvoice = useMemo(
    () => (platformInvoicesQuery.data?.invoices ?? []).find((i) => i.invoiceNumber === fakturaNrFromUrl) ?? null,
    [platformInvoicesQuery.data, fakturaNrFromUrl],
  );
  const detailQuery = usePlatformInvoice(matchedInvoice?.id ?? null);
  const { record, linjer, fakturaNr } = useMemo(() => {
    const r: FakturaRecord = matchedInvoice ? apiInvoiceToFakturaRecord(matchedInvoice) : placeholderFakturaRecord;
    const apiLines = detailQuery.data?.lines ?? [];
    const l: FakturaLinje[] = apiLines.length > 0 ? apiLinesToFakturaLinjer(apiLines) : [];
    return { record: r, linjer: l, fakturaNr: r.nr };
  }, [matchedInvoice, detailQuery.data]);

  const hendelser = useFakturaHendelser(fakturaNr);

  const total = parseBelopTallNok(record.belop);
  // Kr-beløpene i mock-dataen er inkl. MVA. Splitt opp slik at PDF-en viser
  // korrekt subtotal og MVA (25/125 = 20 % av total).
  const mvaInkl = Math.round(total * 0.2);
  const subtotalEksMva = total - mvaInkl;
  const kid = buildKid(fakturaNr);
  const fakturaDato = fakturaDatoFra(record.forfall);

  function handleClose() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    setLocation("/admin/p/FakturaAbo");
  }

  function handleMottakerSendt(m: SendMottaker) {
    appendHendelse(fakturaNr, {
      type: "epost-sendt",
      tekst: m.navn ? `Sendt til ${m.navn} (${m.epost})` : `Sendt til ${m.epost}`,
    });
  }

  function handleMottakerFeilet(m: SendMottaker, feilmelding: string) {
    appendHendelse(fakturaNr, {
      type: "epost-feilet",
      tekst: m.navn ? `Feilet: ${m.navn} (${m.epost})` : `Feilet: ${m.epost}`,
      feilmelding,
    });
  }

  function handleSekvensFerdig(resultat: SekvensResultat) {
    setModalApen(false);
    if (resultat.sendte.length === 0 && resultat.feilede.length === 0) return;
    setToast(resultat);
  }

  function handleLastNed() {
    void lastNedFakturaPdf({
      fakturaNr,
      record,
      linjer,
      subtotalEksMva,
      mvaInkl,
      total,
      kid,
      fakturaDato,
      mottakerNavn: fakturaMottaker.navn,
      mottakerEpost: defaultKundeEpost,
    });
  }

  function handleSkrivUt() {
    if (typeof window !== "undefined") window.print();
  }

  return (
    <div className="min-h-screen bg-slate-200 py-8 px-6" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="max-w-[680px] mx-auto mb-4 flex items-center justify-between bg-white rounded-md border border-slate-200 px-4 py-2 shadow-sm">
        <div className="text-[12px] text-slate-600 font-mono" data-testid="text-fil-navn">Faktura {fakturaNr}.pdf</div>
        <div className="flex items-center gap-1.5">
          <button onClick={handleLastNed} className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 flex items-center gap-1" data-testid="btn-last-ned">
            <span aria-hidden>▤</span> Last ned
          </button>
          <button onClick={handleSkrivUt} className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50" data-testid="btn-skriv-ut">Skriv ut</button>
          <button
            onClick={() => setModalApen(true)}
            className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 flex items-center gap-1"
            data-testid="btn-send-epost"
          >
            <span aria-hidden>✉</span> Send via e-post
          </button>
          <button onClick={handleClose} className="text-[12px] bg-slate-900 text-white rounded-md px-2.5 py-1" data-testid="btn-lukk">Lukk</button>
        </div>
      </div>

      <div
        className="mx-auto bg-white shadow-xl border border-slate-300"
        style={{ width: 794 * 0.8, minHeight: 1123 * 0.8, padding: 56 }}
        data-testid="paper-faktura"
      >
        <div className="flex items-start justify-between">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-md bg-slate-900 text-white grid place-items-center text-base" aria-hidden>◧</span>
            <div>
              <div className="text-[15px] font-bold text-slate-900 tracking-wide" data-testid="text-faktura-avsender">{fakturaAvsender.navn}</div>
              <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                {fakturaAvsender.adresse1}<br />
                {fakturaAvsender.adresse2}<br />
                {fakturaAvsender.orgnr}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[28px] font-light text-slate-900 tracking-widest">FAKTURA</div>
            <table className="text-[11px] text-slate-700 mt-2 ml-auto">
              <tbody>
                <tr><td className="text-slate-500 pr-3 text-left">Faktura-nr</td><td className="font-mono tabular-nums" data-testid="text-faktura-nr">{fakturaNr}</td></tr>
                <tr><td className="text-slate-500 pr-3 text-left">Periode</td><td className="font-mono tabular-nums" data-testid="text-faktura-periode">{record.periode}</td></tr>
                <tr><td className="text-slate-500 pr-3 text-left">Fakturadato</td><td className="font-mono tabular-nums" data-testid="text-faktura-dato">{fakturaDato}</td></tr>
                <tr><td className="text-slate-500 pr-3 text-left">Forfallsdato</td><td className="font-mono tabular-nums" data-testid="text-faktura-forfall">{record.forfall}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-10">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">Til</div>
          <div className="text-[13px] text-slate-900 font-semibold mt-1" data-testid="text-faktura-kunde">{fakturaMottaker.navn}</div>
          <div className="text-[11px] text-slate-600 leading-relaxed" data-testid="text-faktura-kunde-adresse">
            {fakturaMottaker.adresse1}<br />
            {fakturaMottaker.adresse2}<br />
            {fakturaMottaker.orgnr}
          </div>
        </div>

        <table className="w-full text-[12px] mt-8">
          <thead>
            <tr className="text-[10px] tracking-wider text-slate-500 uppercase border-b-2 border-slate-900">
              <th className="text-left py-2">Beskrivelse</th>
              <th className="text-center w-16">Antall</th>
              <th className="text-right w-24">Pris</th>
              <th className="text-right w-16">MVA</th>
              <th className="text-right w-28">Sum</th>
            </tr>
          </thead>
          <tbody>
            {linjer.map((l, i) => (
              <tr key={i} className="border-b border-slate-200" data-testid={`row-fakturalinje-${i}`}>
                <td className="py-2.5 text-slate-800">{l.beskrivelse}</td>
                <td className="text-center tabular-nums text-slate-700">{l.antall}</td>
                <td className="text-right tabular-nums text-slate-700">{l.pris}</td>
                <td className="text-right tabular-nums text-slate-500">{l.mva}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900">{l.sum}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end mt-6">
          <table className="text-[12px] text-slate-700 w-72">
            <tbody>
              <tr>
                <td className="text-slate-500 py-1">Subtotal eks. MVA</td>
                <td className="text-right tabular-nums" data-testid="text-faktura-subtotal">{formatKr(subtotalEksMva)}</td>
              </tr>
              <tr>
                <td className="text-slate-500 py-1">MVA 25 %</td>
                <td className="text-right tabular-nums" data-testid="text-faktura-mva">{formatKr(mvaInkl)}</td>
              </tr>
              <tr className="border-t-2 border-slate-900">
                <td className="text-slate-900 font-semibold pt-2">Total</td>
                <td className="text-right tabular-nums font-bold text-[18px] text-slate-900 pt-2" data-testid="text-faktura-total">{record.belop}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-8 border border-slate-200 rounded-md bg-slate-50 px-4 py-3">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Betalingsinformasjon</div>
          <ul className="text-[12px] text-slate-700 grid grid-cols-3 gap-3">
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">Konto</div><div className="font-mono tabular-nums mt-0.5" data-testid="text-konto">{fakturaBetaling.konto}</div></li>
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">KID</div><div className="font-mono tabular-nums mt-0.5" data-testid="text-kid">{kid}</div></li>
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">Bank</div><div className="mt-0.5" data-testid="text-bank">{fakturaBetaling.bank}</div></li>
          </ul>
        </div>

        <div className="mt-12 text-center text-[11px] text-slate-500 leading-relaxed">
          <div className="text-slate-700">Takk for at du bruker MatrixCore <span aria-hidden>★</span></div>
          <div className="mt-1">Spørsmål: faktura@matrixcore.no</div>
          <div className="font-mono mt-0.5">matrixcore.no</div>
        </div>
      </div>

      <HendelserPanel hendelser={hendelser} />

      {modalApen && (
        <SendEpostModal
          fakturaNr={fakturaNr}
          mottakerNavn={fakturaMottaker.navn}
          defaultEpost={defaultKundeEpost}
          interneFakturaMottakere={interneFakturaMottakere}
          onClose={() => setModalApen(false)}
          onMottakerSendt={handleMottakerSendt}
          onMottakerFeilet={handleMottakerFeilet}
          onSekvensFerdig={handleSekvensFerdig}
        />
      )}

      {toast && (
        <SuksessToast
          sendte={toast.sendte}
          feilede={toast.feilede}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
