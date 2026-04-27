import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useEscClose } from "./_shell";
import {
  appendHendelse,
  formatHendelseTid,
  useFakturaHendelser,
  type FakturaHendelse,
} from "./fakturaHendelser";

type Linje = { beskrivelse: string; antall: number; pris: string; mva: string; sum: string };

const DEFAULT_FAKTURA_NR = "2026-1248";
const KUNDE_NAVN = "Anna Bergersen";
const KUNDE_EPOST = "anna.b@example.no";

function readFakturaNrFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("nr");
  if (raw && raw.trim().length > 0) return raw.trim();
  return DEFAULT_FAKTURA_NR;
}

const linjer: Linje[] = [
  { beskrivelse: "Self-Tan Mousse Light",        antall: 2, pris: "kr 349", mva: "25 %", sum: "kr 698" },
  { beskrivelse: "Bronze Glow Drops",            antall: 1, pris: "kr 349", mva: "25 %", sum: "kr 349" },
  { beskrivelse: "After-Sun Balm",               antall: 1, pris: "kr 269", mva: "25 %", sum: "kr 269" },
  { beskrivelse: "Frakt — Posten servicepakke", antall: 1, pris: "kr 79",  mva: "25 %", sum: "kr 79"  },
];

const EPOST_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type SendStatus =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "feil"; melding: string };

