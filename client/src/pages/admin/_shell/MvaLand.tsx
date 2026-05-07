// MVA per land + OSS/IOSS (Task #451). Lar admin redigere standardsats
// per land og hvilken EU-ordning den hører til (oss/ioss/none).

import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { HubTabs, OKONOMI_HUB_TABS } from "./HubTabs";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
// Task #1661 — MVA per land er nå en fane under "Økonomi-detaljer" i sidebar.
const nav = nettbutikkNav("okonomi-detaljer");

interface CountryRate {
  countryCode: string;
  countryName: string;
  standardRate: number;
  reducedRate: number | null;
  isEu: boolean;
  // Backend bruker null for "ingen ordning"; frontend bruker "none" som
  // sentinel-verdi i select-feltet for å holde valuet ikke-tomt.
  defaultOssScheme: "oss" | "ioss" | null;
  isActive: boolean;
  updatedAt: string | null;
}

// Hjelper: konverter null/sentinel mellom backend og UI.
function backendToUiScheme(s: string | null | undefined): "oss" | "ioss" | "none" {
  if (s === "oss" || s === "ioss") return s;
  return "none";
}
function uiToBackendScheme(s: "oss" | "ioss" | "none"): "oss" | "ioss" | null {
  return s === "none" ? null : s;
}

const COMMON_EU = ["DE","SE","DK","FI","FR","NL","ES","IT","PL","BE","AT","IE","PT"];

