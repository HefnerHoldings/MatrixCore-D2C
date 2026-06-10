// Task #2493 — Tax-engine konfigurasjon per tenant per land.
// Hver rad sier hvilken provider som brukes for et land (built-in, Avalara,
// TaxJar, manual). Felter speiler `tenant_tax_configs`-skjemaet 1:1.

import { useEffect, useState } from "react";
import { NerveShell, matrixcoreNav, Card, ACCENTS } from "../shared/_shell";

const accent = ACCENTS.violet ?? ACCENTS.blue;
const nav = matrixcoreNav("innst");

interface TaxConfig {
  id: string;
  countryCode: string;
  providerId: string;
  registrationNumber: string | null;
  manualOverrideBasisPoints: number | null;
  isEnabled: boolean;
  notes: string | null;
}

interface RateRow {
  id: string;
  countryCode: string;
  productCategory: string;
  rateBasisPoints: number;
  providerId: string;
  version: number;
  label: string | null;
}

interface VatValidationResponse {
  isValid: boolean;
  registeredName: string | null;
  providerId: string;
  cached?: boolean;
}

const PROVIDERS = [
  "built-in-no-vat",
  "built-in-uk-vat",
  "built-in-eu-vat",
  "avalara",
  "taxjar",
  "manual",
];

export default function TaxKonfig() {
  const [configs, setConfigs] = useState<TaxConfig[]>([]);
  const [rates, setRates] = useState<RateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  // Ny-rad
  const [newCountry, setNewCountry] = useState("");
  const [newProvider, setNewProvider] = useState(PROVIDERS[2]);
  const [newRegNumber, setNewRegNumber] = useState("");
  const [newManualBp, setNewManualBp] = useState("");
  const [newNotes, setNewNotes] = useState("");

  // VAT-validering
  const [validateCountry, setValidateCountry] = useState("GB");
  const [validateNumber, setValidateNumber] = useState("");
  const [validateResult, setValidateResult] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        fetch("/api/admin/tax/config", { credentials: "include" }),
        fetch("/api/admin/tax/rates", { credentials: "include" }),
      ]);
      if (a.ok) setConfigs(((await a.json()).configs ?? []) as TaxConfig[]);
      if (b.ok) setRates(((await b.json()).rates ?? []) as RateRow[]);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  async function save(country: string, body: {
    providerId: string;
    registrationNumber: string | null;
    manualOverrideBasisPoints: number | null;
    isEnabled: boolean;
    notes: string | null;
  }) {
    const r = await fetch(`/api/admin/tax/config/${country.toUpperCase()}`, {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      setFeedback({ kind: "err", msg: `Lagring feilet (${r.status})` });
      return;
    }
    setFeedback({ kind: "ok", msg: `Lagret ${country.toUpperCase()}` });
    void load();
  }

  async function addRow() {
    if (!newCountry || newCountry.length !== 2) {
      setFeedback({ kind: "err", msg: "Land må være 2-bokstavs ISO-kode" });
      return;
    }
    const manualBp = newManualBp.trim() === "" ? null : Number(newManualBp);
    if (manualBp !== null && (!Number.isInteger(manualBp) || manualBp < 0 || manualBp > 10_000)) {
      setFeedback({ kind: "err", msg: "Manuell sats må være 0–10000 (basis-points)" });
      return;
    }
    await save(newCountry, {
      providerId: newProvider,
      registrationNumber: newRegNumber.trim() || null,
      manualOverrideBasisPoints: manualBp,
      isEnabled: true,
      notes: newNotes.trim() || null,
    });
    setNewCountry(""); setNewRegNumber(""); setNewManualBp(""); setNewNotes("");
  }

  async function removeRow(country: string) {
    if (!confirm(`Slå av konfig for ${country}? (Soft-disable — kan reaktiveres)`)) return;
    const r = await fetch(`/api/admin/tax/config/${country}`, { method: "DELETE", credentials: "include" });
    if (r.ok) { setFeedback({ kind: "ok", msg: `Slått av ${country}` }); void load(); }
  }

  async function refreshRates() {
    const r = await fetch("/api/admin/tax/rates/refresh", { method: "POST", credentials: "include" });
    if (r.ok) {
      const j = await r.json();
      setFeedback({ kind: "ok", msg: `Oppdatert sats-tabell (v${j.version})` });
      void load();
    }
  }

  async function runValidate() {
    setValidateResult("Sjekker …");
    try {
      const r = await fetch("/api/admin/tax/vat/validate", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ countryCode: validateCountry, vatNumber: validateNumber }),
      });
      const j = (await r.json()) as VatValidationResponse;
      if (j.isValid) {
        setValidateResult(`Gyldig: ${j.registeredName ?? validateNumber} (kilde: ${j.providerId})`);
      } else {
        setValidateResult(`Ikke gyldig (kilde: ${j.providerId})`);
      }
    } catch (e) {
      setValidateResult("Feil: " + (e as Error).message);
    }
  }

  return (
    <NerveShell activeHub="matrixcore" brand="Ditt Produkt" productName="MATRIX" pageCrumbs={["MatrixCore", "Drift", "Skatt-konfig"]} pageTitle="Skatt-konfig" pageSubtitle="" accent={accent} nav={nav}>
      <div className="grid gap-6">
        <Card title="Tax-providers per land" subtitle="Hvilken motor som brukes for å beregne MVA/sales-tax per destinasjon. Manuell sats overstyrer provider når satt.">
          {loading ? <div className="text-zinc-400 text-sm">Laster …</div> : (
            <table className="w-full text-sm" data-testid="table-tax-config">
              <thead className="text-zinc-400 text-left">
                <tr>
                  <th className="py-1.5 pr-3">Land</th>
                  <th className="py-1.5 pr-3">Provider</th>
                  <th className="py-1.5 pr-3">Reg.nr</th>
                  <th className="py-1.5 pr-3">Manuell sats</th>
                  <th className="py-1.5 pr-3">Aktiv</th>
                  <th className="py-1.5"></th>
                </tr>
              </thead>
              <tbody>
                {configs.length === 0 && (
                  <tr><td colSpan={6} className="py-2 text-zinc-500" data-testid="text-config-empty">Ingen konfig — bruker built-in default.</td></tr>
                )}
                {configs.map(c => (
                  <tr key={c.id} className="border-t border-zinc-800" data-testid={`row-config-${c.countryCode}`}>
                    <td className="py-1.5 pr-3 font-mono">{c.countryCode}</td>
                    <td className="py-1.5 pr-3">{c.providerId}</td>
                    <td className="py-1.5 pr-3 font-mono text-xs">{c.registrationNumber ?? "—"}</td>
                    <td className="py-1.5 pr-3">{c.manualOverrideBasisPoints != null ? `${(c.manualOverrideBasisPoints/100).toFixed(2)} %` : "—"}</td>
                    <td className="py-1.5 pr-3">{c.isEnabled ? "Ja" : "Nei"}</td>
                    <td className="py-1.5">
                      <button
                        type="button"
                        onClick={() => removeRow(c.countryCode)}
                        className="text-red-400 hover:underline text-xs"
                        data-testid={`button-delete-${c.countryCode}`}
                      >Slå av</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="mt-4 pt-4 border-t border-zinc-800 grid gap-2" data-testid="form-add-config">
            <div className="text-xs text-zinc-400">Legg til / oppdater land</div>
            <div className="flex gap-2 flex-wrap items-end">
              <input
                placeholder="Land (NO/GB/DE…)" maxLength={2}
                value={newCountry} onChange={(e) => setNewCountry(e.target.value.toUpperCase())}
                className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5 w-28 font-mono uppercase"
                data-testid="input-new-country"
              />
              <select
                value={newProvider} onChange={(e) => setNewProvider(e.target.value)}
                className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5"
                data-testid="select-new-provider"
              >
                {PROVIDERS.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <input
                placeholder="Reg.nr (f.eks. GB123456789)"
                value={newRegNumber} onChange={(e) => setNewRegNumber(e.target.value)}
                className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5 w-56 font-mono"
                data-testid="input-new-reg-number"
              />
              <input
                placeholder="Manuell bp (valgfritt)"
                value={newManualBp} onChange={(e) => setNewManualBp(e.target.value)}
                className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5 w-40"
                data-testid="input-new-manual-bp"
              />
              <input
                placeholder="Notat"
                value={newNotes} onChange={(e) => setNewNotes(e.target.value)}
                className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5 w-56"
                data-testid="input-new-notes"
              />
              <button
                type="button"
                onClick={addRow}
                className="px-4 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-sm"
                data-testid="button-save-config"
              >Lagre</button>
            </div>
          </div>
        </Card>

        <Card
          title="VAT-validering"
          subtitle="UK: HMRC. EU: VIES. Resultat caches i 24 timer per nummer."
          action={<button type="button" onClick={refreshRates} className="text-xs text-indigo-400 hover:underline" data-testid="button-refresh-rates">Oppdater sats-tabell</button>}
        >
          <div className="flex items-end gap-2 flex-wrap" data-testid="form-validate-vat">
            <select
              value={validateCountry} onChange={(e) => setValidateCountry(e.target.value)}
              className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5"
              data-testid="select-validate-country"
            >
              {["GB","DE","FR","NL","SE","DK","FI","ES","IT","PL"].map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              placeholder="VAT-nummer"
              value={validateNumber} onChange={(e) => setValidateNumber(e.target.value)}
              className="bg-zinc-900 border border-zinc-700 rounded px-3 py-1.5 w-64 font-mono"
              data-testid="input-validate-vat"
            />
            <button
              type="button" onClick={runValidate}
              className="px-4 py-1.5 rounded bg-zinc-700 hover:bg-zinc-600 text-white text-sm"
              data-testid="button-run-validate"
            >Sjekk</button>
            {validateResult && <span className="text-sm text-zinc-300" data-testid="text-validate-result">{validateResult}</span>}
          </div>
        </Card>

        <Card title="Sats-tabell" subtitle="Innebygde sats-rader. Versjons-nummeret refereres fra audit-loggen i hver kalkulasjon.">
          {loading ? <div className="text-zinc-400 text-sm">Laster …</div> : (
            <table className="w-full text-sm" data-testid="table-rates">
              <thead className="text-zinc-400 text-left">
                <tr>
                  <th className="py-1.5 pr-3">Land</th>
                  <th className="py-1.5 pr-3">Kategori</th>
                  <th className="py-1.5 pr-3">Sats</th>
                  <th className="py-1.5 pr-3">Provider</th>
                  <th className="py-1.5">v.</th>
                </tr>
              </thead>
              <tbody>
                {rates.map(r => (
                  <tr key={r.id} className="border-t border-zinc-800" data-testid={`row-rate-${r.id}`}>
                    <td className="py-1.5 pr-3 font-mono">{r.countryCode}</td>
                    <td className="py-1.5 pr-3">{r.productCategory}</td>
                    <td className="py-1.5 pr-3">{(r.rateBasisPoints / 100).toFixed(2)} %</td>
                    <td className="py-1.5 pr-3 text-xs text-zinc-400">{r.providerId}</td>
                    <td className="py-1.5">{r.version}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        {feedback && (
          <div className={feedback.kind === "ok" ? "text-emerald-400 text-sm" : "text-red-400 text-sm"} data-testid="text-config-feedback">
            {feedback.msg}
          </div>
        )}
      </div>
    </NerveShell>
  );
}
