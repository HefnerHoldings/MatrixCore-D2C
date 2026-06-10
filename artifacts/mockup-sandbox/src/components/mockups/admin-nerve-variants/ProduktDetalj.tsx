import { useMemo } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, Sparkline, ACCENTS } from "./_shell";
import { useProducts, formatRelative } from "../../../hooks/useAdminApi";
import { getProduktDrawerData } from "./drawerData";
import { findProduct, recordFromProduct, statusText, statusTone } from "./produkt-helpers";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("prod");

const faner = ["Detaljer", "Varianter", "Lager", "Anmeldelser", "Ytelse"];

function readId(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("id");
}

export default function ProduktDetalj() {
  const id = readId();
  const productsQ = useProducts({ limit: 200 });
  const all = productsQ.data ?? [];

  const product = useMemo(() => findProduct(all, id), [all, id]);
  const record = useMemo(() => (product ? recordFromProduct(product) : null), [product]);
  const data = useMemo(() => (record ? getProduktDrawerData(record) : null), [record]);

  const navn = product?.name ?? (id ? `Produkt ${id}` : "Produkt-detalj");
  const slug = product?.slug ?? "—";
  const sub = product
    ? `slug: ${slug} — ${statusText(product.status)} — sist oppdatert ${formatRelative(product.updatedAt)}`
    : productsQ.isLoading
    ? "Laster produkt …"
    : productsQ.isError
    ? "Kunne ikke hente produkt"
    : id
    ? `Ingen produkt funnet for ID «${id}»`
    : "Velg et produkt fra listen";

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Produkter", navn]}
      pageTitle={navn}
      pageSubtitle={sub}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-produkt">Rediger ✎</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-dupliser-produkt">Dupliser</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-rose-700" data-testid="btn-arkiver-produkt">Arkiver</button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SOLGT 30D"   value={data ? data.kpi.solgt : "…"} sub="enheter" icon="$" />
        <KpiCard accent={accent} label="MARGIN"      value={data ? data.kpi.margin : "…"} sub="brutto" icon="◐" />
        <KpiCard accent={accent} label="LAGER"       value={data ? data.kpi.lager : "…"}  sub="enheter" icon="▦" />
        <KpiCard accent={accent} label="ANMELDELSER" value={data ? data.kpi.anm : "…"}    sub="snitt-rating" icon="★" />
      </div>

      <div className="bg-white rounded-lg border border-slate-200 px-4">
        <div className="flex gap-1">
          {(faner ?? []).map((f, i) => (
            <button
              key={f}
              className={`text-[12px] px-3 py-3 border-b-2 transition ${i === 0 ? `${accent.text} border-blue-600 font-semibold` : "border-transparent text-slate-500 hover:text-slate-800"}`}
              data-testid={`tab-produkt-${(f ?? "").toLowerCase()}`}
            >
              {f}{i === 0 ? " ●" : ""}
            </button>
          ))}
        </div>
      </div>

      {productsQ.isLoading && (
        <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid="state-prod-loading">Henter produktdata …</div>
      )}
      {productsQ.isError && (
        <div className="text-[12px] text-rose-600 px-3 py-2 bg-rose-50 border border-rose-100 rounded" data-testid="state-prod-error">
          Kunne ikke hente produktdata: {String((productsQ.error as Error).message)}
        </div>
      )}
      {productsQ.isSuccess && !product && (
        <div className="text-[12px] text-amber-700 px-3 py-2 bg-amber-50 border border-amber-100 rounded" data-testid="state-prod-missing">
          {id
            ? `Ingen produkt matchet ID-en «${id}». Sjekk URL-parameteret.`
            : "Katalogen er tom — ingen produkter å vise."}
        </div>
      )}

      {data && product && (
        <>
          <Card title="Bilder" subtitle={`${data.bilder.length} ressurser tilknyttet`}>
            <div className="grid grid-cols-4 gap-3">
              {(data.bilder ?? []).map((g, i) => (
                <div
                  key={i}
                  className={`rounded-md border border-slate-200 overflow-hidden bg-gradient-to-br ${g}`}
                  style={{ aspectRatio: "1 / 1" }}
                  data-testid={`img-produkt-${i}`}
                />
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-12 gap-4">
            <Card title="Beskrivelse" className="col-span-7">
              <div className="space-y-3 text-[13px] text-slate-700 leading-relaxed">
                <p data-testid="text-prod-beskrivelse">{product.description ?? data.beskrivelse}</p>
                <p>Påfør med tan-mitt i sirkelbevegelser på ren, tørr hud. Start ved anklene og jobb deg oppover. La produktet utvikle seg i 4–8 timer før dusj. Resultatet bygger seg gradvis og holder i 5–7 dager.</p>
              </div>
            </Card>

            <div className="col-span-5 space-y-4">
              <Card title="Spesifikasjoner">
                <table className="w-full text-[12px]">
                  <tbody>
                    {(data.spec ?? []).map((s, i) => (
                      <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`spec-row-${i}`}>
                        <td className="py-2 text-slate-500 w-1/3">{s.k}</td>
                        <td className="py-2 text-slate-800 font-medium">{s.v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>

              <Card title="SEO">
                <div className="space-y-2 text-[12px]">
                  <div>
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Slug</div>
                    <div className="font-mono text-[12px] text-slate-800" data-testid="text-seo-slug">/produkt/{slug}</div>
                  </div>
                  <div>
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Meta-beskrivelse</div>
                    <div className="text-slate-700" data-testid="text-seo-meta">{data.seo.meta}</div>
                  </div>
                </div>
              </Card>
            </div>
          </div>

          <Card title="Varianter" subtitle={`${data.varianter.length} varianter`}>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {(data.varianter ?? []).map((v, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2.5" data-testid={`row-variant-${i}`}>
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
          </Card>

          <div className="grid grid-cols-12 gap-4">
            <Card title="Salgs-trend 30d" className="col-span-7">
              <Sparkline data={data.salgsTrend} color={accent.hex} height={80} />
              <div className={`text-[11px] mt-2 ${data.trendTone === "up" ? "text-emerald-600" : "text-rose-600"}`} data-testid="text-trend-delta">{data.trendDelta}</div>
            </Card>
            <Card title="Publisert på" className="col-span-5">
              <div className="flex flex-wrap items-center gap-3">
                {(data.plattformer ?? []).map((p, i) => (
                  <span key={i} className="flex items-center gap-1.5" data-testid={`plattform-${(p.mark ?? "").toLowerCase()}`}>
                    <span className={`inline-grid place-items-center w-5 h-5 rounded text-[10px] font-bold text-white ${p.bg}`}>{p.mark}</span>
                    <span className="text-[12px] text-slate-700">{p.navn}</span>
                  </span>
                ))}
              </div>
              <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center gap-2">
                <span>Status:</span>
                <StatusPill tone={statusTone(product.status)}>{statusText(product.status)}</StatusPill>
                <span>· oppdatert {formatRelative(product.updatedAt)}</span>
              </div>
            </Card>
          </div>
        </>
      )}
    </NerveShell>
  );
}
