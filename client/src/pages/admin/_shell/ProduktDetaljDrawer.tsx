import { useEscClose, StatusPill, Sparkline } from "./_shell";
import { getProduktDrawerData } from "./drawerData";
import { ProductImagesPanel } from "@/components/admin/ProductImagesPanel";
import { useProductDetail, type ProductDetailImage } from "@/hooks/useAdminApi";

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


export function ProduktDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: ProduktRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r: ProduktRecord = record ?? standardRecord;
  const data = getProduktDrawerData(r);
  const lagerTone: "ok" | "warn" | "crit" =
    r.lager === "Tom" ? "crit" : r.lager === "Få igjen" ? "warn" : "ok";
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

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Solgt 30d</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-solgt">{data.kpi.solgt}</div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Margin</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-margin">{data.kpi.margin}</div>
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

          <section>
            {/* Task #898 — ekte produktbilder med dra-og-slipp-rekkefølge for
                admin (UUID-baserte produkter åpnet fra Produkter-listen).
                Task #191 — for andre id-typer (slug/SKU fra preview eller
                eksterne lenker) viser vi et read-only galleri som henter
                ekte produktbilder fra databasen via `useProductDetail`.
                Plassholdere (gradienter) brukes kun når produktet faktisk
                ikke har noen bilder. Alt-tekst og rekkefølge respekteres. */}
            {/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r.id) ? (
              <ProductImagesPanel productId={r.id} />
            ) : (
              <ProduktBilderGalleri produktId={r.id} fallbackGradients={data.bilder} />
            )}
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Beskrivelse</div>
            <p className="text-[13px] text-slate-700 leading-relaxed">
              {data.beskrivelse}
            </p>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Varianter · {data.varianter.length}</div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {data.varianter.map((v, i) => (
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

          <div className="grid grid-cols-2 gap-3">
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Salgs-trend 30d</div>
              <div className="rounded-md border border-slate-200 p-2.5">
                <Sparkline data={data.salgsTrend} color="#2563EB" height={36} />
                <div className={`text-[10px] mt-1 ${data.trendTone === "up" ? "text-emerald-600" : "text-rose-600"}`}>{data.trendDelta}</div>
              </div>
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
          </div>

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

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-dupliser">Dupliser</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-produkt">{t("produktDetaljDrawer.redigerPencil")}</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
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
