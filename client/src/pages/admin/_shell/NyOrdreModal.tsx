// Manuell ordre-wizard (Task #451). 4-stegs flyt:
//   1. Kunde — søk eksisterende eller fyll inn (B2B-felter dukker opp ved type=b2b)
//   2. Linjer — produktnavn / antall / enhetspris (eks. mva)
//   3. Land + MVA — countryCode, vatRate, OSS/IOSS auto-resolve
//   4. Betaling — paymentMethod, dueDays, "utsted faktura nå" toggle, draft/quote
// Sender POST /api/admin/sales/manual-orders eller /api/admin/sales/offers.

import { useEffect, useMemo, useState } from "react";
import { ACCENTS } from "./_shell";
import { formatNok } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;

type Step = 1 | 2 | 3 | 4;

interface Customer {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  customerType: string | null;
  companyName: string | null;
  orgNumber: string | null;
  countryCode: string | null;
  defaultDueDays: number | null;
  priceListId: string | null;
}

interface Line {
  productName: string;
  qty: number;
  unitPriceExVat: number; // i øre
  vatRate: number;
}

interface Country {
  countryCode: string;
  name: string;
  standardRate: number;
  isEu: boolean;
  ossScheme: "oss" | "ioss" | "none";
}

const emptyLine: Line = { productName: "", qty: 1, unitPriceExVat: 0, vatRate: 25 };

function computeTotals(lines: Line[]): { subtotal: number; vat: number; total: number } {
  let subtotal = 0;
  let vat = 0;
  for (const l of lines) {
    const base = l.unitPriceExVat * l.qty;
    subtotal += base;
    vat += Math.round((base * l.vatRate) / 100);
  }
  return { subtotal, vat, total: subtotal + vat };
}

interface Props { onClose: () => void }

