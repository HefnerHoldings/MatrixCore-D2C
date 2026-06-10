// Task #2296 — PIM master-side med tabs:
//  - Versjoner: utkast → review → approved → published + rollback.
//  - Varianter: kartesisk variant-matrise fra akser (str/farge etc.).
//  - Oversettelser: per-locale tekst + AI-oversett-knapp (gpt-4o-mini).
//  - Kanal-mapping: Google Shopping / Meta Catalog forhåndsvisning med
//    required-felt-validator + per-produkt overrides.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, nettbutikkNav, Card, StatusPill } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.amber;
const nav = nettbutikkNav("produkt-master");

type TabKey = "versjoner" | "varianter" | "oversettelser" | "kanal";

interface ProductLite {
  id: string;
  name: string;
  slug: string;
  masterStatus?: string | null;
}

interface VersionRow {
  id: string;
  versionNumber: number;
  status: string;
  createdAt: string;
  createdBy: string | null;
  publishedAt: string | null;
  notes: string | null;
}

interface VariantRow {
  id: string;
  sku: string;
  ean: string | null;
  axisValues: Record<string, string> | null;
  priceOre: number | null;
  inventoryQty: number | null;
  variantStatus: string | null;
}

interface TranslationRow {
  id: string;
  locale: string;
  field: string;
  value: string;
  source: string;
}

interface ChannelPreview {
  channelKey: string;
  locale: string;
  values: Record<string, string>;
  missingRequired: string[];
  rules: Array<{ field: string; source: string; required?: boolean; fallback?: string }>;
}

type ToStatus = "review" | "approved" | "published";

// Må matche PRODUCT_TRANSLATABLE_FIELDS i shared/schema/pim.ts (snake_case).
const PRODUCT_FIELDS = ["name", "description", "short_description", "seo_title", "seo_description"] as const;
const LOCALES = ["nb", "en", "sv", "da", "de"];
const CHANNELS = ["google_shopping", "meta_catalog"];

function statusTone(s: string | null | undefined): "ok" | "warn" | "crit" | "neutral" {
  if (s === "published" || s === "approved") return "ok";
  if (s === "review") return "warn";
  if (s === "archived" || s === "rejected") return "crit";
  return "neutral";
}

