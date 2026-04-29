import { useEffect, useState, useRef } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
import { formatNok } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("regnskap");

interface Period {
  id: string;
  year: number;
  month: number;
  status: "open" | "closed";
  closedAt: string | null;
  closedBy: string | null;
  controlSum: number | null;
  csvPath: string | null;
  siePath: string | null;
  safTPath: string | null;
}

interface JournalRow {
  account: string;
  dimensionFront: string | null;
  totalDebit: number;
  totalCredit: number;
}

interface BankImport {
  id: string;
  filename: string;
  format: string;
  uploadedAt: string;
  lineCount: number;
  unmatchedCount: number;
  totalAmount: number;
  status: string;
}

interface Account { code: string; name: string; kind: string; vatRate: number | null }

export default function Regnskap() {
  const [periods, setPeriods] = useState<Period[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [imports, setImports] = useState<BankImport[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const [journal, setJournal] = useState<JournalRow[]>([]);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadAll = async () => {
    const [pR, aR, iR] = await Promise.all([
      fetch("/api/admin/accounting/periods", { credentials: "include" }),
      fetch("/api/admin/accounting/accounts", { credentials: "include" }),
      fetch("/api/admin/accounting/bank-imports", { credentials: "include" }),
    ]);
    if (pR.ok) setPeriods((await pR.json()).periods ?? []);
    if (aR.ok) setAccounts((await aR.json()).accounts ?? []);
    if (iR.ok) setImports((await iR.json()).imports ?? []);
  };

  useEffect(() => { void loadAll(); }, []);

  const loadJournal = async (periodId: string) => {
    setSelectedPeriod(periodId);
    const r = await fetch(`/api/admin/accounting/periods/${periodId}/journal`, { credentials: "include" });
    if (r.ok) setJournal((await r.json()).rows ?? []);
  };

  const seedAccounts = async () => {
    const r = await fetch("/api/admin/accounting/seed", { method: "POST", credentials: "include" });
    if (r.ok) {
      setFeedback({ kind: "ok", msg: "Kontoplan seedet" });
      await loadAll();
    }
  };

  const ensureCurrentPeriod = async () => {
    const now = new Date();
    const r = await fetch("/api/admin/accounting/periods/ensure", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ year: now.getFullYear(), month: now.getMonth() + 1 }),
    });
    if (r.ok) { setFeedback({ kind: "ok", msg: "Periode opprettet" }); await loadAll(); }
  };

  const closePeriod = async (id: string, year: number, month: number) => {
    if (!confirm(`Lukk perioden ${year}-${String(month).padStart(2, "0")}? Denne handlingen kan ikke reverseres.`)) return;
    const r = await fetch(`/api/admin/accounting/periods/${id}/close`, { method: "POST", credentials: "include" });
    const j = await r.json();
    if (r.ok) {
      setFeedback({ kind: "ok", msg: `Periode lukket. Kontroll-sum: kr ${formatNok(j.controlSum)}` });
      await loadAll();
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    const r = await fetch("/api/admin/accounting/bank-import", { method: "POST", credentials: "include", body: fd });
    const j = await r.json();
    if (r.ok) {
      setFeedback({ kind: "ok", msg: `Importert ${j.lineCount} linjer (${j.format})` });
      await loadAll();
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const months = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];

  return (
    <NerveShell activeHub="nettbutikk" sidebar={nav} title="Regnskap" subtitle="NS 4102 · perioder · bank-import">
      <div className="grid grid-cols-4 gap-3 mb-4">
        <KpiCard label="Kontoplan" value={String(accounts.length)} accent={accent} testId="kpi-accounts" />
        <KpiCard label="Perioder" value={String(periods.length)} accent={accent} testId="kpi-periods" />
        <KpiCard label="Lukket" value={String(periods.filter((p) => p.status === "closed").length)} accent={ACCENTS.green ?? accent} testId="kpi-closed" />
        <KpiCard label="Bank-importer" value={String(imports.length)} accent={accent} testId="kpi-imports" />
      </div>

      {feedback && (
        <div data-testid={`status-feedback-${feedback.kind}`} className={`mb-3 px-3 py-2 rounded text-xs ${feedback.kind === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
          {feedback.msg}
        </div>
      )}

      <Card title="Oppsett" className="mb-4">
        <div className="flex gap-2">
          {accounts.length === 0 && (
            <button data-testid="button-seed-accounts" onClick={seedAccounts} className="px-3 py-2 bg-blue-600 text-white rounded text-xs">Seed NS 4102-kontoplan</button>
          )}
          <button data-testid="button-ensure-period" onClick={ensureCurrentPeriod} className="px-3 py-2 bg-slate-100 rounded text-xs">Opprett inneværende periode</button>
        </div>
      </Card>

      <Card title="Perioder" className="mb-4">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-2 px-2">Periode</th>
                <th className="text-left px-2">Status</th>
                <th className="text-left px-2">Lukket</th>
                <th className="text-right px-2">Kontroll-sum</th>
                <th className="text-left px-2">Eksport</th>
                <th className="text-left px-2"></th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <tr key={p.id} className="border-b border-slate-50" data-testid={`row-period-${p.id}`}>
                  <td className="py-2 px-2 font-mono text-xs">{p.year}-{String(p.month).padStart(2, "0")} {months[p.month - 1]}</td>
                  <td className="px-2"><StatusPill tone={p.status === "closed" ? "neutral" : "info"}>{p.status === "closed" ? "Lukket" : "Åpen"}</StatusPill></td>
                  <td className="px-2 text-xs">{p.closedAt ? new Date(p.closedAt).toLocaleDateString("nb-NO") : "—"}{p.closedBy ? ` (${p.closedBy})` : ""}</td>
                  <td className="px-2 text-right font-mono text-xs">{p.controlSum != null ? `kr ${formatNok(p.controlSum)}` : "—"}</td>
                  <td className="px-2 text-xs space-x-1">
                    {p.csvPath && <span className="font-mono text-[10px]">CSV</span>}
                    {p.siePath && <span className="font-mono text-[10px]">SIE</span>}
                    {p.safTPath && <span className="font-mono text-[10px]">SAF-T</span>}
                  </td>
                  <td className="px-2 space-x-2">
                    <button data-testid={`button-journal-${p.id}`} onClick={() => void loadJournal(p.id)} className="text-xs text-blue-600 hover:underline">Journal</button>
                    {p.status === "open" && (
                      <button data-testid={`button-close-${p.id}`} onClick={() => void closePeriod(p.id, p.year, p.month)} className="text-xs text-red-600 hover:underline">Lukk</button>
                    )}
                  </td>
                </tr>
              ))}
              {periods.length === 0 && (
                <tr><td colSpan={6} className="text-center py-6 text-slate-400 text-xs">Ingen perioder enda</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {selectedPeriod && (
        <Card title="Aggregert journal" subtitle={`Periode ${selectedPeriod.slice(0, 8)}…`} className="mb-4">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="text-left py-2 px-2">Konto</th>
                  <th className="text-left px-2">Front</th>
                  <th className="text-right px-2">Debet</th>
                  <th className="text-right px-2">Kredit</th>
                </tr>
              </thead>
              <tbody>
                {journal.map((r, i) => (
                  <tr key={i} className="border-b border-slate-50" data-testid={`row-journal-${i}`}>
                    <td className="py-2 px-2 font-mono text-xs">{r.account}</td>
                    <td className="px-2 text-xs">{r.dimensionFront ?? "—"}</td>
                    <td className="px-2 text-right font-mono text-xs">{r.totalDebit ? `kr ${formatNok(r.totalDebit)}` : ""}</td>
                    <td className="px-2 text-right font-mono text-xs">{r.totalCredit ? `kr ${formatNok(r.totalCredit)}` : ""}</td>
                  </tr>
                ))}
                {journal.length === 0 && (
                  <tr><td colSpan={4} className="text-center py-6 text-slate-400 text-xs">Ingen entries i perioden</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title="Bank-import" subtitle="OCR (BBS) eller CAMT.054 XML — rå-fil arkiveres" className="mb-4">
        <input
          ref={fileInputRef}
          data-testid="input-bank-file"
          type="file"
          accept=".ocr,.rec,.txt,.xml"
          onChange={onUpload}
          className="text-sm mb-3"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-2 px-2">Fil</th>
                <th className="text-left px-2">Format</th>
                <th className="text-left px-2">Lastet opp</th>
                <th className="text-right px-2">Linjer</th>
                <th className="text-right px-2">Sum</th>
                <th className="text-left px-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {imports.map((i) => (
                <tr key={i.id} className="border-b border-slate-50" data-testid={`row-bank-${i.id}`}>
                  <td className="py-2 px-2 text-xs">{i.filename}</td>
                  <td className="px-2 text-xs">{i.format}</td>
                  <td className="px-2 text-xs">{new Date(i.uploadedAt).toLocaleString("nb-NO")}</td>
                  <td className="px-2 text-right text-xs">{i.lineCount}</td>
                  <td className="px-2 text-right font-mono text-xs">kr {formatNok(i.totalAmount ?? 0)}</td>
                  <td className="px-2"><StatusPill tone={i.status === "parsed" ? "ok" : i.status === "error" ? "crit" : "info"}>{i.status}</StatusPill></td>
                </tr>
              ))}
              {imports.length === 0 && (
                <tr><td colSpan={6} className="text-center py-6 text-slate-400 text-xs">Ingen bank-importer</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </NerveShell>
  );
}
