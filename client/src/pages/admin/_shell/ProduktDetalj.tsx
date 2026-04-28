import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { useProductDetail, ProductDetailError, formatNok, formatRelative } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("prod");

const faner = ["Detaljer", "Varianter", "Lager", "Anmeldelser", "Ytelse"];

const bilder = [
  { c1: "#D4AF37", c2: "#7C2D12" },
  { c1: "#F59E0B", c2: "#7C2D12" },
  { c1: "#FBBF24", c2: "#78350F" },
  { c1: "#FB923C", c2: "#451A03" },
];

function readId(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("id");
  return raw && raw.trim() ? raw.trim() : null;
}

function stockLabel(qty: number, status: string | undefined): string {
  if (qty <= 0 || status === "outofstock") return "Tom";
  if (qty <= 10) return "Få igjen";
  return "På lager";
}

function ProduktDetaljNotFound({
  id,
  reason,
}: {
  id: string | null;
  reason: "missing-id" | "not-found" | "error";
  message?: string;
}) {
  const tittel =
    reason === "missing-id"
      ? "Mangler produkt-ID"
      : reason === "not-found"
        ? "Produkt ikke funnet"
        : "Kunne ikke hente produkt";
  const undertittel =
    reason === "missing-id"
      ? "Ingen «id»-parameter i URL"
      : id
        ? `id: ${id}`
        : "Ukjent id";

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Produkter", tittel]}
      pageTitle={tittel}
      pageSubtitle={undertittel}
      nav={nav}
      accent={accent}
    >
      <Card title="Produktet finnes ikke i databasen" subtitle="Sjekk lenken eller velg et produkt fra listen">
        <div className="text-[13px] text-slate-600 leading-relaxed space-y-2" data-testid="state-produkt-ikke-funnet">
          <p>
            {reason === "missing-id"
              ? "Åpne et produkt fra «Salg per produkt» eller «Produkter»-listen for å se detaljer."
              : reason === "not-found"
                ? `Vi finner ingen produkter som matcher id «${id ?? ""}». Det kan hende produktet er arkivert eller at det aldri ble synkronisert fra WooCommerce.`
                : "Det oppstod en feil under henting av produktet. Prøv igjen om litt."}
          </p>
          <p className="text-[12px] text-slate-500">
            Tips: produkt-IDen kan være en slug (f.eks. <span className="font-mono">self-tan-mousse-light</span>), en UUID eller en SKU.
          </p>
        </div>
      </Card>
    </NerveShell>
  );
}

