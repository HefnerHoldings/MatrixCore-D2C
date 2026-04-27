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
  fakturaAvsender,
  fakturaBetaling,
  fakturaerByNr,
  fakturaLinjerFor,
  fakturaMottaker,
  standardFakturaRecord,
  type FakturaLinje,
  type FakturaRecord,
} from "./FakturaDetaljDrawer";

const MOTTAKER_EPOST = "faktura@royaltan.no";

function readFakturaNrFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("nr");
  if (raw && raw.trim().length > 0) return raw.trim();
  return standardFakturaRecord.nr;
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

type SendStatus =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "feil"; melding: string };

function SendEpostModal({
  fakturaNr,
  mottakerNavn,
  defaultEpost,
  onClose,
  onSent,
}: {
  fakturaNr: string;
  mottakerNavn: string;
  defaultEpost: string;
  onClose: () => void;
  onSent: (epost: string) => void;
}) {
  const [epost, setEpost] = useState(defaultEpost);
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
                {mottakerNavn}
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
  const [toast, setToast] = useState<{ epost: string } | null>(null);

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

  const { record, linjer, fakturaNr } = useMemo(() => {
    const nr = readFakturaNrFromSearch(search);
    const r: FakturaRecord = fakturaerByNr[nr] ?? standardFakturaRecord;
    const l: FakturaLinje[] = fakturaLinjerFor(r);
    return { record: r, linjer: l, fakturaNr: r.nr };
  }, [search]);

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

  function handleSendBekreftet(epost: string) {
    appendHendelse(fakturaNr, {
      type: "epost-sendt",
      tekst: `Faktura sendt på e-post til ${epost}`,
    });
    setModalApen(false);
    setToast({ epost });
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
      mottakerEpost: MOTTAKER_EPOST,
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
          defaultEpost={MOTTAKER_EPOST}
          onClose={() => setModalApen(false)}
          onSent={handleSendBekreftet}
        />
      )}

      {toast && <SuksessToast epost={toast.epost} onClose={() => setToast(null)} />}
    </div>
  );
}