export function NyOrdreModalOverlay({ onClose }: Props) {
  const [step, setStep] = useState<Step>(1);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Steg 1 — kunde
  const [customerType, setCustomerType] = useState<"b2c" | "b2b">("b2c");
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [orgNumber, setOrgNumber] = useState("");
  const [address, setAddress] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [city, setCity] = useState("");

  // Steg 2 — linjer
  const [lines, setLines] = useState<Line[]>([{ ...emptyLine }]);

  // Steg 3 — land/mva
  const [countries, setCountries] = useState<Country[]>([]);
  const [countryCode, setCountryCode] = useState("NO");

  // Steg 4 — betaling
  const [paymentMethod, setPaymentMethod] = useState<"invoice" | "stripe" | "vipps" | "klarna" | "manual">("invoice");
  const [dueDays, setDueDays] = useState(14);
  const [issueImmediately, setIssueImmediately] = useState(false);
  const [createAsDraft, setCreateAsDraft] = useState(false);
  const [internalNote, setInternalNote] = useState("");

  // Hent VAT-land én gang
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/admin/sales/vat-countries", { credentials: "include" });
        if (r.ok) {
          const j = await r.json();
          setCountries(j.countries ?? []);
        }
      } catch { /* stilltient */ }
    })();
  }, []);

  // Søk etter kunder med debounce
  useEffect(() => {
    if (search.trim().length < 2) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/admin/sales/customers/search?q=${encodeURIComponent(search)}&type=${customerType}`, { credentials: "include" });
        if (r.ok) {
          const j = await r.json();
          setSearchResults(j.customers ?? []);
        }
      } catch { /* stilltient */ }
    }, 250);
    return () => clearTimeout(t);
  }, [search, customerType]);

  const totals = useMemo(() => computeTotals(lines), [lines]);
  const selectedCountry = countries.find((c) => c.countryCode === countryCode);
  const ossNote = selectedCountry && selectedCountry.countryCode !== "NO" && selectedCountry.ossScheme !== "none"
    ? `${selectedCountry.ossScheme.toUpperCase()} — beregnet med ${(selectedCountry.standardRate / 100).toFixed(2)}% sats for ${selectedCountry.name}.`
    : null;

  const onPickCustomer = (c: Customer) => {
    setSelectedCustomer(c);
    setFirstName(c.firstName ?? "");
    setLastName(c.lastName ?? "");
    setEmail(c.email ?? "");
    setPhone(c.phone ?? "");
    setCompanyName(c.companyName ?? "");
    setOrgNumber(c.orgNumber ?? "");
    if (c.countryCode) setCountryCode(c.countryCode);
    if (c.defaultDueDays) setDueDays(c.defaultDueDays);
    if (c.customerType === "b2b") setCustomerType("b2b");
    setSearchResults([]);
    setSearch("");
  };

  const updateLine = (idx: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const addLine = () => setLines((ls) => [...ls, { ...emptyLine, vatRate: selectedCountry?.standardRate ? selectedCountry.standardRate / 100 : 25 }]);
  const removeLine = (idx: number) => setLines((ls) => ls.length === 1 ? ls : ls.filter((_, i) => i !== idx));

  const canNext = useMemo(() => {
    if (step === 1) return phone.trim().length >= 3 && firstName.trim().length > 0 && lastName.trim().length > 0
      && (customerType === "b2c" || (companyName.trim().length > 0 && orgNumber.trim().length === 9));
    if (step === 2) return lines.length > 0 && lines.every((l) => l.productName.trim().length > 0 && l.qty > 0 && l.unitPriceExVat >= 0);
    if (step === 3) return countryCode.length === 2;
    return true;
  }, [step, phone, firstName, lastName, customerType, companyName, orgNumber, lines, countryCode]);

  const onSubmit = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      // Hvis "draft/quote" — opprett tilbud i stedet for ordre.
      if (createAsDraft) {
        const r = await fetch("/api/admin/sales/offers", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerId: selectedCustomer?.id ?? null,
            customerName: `${firstName} ${lastName}`.trim(),
            customerEmail: email || null,
            customerPhone: phone || null,
            customerCompanyName: companyName || null,
            customerOrgNumber: orgNumber || null,
            customerAddress: address || null,
            customerZipCode: zipCode || null,
            customerCity: city || null,
            customerCountryCode: countryCode,
            kind: "quote",
            lines: lines.map((l) => ({
              productName: l.productName,
              qty: l.qty,
              unitPriceExVat: l.unitPriceExVat,
              vatRate: l.vatRate,
            })),
            paymentMethod: paymentMethod === "manual" ? "invoice" : paymentMethod,
            paymentTerms: dueDays >= 30 ? "net30" : "net14",
            internalNotes: internalNote || null,
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
          setFeedback({ kind: "err", msg: j.error ?? "Kunne ikke opprette tilbud" });
          return;
        }
        setFeedback({ kind: "ok", msg: `Tilbud opprettet. Åpne Tilbud-siden for å sende.` });
        setTimeout(onClose, 1200);
        return;
      }

      const r = await fetch("/api/admin/sales/manual-orders", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: selectedCustomer?.id ?? null,
          customerType,
          firstName, lastName,
          email: email || null,
          phone,
          companyName: customerType === "b2b" ? companyName : null,
          orgNumber: customerType === "b2b" ? orgNumber : null,
          address: address || null,
          zipCode: zipCode || null,
          city: city || null,
          countryCode,
          paymentMethod,
          dueDays,
          markAsB2B: customerType === "b2b",
          internalNote: internalNote || null,
          lines: lines.map((l) => ({
            productName: l.productName,
            qty: l.qty,
            unitPriceExVat: l.unitPriceExVat,
            vatRate: l.vatRate,
          })),
          issueInvoiceImmediately: issueImmediately,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setFeedback({ kind: "err", msg: j.error ?? "Kunne ikke opprette ordre" });
        return;
      }
      setFeedback({ kind: "ok", msg: `Ordre opprettet${j.invoice ? " og faktura utstedt" : ""}.` });
      setTimeout(onClose, 1200);
    } catch (e) {
      setFeedback({ kind: "err", msg: String(e) });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" data-testid="overlay-ny-ordre" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
          <div>
            <div className="text-lg font-semibold text-slate-800">Ny manuell ordre</div>
            <div className="text-xs text-slate-500">Steg {step} av 4 — {["Kunde", "Linjer", "Land og MVA", "Betaling"][step - 1]}</div>
          </div>
          <button data-testid="button-close" onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl">×</button>
        </div>

        <div className="px-6 py-4">
          {/* Stegindikator */}
          <div className="flex gap-2 mb-5">
            {[1, 2, 3, 4].map((s) => (
              <div key={s} className={`flex-1 h-1 rounded-full ${s <= step ? `bg-${accent}-500` : "bg-slate-200"}`} style={{ backgroundColor: s <= step ? "#3b82f6" : "#e2e8f0" }} />
            ))}
          </div>

          {/* Steg 1 — Kunde */}
          {step === 1 && (
            <div className="space-y-3">
              <div className="flex gap-2 mb-2">
                <button data-testid="button-type-b2c" onClick={() => setCustomerType("b2c")} className={`text-xs px-3 py-1 rounded-full border ${customerType === "b2c" ? "bg-blue-50 text-blue-700 border-transparent" : "border-slate-200"}`}>B2C — privatperson</button>
                <button data-testid="button-type-b2b" onClick={() => setCustomerType("b2b")} className={`text-xs px-3 py-1 rounded-full border ${customerType === "b2b" ? "bg-blue-50 text-blue-700 border-transparent" : "border-slate-200"}`}>B2B — bedrift</button>
              </div>

              <input data-testid="input-customer-search" placeholder="Søk eksisterende kunde (telefon/navn/e-post/org.nr)…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded text-sm" />
              {searchResults.length > 0 && (
                <div className="border border-slate-200 rounded max-h-40 overflow-y-auto">
                  {searchResults.map((c) => (
                    <button key={c.id} data-testid={`result-customer-${c.id}`} onClick={() => onPickCustomer(c)} className="w-full text-left text-xs px-3 py-2 border-b border-slate-50 hover:bg-slate-50">
                      <div className="font-medium">{c.companyName ?? `${c.firstName ?? ""} ${c.lastName ?? ""}`}</div>
                      <div className="text-slate-500">{c.phone ?? "?"} · {c.email ?? "?"} · {c.orgNumber ?? c.customerType ?? "b2c"}</div>
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input data-testid="input-first-name" placeholder="Fornavn" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="px-3 py-2 border border-slate-200 rounded text-sm" />
                <input data-testid="input-last-name" placeholder="Etternavn" value={lastName} onChange={(e) => setLastName(e.target.value)} className="px-3 py-2 border border-slate-200 rounded text-sm" />
                <input data-testid="input-email" placeholder="E-post" value={email} onChange={(e) => setEmail(e.target.value)} className="px-3 py-2 border border-slate-200 rounded text-sm" />
                <input data-testid="input-phone" placeholder="Telefon (krav)" value={phone} onChange={(e) => setPhone(e.target.value)} className="px-3 py-2 border border-slate-200 rounded text-sm" />
              </div>

              {customerType === "b2b" && (
                <div className="grid grid-cols-2 gap-2 p-3 bg-blue-50/50 rounded">
                  <input data-testid="input-company-name" placeholder="Bedriftsnavn" value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="px-3 py-2 border border-blue-200 rounded text-sm" />
                  <input data-testid="input-org-number" placeholder="Org.nr (9 siffer)" value={orgNumber} onChange={(e) => setOrgNumber(e.target.value.replace(/\D/g, "").slice(0, 9))} className="px-3 py-2 border border-blue-200 rounded text-sm font-mono" />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <input data-testid="input-address" placeholder="Adresse" value={address} onChange={(e) => setAddress(e.target.value)} className="col-span-3 px-3 py-2 border border-slate-200 rounded text-sm" />
                <input data-testid="input-zip" placeholder="Postnr" value={zipCode} onChange={(e) => setZipCode(e.target.value)} className="px-3 py-2 border border-slate-200 rounded text-sm" />
                <input data-testid="input-city" placeholder="Sted" value={city} onChange={(e) => setCity(e.target.value)} className="col-span-2 px-3 py-2 border border-slate-200 rounded text-sm" />
              </div>
            </div>
          )}

          {/* Steg 2 — Linjer */}
          {step === 2 && (
            <div className="space-y-2">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-500 border-b border-slate-100">
                  <tr><th className="text-left py-1">Produkt</th><th className="text-right">Antall</th><th className="text-right">Pris (kr eks. mva)</th><th className="text-right">MVA %</th><th></th></tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-b border-slate-50">
                      <td className="py-1"><input data-testid={`input-line-name-${i}`} value={l.productName} onChange={(e) => updateLine(i, { productName: e.target.value })} className="w-full px-2 py-1 border border-slate-200 rounded text-xs" /></td>
                      <td><input data-testid={`input-line-qty-${i}`} type="number" min="1" value={l.qty} onChange={(e) => updateLine(i, { qty: Math.max(1, parseInt(e.target.value) || 1) })} className="w-16 px-2 py-1 border border-slate-200 rounded text-xs text-right" /></td>
                      <td><input data-testid={`input-line-price-${i}`} type="number" step="0.01" min="0" value={(l.unitPriceExVat / 100).toString()} onChange={(e) => updateLine(i, { unitPriceExVat: Math.round(Number(e.target.value) * 100) })} className="w-24 px-2 py-1 border border-slate-200 rounded text-xs text-right font-mono" /></td>
                      <td><input data-testid={`input-line-vat-${i}`} type="number" min="0" max="50" value={l.vatRate} onChange={(e) => updateLine(i, { vatRate: parseInt(e.target.value) || 0 })} className="w-14 px-2 py-1 border border-slate-200 rounded text-xs text-right" /></td>
                      <td className="text-right"><button data-testid={`button-remove-line-${i}`} onClick={() => removeLine(i)} className="text-red-600 text-[11px]">×</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button data-testid="button-add-line" onClick={addLine} className="text-xs px-3 py-1 border border-slate-200 rounded hover:bg-slate-50">+ Legg til linje</button>

              <div className="mt-3 p-3 bg-slate-50 rounded text-sm">
                <div className="flex justify-between"><span>Subtotal eks. mva</span><span className="font-mono" data-testid="text-subtotal">kr {formatNok(totals.subtotal)}</span></div>
                <div className="flex justify-between"><span>MVA</span><span className="font-mono" data-testid="text-vat">kr {formatNok(totals.vat)}</span></div>
                <div className="flex justify-between font-semibold border-t border-slate-200 pt-1 mt-1"><span>Totalt</span><span className="font-mono" data-testid="text-total">kr {formatNok(totals.total)}</span></div>
              </div>
            </div>
          )}

          {/* Steg 3 — Land + MVA */}
          {step === 3 && (
            <div className="space-y-3">
              <label className="text-xs text-slate-500">Mottakerland</label>
              <select data-testid="select-country" value={countryCode} onChange={(e) => setCountryCode(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded text-sm">
                <option value="NO">NO — Norge (25%)</option>
                {countries.filter((c) => c.countryCode !== "NO").map((c) => (
                  <option key={c.countryCode} value={c.countryCode}>{c.countryCode} — {c.name} ({(c.standardRate / 100).toFixed(2)}%) {c.ossScheme !== "none" ? `· ${c.ossScheme.toUpperCase()}` : ""}</option>
                ))}
              </select>

              {ossNote && (
                <div data-testid="text-oss-note" className="p-3 bg-blue-50 border border-blue-200 rounded text-xs text-blue-900">
                  {ossNote}
                </div>
              )}
              {selectedCountry && selectedCountry.countryCode === "NO" && (
                <div className="p-3 bg-slate-50 rounded text-xs text-slate-600">
                  Norge: standard 25% mva. Bruk MVA-feltet på hver linje for redusert sats (15% / 12% / 0%).
                </div>
              )}
            </div>
          )}

          {/* Steg 4 — Betaling */}
          {step === 4 && (
            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-500">Betalingsmetode</label>
                <select data-testid="select-payment-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)} className="w-full px-3 py-2 border border-slate-200 rounded text-sm">
                  <option value="invoice">Faktura</option>
                  <option value="stripe">Stripe</option>
                  <option value="vipps">Vipps</option>
                  <option value="klarna">Klarna</option>
                  <option value="manual">Manuell</option>
                </select>
              </div>

              {(paymentMethod === "invoice" || customerType === "b2b") && (
                <div>
                  <label className="text-xs text-slate-500">Betalingsfrist (dager)</label>
                  <select data-testid="select-due-days" value={dueDays} onChange={(e) => setDueDays(parseInt(e.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded text-sm">
                    <option value={14}>Netto 14 dager</option>
                    <option value={30}>Netto 30 dager</option>
                    <option value={60}>Netto 60 dager</option>
                  </select>
                </div>
              )}

              <textarea data-testid="textarea-internal-note" placeholder="Intern notat (ikke synlig for kunde)" value={internalNote} onChange={(e) => setInternalNote(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded text-sm h-16" />

              <div className="space-y-2 p-3 bg-slate-50 rounded">
                <label className="flex items-center gap-2 text-sm">
                  <input data-testid="checkbox-issue-now" type="checkbox" checked={issueImmediately} onChange={(e) => { setIssueImmediately(e.target.checked); if (e.target.checked) setCreateAsDraft(false); }} disabled={createAsDraft} />
                  <span>Utsted faktura umiddelbart etter ordre</span>
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input data-testid="checkbox-as-draft" type="checkbox" checked={createAsDraft} onChange={(e) => { setCreateAsDraft(e.target.checked); if (e.target.checked) setIssueImmediately(false); }} />
                  <span>Opprett som tilbud / utkast (kunde får betalingslenke)</span>
                </label>
              </div>

              <div className="p-3 bg-blue-50 rounded text-xs">
                <div className="flex justify-between"><span>Type</span><span className="font-medium">{createAsDraft ? "Tilbud (Quote)" : customerType === "b2b" ? "B2B-ordre" : "Manuell ordre"}</span></div>
                <div className="flex justify-between"><span>Land / MVA</span><span>{countryCode} {selectedCountry ? `(${(selectedCountry.standardRate / 100).toFixed(2)}%)` : ""} {ossNote ? "· OSS" : ""}</span></div>
                <div className="flex justify-between font-semibold mt-1"><span>Sum inkl. mva</span><span className="font-mono">kr {formatNok(totals.total)}</span></div>
              </div>
            </div>
          )}

          {feedback && (
            <div data-testid={`text-feedback-${feedback.kind}`} className={`mt-3 text-sm p-2 rounded ${feedback.kind === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
              {feedback.msg}
            </div>
          )}
        </div>

        <div className="px-6 py-3 border-t border-slate-100 flex justify-between sticky bottom-0 bg-white">
          <button data-testid="button-prev" onClick={() => setStep((s) => (s > 1 ? ((s - 1) as Step) : s))} disabled={step === 1} className="text-sm px-4 py-1.5 border border-slate-200 rounded disabled:opacity-30">Tilbake</button>
          {step < 4 ? (
            <button data-testid="button-next" onClick={() => setStep((s) => ((s + 1) as Step))} disabled={!canNext} className="text-sm px-4 py-1.5 bg-blue-600 text-white rounded disabled:opacity-30">Neste →</button>
          ) : (
            <button data-testid="button-submit" onClick={onSubmit} disabled={submitting || !canNext} className="text-sm px-4 py-1.5 bg-green-600 text-white rounded disabled:opacity-30">
              {submitting ? "Oppretter…" : createAsDraft ? "Opprett tilbud" : "Opprett ordre"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function NyOrdreModal() {
  return <NyOrdreModalOverlay onClose={() => { /* standalone */ }} />;
}