export default function ProduktMaster() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("versjoner");

  const productsQ = useQuery<ProductLite[]>({ queryKey: ["/api/admin/products?limit=100"] });
  const products = Array.isArray(productsQ.data) ? productsQ.data : [];
  const selected = products.find((p) => p.id === selectedId) ?? null;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["Nettbutikk", "Produkt-master"]}
      pageTitle="Produkt-master"
      pageSubtitle="Versjonering, varianter, oversettelser og kanal-mapping"
      nav={nav}
      accent={accent}
    >
      <MissingCostPriceSection toast={toast} qc={qc} />
      <div className="col-span-12 grid grid-cols-12 gap-4" data-testid="container-produkt-master">
        <Card className="col-span-4">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Produkter</div>
          {productsQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          {!productsQ.isLoading && products.length === 0 && (
            <div className="text-sm text-stone-500">Ingen produkter.</div>
          )}
          <ul className="divide-y divide-stone-200 max-h-[70vh] overflow-y-auto">
            {products.map((p) => (
              <li key={p.id}>
                <button
                  onClick={() => { setSelectedId(p.id); setTab("versjoner"); }}
                  data-testid={`button-select-product-${p.id}`}
                  className={`w-full text-left py-2 px-2 hover:bg-stone-50 ${selectedId === p.id ? "bg-amber-50" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate" data-testid={`text-product-name-${p.id}`}>{p.name}</div>
                      <div className="text-xs text-stone-500 truncate">{p.slug}</div>
                    </div>
                    <StatusPill tone={statusTone(p.masterStatus)}>{p.masterStatus ?? "draft"}</StatusPill>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="col-span-8">
          {!selected && <div className="text-sm text-stone-500">Velg et produkt.</div>}
          {selected && (
            <>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <div className="text-xs uppercase tracking-wider text-stone-500">Aktivt produkt</div>
                  <div className="text-base font-semibold" data-testid="text-selected-product">{selected.name}</div>
                </div>
              </div>

              <div className="flex gap-1 border-b border-stone-200 mb-3" data-testid="tabs-pim">
                {(["versjoner", "varianter", "oversettelser", "kanal"] as TabKey[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    data-testid={`button-tab-${t}`}
                    className={`px-3 py-1.5 text-sm capitalize ${tab === t ? "border-b-2 border-amber-600 text-amber-700" : "text-stone-600 hover:text-stone-900"}`}
                  >
                    {t === "kanal" ? "Kanal-mapping" : t}
                  </button>
                ))}
              </div>

              {tab === "versjoner" && <VersionsTab productId={selected.id} qc={qc} toast={toast} />}
              {tab === "varianter" && <VariantsTab productId={selected.id} toast={toast} />}
              {tab === "oversettelser" && <TranslationsTab productId={selected.id} toast={toast} />}
              {tab === "kanal" && <ChannelTab productId={selected.id} toast={toast} />}
            </>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}

// ----- Versjoner-tab --------------------------------------------------------

interface DiffRow { field: string; from: unknown; to: unknown }

function VersionsTab({ productId, qc, toast }: { productId: string; qc: ReturnType<typeof useQueryClient>; toast: ReturnType<typeof useToast>["toast"] }) {
  const versionsQ = useQuery<{ versions: VersionRow[] }>({ queryKey: [`/api/admin/products/${productId}/versions`] });
  const [diffFrom, setDiffFrom] = useState<string | null>(null);
  const [diffTo, setDiffTo] = useState<string | null>(null);
  const [diffOpen, setDiffOpen] = useState(false);
  const diffQ = useQuery<{ diffs: DiffRow[] }>({
    queryKey: [`/api/admin/product-versions/diff?from=${diffFrom}&to=${diffTo}`],
    enabled: diffOpen && !!diffFrom && !!diffTo,
  });
  const transitionM = useMutation({
    mutationFn: async (vars: { versionId: string; to: ToStatus }) => {
      const r = await apiRequest("POST", `/api/admin/product-versions/${vars.versionId}/transition`, { to: vars.to });
      return r.json();
    },
    onSuccess: (_d, v) => {
      toast({ title: "Tilstand oppdatert", description: v.to });
      qc.invalidateQueries({ queryKey: ["/api/admin/products?limit=100"] });
      qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/versions`] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });
  const createVersionM = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/admin/products/${productId}/versions`, {})).json(),
    onSuccess: () => { toast({ title: "Nytt utkast opprettet" }); qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/versions`] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });
  const rollbackM = useMutation({
    mutationFn: async (versionId: string) => (await apiRequest("POST", `/api/admin/products/${productId}/rollback/${versionId}`)).json(),
    onSuccess: () => { toast({ title: "Rullet tilbake" }); qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/versions`] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });
  const versions = versionsQ.data?.versions ?? [];
  return (
    <div>
      <div className="flex items-end justify-between gap-2 mb-2">
        <div className="flex items-end gap-2">
          <div>
            <div className="text-xs text-stone-500">Diff: fra</div>
            <select className="border border-stone-300 rounded px-2 py-1 text-sm" value={diffFrom ?? ""} onChange={(e) => setDiffFrom(e.target.value || null)} data-testid="select-diff-from">
              <option value="">—</option>
              {versions.map((v) => <option key={v.id} value={v.id}>v{v.versionNumber} ({v.status})</option>)}
            </select>
          </div>
          <div>
            <div className="text-xs text-stone-500">til</div>
            <select className="border border-stone-300 rounded px-2 py-1 text-sm" value={diffTo ?? ""} onChange={(e) => setDiffTo(e.target.value || null)} data-testid="select-diff-to">
              <option value="">—</option>
              {versions.map((v) => <option key={v.id} value={v.id}>v{v.versionNumber} ({v.status})</option>)}
            </select>
          </div>
          <button
            className="px-3 py-1.5 text-xs rounded bg-stone-100 hover:bg-stone-200"
            disabled={!diffFrom || !diffTo || diffFrom === diffTo}
            onClick={() => setDiffOpen(true)}
            data-testid="button-show-diff"
          >Vis diff</button>
        </div>
        <button className="px-3 py-1.5 text-xs rounded bg-stone-200 hover:bg-stone-300" onClick={() => createVersionM.mutate()} disabled={createVersionM.isPending} data-testid="button-new-draft">
          Nytt utkast
        </button>
      </div>
      {diffOpen && (
        <div className="border border-stone-200 rounded p-2 mb-3 bg-stone-50" data-testid="panel-diff">
          <div className="flex items-center justify-between mb-1">
            <div className="text-xs uppercase text-stone-500">Diff</div>
            <button className="text-xs text-stone-500 hover:text-stone-800" onClick={() => setDiffOpen(false)} data-testid="button-close-diff">Lukk</button>
          </div>
          {diffQ.isLoading && <div className="text-xs text-stone-500">Laster diff…</div>}
          {!diffQ.isLoading && (diffQ.data?.diffs?.length ?? 0) === 0 && <div className="text-xs text-stone-500">Ingen forskjeller.</div>}
          <ul className="text-xs divide-y divide-stone-200">
            {(diffQ.data?.diffs ?? []).map((d, i) => (
              <li key={`${d.field}-${i}`} className="py-1" data-testid={`row-diff-${d.field}`}>
                <div className="font-mono text-stone-700">{d.field}</div>
                <div className="grid grid-cols-2 gap-2 mt-0.5">
                  <div className="text-rose-700 truncate" title={String(d.from ?? "")}><span className="text-stone-400 mr-1">-</span>{String(d.from ?? "(tom)")}</div>
                  <div className="text-emerald-700 truncate" title={String(d.to ?? "")}><span className="text-stone-400 mr-1">+</span>{String(d.to ?? "(tom)")}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {versionsQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
      {!versionsQ.isLoading && versions.length === 0 && <div className="text-sm text-stone-500">Ingen versjoner enda.</div>}
      <ul className="divide-y divide-stone-200">
        {versions.map((v) => (
          <li key={v.id} className="py-2 flex items-center justify-between gap-3" data-testid={`row-version-${v.id}`}>
            <div className="min-w-0">
              <div className="text-sm font-medium flex items-center gap-2">
                v{v.versionNumber} <StatusPill tone={statusTone(v.status)}>{v.status}</StatusPill>
              </div>
              <div className="text-xs text-stone-500 truncate">{new Date(v.createdAt).toLocaleString("nb-NO")} · {v.notes ?? "Ingen notat"}</div>
            </div>
            <div className="flex gap-1">
              {v.status === "draft" && <button className="px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200" onClick={() => transitionM.mutate({ versionId: v.id, to: "review" })} data-testid={`button-review-${v.id}`}>Til review</button>}
              {v.status === "review" && <button className="px-2 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => transitionM.mutate({ versionId: v.id, to: "approved" })} data-testid={`button-approve-${v.id}`}>Godkjenn</button>}
              {v.status === "approved" && <button className="px-2 py-1 text-xs rounded bg-amber-600 text-white hover:bg-amber-700" onClick={() => transitionM.mutate({ versionId: v.id, to: "published" })} data-testid={`button-publish-${v.id}`}>Publiser</button>}
              <button className="px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200" onClick={() => rollbackM.mutate(v.id)} data-testid={`button-rollback-${v.id}`}>Rull tilbake</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ----- Varianter-tab --------------------------------------------------------

function VariantsTab({ productId, toast }: { productId: string; toast: ReturnType<typeof useToast>["toast"] }) {
  const qc = useQueryClient();
  const variantsQ = useQuery<{ variants: VariantRow[] }>({ queryKey: [`/api/admin/products/${productId}/variants`] });
  const [axes, setAxes] = useState<Array<{ name: string; values: string }>>([
    { name: "størrelse", values: "S,M,L" },
    { name: "farge", values: "svart,hvit" },
  ]);
  const [defaultPrice, setDefaultPrice] = useState<string>("");
  const [defaultStock, setDefaultStock] = useState<string>("");

  const applyM = useMutation({
    mutationFn: async () => {
      const body = {
        axes: axes.filter((a) => a.name.trim() && a.values.trim()).map((a) => ({
          name: a.name.trim(),
          values: a.values.split(",").map((v) => v.trim()).filter(Boolean),
        })),
        defaultPriceOre: defaultPrice ? Math.round(parseFloat(defaultPrice) * 100) : undefined,
        defaultInventoryQty: defaultStock ? parseInt(defaultStock, 10) : undefined,
      };
      return (await apiRequest("POST", `/api/admin/products/${productId}/variants/matrix`, body)).json();
    },
    onSuccess: (d: { created?: number; existing?: number }) => {
      toast({ title: "Variant-matrise oppdatert", description: `Opprettet ${d.created ?? 0}, beholdt ${d.existing ?? 0}` });
      qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/variants`] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const variants = variantsQ.data?.variants ?? [];
  return (
    <div className="space-y-4">
      <div>
        <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Akser (komma-separerte verdier)</div>
        {axes.map((a, i) => (
          <div key={i} className="flex gap-2 mb-2" data-testid={`row-axis-${i}`}>
            <input className="border border-stone-300 rounded px-2 py-1 text-sm w-32" value={a.name} onChange={(e) => setAxes(axes.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} placeholder="Akse" data-testid={`input-axis-name-${i}`} />
            <input className="border border-stone-300 rounded px-2 py-1 text-sm flex-1" value={a.values} onChange={(e) => setAxes(axes.map((x, j) => j === i ? { ...x, values: e.target.value } : x))} placeholder="S,M,L" data-testid={`input-axis-values-${i}`} />
            <button className="px-2 text-xs text-rose-600" onClick={() => setAxes(axes.filter((_, j) => j !== i))} data-testid={`button-remove-axis-${i}`}>Fjern</button>
          </div>
        ))}
        <button className="px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200" onClick={() => setAxes([...axes, { name: "", values: "" }])} data-testid="button-add-axis">+ Legg til akse</button>
      </div>
      <div className="flex gap-2 items-end">
        <div>
          <div className="text-xs text-stone-500">Standard pris (kr)</div>
          <input className="border border-stone-300 rounded px-2 py-1 text-sm w-28" value={defaultPrice} onChange={(e) => setDefaultPrice(e.target.value)} data-testid="input-default-price" />
        </div>
        <div>
          <div className="text-xs text-stone-500">Standard lager</div>
          <input className="border border-stone-300 rounded px-2 py-1 text-sm w-24" value={defaultStock} onChange={(e) => setDefaultStock(e.target.value)} data-testid="input-default-stock" />
        </div>
        <button className="px-3 py-1.5 text-sm rounded bg-amber-600 text-white hover:bg-amber-700" onClick={() => applyM.mutate()} disabled={applyM.isPending} data-testid="button-apply-matrix">Generer matrise</button>
      </div>
      <VariantBulkEditor variants={variants} productId={productId} toast={toast} qc={qc} />
    </div>
  );
}

// Task #2751 — Bulk-redigerings-grid for variant-matrisen.
// Bruker /variants/validate-sku før save og /variants/bulk-by-ids for
// atomisk lagring. Konflikter (lokal duplikat, kryss-produkt, EAN)
// vises inline pr. rad og blokkerer save til de er løst.
interface DraftRow {
  variantId: string;
  sku: string;
  ean: string;
  price: string;
  stock: string;
}
interface SkuConflict {
  rowKey?: string;
  sku: string;
  ean?: string | null;
  kind: "sku" | "sku_local" | "ean";
  conflictWith: { productId: string | null; sku: string };
}

function VariantBulkEditor({ variants, productId, toast, qc }: {
  variants: VariantRow[]; productId: string;
  toast: ReturnType<typeof useToast>["toast"];
  qc: ReturnType<typeof useQueryClient>;
}) {
  const [drafts, setDrafts] = useState<Map<string, DraftRow>>(new Map());
  const [conflicts, setConflicts] = useState<Map<string, SkuConflict[]>>(new Map());

  // Re-init drafts når server-listen endrer seg (nye varianter / etter save).
  const variantsKey = variants.map((v) => `${v.id}:${v.sku}:${v.ean ?? ""}:${v.priceOre ?? ""}:${v.inventoryQty ?? ""}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useMemoInit(variantsKey, () => {
    const m = new Map<string, DraftRow>();
    for (const v of variants) {
      m.set(v.id, {
        variantId: v.id,
        sku: v.sku ?? "",
        ean: v.ean ?? "",
        price: v.priceOre != null ? (v.priceOre / 100).toFixed(2) : "",
        stock: v.inventoryQty != null ? String(v.inventoryQty) : "",
      });
    }
    setDrafts(m);
    setConflicts(new Map());
  });

  const update = (id: string, patch: Partial<DraftRow>) => {
    setDrafts((prev) => {
      const next = new Map(prev);
      const cur = next.get(id);
      if (!cur) return prev;
      next.set(id, { ...cur, ...patch });
      return next;
    });
    setConflicts((prev) => {
      if (!prev.has(id)) return prev;
      const n = new Map(prev); n.delete(id); return n;
    });
  };

  const dirtyIds = (): string[] => {
    const out: string[] = [];
    for (const v of variants) {
      const d = drafts.get(v.id); if (!d) continue;
      const newPriceOre = d.price === "" ? null : Math.round(parseFloat(d.price) * 100);
      const newStock = d.stock === "" ? null : parseInt(d.stock, 10);
      if (
        d.sku !== (v.sku ?? "") ||
        d.ean !== (v.ean ?? "") ||
        newPriceOre !== v.priceOre ||
        newStock !== v.inventoryQty
      ) out.push(v.id);
    }
    return out;
  };
  const dirty = dirtyIds();

  const buildPayload = () => {
    const rows: Array<{ variantId: string; sku?: string; ean?: string | null; priceOre?: number | null; inventoryQty?: number | null }> = [];
    for (const id of dirty) {
      const d = drafts.get(id)!; const v = variants.find((x) => x.id === id)!;
      const row: typeof rows[number] = { variantId: id };
      if (d.sku !== (v.sku ?? "")) row.sku = d.sku.trim();
      if (d.ean !== (v.ean ?? "")) row.ean = d.ean.trim() === "" ? null : d.ean.trim();
      const newPriceOre = d.price === "" ? null : Math.round(parseFloat(d.price) * 100);
      if (newPriceOre !== v.priceOre) row.priceOre = newPriceOre;
      const newStock = d.stock === "" ? null : parseInt(d.stock, 10);
      if (newStock !== v.inventoryQty) row.inventoryQty = newStock;
      rows.push(row);
    }
    return rows;
  };

  const validateM = useMutation({
    mutationFn: async () => {
      const candidates = dirty
        .map((id) => drafts.get(id)!)
        .filter((d) => d.sku.trim())
        .map((d) => ({ rowKey: d.variantId, sku: d.sku.trim(), ean: d.ean.trim() || null }));
      if (candidates.length === 0) return { ok: true, conflicts: [] as SkuConflict[] };
      const r = await apiRequest("POST", `/api/admin/products/${productId}/variants/validate-sku`, { candidates });
      return r.json() as Promise<{ ok: boolean; conflicts: SkuConflict[] }>;
    },
    onSuccess: (d) => {
      applyConflicts(d.conflicts);
      if (d.ok) toast({ title: "Ingen SKU-/EAN-konflikt" });
      else toast({ title: `${d.conflicts.length} konflikt(er)`, variant: "destructive" });
    },
    onError: (e: Error) => toast({ title: "Validering feilet", description: e.message, variant: "destructive" }),
  });

  const saveM = useMutation({
    mutationFn: async () => {
      const rows = buildPayload();
      if (rows.length === 0) throw new Error("Ingen endringer å lagre");
      const r = await apiRequest("POST", `/api/admin/products/${productId}/variants/bulk-by-ids`, { rows });
      if (r.status === 409) {
        const body = await r.json();
        const err = new Error("Konflikt") as Error & { conflicts?: SkuConflict[] };
        err.conflicts = body.conflicts ?? [];
        throw err;
      }
      return r.json() as Promise<{ updated: number; skipped: number; conflicts: SkuConflict[] }>;
    },
    onSuccess: (d) => {
      setConflicts(new Map());
      toast({ title: "Bulk-lagret", description: `Oppdatert ${d.updated}, hoppet over ${d.skipped}` });
      qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/variants`] });
    },
    onError: (e: Error & { conflicts?: SkuConflict[] }) => {
      if (e.conflicts) {
        applyConflicts(e.conflicts);
        toast({ title: `${e.conflicts.length} konflikt(er) blokkerte lagring`, variant: "destructive" });
      } else {
        toast({ title: "Lagring feilet", description: e.message, variant: "destructive" });
      }
    },
  });

  function applyConflicts(list: SkuConflict[]) {
    const m = new Map<string, SkuConflict[]>();
    for (const c of list) {
      const k = c.rowKey ?? "_";
      const arr = m.get(k) ?? [];
      arr.push(c);
      m.set(k, arr);
    }
    setConflicts(m);
  }

  // Task #2870 — CSV/TSV-paste fra Excel. Hver rad mappes til neste
  // variant i tabellen (rad-rekkefølge). Kolonne-rekkefølge:
  // SKU, EAN, Pris (kr), Lager. Tomme celler hopper over feltet
  // (eksisterende draft-verdi beholdes). Aksepterer tab- og semikolon-
  // separator. Header-rad (starter med "sku") hoppes over.
  const [pasteText, setPasteText] = useState("");
  const [pasteSummary, setPasteSummary] = useState<string | null>(null);
  const applyPaste = (raw: string) => {
    const text = raw.replace(/\r\n?/g, "\n").trim();
    if (!text) return;
    const lines = text.split("\n").filter((l) => l.length > 0);
    if (lines.length === 0) return;
    const sep = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";
    let startIdx = 0;
    const firstCol = lines[0].split(sep)[0]?.trim().toLowerCase() ?? "";
    if (firstCol === "sku" || firstCol === "variant" || firstCol === "id") startIdx = 1;
    // Beregn patches utenfor setDrafts så tellerne er deterministiske
    // (uavhengig av React strict-mode dobbel-kjøring av updaters).
    const patches: Array<{ id: string; patch: Partial<DraftRow> }> = [];
    let skipped = 0;
    for (let i = startIdx; i < lines.length; i++) {
      const targetVariant = variants[i - startIdx];
      if (!targetVariant) { skipped++; continue; }
      const cur = drafts.get(targetVariant.id);
      if (!cur) { skipped++; continue; }
      const cells = lines[i].split(sep).map((c) => c.trim());
      const [sku, ean, price, stock] = cells;
      const patch: Partial<DraftRow> = {};
      if (sku !== undefined && sku !== "") patch.sku = sku;
      if (ean !== undefined && ean !== "") patch.ean = ean;
      if (price !== undefined && price !== "") {
        const normalized = price.replace(/\s/g, "").replace(",", ".");
        if (!Number.isNaN(parseFloat(normalized))) patch.price = normalized;
      }
      if (stock !== undefined && stock !== "") {
        const n = parseInt(stock.replace(/\s/g, ""), 10);
        if (!Number.isNaN(n)) patch.stock = String(n);
      }
      if (Object.keys(patch).length > 0) patches.push({ id: targetVariant.id, patch });
      else skipped++;
    }
    const applied = patches.length;
    if (applied > 0) {
      setDrafts((prev) => {
        const next = new Map(prev);
        for (const { id, patch } of patches) {
          const cur = next.get(id);
          if (cur) next.set(id, { ...cur, ...patch });
        }
        return next;
      });
    }
    setConflicts(new Map());
    setPasteSummary(`Bulk-paste: ${applied} rad(er) oppdatert${skipped > 0 ? `, ${skipped} hoppet over` : ""}.`);
    setPasteText("");
  };

  const resetAll = () => {
    const m = new Map<string, DraftRow>();
    for (const v of variants) {
      m.set(v.id, {
        variantId: v.id, sku: v.sku ?? "", ean: v.ean ?? "",
        price: v.priceOre != null ? (v.priceOre / 100).toFixed(2) : "",
        stock: v.inventoryQty != null ? String(v.inventoryQty) : "",
      });
    }
    setDrafts(m);
    setConflicts(new Map());
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs uppercase tracking-wider text-stone-500">
          Bulk-rediger varianter ({variants.length}) · <span className="text-amber-700" data-testid="text-bulk-dirty-count">{dirty.length} endring(er)</span>
        </div>
        <div className="flex gap-1">
          <button
            className="px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-50"
            disabled={dirty.length === 0 || validateM.isPending}
            onClick={() => validateM.mutate()}
            data-testid="button-bulk-validate"
          >Sjekk SKU/EAN</button>
          <button
            className="px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-50"
            disabled={dirty.length === 0}
            onClick={resetAll}
            data-testid="button-bulk-reset"
          >Tilbakestill</button>
          <button
            className="px-3 py-1 text-xs rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
            disabled={dirty.length === 0 || saveM.isPending}
            onClick={() => saveM.mutate()}
            data-testid="button-bulk-save"
          >Lagre alle endringer</button>
        </div>
      </div>
      <details className="border border-stone-200 rounded bg-stone-50/50" data-testid="details-bulk-paste">
        <summary className="cursor-pointer text-xs px-2 py-1.5 text-stone-600 hover:text-stone-900 select-none">
          Lim inn fra Excel/CSV (SKU, EAN, Pris, Lager — én rad pr. variant)
        </summary>
        <div className="p-2 space-y-2">
          <textarea
            className="w-full border border-stone-300 rounded px-2 py-1 text-xs font-mono"
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={"sku\tean\tpris\tlager\nABC-S\t7012345678901\t199,00\t10\nABC-M\t7012345678902\t199,00\t8"}
            data-testid="textarea-bulk-paste"
          />
          <div className="flex gap-2 items-center">
            <button
              className="px-2 py-1 text-xs rounded bg-stone-200 hover:bg-stone-300 disabled:opacity-50"
              disabled={!pasteText.trim()}
              onClick={() => applyPaste(pasteText)}
              data-testid="button-apply-bulk-paste"
            >Bruk paste</button>
            {pasteSummary && <span className="text-xs text-stone-600" data-testid="text-paste-summary">{pasteSummary}</span>}
          </div>
          <p className="text-[10px] text-stone-500">
            Aksepterer tab- eller semikolon-separator. Tom celle beholder eksisterende verdi. Komma og punktum godtas som desimal.
            Paste mapper rad-for-rad mot listen under — sjekk SKU-konflikter etterpå før du lagrer.
          </p>
        </div>
      </details>
      <div className="max-h-[45vh] overflow-y-auto border border-stone-200 rounded">
        <table className="w-full text-xs">
          <thead className="text-stone-500 bg-stone-50 sticky top-0">
            <tr>
              <th className="text-left py-1 px-2">SKU</th>
              <th className="text-left px-2">EAN</th>
              <th className="text-left px-2">Akser</th>
              <th className="text-right px-2">Pris (kr)</th>
              <th className="text-right px-2">Lager</th>
              <th className="text-center px-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {variants.map((v) => {
              const d = drafts.get(v.id);
              if (!d) return null;
              const rowConflicts = conflicts.get(v.id) ?? [];
              const isDirty = dirty.includes(v.id);
              return (
                <tr
                  key={v.id}
                  className={`border-t border-stone-100 ${rowConflicts.length > 0 ? "bg-rose-50" : isDirty ? "bg-amber-50" : ""}`}
                  data-testid={`row-variant-${v.id}`}
                >
                  <td className="py-1 px-2">
                    <input
                      className={`border rounded px-1 py-0.5 text-xs font-mono w-32 ${rowConflicts.some((c) => c.kind !== "ean") ? "border-rose-400" : "border-stone-300"}`}
                      value={d.sku}
                      onChange={(e) => update(v.id, { sku: e.target.value })}
                      data-testid={`input-variant-sku-${v.id}`}
                    />
                    {rowConflicts.length > 0 && (
                      <div className="text-[10px] text-rose-700 mt-0.5 max-w-[200px]" data-testid={`text-variant-conflict-${v.id}`}>
                        {rowConflicts.map((c, i) => (
                          <div key={i}>
                            {c.kind === "sku_local" && "Duplikat-SKU i batch"}
                            {c.kind === "sku" && `SKU finnes alt på produkt ${c.conflictWith.productId?.slice(0, 8) ?? "?"}`}
                            {c.kind === "ean" && `EAN-konflikt mot SKU ${c.conflictWith.sku}`}
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-2">
                    <input
                      className={`border rounded px-1 py-0.5 text-xs font-mono w-28 ${rowConflicts.some((c) => c.kind === "ean") ? "border-rose-400" : "border-stone-300"}`}
                      value={d.ean}
                      onChange={(e) => update(v.id, { ean: e.target.value })}
                      placeholder="EAN"
                      data-testid={`input-variant-ean-${v.id}`}
                    />
                  </td>
                  <td className="text-stone-600 px-2">{v.axisValues ? Object.entries(v.axisValues).map(([k, x]) => `${k}=${x}`).join(", ") : "—"}</td>
                  <td className="text-right px-2">
                    <input className="border border-stone-300 rounded px-1 py-0.5 text-xs w-20 text-right" value={d.price} onChange={(e) => update(v.id, { price: e.target.value })} data-testid={`input-variant-price-${v.id}`} />
                  </td>
                  <td className="text-right px-2">
                    <input className="border border-stone-300 rounded px-1 py-0.5 text-xs w-16 text-right" value={d.stock} onChange={(e) => update(v.id, { stock: e.target.value })} data-testid={`input-variant-stock-${v.id}`} />
                  </td>
                  <td className="text-center px-2">
                    <StatusPill tone={statusTone(v.variantStatus)}>{v.variantStatus ?? "—"}</StatusPill>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Liten hjelper: kjør init-callback hver gang nøkkelen endrer seg (ligner
// useEffect men uten lint-støy for setState i samme render).
function useMemoInit(key: string, init: () => void) {
  const ref = useRefStable<string | null>(null);
  if (ref.current !== key) { ref.current = key; init(); }
}
function useRefStable<T>(initial: T): { current: T } {
  const r = useStateRef<T>(initial);
  return r;
}
function useStateRef<T>(initial: T): { current: T } {
  // Vi vil ha noe React-stable men muterbart. useState beholder identiteten.
  const [box] = useState<{ current: T }>(() => ({ current: initial }));
  return box;
}

// ----- Oversettelser-tab ----------------------------------------------------

function TranslationsTab({ productId, toast }: { productId: string; toast: ReturnType<typeof useToast>["toast"] }) {
  const qc = useQueryClient();
  const trQ = useQuery<{ translations: TranslationRow[] }>({ queryKey: [`/api/admin/products/${productId}/translations`] });
  const [editLocale, setEditLocale] = useState("en");
  const [editField, setEditField] = useState<string>("name");
  const [editValue, setEditValue] = useState("");

  const saveM = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/admin/products/${productId}/translations`, { locale: editLocale, field: editField, value: editValue })).json(),
    onSuccess: () => { toast({ title: "Lagret" }); setEditValue(""); qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/translations`] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });
  const aiM = useMutation({
    mutationFn: async (toLocales: string[]) => (await apiRequest("POST", `/api/admin/products/${productId}/translations/ai`, { fromLocale: "nb", toLocales })).json(),
    onSuccess: (d: { written?: number }) => { toast({ title: "AI-oversetting fullført", description: `${d.written ?? 0} felter skrevet` }); qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/translations`] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const rows = trQ.data?.translations ?? [];
  const grouped = new Map<string, TranslationRow[]>();
  for (const r of rows) { const k = r.locale; (grouped.get(k) ?? grouped.set(k, []).get(k)!).push(r); }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-end">
        <div>
          <div className="text-xs text-stone-500">Locale</div>
          <select className="border border-stone-300 rounded px-2 py-1 text-sm" value={editLocale} onChange={(e) => setEditLocale(e.target.value)} data-testid="select-translation-locale">
            {LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
        <div>
          <div className="text-xs text-stone-500">Felt</div>
          <select className="border border-stone-300 rounded px-2 py-1 text-sm" value={editField} onChange={(e) => setEditField(e.target.value)} data-testid="select-translation-field">
            {PRODUCT_FIELDS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
        <input className="border border-stone-300 rounded px-2 py-1 text-sm flex-1 min-w-48" placeholder="Verdi" value={editValue} onChange={(e) => setEditValue(e.target.value)} data-testid="input-translation-value" />
        <button className="px-3 py-1.5 text-sm rounded bg-stone-200 hover:bg-stone-300" onClick={() => saveM.mutate()} disabled={!editValue || saveM.isPending} data-testid="button-save-translation">Lagre</button>
      </div>
      <div className="flex gap-2 items-center">
        <div className="text-xs text-stone-500">AI-oversett fra nb til:</div>
        {LOCALES.filter((l) => l !== "nb").map((l) => (
          <button key={l} className="px-2 py-1 text-xs rounded bg-amber-100 hover:bg-amber-200" onClick={() => aiM.mutate([l])} disabled={aiM.isPending} data-testid={`button-ai-translate-${l}`}>{l}</button>
        ))}
      </div>
      <div className="max-h-[40vh] overflow-y-auto">
        {Array.from(grouped.entries()).map(([locale, items]) => (
          <div key={locale} className="mb-3">
            <div className="text-xs font-semibold text-stone-700 uppercase mb-1">{locale}</div>
            <ul className="text-sm divide-y divide-stone-100">
              {items.map((r) => (
                <li key={r.id} className="py-1" data-testid={`row-translation-${r.id}`}>
                  <span className="text-stone-500 text-xs mr-2">{r.field}{r.source === "ai" ? " (AI)" : ""}</span>
                  <span className="text-stone-800">{r.value}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {rows.length === 0 && <div className="text-sm text-stone-500">Ingen oversettelser enda.</div>}
      </div>
    </div>
  );
}

// ----- Kanal-tab ------------------------------------------------------------

function ChannelTab({ productId, toast }: { productId: string; toast: ReturnType<typeof useToast>["toast"] }) {
  const qc = useQueryClient();
  const [channel, setChannel] = useState(CHANNELS[0]);
  const [locale, setLocale] = useState("nb");
  const previewQ = useQuery<ChannelPreview>({ queryKey: [`/api/admin/products/${productId}/channel-preview?channel=${channel}&locale=${locale}`] });
  const [overrideField, setOverrideField] = useState("");
  const [overrideValue, setOverrideValue] = useState("");
  const overrideM = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/admin/products/${productId}/channel-overrides`, { channelKey: channel, field: overrideField, value: overrideValue })).json(),
    onSuccess: () => { toast({ title: "Override lagret" }); setOverrideField(""); setOverrideValue(""); qc.invalidateQueries({ queryKey: [`/api/admin/products/${productId}/channel-preview?channel=${channel}&locale=${locale}`] }); },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });
  const data = previewQ.data;
  return (
    <div className="space-y-3">
      <div className="flex gap-2 items-end">
        <div>
          <div className="text-xs text-stone-500">Kanal</div>
          <select className="border border-stone-300 rounded px-2 py-1 text-sm" value={channel} onChange={(e) => setChannel(e.target.value)} data-testid="select-channel">
            {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <div className="text-xs text-stone-500">Locale</div>
          <select className="border border-stone-300 rounded px-2 py-1 text-sm" value={locale} onChange={(e) => setLocale(e.target.value)} data-testid="select-channel-locale">
            {LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
      </div>
      {data && data.missingRequired.length > 0 && (
        <div className="border border-rose-300 bg-rose-50 rounded p-2 text-xs text-rose-700" data-testid="alert-missing-required">
          Mangler påkrevde felt: <strong>{data.missingRequired.join(", ")}</strong>. Produktet vil hoppes over i feed-en.
        </div>
      )}
      {data && data.missingRequired.length === 0 && (
        <div className="border border-emerald-300 bg-emerald-50 rounded p-2 text-xs text-emerald-700" data-testid="alert-required-ok">
          Alle påkrevde felt er fylt — klar for feed.
        </div>
      )}
      <div className="max-h-[40vh] overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="text-stone-500"><tr><th className="text-left py-1">Felt</th><th className="text-left">Kilde</th><th className="text-left">Verdi</th><th>Påkrevd</th></tr></thead>
          <tbody>
            {(data?.rules ?? []).map((r) => {
              const value = data?.values[r.field] ?? "";
              const missing = data?.missingRequired.includes(r.field);
              return (
                <tr key={r.field} className={`border-t border-stone-100 ${missing ? "bg-rose-50" : ""}`} data-testid={`row-channel-${r.field}`}>
                  <td className="py-1 font-mono">{r.field}</td>
                  <td className="text-stone-500">{r.source}</td>
                  <td className="truncate max-w-xs">{value || <em className="text-stone-400">(tom)</em>}</td>
                  <td className="text-center">{r.required ? "ja" : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="border-t border-stone-200 pt-3">
        <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Per-produkt override</div>
        <div className="flex gap-2">
          <input className="border border-stone-300 rounded px-2 py-1 text-sm w-32" placeholder="Felt (f.eks. title)" value={overrideField} onChange={(e) => setOverrideField(e.target.value)} data-testid="input-override-field" />
          <input className="border border-stone-300 rounded px-2 py-1 text-sm flex-1" placeholder="Verdi" value={overrideValue} onChange={(e) => setOverrideValue(e.target.value)} data-testid="input-override-value" />
          <button className="px-3 py-1.5 text-sm rounded bg-amber-600 text-white hover:bg-amber-700" onClick={() => overrideM.mutate()} disabled={!overrideField || !overrideValue || overrideM.isPending} data-testid="button-save-override">Lagre override</button>
        </div>
      </div>
    </div>
  );
}

// ----- Mangler innkjøpspris-seksjon -----------------------------------------
// Task #3114 — Samlet liste over alle SKU-er som lønnsomhets-rapporten
// flagger med manglende kost (`cost_price_ore IS NULL OR <= 0`). Kilden er
// `/api/admin/profit-engine/report/products` slik at telleren matcher
// `missingCostPriceCount` eksakt. Inline-redigering bruker eksisterende
// PATCH `/api/admin/products/:id/price` (kost lagres i øre).

interface ProfitProductRow {
  product_id: string;
  name: string;
  slug: string | null;
  units_sold: number | null;
  revenue: string | number | null;
  margin: string | number | null;
  missing_cost_price: boolean;
  current_cost_price_ore: string | number | null;
  has_sales?: boolean;
}

interface ProfitProductsResponse {
  products: ProfitProductRow[];
  missingCostPriceCount: number;
}

function MissingCostPriceSection({ toast, qc }: {
  toast: ReturnType<typeof useToast>["toast"];
  qc: ReturnType<typeof useQueryClient>;
}) {
  const [open, setOpen] = useState(true);
  const reportQ = useQuery<ProfitProductsResponse>({
    queryKey: ["/api/admin/profit-engine/report/products?days=30&includeAllMissingCost=true"],
  });
  const missing = (reportQ.data?.products ?? []).filter((p) => p.missing_cost_price === true && p.product_id);
  const missingWithSales = missing.filter((p) => p.has_sales !== false);
  const missingWithoutSales = missing.filter((p) => p.has_sales === false);
  const count = reportQ.data?.missingCostPriceCount ?? 0;

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const saveM = useMutation({
    mutationFn: async (vars: { productId: string; costKr: string }) => {
      const normalized = vars.costKr.replace(/\s/g, "").replace(",", ".");
      const kr = parseFloat(normalized);
      if (!isFinite(kr) || kr <= 0) throw new Error("Ugyldig pris");
      const costPriceOre = Math.round(kr * 100);
      const r = await apiRequest("PATCH", `/api/admin/products/${vars.productId}/price`, {
        costPriceOre,
        costBasisSource: "manual",
        reason: "pim-missing-cost-batch",
      });
      return r.json();
    },
    onMutate: (vars) => { setSavingId(vars.productId); },
    onSuccess: (_d, vars) => {
      toast({ title: "Innkjøpspris lagret", description: `${vars.costKr} kr` });
      setDrafts((prev) => { const n = { ...prev }; delete n[vars.productId]; return n; });
      qc.invalidateQueries({ queryKey: ["/api/admin/profit-engine/report/products?days=30"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/products?limit=100"] });
    },
    onError: (e: Error) => toast({ title: "Lagring feilet", description: e.message, variant: "destructive" }),
    onSettled: () => { setSavingId(null); },
  });

  // Task #3121 — CSV/TSV-paste for å fylle ut innkjøpspris i bulk fra
  // regneark. Hver linje er "slug,kostpris" (tab/semikolon/komma godtas).
  // Mapping skjer mot produkt-id via slug (fallback: product_id direkte).
  // "Lagre alle" trigger sekvensiell PATCH med progress-toast.
  const [pasteText, setPasteText] = useState("");
  const [pasteSummary, setPasteSummary] = useState<string | null>(null);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number; failed: number } | null>(null);

  const applyPaste = (raw: string) => {
    const text = raw.replace(/\r\n?/g, "\n").trim();
    if (!text) return;
    const lines = text.split("\n").filter((l) => l.trim().length > 0);
    if (lines.length === 0) return;
    const sep = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";
    let startIdx = 0;
    const firstCol = lines[0].split(sep)[0]?.trim().toLowerCase() ?? "";
    if (firstCol === "slug" || firstCol === "product_id" || firstCol === "id") startIdx = 1;
    const bySlug = new Map<string, string>();
    const byId = new Set<string>();
    for (const p of missing) {
      if (p.slug) bySlug.set(p.slug.trim().toLowerCase(), p.product_id);
      byId.add(p.product_id);
    }
    const nextDrafts: Record<string, string> = { ...drafts };
    let applied = 0;
    let unmatched = 0;
    let invalid = 0;
    for (let i = startIdx; i < lines.length; i++) {
      const cells = lines[i].split(sep).map((c) => c.trim());
      const [key, priceRaw] = cells;
      if (!key || !priceRaw) { invalid++; continue; }
      const lookup = key.toLowerCase();
      const productId = bySlug.get(lookup) ?? (byId.has(key) ? key : undefined);
      if (!productId) { unmatched++; continue; }
      const normalized = priceRaw.replace(/\s/g, "").replace(",", ".");
      const kr = parseFloat(normalized);
      if (!isFinite(kr) || kr <= 0) { invalid++; continue; }
      nextDrafts[productId] = normalized;
      applied++;
    }
    setDrafts(nextDrafts);
    const parts = [`${applied} rad(er) klar til lagring`];
    if (unmatched > 0) parts.push(`${unmatched} uten match på slug`);
    if (invalid > 0) parts.push(`${invalid} ugyldig pris`);
    setPasteSummary(`Bulk-paste: ${parts.join(", ")}.`);
    setPasteText("");
  };

  const saveAllDrafts = async () => {
    const entries = Object.entries(drafts).filter(([, v]) => v.trim().length > 0);
    if (entries.length === 0) return;
    setBulkProgress({ done: 0, total: entries.length, failed: 0 });
    let done = 0;
    let failed = 0;
    const failures: Array<{ productId: string; message: string }> = [];
    const toastId = toast({
      title: "Lagrer innkjøpspriser…",
      description: `0 / ${entries.length}`,
    });
    for (const [productId, costKr] of entries) {
      try {
        await saveM.mutateAsync({ productId, costKr });
        done++;
      } catch (e) {
        failed++;
        failures.push({ productId, message: e instanceof Error ? e.message : String(e) });
      }
      setBulkProgress({ done: done + failed, total: entries.length, failed });
      toastId.update({
        id: toastId.id,
        title: "Lagrer innkjøpspriser…",
        description: `${done + failed} / ${entries.length}${failed > 0 ? ` (${failed} feilet)` : ""}`,
      });
    }
    toastId.update({
      id: toastId.id,
      title: failed === 0 ? "Bulk-lagring ferdig" : `Bulk-lagring ferdig med ${failed} feil`,
      description: `${done} oppdatert${failed > 0 ? `, ${failed} feilet` : ""}`,
      variant: failed === 0 ? undefined : "destructive",
    });
    if (failures.length > 0) {
      setPasteSummary(`Feil ved ${failures.length} rad(er): ${failures.slice(0, 3).map((f) => f.productId).join(", ")}${failures.length > 3 ? "…" : ""}`);
    }
    setBulkProgress(null);
  };

  const draftCount = Object.values(drafts).filter((v) => v.trim().length > 0).length;

  return (
    <Card className="col-span-12" data-testid="card-missing-cost-price">
      <button
        className="w-full flex items-center justify-between"
        onClick={() => setOpen((o) => !o)}
        data-testid="button-toggle-missing-cost"
      >
        <div className="text-left">
          <div className="text-xs uppercase tracking-wider text-stone-500">Mangler innkjøpspris</div>
          <div className="text-base font-semibold flex items-center gap-2">
            <span data-testid="text-missing-cost-count">{count}</span>
            <span className="text-sm font-normal text-stone-600">
              SKU(er) flagget — {missingWithSales.length} med salg siste 30 dager, {missingWithoutSales.length} uten salg
            </span>
            {count > 0 && <StatusPill tone="warn">Trenger oppfølging</StatusPill>}
            {count === 0 && !reportQ.isLoading && <StatusPill tone="ok">Alt fylt ut</StatusPill>}
          </div>
        </div>
        <span className="text-xs text-stone-500">{open ? "Skjul" : "Vis"}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-4">
          {reportQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          {!reportQ.isLoading && missing.length === 0 && (
            <div className="text-sm text-stone-500" data-testid="text-missing-cost-empty">
              Ingen produkter mangler innkjøpspris.
            </div>
          )}
          {missing.length > 0 && (
            <details className="border border-stone-200 rounded bg-stone-50/50" data-testid="details-missing-cost-paste">
              <summary className="cursor-pointer text-xs px-2 py-1.5 text-stone-600 hover:text-stone-900 select-none">
                Lim inn fra Excel/CSV (slug, innkjøpspris — én rad pr. produkt)
              </summary>
              <div className="p-2 space-y-2">
                <textarea
                  className="w-full border border-stone-300 rounded px-2 py-1 text-xs font-mono"
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={"slug\tinnkjopspris\nroyal-tan-mousse\t89,00\nvita-pura-c-serum\t142,50"}
                  data-testid="textarea-missing-cost-paste"
                />
                <div className="flex gap-2 items-center flex-wrap">
                  <button
                    className="px-2 py-1 text-xs rounded bg-stone-200 hover:bg-stone-300 disabled:opacity-50"
                    disabled={!pasteText.trim() || bulkProgress !== null}
                    onClick={() => applyPaste(pasteText)}
                    data-testid="button-apply-missing-cost-paste"
                  >Bruk paste</button>
                  <button
                    className="px-3 py-1 text-xs rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
                    disabled={draftCount === 0 || bulkProgress !== null}
                    onClick={() => { void saveAllDrafts(); }}
                    data-testid="button-save-all-missing-cost"
                  >
                    {bulkProgress
                      ? `Lagrer… ${bulkProgress.done}/${bulkProgress.total}`
                      : `Lagre alle (${draftCount})`}
                  </button>
                  {pasteSummary && <span className="text-xs text-stone-600" data-testid="text-missing-cost-paste-summary">{pasteSummary}</span>}
                </div>
                <p className="text-[10px] text-stone-500">
                  Aksepterer tab-, semikolon- eller komma-separator. Komma og punktum godtas som desimal.
                  Slug matches mot produkter i begge listene under (header-rad "slug,…" hoppes over). "Lagre alle" kjører én PATCH pr. rad.
                </p>
              </div>
            </details>
          )}
          {missing.length > 0 && (
            <MissingCostTable
              title={`Med salg siste 30 dager (${missingWithSales.length})`}
              emptyText="Ingen produkter med salg mangler innkjøpspris."
              rows={missingWithSales}
              showSales
              drafts={drafts}
              setDrafts={setDrafts}
              saveM={saveM}
              savingId={savingId}
              testIdSuffix="with-sales"
            />
          )}
          {missing.length > 0 && (
            <MissingCostTable
              title={`Uten salg (${missingWithoutSales.length})`}
              emptyText="Ingen produkter uten salg mangler innkjøpspris."
              rows={missingWithoutSales}
              showSales={false}
              drafts={drafts}
              setDrafts={setDrafts}
              saveM={saveM}
              savingId={savingId}
              testIdSuffix="without-sales"
            />
          )}
        </div>
      )}
    </Card>
  );
}

function MissingCostTable({
  title, emptyText, rows, showSales, drafts, setDrafts, saveM, savingId, testIdSuffix,
}: {
  title: string;
  emptyText: string;
  rows: ProfitProductRow[];
  showSales: boolean;
  drafts: Record<string, string>;
  setDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  saveM: { mutate: (vars: { productId: string; costKr: string }) => void; isPending: boolean };
  savingId: string | null;
  testIdSuffix: string;
}) {
  return (
    <div data-testid={`section-missing-cost-${testIdSuffix}`}>
      <div className="text-xs uppercase tracking-wider text-stone-500 mb-1">{title}</div>
      {rows.length === 0 && (
        <div className="text-sm text-stone-500" data-testid={`text-missing-cost-empty-${testIdSuffix}`}>{emptyText}</div>
      )}
      {rows.length > 0 && (
        <div className="max-h-[40vh] overflow-y-auto border border-stone-200 rounded">
          <table className="w-full text-xs">
            <thead className="text-stone-500 bg-stone-50 sticky top-0">
              <tr>
                <th className="text-left py-1 px-2">Produkt</th>
                {showSales && <th className="text-right px-2">Solgt</th>}
                {showSales && <th className="text-right px-2">Omsetning (kr)</th>}
                <th className="text-right px-2">Innkjøpspris (kr)</th>
                <th className="px-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const draft = drafts[p.product_id] ?? "";
                const revenueOre = Number(p.revenue ?? 0);
                const isSaving = savingId === p.product_id && saveM.isPending;
                const canSave = draft.trim().length > 0 && !isSaving;
                return (
                  <tr key={p.product_id} className="border-t border-stone-100" data-testid={`row-missing-cost-${p.product_id}`}>
                    <td className="py-1.5 px-2">
                      <div className="font-medium truncate max-w-xs" data-testid={`text-missing-cost-name-${p.product_id}`}>{p.name}</div>
                      {p.slug && <div className="text-stone-500 truncate max-w-xs">{p.slug}</div>}
                    </td>
                    {showSales && <td className="text-right px-2">{p.units_sold ?? 0}</td>}
                    {showSales && <td className="text-right px-2">{(revenueOre / 100).toLocaleString("nb-NO", { maximumFractionDigits: 0 })}</td>}
                    <td className="text-right px-2">
                      <input
                        className="border border-stone-300 rounded px-1 py-0.5 text-xs w-24 text-right"
                        placeholder="0,00"
                        value={draft}
                        onChange={(e) => setDrafts((prev) => ({ ...prev, [p.product_id]: e.target.value }))}
                        onKeyDown={(e) => { if (e.key === "Enter" && canSave) saveM.mutate({ productId: p.product_id, costKr: draft }); }}
                        data-testid={`input-cost-price-${p.product_id}`}
                      />
                    </td>
                    <td className="px-2 text-right">
                      <button
                        className="px-2 py-1 text-xs rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40"
                        disabled={!canSave}
                        onClick={() => saveM.mutate({ productId: p.product_id, costKr: draft })}
                        data-testid={`button-save-cost-${p.product_id}`}
                      >
                        {isSaving ? "Lagrer…" : "Lagre"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