export default function ProduktDetalj() {
  const id = readId();
  const query = useProductDetail(id);

  if (!id) {
    return <ProduktDetaljNotFound id={null} reason="missing-id" />;
  }

  if (query.isLoading) {
    return (
      <NerveShell
        activeHub="nettbutikk"
        brand="Royal Tan"
        productName="MATRIX"
        pageCrumbs={["Nettbutikk", "Produkter", "Laster…"]}
        pageTitle="Laster produkt…"
        pageSubtitle={`id: ${id}`}
        nav={nav}
        accent={accent}
      >
        <Card title="Henter produktdata">
          <div className="text-[13px] text-slate-500" data-testid="state-produkt-loading">
            ◐ Henter produktet fra butikken…
          </div>
        </Card>
      </NerveShell>
    );
  }

  if (query.isError) {
    const err = query.error;
    if (err instanceof ProductDetailError && err.status === 404) {
      return <ProduktDetaljNotFound id={id} reason="not-found" />;
    }
    return <ProduktDetaljNotFound id={id} reason="error" />;
  }

  if (!query.data) {
    return <ProduktDetaljNotFound id={id} reason="not-found" />;
  }

  const data = query.data;
  const inv = data.inventory;
  const econ = data.economics;
  const stockQty = inv?.stockQuantity ?? 0;
  const stockText = inv ? stockLabel(stockQty, inv.stockStatus) : "Ukjent";
  const skuLabel = inv?.sku ?? "—";
  const priceLabel = econ ? `kr ${formatNok(econ.introPrice)}` : "Pris ukjent";

  const subtitle = [
    `SKU: ${skuLabel}`,
    inv ? `${stockText}${inv.manageStock && stockQty > 0 ? ` (${stockQty})` : ""}` : "Lager ikke synkronisert",
    priceLabel,
  ].join(" — ");

  const lagerKpiSub = inv
    ? inv.lastSyncedAt
      ? `synket ${formatRelative(inv.lastSyncedAt)}`
      : "ikke synkronisert"
    : "ingen data";

  const margin = econ && econ.introPrice > 0
    ? Math.round(((econ.introPrice - econ.cogsPerUnit) / econ.introPrice) * 100)
    : null;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Produkter", data.name]}
      pageTitle={data.name}
      pageSubtitle={subtitle}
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
        <KpiCard
          accent={accent}
          label="SOLGT 30D"
          value={formatNok(data.sales30d.units)}
          sub={`${data.sales30d.orders} ordre · kr ${formatNok(data.sales30d.revenue)}`}
          icon="$"
          testId="kpi-solgt-30d"
        />
        <KpiCard
          accent={accent}
          label="MARGIN"
          value={margin !== null ? `${margin} %` : "—"}
          sub={econ ? `pris kr ${formatNok(econ.introPrice)} · cogs kr ${formatNok(econ.cogsPerUnit)}` : "ingen økonomi-data"}
          icon="◐"
          testId="kpi-margin"
        />
        <KpiCard
          accent={accent}
          label="LAGER"
          value={inv ? formatNok(stockQty) : "—"}
          sub={lagerKpiSub}
          icon="▦"
          testId="kpi-lager"
        />
        <KpiCard
          accent={accent}
          label="STATUS"
          value={data.status}
          sub={`oppdatert ${formatRelative(data.updatedAt)}`}
          icon="●"
          testId="kpi-status"
        />
      </div>

      <div className="bg-white rounded-lg border border-slate-200 px-4">
        <div className="flex gap-1">
          {faner.map((f, i) => (
            <button
              key={f}
              className={`text-[12px] px-3 py-3 border-b-2 transition ${i === 0 ? `${accent.text} border-blue-600 font-semibold` : "border-transparent text-slate-500 hover:text-slate-800"}`}
              data-testid={`tab-produkt-${f.toLowerCase()}`}
            >
              {f}{i === 0 ? " ●" : ""}
            </button>
          ))}
        </div>
      </div>

      <Card title="Bilder" subtitle="Plassholdere — bildebibliotek kommer">
        <div className="grid grid-cols-4 gap-3">
          {bilder.map((b, i) => (
            <div
              key={i}
              className="rounded-md border border-slate-200 overflow-hidden"
              style={{ aspectRatio: "1 / 1", background: `linear-gradient(135deg, ${b.c1} 0%, ${b.c2} 100%)` }}
              data-testid={`img-produkt-${i}`}
            />
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Beskrivelse" className="col-span-7">
          <div className="space-y-3 text-[13px] text-slate-700 leading-relaxed" data-testid="text-produkt-beskrivelse">
            {data.description ? (
              data.description.split(/\n\n+/).map((p, i) => <p key={i}>{p}</p>)
            ) : (
              <p className="text-slate-500 italic">Ingen beskrivelse er lagret for dette produktet.</p>
            )}
          </div>
        </Card>

        <div className="col-span-5 space-y-4">
          <Card title="Spesifikasjoner">
            <table className="w-full text-[12px]">
              <tbody>
                <tr className="border-b border-slate-50" data-testid="spec-row-sku">
                  <td className="py-2 text-slate-500 w-1/3">SKU</td>
                  <td className="py-2 text-slate-800 font-medium font-mono">{skuLabel}</td>
                </tr>
                <tr className="border-b border-slate-50" data-testid="spec-row-status">
                  <td className="py-2 text-slate-500 w-1/3">Status</td>
                  <td className="py-2 text-slate-800 font-medium">{data.status}</td>
                </tr>
                <tr className="border-b border-slate-50" data-testid="spec-row-lager">
                  <td className="py-2 text-slate-500 w-1/3">Lager</td>
                  <td className="py-2 text-slate-800 font-medium">
                    {inv ? `${stockText} · ${formatNok(stockQty)} stk (terskel ${formatNok(inv.lowStockThreshold)})` : "Ikke synkronisert"}
                  </td>
                </tr>
                {econ && (
                  <>
                    <tr className="border-b border-slate-50" data-testid="spec-row-pris">
                      <td className="py-2 text-slate-500 w-1/3">Intro-pris</td>
                      <td className="py-2 text-slate-800 font-medium">kr {formatNok(econ.introPrice)}</td>
                    </tr>
                    <tr className="border-b border-slate-50" data-testid="spec-row-mnd-pris">
                      <td className="py-2 text-slate-500 w-1/3">Månedspris</td>
                      <td className="py-2 text-slate-800 font-medium">kr {formatNok(econ.monthlyPrice)}</td>
                    </tr>
                    <tr className="border-b border-slate-50 last:border-0" data-testid="spec-row-cogs">
                      <td className="py-2 text-slate-500 w-1/3">COGS</td>
                      <td className="py-2 text-slate-800 font-medium">kr {formatNok(econ.cogsPerUnit)}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </Card>

          <Card title="SEO">
            <div className="space-y-2 text-[12px]">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Slug</div>
                <div className="font-mono text-[12px] text-slate-800" data-testid="text-seo-slug">/produkt/{data.slug}</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Produkt-ID</div>
                <div className="font-mono text-[12px] text-slate-800 break-all" data-testid="text-produkt-id">{data.id}</div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
