import { useMemo, useState } from "react";
import { useEscClose, StatusPill, Sparkline } from "../shared/_shell";
import { getProduktDrawerData } from "../shared/drawerData";
import { ProductImagesPanel } from "@/components/admin/ProductImagesPanel";
import { useProductDetail, useProductExtended, useApproveProductReviewInline, useRejectProductReviewInline, useDeleteProductReviewInline, useUpdateProductReviewInline, type ProductDetailImage } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";

// Task #191 — read-only galleri for produktdetalj-drawer når vi ikke
// kan/skal vise det fulle admin-redigeringspanelet (`ProductImagesPanel`).
// Henter ekte produktbilder via `/api/admin/products/:id` (server resolver
// både UUID, slug, SKU og woo_product_id). Faller tilbake til de gamle
// fargede plassholderne når produktet faktisk ikke har noen bilder.
function ProduktBilderGalleri({ produktId, fallbackGradients }: { produktId: string; fallbackGradients: string[] }) {
  const detail = useProductDetail(produktId);
  const images: ProductDetailImage[] = detail.data?.images ?? [];
  const sorted = [...images].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.createdAt.localeCompare(b.createdAt);
  });
  const harBilder = sorted.length > 0;

  return (
    <>
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
        Bilder · {harBilder ? sorted.length : fallbackGradients.length}
      </div>
      {detail.isLoading && !harBilder ? (
        <div className="grid grid-cols-4 gap-2" data-testid="grid-produkt-bilder-loading">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="aspect-square rounded-md border border-slate-200 bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : harBilder ? (
        <div className="grid grid-cols-4 gap-2" data-testid="grid-produkt-bilder">
          {sorted.map((img, i) => (
            <div
              key={img.id}
              className="relative aspect-square rounded-md border border-slate-200 bg-slate-50 overflow-hidden"
              data-testid={`img-produkt-${i}`}
            >
              <img
                src={img.url}
                alt={img.alt ?? ""}
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover"
              />
              {img.isPrimary && (
                <span
                  className="absolute top-1 left-1 text-[9px] uppercase tracking-wider bg-amber-500 text-white rounded px-1.5 py-0.5 font-semibold"
                  data-testid={`badge-primary-${i}`}
                >
                  Primær
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-2" data-testid="grid-produkt-bilder-tom">
          {fallbackGradients.map((g, i) => (
            <div
              key={i}
              className={`relative aspect-square rounded-md border border-slate-200 bg-gradient-to-br ${g} grid place-items-end p-1`}
              data-testid={`img-produkt-${i}`}
            >
              <span className="text-[9px] uppercase tracking-wider bg-white/90 text-slate-600 rounded px-1.5 py-0.5 font-semibold">
                Mangler bilde
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="grid grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-40 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type ProduktRecord = {
  id: string;
  navn: string;
  sku: string;
  pris: string;
  lager: string;
  initialer: string;
  grad: string;
  // Task #1187 — bærer rå pris (øre) + valuta så drawer-en (og dens
  // varianter/spec) kan re-formatere i riktig valuta i stedet for å
  // re-parse den allerede formatterte `pris`-strengen, som binder
  // visningen til NOK uansett hva `products.currency` er.
  basePrice: number | null;
  currency: string | null;
  // Task #1882 — Margin-felter beriket fra `/api/admin/products` slik at
  // drawer-headeren kan vise margin-pill ved siden av prisen uten å åpne
  // Pris- og Margin-Hub. Begge er null når kost-pris ikke er satt.
  marginPct?: number | null;
  costPriceOre?: number | null;
};

// Task #1600 — Hjelper for å bygge en ProduktRecord fra de minimums-feltene
// som finnes i ordre-, lager- og innkjøps-listene (når brukeren klikker
// produkt-thumbnailen). Gradient og initialer regnes deterministisk fra
// nøkkelen (sku/slug/navn) slik at samme produkt alltid får samme farge.
const PRODUKT_GRADIENTS = [
  "from-amber-200 to-amber-500",
  "from-orange-200 to-orange-600",
  "from-rose-200 to-rose-500",
  "from-yellow-200 to-yellow-500",
  "from-sky-200 to-sky-500",
  "from-amber-100 to-rose-400",
  "from-amber-300 to-amber-700",
  "from-slate-200 to-slate-500",
] as const;
function produktGradient(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return PRODUKT_GRADIENTS[h % PRODUKT_GRADIENTS.length];
}
function produktInitialer(navn: string): string {
  const parts = navn.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "P";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
export function buildProduktRecord(opts: {
  id: string;
  navn: string;
  sku: string;
  pris?: string;
  lager?: string;
  basePrice?: number | null;
  currency?: string | null;
}): ProduktRecord {
  const key = opts.sku || opts.id || opts.navn;
  return {
    id: opts.id,
    navn: opts.navn,
    sku: opts.sku,
    pris: opts.pris ?? "—",
    lager: opts.lager ?? "—",
    initialer: produktInitialer(opts.navn),
    grad: produktGradient(key),
    basePrice: opts.basePrice ?? null,
    currency: opts.currency ?? null,
  };
}

const standardRecord: ProduktRecord = {
  id: "p1",
  navn: "Self-Tan Mousse Light",
  sku: "RT-ST-200",
  pris: "489 kr",
  lager: "På lager",
  initialer: "ST",
  grad: "from-amber-200 to-amber-500",
  basePrice: 48900,
  currency: "NOK",
};

function fullSideUrl(r: ProduktRecord) {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/ProduktDetalj?id=${encodeURIComponent(r.sku)}`;
}

const TAB_KEYS = ["detaljer", "varianter", "lager", "anmeldelser", "ytelse", "salgskanaler"] as const;
type TabKey = typeof TAB_KEYS[number];
const TAB_LABELS: Record<TabKey, string> = {
  detaljer: "Detaljer",
  varianter: "Varianter",
  lager: "Lager",
  anmeldelser: "Anmeldelser",
  ytelse: "Ytelse",
  salgskanaler: "Salgskanaler",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatOreAsKr(ore: number | null | undefined): string {
  if (ore === null || ore === undefined) return "—";
  const kr = ore / 100;
  return `kr ${kr.toLocaleString("nb-NO", { minimumFractionDigits: kr % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function formatDateShort(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("nb-NO", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return iso;
  }
}

export function ProduktDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: ProduktRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r: ProduktRecord = record ?? standardRecord;
  const data = getProduktDrawerData(r);
  const lagerTone: "ok" | "warn" | "crit" =
    r.lager === "Tom" ? "crit" : r.lager === "Få igjen" ? "warn" : "ok";
  const [tab, setTab] = useState<TabKey>("detaljer");
  // Produkter åpnet fra katalog-listen har alltid UUID som id. Demo-rader
  // (p1, p2, …) har syntetiske ids og skal vise demo-fallback i stedet
  // for å forsøke en API-kall som vil returnere 404.
  const realProductId = UUID_RE.test(r.id) ? r.id : null;
  const extQ = useProductExtended(realProductId);
  const ext = extQ.data;

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-produkt-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-produkt-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-produkt-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-12 h-12 rounded-md bg-gradient-to-br ${r.grad} grid place-items-center text-white text-sm font-bold shadow-sm shrink-0`}>{r.initialer}</div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="text-base font-semibold text-slate-900 truncate" data-testid="text-produkt-navn">{r.navn}</div>
                <StatusPill tone={lagerTone}>{r.lager}</StatusPill>
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5">SKU: <span className="font-mono">{r.sku}</span> · {r.pris}</div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl(r)}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              {"Åpne full side ↗"}
            </a>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
        </div>

        <div className="px-6 pt-3 border-b border-slate-200">
          <div className="flex gap-1" role="tablist" data-testid="tabs-produkt-detalj">
            {TAB_KEYS.map((key) => {
              const aktiv = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={aktiv}
                  onClick={() => setTab(key)}
                  className={`text-[12px] px-3 py-2 border-b-2 transition ${aktiv ? "text-blue-600 border-blue-600 font-semibold" : "border-transparent text-slate-500 hover:text-slate-800"}`}
                  data-testid={`tab-produkt-${key}`}
                >
                  {TAB_LABELS[key]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Solgt 30d</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-solgt">{data.kpi.solgt}</div>
            </div>
            {/* Task #1882 — Margin-KPI bruker server-beregnet `marginPct`
                fra produkt-raden hvis tilgjengelig (rød < 30 %, gul 30–50 %,
                grønn ≥ 50 %). Faller tilbake til den eksisterende demo-KPI-
                strengen for preview-records uten ekte produkt. */}
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Margin</div>
              <div
                className={`text-sm font-semibold tabular-nums mt-0.5 ${
                  record.marginPct === null || record.marginPct === undefined
                    ? "text-slate-900"
                    : record.marginPct < 30
                      ? "text-rose-600"
                      : record.marginPct < 50
                        ? "text-amber-600"
                        : "text-emerald-600"
                }`}
                data-testid="kpi-margin"
                title={record.costPriceOre !== null && record.costPriceOre !== undefined
                  ? `Kost ${formatOreAsKr(record.costPriceOre)} av basis ${formatOreAsKr(record.basePrice)}`
                  : "Kost-pris ikke registrert"}
              >
                {record.marginPct !== null && record.marginPct !== undefined
                  ? `${record.marginPct.toFixed(1)} %`
                  : data.kpi.margin}
              </div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Lager</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-lager">{data.kpi.lager}</div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Anm.</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-anm">{data.kpi.anm}</div>
            </div>
          </div>

          {tab === "detaljer" && (
            <DetaljerPanel r={r} data={data} realProductId={realProductId} />
          )}

          {tab === "varianter" && (
            <VarianterPanel ext={ext} loading={extQ.isLoading} error={extQ.error} fallback={data.varianter} hasReal={!!realProductId} />
          )}

          {tab === "lager" && (
            <LagerPanel ext={ext} loading={extQ.isLoading} error={extQ.error} hasReal={!!realProductId} />
          )}

          {tab === "anmeldelser" && (
            <AnmeldelserPanel ext={ext} loading={extQ.isLoading} error={extQ.error} hasReal={!!realProductId} productId={realProductId} />
          )}

          {tab === "ytelse" && (
            <YtelsePanel ext={ext} loading={extQ.isLoading} error={extQ.error} hasReal={!!realProductId} fallbackTrend={data.salgsTrend} fallbackDelta={data.trendDelta} fallbackTone={data.trendTone} />
          )}

          {tab === "salgskanaler" && (
            <SalgskanalerPanel realProductId={realProductId} />
          )}
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-dupliser">Dupliser</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-produkt">{t("produktDetaljDrawer.redigerPencil")}</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
      </div>
    </div>
  );
}

// ---- Tab-panels ---------------------------------------------------------

function DetaljerPanel({ r, data, realProductId }: { r: ProduktRecord; data: ReturnType<typeof getProduktDrawerData>; realProductId: string | null }) {
  return (
    <div className="space-y-5" data-testid="panel-detaljer">
      <section>
        {/* Task #898 — ekte produktbilder med dra-og-slipp-rekkefølge for
            admin (UUID-baserte produkter). Task #191 — for andre id-typer
            (slug/SKU fra preview eller eksterne lenker) viser vi et
            read-only galleri som henter ekte produktbilder fra databasen
            via `useProductDetail`. Plassholdere brukes kun når produktet
            faktisk ikke har noen bilder. */}
        {realProductId ? (
          <ProductImagesPanel productId={realProductId} />
        ) : (
          <ProduktBilderGalleri produktId={r.id} fallbackGradients={data.bilder} />
        )}
      </section>

      <section>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Beskrivelse</div>
        <p className="text-[13px] text-slate-700 leading-relaxed">{data.beskrivelse}</p>
      </section>

      <section>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Spesifikasjoner</div>
        <table className="w-full text-[12px]">
          <tbody>
            {data.spec.map((s, i) => (
              <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`spec-row-${i}`}>
                <td className="py-2 text-slate-500 w-1/3">{s.k}</td>
                <td className="py-2 text-slate-800 font-medium">{s.v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{"Publisert på"}</div>
        <div className="rounded-md border border-slate-200 px-2.5 py-2 flex items-center gap-2">
          {data.plattformer.map((p, i) => (
            <span key={i} className="flex items-center gap-1.5" data-testid={`plattform-${p.mark.toLowerCase()}`}>
              <span className={`inline-grid place-items-center w-4 h-4 rounded text-[9px] font-bold text-white ${p.bg}`}>{p.mark}</span>
              <span className="text-[11px] text-slate-600">{p.navn}</span>
            </span>
          ))}
        </div>
      </section>

      <section>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">SEO</div>
        <div className="rounded-md border border-slate-200 p-3 space-y-2 text-[12px]">
          <div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">Slug</div>
            <div className="font-mono text-slate-800" data-testid="text-seo-slug">{data.seo.slug}</div>
          </div>
          <div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">Meta</div>
            <div className="text-slate-700 leading-snug" data-testid="text-seo-meta">{data.seo.meta}</div>
          </div>
        </div>
      </section>
    </div>
  );
}

function PanelStatus({ loading, error, empty, emptyText, testId }: { loading: boolean; error: unknown; empty: boolean; emptyText: string; testId: string }) {
  if (loading) {
    return <div className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded" data-testid={`${testId}-loading`}>Henter data…</div>;
  }
  if (error) {
    return <div className="text-[12px] text-rose-700 px-3 py-3 bg-rose-50 border border-rose-100 rounded" data-testid={`${testId}-error`}>Kunne ikke hente data: {String((error as Error).message)}</div>;
  }
  if (empty) {
    return <div className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded" data-testid={`${testId}-empty`}>{emptyText}</div>;
  }
  return null;
}

function VarianterPanel({ ext, loading, error, fallback, hasReal }: { ext: ReturnType<typeof useProductExtended>["data"]; loading: boolean; error: unknown; fallback: { navn: string; sku: string; lager: number; pris: string; aktiv: boolean }[]; hasReal: boolean }) {
  if (!hasReal) {
    return (
      <section data-testid="panel-varianter">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Varianter · {fallback.length} (demo)</div>
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
          {fallback.map((v, i) => (
            <li key={i} className="flex items-center justify-between px-3 py-2" data-testid={`row-variant-${i}`}>
              <div className="min-w-0">
                <div className="text-sm text-slate-800 truncate">{v.navn}</div>
                <div className="text-[11px] text-slate-500 font-mono">{v.sku}</div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className={`text-[11px] tabular-nums ${v.lager < 50 ? "text-amber-600" : "text-slate-600"}`}>{v.lager} stk</span>
                <span className="text-sm font-semibold tabular-nums text-slate-800">{v.pris}</span>
                <StatusPill tone={v.aktiv ? "ok" : "neutral"}>{v.aktiv ? "Aktiv" : "Utkast"}</StatusPill>
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  const rows = ext?.variants ?? [];
  return (
    <section data-testid="panel-varianter">
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Varianter · {rows.length}</div>
      <PanelStatus loading={loading} error={error} empty={!loading && !error && rows.length === 0} emptyText="Ingen varianter er registrert for dette produktet ennå." testId="varianter" />
      {rows.length > 0 && (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
          {rows.map((v, i) => {
            const lavt = v.manageStock && v.lowStockThreshold > 0 && v.stockQuantity <= v.lowStockThreshold;
            const tom = v.stockStatus === "outofstock" || v.stockQuantity <= 0;
            const tone: "ok" | "warn" | "crit" = tom ? "crit" : lavt ? "warn" : "ok";
            return (
              <li key={v.id} className="flex items-center justify-between px-3 py-2" data-testid={`row-variant-${i}`}>
                <div className="min-w-0">
                  <div className="text-sm text-slate-800 truncate">{v.productName}</div>
                  <div className="text-[11px] text-slate-500 font-mono">{v.sku}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className={`text-[11px] tabular-nums ${lavt || tom ? "text-amber-600" : "text-slate-600"}`}>{v.stockQuantity} stk</span>
                  <span className="text-sm font-semibold tabular-nums text-slate-800">{formatOreAsKr(v.priceOre)}</span>
                  <StatusPill tone={tone}>{tom ? "Tom" : lavt ? "Lavt" : "På lager"}</StatusPill>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Task #1842 — menneskelige etiketter for movement-årsaker fra
// stock_adjustments. Holdes i synk med `reason`-strengene som skrives
// fra inventory-service (order/order_restore), inventory-v2 (po_receipt,
// transfer_in/out, transfer_cancel_reverse, manual) og admin-refunds
// (return). Ukjente verdier vises rått så vi ikke skjuler nye reasons.
const MOVEMENT_REASON_LABEL: Record<string, string> = {
  order: "Ordre",
  order_restore: "Refundert",
  return: "Retur",
  po_receipt: "Mottak (PO)",
  transfer_in: "Inn (overføring)",
  transfer_out: "Ut (overføring)",
  transfer_cancel_reverse: "Overføring kansellert",
  manual: "Manuell justering",
  count: "Telling",
  damage: "Svinn/skade",
};

function LagerPanel({ ext, loading, error, hasReal }: { ext: ReturnType<typeof useProductExtended>["data"]; loading: boolean; error: unknown; hasReal: boolean }) {
  const [vindu, setVindu] = useState<30 | 90>(30);
  if (!hasReal) {
    return (
      <section data-testid="panel-lager">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Lager</div>
        <div className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded" data-testid="lager-demo">Demo-rad — åpne et produkt fra katalogen for å se ekte lager-tall.</div>
      </section>
    );
  }
  const rows = ext?.inventoryBreakdown ?? [];
  const lavt = rows.filter(r => r.lowStock);
  const lavtSkus = new Set(lavt.map(r => r.sku)).size;
  const movements = ext?.recentMovements ?? [];
  const fullHistory = ext?.stockHistory ?? [];
  const historySlice = fullHistory.slice(-vindu);
  const series = historySlice.map(h => h.total);
  return (
    <section data-testid="panel-lager" className="space-y-3">
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Lager · {rows.length} lokasjon{rows.length === 1 ? "" : "er"}</div>
      {lavt.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800" data-testid="lager-lavt-varsel">
          ⚠ {lavtSkus} SKU{lavtSkus === 1 ? "" : "-er"} under terskel ({lavt.length} lokasjon{lavt.length === 1 ? "" : "er"}) — vurder etterbestilling.
        </div>
      )}
      <PanelStatus loading={loading} error={error} empty={!loading && !error && rows.length === 0} emptyText="Ingen lagerbeholdning registrert for dette produktet." testId="lager" />
      {rows.length > 0 && (
        <table className="w-full text-[12px] border border-slate-200 rounded-md overflow-hidden">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left px-3 py-2">SKU</th>
              <th className="text-left px-3 py-2">Lokasjon</th>
              <th className="text-right px-3 py-2">På lager</th>
              <th className="text-right px-3 py-2">Reservert</th>
              <th className="text-right px-3 py-2">Sist oppd.</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.sku}-${r.warehouseCode}`} className="border-t border-slate-100" data-testid={`row-lager-${i}`}>
                <td className="px-3 py-2 font-mono text-slate-700">{r.sku}</td>
                <td className="px-3 py-2 text-slate-700">{r.warehouseName} <span className="text-slate-400">({r.warehouseCode})</span></td>
                <td className={`px-3 py-2 text-right tabular-nums ${r.lowStock ? "text-amber-600 font-semibold" : "text-slate-800"}`}>{r.quantity}</td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-600">{r.reserved}</td>
                <td className="px-3 py-2 text-right text-slate-500">{formatDateShort(r.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Task #1842 — beholdning over tid, rekonstruert fra stock_adjustments */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase">Beholdning over tid</div>
          <div className="flex gap-1">
            {([30, 90] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVindu(v)}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${vindu === v ? "bg-blue-50 text-blue-700 border-transparent" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`btn-lager-vindu-${v}`}
              >
                {v}d
              </button>
            ))}
          </div>
        </div>
        {series.length > 0 ? (
          <div className="rounded-md border border-slate-200 p-3 space-y-2" data-testid="lager-historikk-graf">
            <Sparkline data={series} color="#0ea5e9" height={56} />
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div>
                <div className="text-slate-500 uppercase tracking-wider text-[9px]">Start</div>
                <div className="text-sm font-semibold tabular-nums text-slate-800" data-testid="lager-historikk-start">{(series[0] ?? 0).toLocaleString("nb-NO")}</div>
              </div>
              <div>
                <div className="text-slate-500 uppercase tracking-wider text-[9px]">I dag</div>
                <div className="text-sm font-semibold tabular-nums text-slate-800" data-testid="lager-historikk-naa">{(series[series.length - 1] ?? 0).toLocaleString("nb-NO")}</div>
              </div>
              <div>
                <div className="text-slate-500 uppercase tracking-wider text-[9px]">Endring</div>
                <div
                  className={`text-sm font-semibold tabular-nums ${(series[series.length - 1] ?? 0) - (series[0] ?? 0) >= 0 ? "text-emerald-600" : "text-rose-600"}`}
                  data-testid="lager-historikk-endring"
                >
                  {((series[series.length - 1] ?? 0) - (series[0] ?? 0) >= 0 ? "+" : "")}{((series[series.length - 1] ?? 0) - (series[0] ?? 0)).toLocaleString("nb-NO")}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded" data-testid="lager-historikk-tom">
            Ingen lagerbevegelser registrert i valgt vindu — historikken kan rekonstrueres så snart ordre, mottak eller justeringer bokføres.
          </div>
        )}
      </div>

      {/* Task #1842 — siste 30 lagerbevegelser fra stock_adjustments */}
      <div className="space-y-2">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">Siste bevegelser · {movements.length}</div>
        {movements.length === 0 ? (
          <div className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded" data-testid="lager-bevegelser-tom">
            Ingen bevegelser registrert ennå.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md" data-testid="lager-bevegelser-liste">
            {movements.map((m, i) => {
              const positiv = m.delta >= 0;
              const label = MOVEMENT_REASON_LABEL[m.reason] ?? m.reason;
              return (
                <li key={m.id} className="flex items-start justify-between gap-3 px-3 py-2" data-testid={`row-bevegelse-${i}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] font-medium text-slate-800">{label}</span>
                      <span className="font-mono text-[10px] text-slate-500">{m.sku}</span>
                      {m.warehouseName && (
                        <span className="text-[10px] text-slate-500">· {m.warehouseName}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {formatDateShort(m.ts)}
                      {m.reference ? <> · ref <span className="font-mono">{m.reference.slice(0, 8)}</span></> : null}
                      {m.notes ? <> · {m.notes}</> : null}
                    </div>
                  </div>
                  <div className={`text-sm font-semibold tabular-nums shrink-0 ${positiv ? "text-emerald-600" : "text-rose-600"}`} data-testid={`bevegelse-delta-${i}`}>
                    {positiv ? "+" : ""}{m.delta.toLocaleString("nb-NO")}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function AnmeldelserPanel({ ext, loading, error, hasReal, productId }: { ext: ReturnType<typeof useProductExtended>["data"]; loading: boolean; error: unknown; hasReal: boolean; productId: string | null }) {
  const approveM = useApproveProductReviewInline(productId);
  const rejectM = useRejectProductReviewInline(productId);
  const deleteM = useDeleteProductReviewInline(productId);
  const updateM = useUpdateProductReviewInline(productId);
  const [confirmSlettId, setConfirmSlettId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editRating, setEditRating] = useState(5);
  if (!hasReal) {
    return (
      <section data-testid="panel-anmeldelser">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Anmeldelser</div>
        <div className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded" data-testid="anmeldelser-demo">Demo-rad — åpne et produkt fra katalogen for å se ekte anmeldelser.</div>
      </section>
    );
  }
  const rows = ext?.reviews ?? [];
  const snitt = rows.length === 0 ? null : rows.reduce((s, r) => s + r.rating, 0) / rows.length;
  const pendingId = approveM.isPending ? (approveM.variables as string | undefined) : rejectM.isPending ? (rejectM.variables as { id: string } | undefined)?.id : undefined;
  return (
    <section data-testid="panel-anmeldelser" className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">Anmeldelser · {rows.length}</div>
        {snitt !== null && (
          <div className="text-[12px] text-slate-700" data-testid="text-anmeldelse-snitt">
            Snitt: <span className="font-semibold tabular-nums">{snitt.toFixed(1)} ★</span>
          </div>
        )}
      </div>
      <PanelStatus loading={loading} error={error} empty={!loading && !error && rows.length === 0} emptyText="Ingen anmeldelser er knyttet til dette produktet ennå." testId="anmeldelser" />
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((r, i) => {
            const isPending = r.status === "pending";
            const busy = pendingId === r.id;
            const slettBusy = deleteM.isPending && (deleteM.variables as string | undefined) === r.id;
            const showConfirm = confirmSlettId === r.id;
            const isEditing = editId === r.id;
            const editBusy = updateM.isPending && (updateM.variables as { id: string } | undefined)?.id === r.id;
            return (
              <li key={r.id} className="border border-slate-200 rounded-md p-3" data-testid={`row-anmeldelse-${i}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-amber-500 tabular-nums text-[12px]" data-testid={`anmeldelse-rating-${i}`}>{"★".repeat(r.rating)}<span className="text-slate-300">{"★".repeat(Math.max(0, 5 - r.rating))}</span></span>
                    <span className="text-[12px] font-medium text-slate-800 truncate">{r.title}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {r.verifiedPurchase && <StatusPill tone="ok">Verifisert</StatusPill>}
                    <StatusPill tone={r.status === "approved" ? "ok" : r.status === "rejected" ? "crit" : "warn"}>{r.status}</StatusPill>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{r.customerName} · {formatDateShort(r.ts)}</div>
                {isEditing ? (
                  <div className="mt-2 space-y-2" data-testid={`form-rediger-anmeldelse-${i}`}>
                    <div className="flex items-center gap-2">
                      <label className="text-[10px] uppercase tracking-wider text-slate-500">Rating</label>
                      <div className="flex gap-0.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            disabled={editBusy}
                            onClick={() => setEditRating(n)}
                            className={`text-[14px] leading-none px-0.5 ${n <= editRating ? "text-amber-500" : "text-slate-300"} disabled:opacity-50`}
                            data-testid={`btn-edit-rating-${i}-${n}`}
                            aria-label={`Sett rating ${n}`}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={editTitle}
                      disabled={editBusy}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full text-[12px] border border-slate-200 rounded px-2 py-1 focus:outline-none focus:border-blue-400 disabled:opacity-50"
                      placeholder="Tittel"
                      data-testid={`input-edit-anmeldelse-tittel-${i}`}
                    />
                    <textarea
                      value={editContent}
                      disabled={editBusy}
                      onChange={(e) => setEditContent(e.target.value)}
                      rows={3}
                      className="w-full text-[12px] border border-slate-200 rounded px-2 py-1 focus:outline-none focus:border-blue-400 disabled:opacity-50 leading-snug"
                      placeholder="Anmeldelsestekst"
                      data-testid={`textarea-edit-anmeldelse-${i}`}
                    />
                  </div>
                ) : (
                  <p className="text-[12px] text-slate-700 mt-1.5 leading-snug">{r.content}</p>
                )}
                <div className="flex items-center justify-end gap-2 mt-2">
                  {isEditing ? (
                    <>
                      <button
                        type="button"
                        disabled={editBusy || !editTitle.trim() || !editContent.trim()}
                        onClick={() => {
                          updateM.mutate(
                            { id: r.id, title: editTitle.trim(), content: editContent.trim(), rating: editRating },
                            { onSuccess: () => setEditId(null) },
                          );
                        }}
                        className="text-[11px] px-2.5 py-1 rounded border border-blue-300 bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                        data-testid={`btn-lagre-anmeldelse-${i}`}
                      >
                        {editBusy ? "Lagrer…" : "Lagre"}
                      </button>
                      <button
                        type="button"
                        disabled={editBusy}
                        onClick={() => setEditId(null)}
                        className="text-[11px] px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`btn-avbryt-rediger-anmeldelse-${i}`}
                      >
                        Avbryt
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || slettBusy || rejectingId === r.id}
                      onClick={() => {
                        setEditId(r.id);
                        setEditTitle(r.title);
                        setEditContent(r.content);
                        setEditRating(r.rating);
                        setConfirmSlettId(null);
                        setRejectingId(null);
                        setRejectReason("");
                      }}
                      className="text-[11px] px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      data-testid={`btn-rediger-anmeldelse-${i}`}
                    >
                      Rediger
                    </button>
                  )}
                  {!isEditing && isPending && rejectingId !== r.id && !showConfirm && (
                    <>
                      <button
                        type="button"
                        disabled={busy || slettBusy}
                        onClick={() => approveM.mutate(r.id)}
                        className="text-[11px] px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                        data-testid={`btn-godkjenn-anmeldelse-${i}`}
                      >
                        {busy && approveM.isPending ? "Godkjenner…" : "Godkjenn"}
                      </button>
                      <button
                        type="button"
                        disabled={busy || slettBusy}
                        onClick={() => { setRejectingId(r.id); setRejectReason(""); }}
                        className="text-[11px] px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                        data-testid={`btn-avvis-anmeldelse-${i}`}
                      >
                        Avvis
                      </button>
                    </>
                  )}
                  {!isEditing && showConfirm ? (
                    <>
                      <span className="text-[11px] text-rose-700">Slette permanent?</span>
                      <button
                        type="button"
                        disabled={slettBusy}
                        onClick={() => { setConfirmSlettId(null); deleteM.mutate(r.id); }}
                        className="text-[11px] px-2.5 py-1 rounded border border-rose-300 bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                        data-testid={`btn-bekreft-slett-anmeldelse-${i}`}
                      >
                        {slettBusy ? "Sletter…" : "Ja, slett"}
                      </button>
                      <button
                        type="button"
                        disabled={slettBusy}
                        onClick={() => setConfirmSlettId(null)}
                        className="text-[11px] px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`btn-avbryt-slett-anmeldelse-${i}`}
                      >
                        Avbryt
                      </button>
                    </>
                  ) : !isEditing && rejectingId !== r.id ? (
                    <button
                      type="button"
                      disabled={busy || slettBusy}
                      onClick={() => setConfirmSlettId(r.id)}
                      className="text-[11px] px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-50"
                      data-testid={`btn-slett-anmeldelse-${i}`}
                    >
                      Slett
                    </button>
                  ) : null}
                </div>
                {isPending && rejectingId === r.id && (
                  <div className="mt-2 space-y-2 border-t border-rose-100 pt-2" data-testid={`form-avvis-anmeldelse-${i}`}>
                    <textarea
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Begrunnelse for avvisning (valgfritt)…"
                      rows={2}
                      className="w-full text-[12px] px-2 py-1.5 border border-slate-200 rounded resize-y focus:outline-none focus:ring-1 focus:ring-rose-300"
                      data-testid={`input-avvis-begrunnelse-${i}`}
                      autoFocus
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => { setRejectingId(null); setRejectReason(""); }}
                        className="text-[11px] px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`btn-avbryt-avvis-${i}`}
                      >
                        Avbryt
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const reason = rejectReason.trim();
                          rejectM.mutate(
                            { id: r.id, reason: reason || undefined },
                            { onSuccess: () => { setRejectingId(null); setRejectReason(""); } },
                          );
                        }}
                        className="text-[11px] px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                        data-testid={`btn-bekreft-avvis-${i}`}
                      >
                        {busy && rejectM.isPending ? "Avviser…" : "Bekreft avvisning"}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function YtelsePanel({ ext, loading, error, hasReal, fallbackTrend, fallbackDelta, fallbackTone }: { ext: ReturnType<typeof useProductExtended>["data"]; loading: boolean; error: unknown; hasReal: boolean; fallbackTrend: number[]; fallbackDelta: string; fallbackTone: "up" | "down" }) {
  const [vindu, setVindu] = useState<30 | 90>(30);
  const series = useMemo(() => {
    if (!ext) return [] as number[];
    const arr = vindu === 30 ? ext.performance.daily30 : ext.performance.daily90;
    // Normaliser til kontinuerlig serie ved å fylle dager uten salg med 0,
    // slik at sparkline-linjen viser ekte tidsforløp.
    const map = new Map(arr.map(d => [d.day, d.units]));
    const out: number[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = vindu - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      out.push(map.get(key) ?? 0);
    }
    return out;
  }, [ext, vindu]);
  const totalUnits = useMemo(() => series.reduce((s, v) => s + v, 0), [series]);
  const totalRevenue = useMemo(() => {
    if (!ext) return 0;
    const arr = vindu === 30 ? ext.performance.daily30 : ext.performance.daily90;
    return arr.reduce((s, d) => s + d.revenue, 0);
  }, [ext, vindu]);

  if (!hasReal) {
    return (
      <section data-testid="panel-ytelse">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Salgs-trend (demo)</div>
        <div className="rounded-md border border-slate-200 p-3">
          <Sparkline data={fallbackTrend} color="#2563EB" height={48} />
          <div className={`text-[10px] mt-1 ${fallbackTone === "up" ? "text-emerald-600" : "text-rose-600"}`}>{fallbackDelta}</div>
        </div>
      </section>
    );
  }

  return (
    <section data-testid="panel-ytelse" className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">Salgs-trend</div>
        <div className="flex gap-1">
          {([30, 90] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVindu(v)}
              className={`text-[11px] px-2 py-0.5 rounded-full border ${vindu === v ? "bg-blue-50 text-blue-700 border-transparent" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
              data-testid={`btn-ytelse-vindu-${v}`}
            >
              {v}d
            </button>
          ))}
        </div>
      </div>

      <PanelStatus loading={loading} error={error} empty={!loading && !error && series.length === 0} emptyText="Ingen salgsdata for valgt vindu." testId="ytelse" />

      {series.length > 0 && (
        <div className="rounded-md border border-slate-200 p-3 space-y-2">
          <Sparkline data={series} color="#2563EB" height={56} />
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div>
              <div className="text-slate-500 uppercase tracking-wider text-[9px]">Enheter solgt</div>
              <div className="text-sm font-semibold tabular-nums text-slate-800" data-testid="ytelse-units">{totalUnits.toLocaleString("nb-NO")}</div>
            </div>
            <div>
              <div className="text-slate-500 uppercase tracking-wider text-[9px]">Omsetning</div>
              <div className="text-sm font-semibold tabular-nums text-slate-800" data-testid="ytelse-revenue">{formatOreAsKr(totalRevenue)}</div>
            </div>
          </div>
        </div>
      )}

      <div>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Kanalsplit (90d)</div>
        {(ext?.performance.channels.length ?? 0) === 0 && !loading && !error ? (
          <div className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded" data-testid="kanal-empty">Ingen ordre med dette produktet siste 90 dager.</div>
        ) : (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
            {(() => {
              const channels = ext?.performance.channels ?? [];
              const channelTotal = channels.reduce((s, x) => s + x.units, 0);
              return channels.map((c, i) => {
                const pct = channelTotal > 0 ? Math.round((c.units / channelTotal) * 100) : 0;
              return (
                <li key={c.key} className="flex items-center justify-between px-3 py-2" data-testid={`row-kanal-${i}`}>
                  <div className="min-w-0">
                    <div className="text-sm text-slate-800 truncate">{c.label}</div>
                    <div className="text-[11px] text-slate-500">{c.orders.toLocaleString("nb-NO")} ordre · {pct}% av enheter</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] tabular-nums text-slate-600">{c.units.toLocaleString("nb-NO")} stk</span>
                    <span className="text-sm font-semibold tabular-nums text-slate-800">{formatOreAsKr(c.revenue)}</span>
                  </div>
                </li>
              );
              });
            })()}
          </ul>
        )}
      </div>
    </section>
  );
}

function SalgskanalerPanel({ realProductId }: { realProductId: string | null }) {
  if (!realProductId) {
    return (
      <div className="text-center py-10 border rounded-md border-dashed border-slate-300">
        <Globe className="h-8 w-8 text-slate-300 mx-auto mb-3" />
        <p className="text-sm text-slate-500">Du må lagre produktet før du kan publisere det til eksterne kanaler.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center pb-2 border-b">
        <div>
          <h3 className="text-sm font-semibold">Publiser til markedsplasser</h3>
          <p className="text-xs text-muted-foreground">Velg hvilke kanaler dette produktet skal selges på.</p>
        </div>
      </div>

      <div className="border rounded-md p-4 flex justify-between items-center bg-white shadow-sm">
        <div className="flex gap-3 items-center">
          <div className="h-8 w-8 bg-orange-100 text-orange-600 rounded flex items-center justify-center">
            <Globe className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-sm">Amazon EU</p>
            <p className="text-xs text-muted-foreground">Status: <span className="text-amber-600">Pending Sync</span></p>
          </div>
        </div>
        <Button variant="outline" size="sm">Publiser</Button>
      </div>

      <div className="border rounded-md p-4 flex justify-between items-center bg-white shadow-sm">
        <div className="flex gap-3 items-center">
          <div className="h-8 w-8 bg-blue-100 text-blue-600 rounded flex items-center justify-center">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-sm">eBay UK</p>
            <p className="text-xs text-muted-foreground">Status: <span className="text-slate-400">Ikke publisert</span></p>
          </div>
        </div>
        <Button variant="outline" size="sm">Publiser</Button>
      </div>
    </div>
  );
}

export default function ProduktDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <ProduktDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
