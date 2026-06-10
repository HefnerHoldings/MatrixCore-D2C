// Regnskaps-rapport-katalog. Admin velger rapport, periode/dato, format,
// og laster ned eller åpner JSON-preview. Også en "siste eksporter"-liste
// fra `accounting_exports`. Task #228 (T7).

import { useEffect, useMemo, useState } from "react";
import { HubTabs, RAPPORTER_HUB_TABS } from "../shared/HubTabs";
import { NerveShell, matrixcoreNav, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { AdminEmptyState } from "../shared/_states";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.cyan;

type ReportSlug =
  | "restkontroll" | "aldersfordeling" | "mva-grunnlag"
  | "salgsjournal" | "kundespesifikasjon" | "periodeavslutning" | "saf-t";

interface ReportDef {
  slug: ReportSlug;
  title: string;
  desc: string;
  input: "asof" | "period" | "period-month" | "customer+period";
  formats: Array<"pdf" | "csv" | "json" | "xml">;
}

const REPORTS: ReportDef[] = [
  { slug: "restkontroll",       title: "Restkontroll",                          desc: "Åpne fordringer per faktura — sortert på forfall.", input: "asof", formats: ["pdf", "csv", "json"] },
  { slug: "aldersfordeling",    title: "Aldersfordeling kundefordringer",       desc: "0-30 / 31-60 / 61-90 / 91+ dager — gruppert per kunde.", input: "asof", formats: ["pdf", "csv", "json"] },
  { slug: "mva-grunnlag",       title: "MVA-grunnlag per termin",               desc: "Grunnlag og utgående mva per sats. Postene 1-9 i terminoppgaven.", input: "period", formats: ["pdf", "csv", "json"] },
  { slug: "salgsjournal",       title: "Salgsjournal",                          desc: "Kronologisk liste over alle utstedte fakturaer i perioden.", input: "period", formats: ["pdf", "csv", "json"] },
  { slug: "kundespesifikasjon", title: "Kundespesifikasjon",                    desc: "IB / bevegelser / UB for én kunde — alt på ett ark.", input: "customer+period", formats: ["pdf", "csv", "json"] },
  { slug: "periodeavslutning",  title: "Periodeavslutning (samle-bilag)",       desc: "Aggregerte bilag pr konto — klar for eksport til regnskapsfører.", input: "period-month", formats: ["pdf", "csv", "json"] },
  { slug: "saf-t",              title: "SAF-T full eksport (Skatteetaten 1.30)", desc: "Komplett XML for skatte-bokettersyn — leveres på forespørsel.", input: "period-month", formats: ["xml"] },
];

interface ExportRow {
  id: string;
  kind: string;
  format: string;
  periodSpec: string | null;
  voucherCount: number | null;
  status: string;
  createdAt: string;
  externalRef: string | null;
  errorMessage: string | null;
}

interface CustomerOpt { id: string; name: string; email: string | null; }

function defaultPeriod(): string {
  const d = new Date();
  // Bruk forrige måned som default — "lukk perioden" er typisk arbeidet
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatNok(ore: number): string {
  return (ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("nb-NO");
}

export default function RegnskapsRapport() {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<ReportSlug>("restkontroll");
  const [period, setPeriod] = useState<string>(defaultPeriod());
  const [asOf, setAsOf] = useState<string>(todayStr());
  const [customerId, setCustomerId] = useState<string>("");
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [exports, setExports] = useState<ExportRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<unknown | null>(null);
  const [error, setError] = useState<string | null>(null);

  const def = REPORTS.find((r) => r.slug === selected)!;

  useEffect(() => {
    void loadExports();
  }, []);

  useEffect(() => {
    if (def.input === "customer+period") {
      void loadCustomers(period);
    }
  }, [def.input, period]);

  async function loadExports() {
    try {
      const res = await fetch("/api/admin/accounting/exports?limit=20", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      setExports(data.exports ?? []);
    } catch (e) { /* stille */ }
  }

  async function loadCustomers(p: string) {
    try {
      const res = await fetch(`/api/admin/accounting/reports/customers/search?period=${encodeURIComponent(p)}`, { credentials: "include" });
      if (!res.ok) { setCustomers([]); return; }
      const data = await res.json();
      setCustomers(data.customers ?? []);
    } catch { setCustomers([]); }
  }

  async function generate(format: "pdf" | "csv" | "json" | "xml") {
    setError(null);
    setBusy(format);
    try {
      const body: Record<string, unknown> = { format };
      if (def.input === "asof")              body.asOf = asOf;
      if (def.input === "period" || def.input === "period-month") body.period = period;
      if (def.input === "customer+period")  { body.customerId = customerId; body.period = period; }

      const res = await fetch(`/api/admin/accounting/reports/${selected}`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (format === "json") {
        const data = await res.json();
        if (!res.ok) { setError(data.error ?? "Feil"); return; }
        setPreview(data);
        return;
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(errData.error ?? `HTTP ${res.status}`);
        return;
      }

      const blob = await res.blob();
      const filename = (res.headers.get("Content-Disposition") || "")
        .match(/filename="([^"]+)"/)?.[1] ?? `${selected}.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      await loadExports();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ukjent feil");
    } finally {
      setBusy(null);
    }
  }

  const inputsValid = useMemo(() => {
    if (def.input === "asof") return Boolean(asOf);
    if (def.input === "period" || def.input === "period-month") return Boolean(period);
    if (def.input === "customer+period") return Boolean(customerId && period);
    return true;
  }, [def.input, asOf, period, customerId]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Verktøy", "Regnskaps-rapporter"]}
      pageTitle={t("accounting.reports.title")}
      pageSubtitle={t("accounting.reports.subtitle")}
      nav={matrixcoreNav("regnskap-rapport")}
      accent={accent}
    >
      <HubTabs activeId="regnskap-rapport" tabs={RAPPORTER_HUB_TABS} />
      <div className="grid grid-cols-12 gap-4">
        {/* Rapport-katalog */}
        <div className="col-span-4 space-y-2">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 mb-2">{"RAPPORT-KATALOG"}</div>
          {REPORTS.map((r) => (
            <button
              key={r.slug}
              onClick={() => { setSelected(r.slug); setPreview(null); setError(null); }}
              className={`w-full text-left p-3 rounded border transition ${
                selected === r.slug
                  ? `${accent.bg} text-white border-transparent`
                  : "bg-white border-slate-200 hover:border-slate-400"
              }`}
              data-testid={`btn-report-${r.slug}`}
            >
              <div className="text-sm font-semibold">{r.title}</div>
              <div className={`text-[12px] mt-0.5 ${selected === r.slug ? "text-white/80" : "text-slate-500"}`}>
                {r.desc}
              </div>
              <div className={`text-[10px] mt-1 uppercase tracking-wider ${selected === r.slug ? "text-white/70" : "text-slate-400"}`}>
                Format: {r.formats.join(" · ")}
              </div>
            </button>
          ))}
        </div>

        {/* Velg parametere + generér */}
        <div className="col-span-8 space-y-4">
          <Card title={def.title} accent={accent}>
            <div className="space-y-3">
              <div className="text-sm text-slate-600" data-testid="text-report-desc">{def.desc}</div>

              <div className="grid grid-cols-2 gap-3">
                {def.input === "asof" && (
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-slate-500">Per dato</label>
                    <input
                      type="date"
                      value={asOf}
                      onChange={(e) => setAsOf(e.target.value)}
                      className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                      data-testid="input-asof"
                    />
                  </div>
                )}

                {(def.input === "period" || def.input === "period-month" || def.input === "customer+period") && (
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-slate-500">
                      Periode {def.input === "period-month" ? "(YYYY-MM)" : "(YYYY-MM, YYYY-Q1, eller YYYY)"}
                    </label>
                    <input
                      type="text"
                      value={period}
                      placeholder="2026-04"
                      onChange={(e) => setPeriod(e.target.value)}
                      className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm font-mono"
                      data-testid="input-period"
                    />
                  </div>
                )}

                {def.input === "customer+period" && (
                  <div className="col-span-2">
                    <label className="text-[11px] uppercase tracking-wider text-slate-500">Kunde</label>
                    <select
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                      data-testid="select-customer"
                    >
                      <option value="">{"— velg kunde —"}</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ""}</option>
                      ))}
                    </select>
                    {customers.length === 0 && period && (
                      <div className="text-[11px] text-slate-500 mt-1">Ingen kunder med fakturaer i {period}.</div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                {def.formats.map((fmt) => (
                  <button
                    key={fmt}
                    disabled={!inputsValid || busy !== null}
                    onClick={() => void generate(fmt)}
                    className={`text-sm px-3 py-1.5 rounded border ${
                      fmt === "pdf"  ? `${accent.bg} text-white border-transparent` :
                      fmt === "json" ? "bg-white text-slate-700 border-slate-300 hover:bg-slate-50" :
                                        "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200"
                    } disabled:opacity-50`}
                    data-testid={`btn-generate-${fmt}`}
                  >
                    {busy === fmt ? "..." : fmt === "json" ? "Forhåndsvis (JSON)" : t("regnskapsRapport.lastNed", { format: fmt.toUpperCase() })}
                  </button>
                ))}
              </div>

              {error && (
                <div className="text-sm bg-red-50 border border-red-200 rounded px-3 py-2 text-red-800" data-testid="text-error">
                  {error}
                </div>
              )}
            </div>
          </Card>

          {preview !== null && (
            <Card title={"JSON-forhåndsvisning"} accent={accent}>
              <pre
                className="text-[11px] bg-slate-50 border border-slate-200 rounded p-3 overflow-auto max-h-96 font-mono"
                data-testid="text-preview"
              >{JSON.stringify(preview, null, 2)}</pre>
            </Card>
          )}

          <Card title="Siste eksporter (audit-logg)" accent={accent}>
            <div className="space-y-1">
              <div className="grid grid-cols-12 text-[11px] uppercase tracking-wider text-slate-500 px-2 py-1 border-b border-slate-200">
                <div className="col-span-3">Type</div>
                <div className="col-span-2">Format</div>
                <div className="col-span-2">Periode</div>
                <div className="col-span-1 text-right">Bilag</div>
                <div className="col-span-2">Status</div>
                <div className="col-span-2">Tidspunkt</div>
              </div>
              {exports.length === 0 && (
                <AdminEmptyState />
              )}
              {exports.map((e) => (
                <div key={e.id} className="grid grid-cols-12 text-[12px] px-2 py-1.5 border-b border-slate-100 hover:bg-slate-50" data-testid={`row-export-${e.id}`}>
                  <div className="col-span-3 font-medium text-slate-700">{e.kind}</div>
                  <div className="col-span-2 text-slate-600 uppercase">{e.format}</div>
                  <div className="col-span-2 text-slate-600 font-mono">{e.periodSpec ?? "—"}</div>
                  <div className="col-span-1 text-right text-slate-600">{e.voucherCount ?? "—"}</div>
                  <div className="col-span-2">
                    <StatusPill tone={e.status === "success" ? "ok" : e.status === "failed" ? "crit" : "warn"}>
                      {e.status}
                    </StatusPill>
                  </div>
                  <div className="col-span-2 text-slate-500">
                    {formatDate(e.createdAt)}
                    {e.format !== "api" && e.status === "success" && (
                      <a
                        href={`/api/admin/accounting/exports/${e.id}/download`}
                        className="ml-2 text-blue-600 hover:underline"
                        data-testid={`link-download-${e.id}`}
                      >Hent ↓</a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
