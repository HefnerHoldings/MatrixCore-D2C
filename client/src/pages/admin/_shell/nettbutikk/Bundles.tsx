// Task #450 — Bundles & kit-administrasjon.
// Task #1975 — UI-løft (B-2): combobox-velger, lager-badge, prismodell-
// velger med live-preview, shadcn Dialog, slett/dupliser/status-toggle,
// periodevelger på klikk-panel, bilde-opplasting, "forhåndsvis i butikk".

import { Fragment, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { AdminEmptyState } from "../shared/_states";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { ObjectUploader } from "@/components/ObjectUploader";
import { EntityActivityHistory } from "@/components/admin/EntityActivityHistory";
import type { UppyFile } from "@uppy/core";
import { formatCurrency } from "@/hooks/useAdminApi";
import {
  computeMaxBuildable,
  previewBundlePriceOre,
  buildableTone,
  type BundleDiscountKind,
} from "@/lib/bundles";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("bundles");

interface BundleComponent {
  id: string;
  componentSku: string;
  quantity: number;
  productId?: string | null;
}
interface Bundle {
  id: string;
  bundleSku: string;
  name: string;
  description: string | null;
  status: string;
  priceOre: number | null;
  productId: string | null;
  productSlug: string | null;
  discountKind: BundleDiscountKind | null;
  discountValue: number | null;
  imageUrl: string | null;
  // Task #1976 — sesong-vindu (kan være null for "alltid gyldig").
  validFrom?: string | null;
  validTo?: string | null;
  components: BundleComponent[];
}

// Task #1976 — Beregner et kort badge basert på valid_from/valid_to.
// Returnerer null hvis bundlen ikke har en planlagt aktivering eller utløp
// innen rimelig tid (60 dager). Tonen styrer farge: amber = aktiveres,
// rose = utløper.
function seasonBadge(b: Bundle): { text: string; tone: "amber" | "rose" } | null {
  const now = Date.now();
  const fromMs = b.validFrom ? new Date(b.validFrom).getTime() : null;
  const toMs = b.validTo ? new Date(b.validTo).getTime() : null;
  if (fromMs && fromMs > now) {
    const days = Math.ceil((fromMs - now) / (24 * 60 * 60 * 1000));
    return { text: days <= 1 ? "Aktiveres i dag" : `Aktiveres om ${days} dager`, tone: "amber" };
  }
  if (toMs && toMs > now) {
    const days = Math.ceil((toMs - now) / (24 * 60 * 60 * 1000));
    if (days <= 14) return { text: days <= 1 ? "Utløper i dag" : `Utløper om ${days} dager`, tone: "rose" };
  }
  return null;
}

interface NewComp { componentSku: string; quantity: number; productId?: string | null }

interface ProductRow {
  id: string;
  name: string;
  slug: string;
  primaryImageUrl: string | null;
  basePriceOre: number | null;
}

// ---------------------------------------------------------------------------
// Felles datakilder
// ---------------------------------------------------------------------------

function useProducts(search: string) {
  return useQuery<ProductRow[]>({
    queryKey: ["/api/admin/products", { search, limit: 50 }],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "50" });
      if (search) params.set("search", search);
      const r = await fetch(`/api/admin/products?${params.toString()}`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
}

interface InventoryByWarehouseResponse {
  warehouses: { id: string; name: string; code: string }[];
  rows: {
    sku: string;
    productName: string;
    threshold: number | null;
    priceOre: number | null;
    perWarehouse: { warehouseId: string; warehouseCode: string; quantity: number; reserved: number }[];
  }[];
}

function useInventoryByWarehouse() {
  return useQuery<InventoryByWarehouseResponse>({
    queryKey: ["/api/admin/inventory/by-warehouse"],
    queryFn: async () => {
      const r = await fetch("/api/admin/inventory/by-warehouse", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
}

function useStorefrontPublicUrl() {
  return useQuery<string | null>({
    queryKey: ["storefront-public-url"],
    queryFn: async () => {
      try {
        const r = await fetch("/api/admin/storefront-deploy", { credentials: "include" });
        if (!r.ok) return null;
        const data = await r.json();
        return (data?.env?.STOREFRONT_PUBLIC_URL as string | null) ?? null;
      } catch {
        return null;
      }
    },
    staleTime: 5 * 60_000,
  });
}

// ---------------------------------------------------------------------------
// Combobox for komponent-velger
// ---------------------------------------------------------------------------

function ProductCombobox({
  value,
  onChange,
  testIdSuffix,
}: {
  value: { sku: string; productId: string | null; name?: string; imageUrl?: string | null };
  onChange: (v: { sku: string; productId: string; name: string; imageUrl: string | null }) => void;
  testIdSuffix: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const productsQ = useProducts(search);
  const items = productsQ.data ?? [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="w-full text-left border border-slate-200 px-2 py-1.5 hover:border-slate-300 flex items-center gap-2"
          data-testid={`btn-combobox-${testIdSuffix}`}
        >
          {value.imageUrl ? (
            <img src={value.imageUrl} alt="" className="w-6 h-6 object-cover" />
          ) : (
            <span className="w-6 h-6 bg-slate-100 inline-block" />
          )}
          <span className="flex-1 truncate">
            {value.name ? (
              <>
                <span className="font-medium">{value.name}</span>{" "}
                <span className="font-mono text-xs text-slate-500">{value.sku}</span>
              </>
            ) : value.sku ? (
              <span className="font-mono text-xs">{value.sku}</span>
            ) : (
              <span className="text-slate-400">Velg komponent…</span>
            )}
          </span>
          <span className="text-slate-400 text-xs">▾</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-[420px]" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Søk produkt eller SKU…"
            value={search}
            onValueChange={setSearch}
            data-testid={`input-combobox-search-${testIdSuffix}`}
          />
          <CommandList>
            {productsQ.isLoading ? (
              <div className="px-3 py-4 text-xs text-slate-500">Henter…</div>
            ) : items.length === 0 ? (
              <CommandEmpty>Ingen treff</CommandEmpty>
            ) : (
              <CommandGroup>
                {items.map((p) => {
                  const sku = p.slug; // produktets primær-identifier i bundle-komponenten — vi viser slug som SKU når faktisk SKU ikke er tilgjengelig direkte fra products-listen.
                  return (
                    <CommandItem
                      key={p.id}
                      value={`${p.name} ${p.slug}`}
                      onSelect={() => {
                        onChange({ sku, productId: p.id, name: p.name, imageUrl: p.primaryImageUrl });
                        setOpen(false);
                      }}
                      data-testid={`item-combobox-${testIdSuffix}-${p.id}`}
                    >
                      <div className="flex items-center gap-2 w-full">
                        {p.primaryImageUrl ? (
                          <img src={p.primaryImageUrl} alt="" className="w-8 h-8 object-cover" />
                        ) : (
                          <span className="w-8 h-8 bg-slate-100 inline-block" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="text-sm truncate">{p.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">{p.slug}</div>
                        </div>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ---------------------------------------------------------------------------
// PrisModellVelger
// ---------------------------------------------------------------------------

const PRICE_MODELS: { value: "none" | BundleDiscountKind; label: string; help: string }[] = [
  { value: "none", label: "Ingen rabatt-modell (fast pris)", help: "Bruk priskolonnen i øre direkte." },
  { value: "fixed_total", label: "Fast totalpris", help: "Verdi = total bundle-pris i øre." },
  { value: "percent_off_components", label: "% rabatt på komponentsum", help: "Verdi = prosent (0–100)." },
  { value: "fixed_off_components", label: "Kr-rabatt på komponentsum", help: "Verdi = øre å trekke fra." },
  { value: "bxgy", label: "BxGy (billigste enheter gratis)", help: "Verdi = antall billigste enheter gratis." },
];

function PrisModellVelger({
  discountKind,
  discountValue,
  fixedPriceOre,
  componentLines,
  onChangeKind,
  onChangeValue,
  onChangeFixed,
}: {
  discountKind: BundleDiscountKind | null;
  discountValue: number | null;
  fixedPriceOre: number | null;
  componentLines: { unitPriceOre: number; quantity: number }[];
  onChangeKind: (k: BundleDiscountKind | null) => void;
  onChangeValue: (v: number | null) => void;
  onChangeFixed: (v: number | null) => void;
}) {
  const componentSum = componentLines.reduce((s, l) => s + Math.max(0, l.unitPriceOre) * Math.max(0, l.quantity), 0);
  const effective = discountKind
    ? previewBundlePriceOre({ discountKind, discountValue, lines: componentLines })
    : fixedPriceOre;
  const savings = effective != null && componentSum > 0 ? componentSum - effective : null;
  const valueLabel = discountKind === "percent_off_components"
    ? "Verdi (%)"
    : discountKind === "bxgy"
      ? "Verdi (antall enheter)"
      : "Verdi (øre)";

  return (
    <div className="border border-slate-200 p-3 space-y-3" data-testid="prismodell-velger">
      <div className="text-sm font-medium text-slate-800">Prismodell</div>
      <div className="grid gap-2">
        {PRICE_MODELS.map((m) => (
          <label key={m.value} className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              className="mt-1"
              name="bundle-pricing"
              checked={(discountKind ?? "none") === m.value}
              onChange={() => onChangeKind(m.value === "none" ? null : m.value)}
              data-testid={`radio-prismodell-${m.value}`}
            />
            <span>
              <span className="font-medium">{m.label}</span>
              <span className="block text-[11px] text-slate-500">{m.help}</span>
            </span>
          </label>
        ))}
      </div>
      {discountKind === null ? (
        <label className="block text-sm">
          <div className="text-slate-500 mb-1">Fast pris (øre) — valgfritt</div>
          <input
            type="number"
            min={0}
            step={1}
            className="w-full border border-slate-200 px-2 py-1.5"
            value={fixedPriceOre ?? ""}
            onChange={(e) => onChangeFixed(e.target.value === "" ? null : Number(e.target.value))}
            data-testid="input-prismodell-fixed"
          />
        </label>
      ) : (
        <label className="block text-sm">
          <div className="text-slate-500 mb-1">{valueLabel}</div>
          <input
            type="number"
            min={0}
            step={1}
            className="w-full border border-slate-200 px-2 py-1.5"
            value={discountValue ?? ""}
            onChange={(e) => onChangeValue(e.target.value === "" ? null : Number(e.target.value))}
            data-testid="input-prismodell-value"
          />
        </label>
      )}
      <div className="border-t border-slate-100 pt-2 text-sm space-y-1">
        <div className="flex justify-between">
          <span className="text-slate-500">Sum komponenter</span>
          <span className="tabular-nums" data-testid="text-preview-component-sum">
            {componentSum > 0 ? formatCurrency(componentSum, "NOK") : "—"}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Effektiv bundle-pris</span>
          <span className="tabular-nums font-semibold" data-testid="text-preview-effective">
            {effective != null ? formatCurrency(effective, "NOK") : "—"}
          </span>
        </div>
        {savings != null && savings > 0 && (
          <div className="flex justify-between text-emerald-700">
            <span>Du sparer</span>
            <span className="tabular-nums" data-testid="text-preview-savings">
              {formatCurrency(savings, "NOK")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bundle-skjema (modal-innhold)
// ---------------------------------------------------------------------------

function BundleSkjema({
  existing,
  open,
  onClose,
  onSaved,
}: {
  existing: Bundle | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [bundleSku, setBundleSku] = useState(existing?.bundleSku ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [status, setStatus] = useState<"active" | "inactive">((existing?.status as "active" | "inactive") ?? "active");
  const [priceOre, setPriceOre] = useState<number | null>(existing?.priceOre ?? null);
  const [discountKind, setDiscountKind] = useState<BundleDiscountKind | null>(existing?.discountKind ?? null);
  const [discountValue, setDiscountValue] = useState<number | null>(existing?.discountValue ?? null);
  const [imageUrl, setImageUrl] = useState<string>(existing?.imageUrl ?? "");
  const [pendingImagePath, setPendingImagePath] = useState<string | null>(null);
  const [components, setComponents] = useState<NewComp[]>(
    existing?.components.length
      ? existing.components.map((c) => ({ componentSku: c.componentSku, quantity: c.quantity, productId: c.productId ?? null }))
      : [{ componentSku: "", quantity: 1, productId: null }],
  );
  const [error, setError] = useState<string | null>(null);

  const inv = useInventoryByWarehouse();

  // Map sku → totalstock + per-warehouse + threshold + price
  const stockTotal = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of inv.data?.rows ?? []) {
      m.set(r.sku, r.perWarehouse.reduce((s, w) => s + w.quantity, 0));
    }
    return m;
  }, [inv.data]);

  const perWarehouseBySku = useMemo(() => {
    const m = new Map<string, { warehouseCode: string; quantity: number }[]>();
    for (const r of inv.data?.rows ?? []) {
      m.set(r.sku, r.perWarehouse.map((w) => ({ warehouseCode: w.warehouseCode, quantity: w.quantity })));
    }
    return m;
  }, [inv.data]);

  const thresholdBySku = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of inv.data?.rows ?? []) m.set(r.sku, r.threshold ?? 0);
    return m;
  }, [inv.data]);

  const priceBySku = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of inv.data?.rows ?? []) m.set(r.sku, r.priceOre ?? 0);
    return m;
  }, [inv.data]);

  const componentLines = components.map((c) => ({
    unitPriceOre: priceBySku.get(c.componentSku) ?? 0,
    quantity: c.quantity,
  }));

  const maxBuildable = computeMaxBuildable(
    components.filter((c) => c.componentSku),
    stockTotal,
  );
  const tone = buildableTone(maxBuildable);

  const submit = async () => {
    setError(null);
    if (!bundleSku.trim() || !name.trim()) { setError("SKU og navn kreves"); return; }
    const cleanComps = components.filter((c) => c.componentSku.trim() && c.quantity > 0);
    if (cleanComps.length === 0) { setError("Minst én komponent kreves"); return; }
    try {
      const body = {
        bundleSku,
        name,
        description: description || null,
        status,
        // Pris-felt holdes i øre i state — ingen *100-konvertering ved lagring.
        priceOre: discountKind ? null : priceOre,
        discountKind,
        discountValue: discountKind ? discountValue : null,
        imageUrl: imageUrl || null,
        components: cleanComps.map((c) => ({
          componentSku: c.componentSku,
          quantity: c.quantity,
          productId: c.productId ?? undefined,
        })),
      };
      const res = await fetch(existing ? `/api/admin/bundles/${existing.id}` : "/api/admin/bundles", {
        method: existing ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  async function getUploadParameters(file: UppyFile<Record<string, unknown>, Record<string, unknown>>) {
    const r = await fetch("/api/uploads/request-url", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
    });
    if (!r.ok) throw new Error("Kunne ikke signere opplasting");
    const data = await r.json() as { uploadURL: string; objectPath: string };
    setPendingImagePath(data.objectPath);
    return {
      method: "PUT" as const,
      url: data.uploadURL,
      headers: { "Content-Type": file.type || "application/octet-stream" },
    };
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="dialog-bundle">
        <DialogHeader>
          <DialogTitle>{existing ? "Rediger bundle" : "Nytt bundle"}</DialogTitle>
        </DialogHeader>
        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2">{error}</div>}

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Bundle-SKU *</div>
            <input className="w-full border border-slate-200 px-2 py-1.5" value={bundleSku} onChange={(e) => setBundleSku(e.target.value)} data-testid="input-bundle-sku" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Navn *</div>
            <input className="w-full border border-slate-200 px-2 py-1.5" value={name} onChange={(e) => setName(e.target.value)} data-testid="input-bundle-name" />
          </label>
          <label className="block text-sm">
            <div className="text-slate-500 mb-1">Status</div>
            <select className="w-full border border-slate-200 px-2 py-1.5" value={status} onChange={(e) => setStatus(e.target.value as "active" | "inactive")} data-testid="select-bundle-status">
              <option value="active">Aktiv</option>
              <option value="inactive">Inaktiv</option>
            </select>
          </label>
          <div className="block text-sm">
            <div className="text-slate-500 mb-1">Max byggbare nå</div>
            <div className="flex items-center gap-2 py-1.5">
              <StatusPill tone={tone === "ok" ? "ok" : tone === "warn" ? "warn" : "crit"}>
                <span data-testid="text-max-buildable-modal">{maxBuildable} stk</span>
              </StatusPill>
              <span className="text-[11px] text-slate-500">basert på lagersum</span>
            </div>
          </div>
        </div>

        <label className="block text-sm">
          <div className="text-slate-500 mb-1">Beskrivelse</div>
          <textarea className="w-full border border-slate-200 px-2 py-1.5" rows={2} value={description ?? ""} onChange={(e) => setDescription(e.target.value)} data-testid="textarea-bundle-desc" />
        </label>

        <div className="text-sm">
          <div className="text-slate-500 mb-1">Bilde</div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              className="flex-1 border border-slate-200 px-2 py-1.5"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://… eller /objects/uploads/…"
              data-testid="input-bundle-image-url"
            />
            <ObjectUploader
              maxNumberOfFiles={1}
              maxFileSize={10 * 1024 * 1024}
              onGetUploadParameters={getUploadParameters}
              onComplete={(result) => {
                if (!result.successful || result.successful.length === 0) return;
                if (pendingImagePath) {
                  setImageUrl(pendingImagePath);
                  setPendingImagePath(null);
                }
              }}
              buttonClassName="!text-xs !px-2 !py-1 !bg-slate-100 !text-slate-700 hover:!bg-slate-200"
            >
              Last opp
            </ObjectUploader>
          </div>
          {imageUrl && (
            <img src={imageUrl} alt="" className="mt-2 max-h-24 object-contain" data-testid="img-bundle-preview" />
          )}
        </div>

        <div>
          <div className="text-sm text-slate-700 font-medium mb-2">Komponenter</div>
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="text-left">Produkt</th>
                <th className="text-right w-20">Antall</th>
                <th className="text-left">På lager</th>
                <th className="w-12" />
              </tr>
            </thead>
            <tbody>
              {components.map((c, i) => {
                const total = stockTotal.get(c.componentSku) ?? 0;
                const threshold = thresholdBySku.get(c.componentSku) ?? 0;
                const lowStock = c.componentSku && total < Math.max(threshold, c.quantity);
                const perWh = perWarehouseBySku.get(c.componentSku) ?? [];
                return (
                  <tr key={i} className="border-b border-slate-50 align-top">
                    <td className="py-1.5">
                      <ProductCombobox
                        value={{ sku: c.componentSku, productId: c.productId ?? null }}
                        onChange={(v) => setComponents((arr) => arr.map((x, j) => j === i ? { ...x, componentSku: v.sku, productId: v.productId } : x))}
                        testIdSuffix={`comp-${i}`}
                      />
                    </td>
                    <td className="py-1.5">
                      <input
                        type="number"
                        min={1}
                        className="w-20 text-right border border-slate-200 px-2 py-1"
                        value={c.quantity}
                        onChange={(e) => setComponents((arr) => arr.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) || 0 } : x))}
                        data-testid={`input-comp-qty-${i}`}
                      />
                    </td>
                    <td className="py-1.5 text-xs">
                      {c.componentSku ? (
                        <div data-testid={`stock-comp-${i}`}>
                          <div className={lowStock ? "text-amber-700 font-medium" : "text-slate-700"}>
                            Sum: {total} stk{lowStock && " ⚠ lavt"}
                          </div>
                          {perWh.length > 0 && (
                            <div className="text-[11px] text-slate-500">
                              {perWh.map((w) => `${w.warehouseCode}: ${w.quantity}`).join(" · ")}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-1.5 text-right">
                      <button
                        className="text-rose-600 text-xs"
                        onClick={() => setComponents((arr) => arr.filter((_, j) => j !== i))}
                        data-testid={`btn-fjern-comp-${i}`}
                      >Fjern</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button
            type="button"
            className="text-xs text-blue-600 mt-2"
            onClick={() => setComponents((arr) => [...arr, { componentSku: "", quantity: 1, productId: null }])}
            data-testid="btn-legg-til-comp"
          >+ Legg til komponent</button>
        </div>

        <PrisModellVelger
          discountKind={discountKind}
          discountValue={discountValue}
          fixedPriceOre={priceOre}
          componentLines={componentLines}
          onChangeKind={setDiscountKind}
          onChangeValue={setDiscountValue}
          onChangeFixed={setPriceOre}
        />

        <DialogFooter>
          <button className="text-sm border border-slate-200 px-4 py-1.5 hover:bg-slate-50" onClick={onClose} data-testid="btn-avbryt-bundle">{"Avbryt"}</button>
          <button className={`text-sm ${accent.bg} text-white px-4 py-1.5`} onClick={submit} data-testid="btn-lagre-bundle">{"Lagre bundle"}</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Klikk-panel m/ periodevelger
// ---------------------------------------------------------------------------

interface ComponentClickRow {
  componentSku: string;
  quantity: number;
  clicks: number;
  orphan: boolean;
}
interface ComponentClicksResponse {
  bundleId: string;
  bundleSku: string;
  windowDays: number;
  since: string;
  totalClicks: number;
  components: ComponentClickRow[];
}

function KomponentKlikkPanel({ bundle }: { bundle: Bundle }) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const q = useQuery<ComponentClicksResponse>({
    queryKey: [`/api/admin/bundles/${bundle.id}/component-clicks`, days],
    queryFn: async () => {
      const r = await fetch(`/api/admin/bundles/${bundle.id}/component-clicks?days=${days}`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const data = q.data;
  const max = Math.max(1, ...(data?.components.map((c) => c.clicks) ?? [1]));
  return (
    <div className="px-3 py-3 bg-slate-50 border-t border-slate-100" data-testid={`panel-clicks-${bundle.bundleSku}`}>
      <div className="flex items-baseline justify-between mb-2 gap-3">
        <div className="text-[11px] uppercase tracking-wider text-slate-500">Komponent-klikk</div>
        <div className="flex items-center gap-1" role="tablist" aria-label="Periode">
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              className={`text-[11px] px-2 py-0.5 border ${days === d ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-600"}`}
              onClick={() => setDays(d)}
              data-testid={`btn-clicks-period-${bundle.bundleSku}-${d}`}
              aria-pressed={days === d}
            >{d}d</button>
          ))}
        </div>
        <div className="text-xs text-slate-600 ml-auto" data-testid={`text-clicks-total-${bundle.bundleSku}`}>
          Totalt {data?.totalClicks ?? 0} klikk · siste {days} dager
        </div>
      </div>
      {q.isLoading && <div className="text-xs text-slate-500" data-testid={`state-clicks-loading-${bundle.bundleSku}`}>Henter klikk…</div>}
      {q.error && <div className="text-xs text-rose-700" data-testid={`state-clicks-error-${bundle.bundleSku}`}>Kunne ikke hente klikk</div>}
      {data && data.components.length === 0 && (
        <div className="text-xs text-slate-500" data-testid={`empty-clicks-${bundle.bundleSku}`}>Ingen komponenter eller klikk registrert.</div>
      )}
      {data && data.components.length > 0 && (
        <ul className="space-y-1.5">
          {data.components.map((c) => {
            const pct = Math.round((c.clicks / max) * 100);
            return (
              <li
                key={c.componentSku}
                className="grid grid-cols-[160px_1fr_60px] items-center gap-3 text-xs"
                data-testid={`row-clicks-${bundle.bundleSku}-${c.componentSku}`}
              >
                <span className="font-mono truncate" title={c.componentSku}>
                  {c.componentSku}
                  {c.orphan && <span className="ml-1 text-amber-600">(fjernet)</span>}
                </span>
                <span className="h-3 bg-slate-200 relative overflow-hidden">
                  <span
                    className={`absolute inset-y-0 left-0 ${accent.bg}`}
                    style={{ width: `${pct}%` }}
                    data-testid={`bar-clicks-${bundle.bundleSku}-${c.componentSku}`}
                  />
                </span>
                <span className="text-right tabular-nums text-slate-700" data-testid={`text-clicks-${bundle.bundleSku}-${c.componentSku}`}>
                  {c.clicks}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Task #1976 — Audit-drawer for en bundle. Viser hvem/hva/når og diff
// (changedFields). Henter fra `/api/admin/bundles/:id/audit`.
interface AuditEntry {
  id: string;
  bundle_id: string;
  bundle_sku: string | null;
  action: string;
  actor: string | null;
  diff: { before?: Record<string, unknown>; after?: Record<string, unknown>; changedFields?: string[]; reason?: string } | null;
  notes: string | null;
  created_at: string;
}

function AuditDrawer({ bundle, onClose }: { bundle: Bundle; onClose: () => void }) {
  const q = useQuery<{ entries: AuditEntry[] }>({
    queryKey: [`/api/admin/bundles/${bundle.id}/audit`],
    queryFn: async () => {
      const r = await fetch(`/api/admin/bundles/${bundle.id}/audit`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const entries = q.data?.entries ?? [];
  // Task #2285 — innebygd "Historikk"-fane som viser samlet
  // hendelses-strøm fra /api/admin/activity for denne bundlen.
  const [aktivFane, setAktivFane] = useState<"audit" | "historikk">("audit");
  return (
    <div className="fixed inset-0 z-50 flex justify-end" data-testid="overlay-audit-drawer">
      <button className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-label="Lukk" />
      <div className="relative bg-white border-l border-slate-200 w-full max-w-lg h-full overflow-auto p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Audit-historikk</div>
            <div className="text-base font-semibold text-slate-800">{bundle.name}</div>
            <div className="font-mono text-[11px] text-slate-500">{bundle.bundleSku}</div>
          </div>
          <button className="text-slate-400 hover:text-slate-700" onClick={onClose} data-testid="btn-lukk-audit">×</button>
        </div>
        <div role="tablist" className="flex gap-1 border-b border-slate-200 -mt-2">
          <button
            type="button"
            role="tab"
            aria-selected={aktivFane === "audit"}
            onClick={() => setAktivFane("audit")}
            className={`text-sm px-3 py-1.5 -mb-px border-b-2 ${aktivFane === "audit" ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
            data-testid="tab-bundle-audit"
          >
            Audit
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aktivFane === "historikk"}
            onClick={() => setAktivFane("historikk")}
            className={`text-sm px-3 py-1.5 -mb-px border-b-2 ${aktivFane === "historikk" ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
            data-testid="tab-bundle-historikk"
          >
            Historikk
          </button>
        </div>
        {aktivFane === "historikk" ? (
          <div data-testid="panel-bundle-historikk">
            <EntityActivityHistory
              entityType="bundle"
              entityId={bundle.id}
              testIdPrefix="bundle-historikk"
            />
          </div>
        ) : (
        <>
        {q.isLoading && <div className="text-sm text-slate-500" data-testid="state-audit-loading">Henter…</div>}
        {q.error && <div className="text-sm text-rose-700" data-testid="state-audit-error">Kunne ikke hente</div>}
        {!q.isLoading && entries.length === 0 && <div className="text-sm text-slate-500" data-testid="state-audit-empty">Ingen audit-rader enda.</div>}
        <ol className="space-y-3">
          {entries.map((e) => (
            <li key={e.id} className="border border-slate-200 p-3" data-testid={`row-audit-${e.id}`}>
              <div className="flex items-baseline justify-between">
                <div className="text-sm font-medium text-slate-800">
                  {e.action === "create" && "Opprettet"}
                  {e.action === "update" && "Endret"}
                  {e.action === "delete" && "Slettet"}
                  {e.action === "status_toggle" && "Status-endring"}
                </div>
                <div className="text-[11px] text-slate-500" title={e.created_at}>
                  {new Date(e.created_at).toLocaleString("nb-NO")}
                </div>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {e.actor ?? <span className="italic">Automatisk (scheduler)</span>}
              </div>
              {e.diff?.changedFields && e.diff.changedFields.length > 0 && (
                <div className="text-[11px] text-slate-700 mt-2">
                  <span className="text-slate-500">Endret felt:</span> {e.diff.changedFields.join(", ")}
                </div>
              )}
              {e.notes && <div className="text-[11px] text-slate-600 mt-1">{e.notes}</div>}
            </li>
          ))}
        </ol>
        </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hovedside
// ---------------------------------------------------------------------------

export default function Bundles() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Bundle | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Task #1976 — Audit-drawer state.
  const [auditFor, setAuditFor] = useState<Bundle | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Bundle | null>(null);
  const toggleExpanded = (id: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const bundlesQ = useQuery<{ bundles: Bundle[] }>({
    queryKey: ["/api/admin/bundles"],
    queryFn: async () => {
      const r = await fetch("/api/admin/bundles", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const inv = useInventoryByWarehouse();
  const storefrontUrl = useStorefrontPublicUrl();

  const stockTotal = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of inv.data?.rows ?? []) {
      m.set(r.sku, r.perWarehouse.reduce((s, w) => s + w.quantity, 0));
    }
    return m;
  }, [inv.data]);

  const invalidateBundles = () => qc.invalidateQueries({ queryKey: ["/api/admin/bundles"] });

  const toggleStatus = useMutation({
    mutationFn: async (b: Bundle) => {
      const r = await fetch(`/api/admin/bundles/${b.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: b.status === "active" ? "inactive" : "active" }),
      });
      if (!r.ok) throw new Error(await r.text());
    },
    onSuccess: invalidateBundles,
  });

  const duplicate = useMutation({
    mutationFn: async (b: Bundle) => {
      const r = await fetch(`/api/admin/bundles/${b.id}/duplicate`, {
        method: "POST",
        credentials: "include",
      });
      if (!r.ok) throw new Error(await r.text());
    },
    onSuccess: invalidateBundles,
  });

  const remove = useMutation({
    mutationFn: async (b: Bundle) => {
      const r = await fetch(`/api/admin/bundles/${b.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!r.ok && r.status !== 204) throw new Error(await r.text());
    },
    onSuccess: () => { invalidateBundles(); setConfirmDelete(null); },
  });

  const bundles = bundlesQ.data?.bundles ?? [];
  const counts = {
    total: bundles.length,
    active: bundles.filter((b) => b.status === "active").length,
    inactive: bundles.filter((b) => b.status === "inactive").length,
    components: bundles.reduce((s, b) => s + b.components.length, 0),
  };

  function previewUrl(b: Bundle): string | null {
    const base = (storefrontUrl.data ?? "").replace(/\/$/, "");
    if (!base) return null;
    if (b.productSlug) return `${base}/produkt/${b.productSlug}?bundle=${encodeURIComponent(b.bundleSku)}`;
    return base || null;
  }

  return (
    <>
      <NerveShell
        activeHub="nettbutikk"
        brand="Ditt Produkt"
        productName="MATRIX"
        pageCrumbs={["Nettbutikk", "Bundles & kit"]}
        pageTitle={t("inventory.bundles.title")}
        pageSubtitle={t("inventory.bundles.subtitle")}
        nav={nav}
        accent={accent}
        headerActions={
          <button
            className={`text-sm ${accent.bg} text-white px-3 py-1.5`}
            onClick={() => { setEditing(null); setShowNew(true); }}
            data-testid="btn-ny-bundle"
          >+ Nytt bundle</button>
        }
      >
        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label="TOTALT" value={String(counts.total)} sub={"alle bundles"} delta="" deltaTone="neutral" icon="◇" />
          <KpiCard accent={accent} label={"AKTIVE"} value={String(counts.active)} sub="trekker komponenter" delta="" deltaTone="up" icon="✓" />
          <KpiCard accent={accent} label="INAKTIVE" value={String(counts.inactive)} sub="midlertidig av" delta="" deltaTone="neutral" icon="◯" />
          <KpiCard accent={accent} label="KOMPONENTER" value={String(counts.components)} sub="totalt antall" delta="" deltaTone="neutral" icon="≡" />
        </div>

        <Card title="Alle bundles" subtitle={bundles.length ? t("bundles.bundlesLength", { count: bundles.length }) : t("bundles.ingenEnna")} className="col-span-12">
          {bundlesQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-bundles-loading">Henter…</div>}
          {bundlesQ.error && <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-bundles-error">Kunne ikke hente: {(bundlesQ.error as Error).message}</div>}
          {!bundlesQ.isLoading && bundles.length === 0 && (
            <AdminEmptyState />
          )}
          {bundles.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Bundle-SKU</th>
                  <th className="text-left">Navn</th>
                  <th className="text-left">Status</th>
                  <th className="text-left">Lager-status</th>
                  <th className="text-right">Komp.</th>
                  <th className="text-right">Pris</th>
                  <th className="text-right" />
                </tr>
              </thead>
              <tbody>
                {bundles.map((b) => {
                  const isOpen = expanded.has(b.id);
                  const max = computeMaxBuildable(b.components, stockTotal);
                  const tone = buildableTone(max);
                  const url = previewUrl(b);
                  return (
                    <Fragment key={b.id}>
                      <tr className="border-b border-slate-50" data-testid={`row-bundle-${b.bundleSku}`}>
                        <td className="py-2.5 font-mono text-xs">{b.bundleSku}</td>
                        <td className="font-medium text-slate-800">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span>{b.name}</span>
                            {(() => {
                              // Task #1976 — sesong-badge basert på valid_from/valid_to.
                              const badge = seasonBadge(b);
                              if (!badge) return null;
                              const cls = badge.tone === "amber"
                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                : "bg-rose-50 text-rose-700 border-rose-200";
                              return (
                                <span className={`text-[10px] px-1.5 py-0.5 border ${cls}`} data-testid={`badge-season-${b.bundleSku}`}>
                                  {badge.text}
                                </span>
                              );
                            })()}
                          </div>
                          {b.components.length > 0 && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {b.components.map((c) => `${c.componentSku} ×${c.quantity}`).join(" + ")}
                            </div>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="text-left"
                            onClick={() => toggleStatus.mutate(b)}
                            disabled={toggleStatus.isPending || b.status === "scheduled" || b.status === "expired"}
                            data-testid={`btn-status-toggle-${b.bundleSku}`}
                            title="Klikk for å bytte status"
                          >
                            <StatusPill tone={b.status === "active" ? "ok" : b.status === "scheduled" ? "warn" : b.status === "expired" ? "crit" : "neutral"}>
                              {b.status === "active" ? "Aktiv" : b.status === "scheduled" ? "Planlagt" : b.status === "expired" ? "Utløpt" : "Inaktiv"}
                            </StatusPill>
                          </button>
                        </td>
                        <td>
                          <StatusPill tone={tone === "ok" ? "ok" : tone === "warn" ? "warn" : "crit"}>
                            <span data-testid={`text-max-buildable-${b.bundleSku}`}>{max} byggbare</span>
                          </StatusPill>
                        </td>
                        <td className="text-right tabular-nums">{b.components.length}</td>
                        <td className="text-right tabular-nums">{b.priceOre != null ? formatCurrency(b.priceOre, "NOK") : "—"}</td>
                        <td className="text-right whitespace-nowrap">
                          <button
                            className="text-xs text-slate-600 hover:underline mr-2"
                            onClick={() => toggleExpanded(b.id)}
                            data-testid={`btn-klikk-${b.bundleSku}`}
                            aria-expanded={isOpen}
                          >
                            {isOpen ? "Skjul" : "Klikk"}
                          </button>
                          <button className={`text-xs ${accent.text} hover:underline mr-2`} onClick={() => { setEditing(b); setShowNew(true); }} data-testid={`btn-rediger-${b.bundleSku}`}>{"Rediger"}</button>
                          <button
                            className="text-xs text-slate-600 hover:underline mr-2"
                            onClick={() => duplicate.mutate(b)}
                            disabled={duplicate.isPending}
                            data-testid={`btn-dupliser-${b.bundleSku}`}
                          >Dupliser</button>
                          {url && (
                            <a
                              className="text-xs text-slate-600 hover:underline mr-2"
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid={`btn-forhandsvis-${b.bundleSku}`}
                            >Forhåndsvis ↗</a>
                          )}
                          {/* Task #1976 — Audit-drawer trigger. */}
                          <button className="text-xs text-slate-600 hover:underline mr-2" onClick={() => setAuditFor(b)} data-testid={`btn-audit-${b.bundleSku}`}>Audit</button>
                          <button
                            className="text-xs text-rose-600 hover:underline"
                            onClick={() => setConfirmDelete(b)}
                            data-testid={`btn-slett-${b.bundleSku}`}
                          >Slett</button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr data-testid={`row-clicks-wrap-${b.bundleSku}`}>
                          <td colSpan={7} className="p-0">
                            <KomponentKlikkPanel bundle={b} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </NerveShell>
      {showNew && (
        <BundleSkjema
          existing={editing}
          open={showNew}
          onClose={() => { setShowNew(false); setEditing(null); }}
          onSaved={invalidateBundles}
        />
      )}

      {auditFor && <AuditDrawer bundle={auditFor} onClose={() => setAuditFor(null)} />}

      <AlertDialog open={!!confirmDelete} onOpenChange={(v) => { if (!v) setConfirmDelete(null); }}>
        <AlertDialogContent data-testid="dialog-confirm-delete-bundle">
          <AlertDialogHeader>
            <AlertDialogTitle>Slette bundlen?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete ? (
                <>Er du sikker på at du vil slette <span className="font-mono">{confirmDelete.bundleSku}</span>? Komponentene fjernes fra koblingen, men selve produktene berøres ikke.</>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="btn-confirm-delete-cancel">Avbryt</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (confirmDelete) remove.mutate(confirmDelete); }}
              data-testid="btn-confirm-delete-ok"
            >Slett</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