export default function MvaLand() {
  const [rows, setRows] = useState<CountryRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [draft, setDraft] = useState<Record<string, Partial<CountryRate>>>({});

  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newRate, setNewRate] = useState("");
  const [newIsEu, setNewIsEu] = useState(true);
  const [newScheme, setNewScheme] = useState<"oss" | "ioss" | "none">("oss");

  // Normaliser rader fra backend slik at vi alltid har sentinel-verdier i UI.
  const normalizeRow = (raw: Partial<CountryRate> & { defaultOssScheme?: string | null }): CountryRate => ({
    countryCode: raw.countryCode ?? "",
    countryName: raw.countryName ?? "",
    standardRate: raw.standardRate ?? 25,
    reducedRate: raw.reducedRate ?? null,
    isEu: raw.isEu ?? false,
    defaultOssScheme: raw.defaultOssScheme === "oss" || raw.defaultOssScheme === "ioss" ? raw.defaultOssScheme : null,
    isActive: raw.isActive ?? true,
    updatedAt: (raw as { updatedAt?: string | null }).updatedAt ?? null,
  });

  const load = async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/admin/sales/vat-countries", { credentials: "include" });
      if (r.ok) {
        const j = await r.json();
        setRows((j.countries ?? []).map(normalizeRow));
      }
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  const filtered = useMemo(
    () => rows.filter((r) =>
      !search || r.countryCode.toLowerCase().includes(search.toLowerCase()) || r.countryName.toLowerCase().includes(search.toLowerCase())
    ),
    [rows, search],
  );

  const stats = useMemo(() => {
    const eu = rows.filter((r) => r.isEu).length;
    const oss = rows.filter((r) => r.defaultOssScheme === "oss").length;
    const ioss = rows.filter((r) => r.defaultOssScheme === "ioss").length;
    return { eu, oss, ioss };
  }, [rows]);

  const onSave = async (code: string) => {
    const patch = draft[code];
    if (!patch) return;
    // Map UI-only sentinel "none" → null før vi sender til backend.
    const body: Record<string, unknown> = { ...patch };
    if ("defaultOssScheme" in body) {
      body.defaultOssScheme = uiToBackendScheme(body.defaultOssScheme as "oss" | "ioss" | "none");
    }
    const r = await fetch(`/api/admin/sales/vat-countries/${code}`, {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (r.ok) {
      setFeedback({ kind: "ok", msg: `${code} oppdatert` });
      setDraft((d) => { const { [code]: _, ...rest } = d; return rest; });
      await load();
    } else {
      const j = await r.json().catch(() => ({}));
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  const onCreate = async () => {
    if (!newCode.trim() || !newName.trim() || !newRate.trim()) return;
    const ratePct = Number(newRate);
    if (!Number.isFinite(ratePct) || ratePct < 0 || ratePct > 100) {
      setFeedback({ kind: "err", msg: t("mvaLand:satsMaaVaere0100") });
      return;
    }
    const r = await fetch("/api/admin/sales/vat-countries", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        countryCode: newCode.toUpperCase().trim(),
        countryName: newName.trim(),
        standardRate: Math.round(ratePct),
        isEu: newIsEu,
        defaultOssScheme: uiToBackendScheme(newScheme),
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      setNewCode(""); setNewName(""); setNewRate("");
      await load();
      setFeedback({ kind: "ok", msg: "Land lagt til" });
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  const onExportOss = async () => {
    // OSS-rapport (CSV) for inneværende kvartal
    const now = new Date();
    const q = Math.floor(now.getMonth() / 3);
    const from = new Date(Date.UTC(now.getFullYear(), q * 3, 1)).toISOString();
    const to = new Date(Date.UTC(now.getFullYear(), q * 3 + 3, 1)).toISOString();
    const url = `/api/admin/sales/oss-report?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&format=csv`;
    window.open(url, "_blank");
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", t("mvaLand:oekonomiDetaljer"), "MVA per land"]}
      pageTitle="MVA per land"
      pageSubtitle="EU-OSS / IOSS-oppsett (Task #451)"
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="mva-land" tabs={OKONOMI_HUB_TABS} ariaLabel=t("mvaLand:oekonomiDetaljerFaner") />
      <div className="grid grid-cols-4 gap-3 mb-4">
        <KpiCard label="Antall land" value={String(rows.length)} accent={accent} testId="kpi-country-count" />
        <KpiCard label="EU-land" value={String(stats.eu)} accent={accent} testId="kpi-eu-count" />
        <KpiCard label="OSS-merket" value={String(stats.oss)} accent={accent} testId="kpi-oss-count" />
        <KpiCard label="IOSS-merket" value={String(stats.ioss)} accent={accent} testId="kpi-ioss-count" />
      </div>

      <Card title="Legg til land" subtitle={t("mvaLand:opprettNyLandsats")} className="mb-4">
        <div className="grid grid-cols-12 gap-2 items-center">
          <input data-testid="input-new-code" placeholder="ISO-kode (DE, SE…)" value={newCode} onChange={(e) => setNewCode(e.target.value)} className="col-span-2 px-2 py-1.5 border border-slate-200 rounded text-sm" />
          <input data-testid="input-new-name" placeholder="Navn" value={newName} onChange={(e) => setNewName(e.target.value)} className="col-span-3 px-2 py-1.5 border border-slate-200 rounded text-sm" />
          <input data-testid="input-new-rate" placeholder="Sats % (f.eks. 19)" value={newRate} onChange={(e) => setNewRate(e.target.value)} className="col-span-2 px-2 py-1.5 border border-slate-200 rounded text-sm" />
          <label className="col-span-2 flex items-center gap-1 text-xs">
            <input data-testid="checkbox-is-eu" type="checkbox" checked={newIsEu} onChange={(e) => setNewIsEu(e.target.checked)} />
            EU-land
          </label>
          <select data-testid="select-new-scheme" value={newScheme} onChange={(e) => setNewScheme(e.target.value as "oss" | "ioss" | "none")} className="col-span-2 px-2 py-1.5 border border-slate-200 rounded text-sm">
            <option value="none">Ingen</option>
            <option value="oss">OSS</option>
            <option value="ioss">IOSS</option>
          </select>
          <button data-testid="button-create-country" onClick={onCreate} className="col-span-1 text-sm bg-blue-600 text-white rounded py-1.5">+</button>
        </div>
        <div className="mt-2 text-[11px] text-slate-500">
          {t("mvaLand:vanligeEuKoder")}: {COMMON_EU.join(", ")}.
        </div>
      </Card>

      <Card title="Land + sats" subtitle={loading ? "Laster…" : `${filtered.length} rader`}>
        <div className="flex gap-2 mb-3">
          <input data-testid="input-search" placeholder={t("mvaLand:soekLandKode")} value={search} onChange={(e) => setSearch(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded text-sm flex-1" />
          <button data-testid="button-oss-export" onClick={onExportOss} className="text-sm border border-slate-200 rounded px-3 py-1.5 hover:bg-slate-50">OSS-eksport (CSV)</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-2 px-2">Kode</th>
                <th className="text-left px-2">Navn</th>
                <th className="text-right px-2">Sats %</th>
                <th className="text-left px-2">EU?</th>
                <th className="text-left px-2">Ordning</th>
                <th className="text-right px-2">Handling</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const d = draft[r.countryCode] ?? {};
                const rateVal = d.standardRate ?? r.standardRate;
                const schemeVal = backendToUiScheme(("defaultOssScheme" in d ? d.defaultOssScheme : r.defaultOssScheme) as string | null);
                const euVal = d.isEu ?? r.isEu;
                const dirty = Object.keys(d).length > 0;
                return (
                  <tr key={r.countryCode} className="border-b border-slate-50 hover:bg-slate-50" data-testid={`row-country-${r.countryCode}`}>
                    <td className="py-2 px-2 font-mono text-xs font-bold">{r.countryCode}</td>
                    <td className="px-2 text-xs">{r.countryName}</td>
                    <td className="px-2 text-right">
                      <input
                        data-testid={`input-rate-${r.countryCode}`}
                        type="number" step="1" min="0" max="100"
                        value={String(rateVal)}
                        onChange={(e) => setDraft((d2) => ({ ...d2, [r.countryCode]: { ...d2[r.countryCode], standardRate: Math.max(0, Math.min(100, parseInt(e.target.value) || 0)) } }))}
                        className="w-20 px-1 py-0.5 border border-slate-200 rounded text-xs text-right font-mono"
                      />
                    </td>
                    <td className="px-2">
                      <input
                        data-testid={`checkbox-eu-${r.countryCode}`}
                        type="checkbox"
                        checked={euVal}
                        onChange={(e) => setDraft((d2) => ({ ...d2, [r.countryCode]: { ...d2[r.countryCode], isEu: e.target.checked } }))}
                      />
                    </td>
                    <td className="px-2">
                      <select
                        data-testid={`select-scheme-${r.countryCode}`}
                        value={schemeVal}
                        onChange={(e) => setDraft((d2) => ({ ...d2, [r.countryCode]: { ...d2[r.countryCode], defaultOssScheme: uiToBackendScheme(e.target.value as "oss" | "ioss" | "none") } }))}
                        className="px-1 py-0.5 border border-slate-200 rounded text-xs"
                      >
                        <option value="none">Ingen</option>
                        <option value="oss">OSS</option>
                        <option value="ioss">IOSS</option>
                      </select>
                    </td>
                    <td className="px-2 text-right">
                      {dirty && (
                        <button data-testid={`button-save-${r.countryCode}`} onClick={() =>{t("mvaLand:voidOnsaveRCountrycodeClassname")}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && !loading && (
                <tr><td colSpan={6} className="text-center py-6 text-slate-400 text-xs">{t("mvaLand:ingenLandBrukSkjemaetOver")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {feedback && (
          <div className={`mt-3 text-xs ${feedback.kind === "ok" ? "text-green-700" : "text-red-700"}`} data-testid={`text-feedback-${feedback.kind}`}>{feedback.msg}</div>
        )}
      </Card>
    </NerveShell>
  );
}