function SendEpostModal({
  fakturaNr,
  onClose,
  onSent,
}: {
  fakturaNr: string;
  onClose: () => void;
  onSent: (epost: string) => void;
}) {
  const [epost, setEpost] = useState(KUNDE_EPOST);
  const [status, setStatus] = useState<SendStatus>({ kind: "idle" });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const sender = status.kind === "sending";
  const senderRef = useRef(sender);
  senderRef.current = sender;

  // Block Esc-close mens vi sender, slik at en mock-utsending ikke avbrytes.
  useEscClose(() => {
    if (senderRef.current) return;
    onClose();
  });

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);
  const trimmet = epost.trim();
  const epostGyldig = EPOST_REGEX.test(trimmet);

  function handleSend() {
    if (sender) return;
    if (!epostGyldig) {
      setStatus({ kind: "feil", melding: "Skriv inn en gyldig e-postadresse." });
      inputRef.current?.focus();
      return;
    }
    setStatus({ kind: "sending" });
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onSent(trimmet);
    }, 900);
  }

  return (
    <div className="fixed inset-0 z-[60]" data-testid="overlay-send-epost">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={sender ? undefined : onClose}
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

          <div className="px-5 py-4 space-y-4">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Mottaker</div>
              <div className="text-[13px] font-semibold text-slate-900 mt-0.5" data-testid="text-mottaker-navn">
                {KUNDE_NAVN}
              </div>
              <div className="text-[11px] text-slate-500">Kunde på fakturaen</div>
            </div>

            <label className="block">
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">E-postadresse</span>
              <input
                ref={inputRef}
                type="email"
                value={epost}
                disabled={sender}
                onChange={(e) => {
                  setEpost(e.target.value);
                  if (status.kind === "feil") setStatus({ kind: "idle" });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                className={`mt-1 w-full text-[13px] border rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-cyan-200 ${
                  status.kind === "feil" ? "border-rose-400 bg-rose-50" : "border-slate-200"
                } ${sender ? "opacity-60" : ""}`}
                data-testid="input-mottaker-epost"
                aria-invalid={status.kind === "feil"}
              />
              <span className="block text-[11px] text-slate-500 mt-1">
                Du kan overstyre adressen før utsending.
              </span>
            </label>

            {status.kind === "feil" && (
              <div
                className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2"
                data-testid="text-send-feil"
                role="alert"
              >
                {status.melding}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50/60">
            <button
              type="button"
              onClick={onClose}
              disabled={sender}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
              data-testid="btn-avbryt-send"
            >
              Avbryt
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={sender}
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
                  <span aria-hidden>✉</span> Send faktura
                </>
              )}
            </button>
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
        {hendelser.map((h, i) => (
          <li key={h.id} className="px-4 py-2.5 flex items-start gap-3" data-testid={`hendelse-${i}`}>
            <span className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center text-[12px] shrink-0" aria-hidden>✓</span>
            <div className="flex-1 min-w-0">
              <div className="text-[12px] text-slate-800" data-testid={`text-hendelse-tekst-${i}`}>{h.tekst}</div>
              <div className="text-[10px] text-slate-400 font-mono mt-0.5" data-testid={`text-hendelse-tid-${i}`}>
                {formatHendelseTid(h.tidspunkt)}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SuksessToast({ epost, onClose }: { epost: string; onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, 4000);
    return () => window.clearTimeout(t);
  }, [onClose]);
  return (
    <div
      className="fixed right-6 bottom-6 z-[70] flex items-stretch gap-3 bg-white rounded-lg shadow-xl border border-emerald-100 w-[360px] overflow-hidden"
      data-testid="toast-send-suksess"
      role="status"
      aria-live="polite"
    >
      <div className="w-10 grid place-items-center text-white text-base font-semibold bg-emerald-500">
        <span aria-hidden>✓</span>
      </div>
      <div className="flex-1 py-2.5 pr-2 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div className="text-[13px] font-semibold text-slate-900">Faktura sendt</div>
          <button
            onClick={onClose}
            className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-0.5 rounded hover:bg-slate-100"
            data-testid="btn-lukk-toast-suksess"
          >
            Lukk
          </button>
        </div>
        <div className="text-[12px] text-slate-600 mt-0.5">
          PDF sendt til <span className="font-medium text-slate-800" data-testid="text-toast-mottaker">{epost}</span>.
        </div>
      </div>
    </div>
  );
}

export default function FakturaPdfMal() {
  const search = useSearch();
  const fakturaNr = useMemo(() => readFakturaNrFromSearch(search), [search]);
  const [, setLocation] = useLocation();
  const [modalApen, setModalApen] = useState(false);
  const [toast, setToast] = useState<{ epost: string } | null>(null);
  const hendelser = useFakturaHendelser(fakturaNr);

  function handleClose() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    setLocation("/admin/p/FakturaAbo");
  }

  function handleSendBekreftet(epost: string) {
    appendHendelse(fakturaNr, {
      type: "epost-sendt",
      tekst: `Faktura sendt på e-post til ${epost}`,
    });
    setModalApen(false);
    setToast({ epost });
  }

  return (
    <div className="min-h-screen bg-slate-200 py-8 px-6" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="max-w-[680px] mx-auto mb-4 flex items-center justify-between bg-white rounded-md border border-slate-200 px-4 py-2 shadow-sm">
        <div className="text-[12px] text-slate-600 font-mono" data-testid="text-fil-navn">Faktura {fakturaNr}.pdf</div>
        <div className="flex items-center gap-1.5">
          <button className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 flex items-center gap-1" data-testid="btn-last-ned">
            <span aria-hidden>▤</span> Last ned
          </button>
          <button className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50" data-testid="btn-skriv-ut">Skriv ut</button>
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
              <div className="text-[15px] font-bold text-slate-900 tracking-wide">ROYAL TAN AS</div>
              <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                Storgata 1<br />
                0184 Oslo, NO<br />
                Org.nr 924 188 762 MVA
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[28px] font-light text-slate-900 tracking-widest">FAKTURA</div>
            <table className="text-[11px] text-slate-700 mt-2 ml-auto">
              <tbody>
                <tr><td className="text-slate-500 pr-3 text-left">Faktura-nr</td><td className="font-mono tabular-nums" data-testid="text-faktura-nr">{fakturaNr}</td></tr>
                <tr><td className="text-slate-500 pr-3 text-left">Fakturadato</td><td className="font-mono tabular-nums">24.04.2026</td></tr>
                <tr><td className="text-slate-500 pr-3 text-left">Forfallsdato</td><td className="font-mono tabular-nums">08.05.2026</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-10">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">Til</div>
          <div className="text-[13px] text-slate-900 font-semibold mt-1">{KUNDE_NAVN}</div>
          <div className="text-[11px] text-slate-600 leading-relaxed">
            Storgata 12<br />
            0184 Oslo<br />
            {KUNDE_EPOST}
          </div>
        </div>

        <table className="w-full text-[12px] mt-8">
          <thead>
            <tr className="text-[10px] tracking-wider text-slate-500 uppercase border-b-2 border-slate-900">
              <th className="text-left py-2">Beskrivelse</th>
              <th className="text-center w-16">Antall</th>
              <th className="text-right w-20">Pris</th>
              <th className="text-right w-16">MVA</th>
              <th className="text-right w-24">Sum</th>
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
                <td className="text-slate-500 py-1">Subtotal</td>
                <td className="text-right tabular-nums">kr 1 395</td>
              </tr>
              <tr>
                <td className="text-slate-500 py-1">MVA 25 %</td>
                <td className="text-right tabular-nums">kr 349</td>
              </tr>
              <tr>
                <td className="text-slate-500 py-1">Frakt</td>
                <td className="text-right tabular-nums">kr 79</td>
              </tr>
              <tr className="border-t-2 border-slate-900">
                <td className="text-slate-900 font-semibold pt-2">Total</td>
                <td className="text-right tabular-nums font-bold text-[18px] text-slate-900 pt-2" data-testid="text-faktura-total">kr 1 890</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-8 border border-slate-200 rounded-md bg-slate-50 px-4 py-3">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Betalingsinformasjon</div>
          <ul className="text-[12px] text-slate-700 grid grid-cols-3 gap-3">
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">Konto</div><div className="font-mono tabular-nums mt-0.5">1234.56.78901</div></li>
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">KID</div><div className="font-mono tabular-nums mt-0.5" data-testid="text-kid">248104781</div></li>
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">Bank</div><div className="mt-0.5">Sparebank 1</div></li>
          </ul>
        </div>

        <div className="mt-12 text-center text-[11px] text-slate-500 leading-relaxed">
          <div className="text-slate-700">Takk for handelen <span aria-hidden>★</span></div>
          <div className="mt-1">Spørsmål: hei@royal-tan.no</div>
          <div className="font-mono mt-0.5">royal-tan.no</div>
        </div>
      </div>

      <HendelserPanel hendelser={hendelser} />

      {modalApen && (
        <SendEpostModal
          fakturaNr={fakturaNr}
          onClose={() => setModalApen(false)}
          onSent={handleSendBekreftet}
        />
      )}

      {toast && <SuksessToast epost={toast.epost} onClose={() => setToast(null)} />}
    </div>
  );
}
