// Task #2493 — Skatte-rapporter (OSS) + tolldeklarasjoner-oversikt.
// Lar admin generere kvartalsvise EU OSS-rapporter, laste ned XML, og se
// CN22/CN23-tolldeklarasjoner for utenlandsforsendelser.
//
// Felt-navn speiler `tax_oss_reports` og `customs_declarations`-skjemaene 1:1.

import { useEffect, useState } from "react";
import { NerveShell, matrixcoreNav, Card, ACCENTS } from "../shared/_shell";

const accent = ACCENTS.violet ?? ACCENTS.blue;
const nav = matrixcoreNav("regnskap-rapport");

interface OssReport {
  id: string;
  year: number;
  quarter: number;
  scheme: string;
  lineCount: number;
  totalTaxOre: number;
  perCountry: Record<string, { taxableAmountOre: number; taxOre: number; rateBp?: number }> | null;
  status: string;
  xmlSha256: string | null;
  generatedBy: string | null;
  createdAt: string | null;
}

interface CustomsDecl {
  id: string;
  orderId: string;
  formType: string;       // 'CN22' | 'CN23'
  destinationCountry: string;
  originCountry: string;
  totalValueEurCents: number;
  currency: string;
  totalWeightGrams: number;
  status: string;
  carrierReference: string | null;
  createdAt: string | null;
}

