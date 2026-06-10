import { useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";
import { HubTabs, RABATT_HUB_TABS } from "../shared/HubTabs";
import { useCreateDiscountCodeBatch, useFronts } from "@/hooks/useAdminApi";
import i18n from "@/i18n";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("rabatt-batch");

// Task #1966 — Batch-generering av rabatt-koder (R-4).
// Lager N kryptografisk-tilfeldige koder med samme mal (type, verdi,
// gyldighet, scope, etc) — egnet for VIP-kampanjer, partner-koder og
// printbare gavekuponger. Resultatet kan lastes ned som CSV.
export default function RabattBatch() {
  const fronts = useFronts().data ?? [];
  const mutation = useCreateDiscountCodeBatch();
  const [quantity, setQuantity] = useState("50");
  const [prefix, setPrefix] = useState("VIP-");
  const [length, setLength] = useState("8");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed_amount" | "free_shipping">("percentage");
  const [discountValue, setDiscountValue] = useState("15");
  const [maxUses, setMaxUses] = useState("1");
  const [maxUsesPerCustomer, setMaxUsesPerCustomer] = useState("1");
  const [expiresAt, setExpiresAt] = useState("");
  const [frontId, setFrontId] = useState("");
  const [downloadCsv, setDownloadCsv] = useState(true);
  // Task #1966 — Mal-syntaks "SUMMER-{6CHAR}" + preview av første 10
  // koder før admin trykker "Generer". Lar superusere se hvordan
  // mønsteret faktisk vil se ut UTEN å skrive til DB.
  const [codeTemplate, setCodeTemplate] = useState("");
  const [preview, setPreview] = useState<string[] | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const onGenerate = async () => {
    const q = Math.max(1, Math.min(5000, Number(quantity) || 0));
    const body = {
      template: {
        discountType,
        discountValue: Number(discountValue) || 0,
        maxUses: Number(maxUses) || null,
        maxUsesPerCustomer: Number(maxUsesPerCustomer) || 1,
        expiresAt: expiresAt || null,
        frontId: frontId || null,
        isActive: true,
        triggerKind: "code" as const,
      },
      quantity: q,
      prefix: prefix || undefined,
      length: Number(length) || undefined,
      codeTemplate: codeTemplate || undefined,
    };
    if (downloadCsv) {
      const r = await fetch("/api/admin/discount-codes/batch?format=csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        alert("Kunne ikke generere batch");
        return;
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "rabatt-batch.csv";
      a.click();
      URL.revokeObjectURL(url);
    } else {
      await mutation.mutateAsync(body);
    }
  };

  const onPreview = async () => {
    setPreviewLoading(true);
    try {
      const q = Math.max(1, Math.min(5000, Number(quantity) || 0));
      const r = await fetch("/api/admin/discount-codes/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          template: {
            discountType, discountValue: Number(discountValue) || 0,
            maxUses: Number(maxUses) || null,
            maxUsesPerCustomer: Number(maxUsesPerCustomer) || 1,
            expiresAt: expiresAt || null, frontId: frontId || null,
            isActive: true, triggerKind: "code" as const,
          },
          quantity: q,
          prefix: prefix || undefined,
          length: Number(length) || undefined,
          codeTemplate: codeTemplate || undefined,
          previewOnly: true,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { alert(j?.error ?? "Kunne ikke generere preview"); return; }
      setPreview(Array.isArray(j?.sample) ? j.sample : []);
    } finally {
      setPreviewLoading(false);
    }
  };

  const result = mutation.data;

  return (
    <NerveShell
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Rabatter & gavekort", "Batch-generering"]}
      pageTitle="Rabatt-koder — batch"
      pageSubtitle="Generer mange koder fra én mal — egnet for VIP, partnere og print"
      activeHub="nettbutikk"
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="rabatt-batch" tabs={RABATT_HUB_TABS} />
      <Card title="Generer mange koder fra én mal">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="rabatt-batch-form">
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">Antall koder</span>
            <input
              data-testid="input-batch-quantity"
              type="number" min={1} max={5000}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">Prefix (valgfritt)</span>
            <input
              data-testid="input-batch-prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              maxLength={20}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">Tegn-lengde (utenom prefix)</span>
            <input
              data-testid="input-batch-length"
              type="number" min={6} max={24}
              value={length}
              onChange={(e) => setLength(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">Front (valgfritt)</span>
            <select
              data-testid="select-batch-front"
              value={frontId}
              onChange={(e) => setFrontId(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            >
              <option value="">Global</option>
              {fronts.map((f) => (<option key={f.id} value={f.id}>{f.slug}</option>))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">Type</span>
            <select
              data-testid="select-batch-type"
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value as typeof discountType)}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            >
              <option value="percentage">% rabatt</option>
              <option value="fixed_amount">kr av</option>
              <option value="free_shipping">Frakt gratis</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">Verdi ({discountType === "percentage" ? "%" : "kr"})</span>
            <input
              data-testid="input-batch-value"
              type="number" min={0}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              disabled={discountType === "free_shipping"}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm disabled:bg-slate-100"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">Maks bruk pr kode</span>
            <input
              data-testid="input-batch-max-uses"
              type="number" min={1}
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">Maks bruk pr kunde</span>
            <input
              data-testid="input-batch-max-uses-per-customer"
              type="number" min={1}
              value={maxUsesPerCustomer}
              onChange={(e) => setMaxUsesPerCustomer(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500">{i18n.t("adminI18n.rabattBatch.utloper", "Utløper")}</span>
            <input
              data-testid="input-batch-expires-at"
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs sm:col-span-2">
            <span className="text-slate-500">Mal-syntaks (overstyrer prefix + lengde) — eksempel: <code>SUMMER-{"{6CHAR}"}</code></span>
            <input
              data-testid="input-batch-code-template"
              value={codeTemplate}
              onChange={(e) => setCodeTemplate(e.target.value)}
              maxLength={60}
              placeholder="VIP-{8CHAR}"
              className="border border-slate-300 rounded px-2 py-1.5 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 text-xs sm:col-span-2">
            <input
              data-testid="checkbox-batch-download-csv"
              type="checkbox"
              checked={downloadCsv}
              onChange={(e) => setDownloadCsv(e.target.checked)}
            />
            <span>{i18n.t("adminI18n.rabattBatch.lastNedCsv", "Last ned som CSV i stedet for å vise i tabell")}</span>
          </label>
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button
            data-testid="button-preview-batch"
            onClick={onPreview}
            disabled={previewLoading}
            className="bg-slate-200 hover:bg-slate-300 text-slate-800 text-sm px-4 py-2 rounded disabled:opacity-50"
          >
            {previewLoading ? i18n.t("adminI18n.rabattBatch.lagerPreview", "Lager preview …") : i18n.t("adminI18n.rabattBatch.forhandsvis10Koder", "Forhåndsvis 10 koder")}
          </button>
          <button
            data-testid="button-generate-batch"
            onClick={onGenerate}
            disabled={mutation.isPending}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm px-4 py-2 rounded disabled:opacity-50"
          >
            {mutation.isPending ? "Genererer …" : "Generer batch"}
          </button>
          {mutation.error && <span className="text-xs text-red-600" data-testid="text-batch-error">{mutation.error.message}</span>}
        </div>
        {preview && (
          <div className="mt-3 border border-slate-200 rounded p-2 bg-slate-50" data-testid="batch-preview">
            <div className="text-xs text-slate-500 mb-1">{i18n.t("adminI18n.rabattBatch.forhandsvisningPrefix", "Forhåndsvisning —")} {preview.length} {i18n.t("adminI18n.rabattBatch.avWord", "av")} {quantity} {i18n.t("adminI18n.rabattBatch.planlagteSuffix", "planlagte:")}</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 font-mono text-xs">
              {preview.map((c) => (<span key={c} data-testid={`text-batch-preview-${c}`} className="bg-white border border-slate-200 rounded px-1.5 py-0.5">{c}</span>))}
            </div>
          </div>
        )}
      </Card>

      {result && (
        <Card title={`Resultat — batch ${result.batchId}`}>
          <div className="text-xs text-slate-600 mb-2" data-testid="text-batch-summary">
            Opprettet {result.created.length} koder. {result.collisions.length > 0 && `Hoppet over ${result.collisions.length} kollisjoner.`}
          </div>
          <div className="max-h-64 overflow-auto border border-slate-200 rounded">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 sticky top-0">
                <tr><th className="text-left p-2">Kode</th><th className="text-left p-2">ID</th></tr>
              </thead>
              <tbody>
                {result.created.map((c) => (
                  <tr key={c.id} className="border-t border-slate-100" data-testid={`row-batch-code-${c.id}`}>
                    <td className="p-2 font-mono">{c.code}</td>
                    <td className="p-2 font-mono text-slate-400">{c.id.slice(0, 8)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </NerveShell>
  );
}