function fmtKr(ore: number): string {
  return (ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " kr";
}
function fmtEur(cents: number): string {
  return "€ " + (cents / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function SkatteRapporter() {
  const [oss, setOss] = useState<OssReport[]>([]);
  const [customs, setCustoms] = useState<CustomsDecl[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [year, setYear] = useState(new Date().getFullYear());
  const [quarter, setQuarter] = useState(Math.floor(new Date().getMonth() / 3) + 1);

  async function load() {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        fetch("/api/admin/tax/oss-reports", { credentials: "include" }),
        fetch("/api/admin/tax/customs-declarations", { credentials: "include" }),
      ]);
      if (a.ok) setOss(((await a.json()).reports ?? []) as OssReport[]);
      if (b.ok) setCustoms(((await b.json()).declarations ?? []) as CustomsDecl[]);
    } catch {
      setFeedback({ kind: "err", msg: "Kunne ikke laste rapporter" });
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  async function generate() {
    setBusy(true); setFeedback(null);
    try {
      const r = await fetch("/api/admin/tax/oss-reports", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ year, quarter }),
      });
      if (!r.ok) throw new Error("status " + r.status);
      const j = await r.json();
      setFeedback({ kind: "ok", msg: `OSS-rapport for Q${quarter} ${year} ${j.reused ? "fantes alt (gjenbrukt)" : "generert"}` });
      void load();
    } catch (e) {
      setFeedback({ kind: "err", msg: "Kunne ikke generere: " + (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function countryCount(perCountry: OssReport["perCountry"]): number {
    return perCountry ? Object.keys(perCountry).length : 0;
  }

  return (
    <NerveShell activeHub="matrixcore" brand="Ditt Produkt" productName="MATRIX" pageCrumbs={["MatrixCore", "Drift", "Skatte-rapporter"]} pageTitle="Skatte-rapporter" pageSubtitle="" accent={accent} nav={nav}>
      <div className="grid gap-6">
        <Card title="EU OSS — kvartalsrapport" subtitle="Aggregerer MVA per EU-land for det valgte kvartalet. Idempotent: samme periode gjenbrukes.">
          <div className="flex items-end gap-3 flex-wrap" data-testid="form-oss-generate">
            <label className="text-sm flex flex-col gap-1">
              <span className="text-zinc-400">År</span>
              <input
                type="number" min={2020} max={2099}
                value={year} onChange={(e) => setYear(Number(e.target.value))}
                className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5 w-28"
                data-testid="input-oss-year"
              />
            </label>
            <label className="text-sm flex flex-col gap-1">
              <span className="text-zinc-400">Kvartal</span>
              <select
                value={quarter} onChange={(e) => setQuarter(Number(e.target.value))}
                className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5"
                data-testid="select-oss-quarter"
              >
                {[1,2,3,4].map(q => <option key={q} value={q}>Q{q}</option>)}
              </select>
            </label>
            <button
              type="button" disabled={busy}
              onClick={generate}
              className="px-4 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm"
              data-testid="button-generate-oss"
            >
              {busy ? "Genererer …" : "Generer rapport"}
            </button>
            {feedback && (
              <span className={feedback.kind === "ok" ? "text-emerald-400 text-sm" : "text-red-400 text-sm"} data-testid="text-oss-feedback">
                {feedback.msg}
              </span>
            )}
          </div>
        </Card>

        <Card title="OSS-rapporter" subtitle="Audit-trail med XML-signatur. XML kan lastes ned for innlevering.">
          {loading ? (
            <div className="text-zinc-400 text-sm">Laster …</div>
          ) : oss.length === 0 ? (
            <div className="text-zinc-500 text-sm" data-testid="text-oss-empty">Ingen rapporter ennå.</div>
          ) : (
            <table className="w-full text-sm" data-testid="table-oss-reports">
              <thead className="text-zinc-400 text-left">
                <tr>
                  <th className="py-1.5 pr-3">Periode</th>
                  <th className="py-1.5 pr-3">Skjema</th>
                  <th className="py-1.5 pr-3">Linjer</th>
                  <th className="py-1.5 pr-3">Land</th>
                  <th className="py-1.5 pr-3">Sum MVA</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5">Last ned</th>
                </tr>
              </thead>
              <tbody>
                {oss.map(r => (
                  <tr key={r.id} className="border-t border-zinc-800" data-testid={`row-oss-${r.id}`}>
                    <td className="py-1.5 pr-3">Q{r.quarter} {r.year}</td>
                    <td className="py-1.5 pr-3">{r.scheme}</td>
                    <td className="py-1.5 pr-3" data-testid={`text-oss-lines-${r.id}`}>{r.lineCount}</td>
                    <td className="py-1.5 pr-3" data-testid={`text-oss-countries-${r.id}`}>{countryCount(r.perCountry)}</td>
                    <td className="py-1.5 pr-3" data-testid={`text-oss-tax-${r.id}`}>{fmtKr(r.totalTaxOre)}</td>
                    <td className="py-1.5 pr-3">{r.status}</td>
                    <td className="py-1.5">
                      <a
                        className="text-indigo-400 hover:underline"
                        href={`/api/admin/tax/oss-reports/${r.id}/xml`}
                        data-testid={`link-oss-xml-${r.id}`}
                      >XML</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Tolldeklarasjoner (CN22/CN23)" subtitle="Genereres automatisk for forsendelser ut av EU/EØS. CN22 < 300 €, ellers CN23.">
          {loading ? (
            <div className="text-zinc-400 text-sm">Laster …</div>
          ) : customs.length === 0 ? (
            <div className="text-zinc-500 text-sm" data-testid="text-customs-empty">Ingen deklarasjoner ennå.</div>
          ) : (
            <table className="w-full text-sm" data-testid="table-customs">
              <thead className="text-zinc-400 text-left">
                <tr>
                  <th className="py-1.5 pr-3">Ordre</th>
                  <th className="py-1.5 pr-3">Skjema</th>
                  <th className="py-1.5 pr-3">Til</th>
                  <th className="py-1.5 pr-3">Verdi</th>
                  <th className="py-1.5 pr-3">Vekt (g)</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5">Frakt-ref</th>
                </tr>
              </thead>
              <tbody>
                {customs.map(c => (
                  <tr key={c.id} className="border-t border-zinc-800" data-testid={`row-customs-${c.id}`}>
                    <td className="py-1.5 pr-3 font-mono text-xs">{c.orderId.slice(0,8)}</td>
                    <td className="py-1.5 pr-3" data-testid={`text-customs-form-${c.id}`}>{c.formType}</td>
                    <td className="py-1.5 pr-3">{c.destinationCountry}</td>
                    <td className="py-1.5 pr-3" data-testid={`text-customs-value-${c.id}`}>{fmtEur(c.totalValueEurCents)}</td>
                    <td className="py-1.5 pr-3">{c.totalWeightGrams}</td>
                    <td className="py-1.5 pr-3">{c.status}</td>
                    <td className="py-1.5 font-mono text-xs">{c.carrierReference ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
