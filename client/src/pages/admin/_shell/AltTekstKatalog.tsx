import { Fragment, useMemo, useState, useEffect } from "react";
import { NerveShell, KpiCard, Card, ACCENTS, innholdNav, useNerveNavSelect } from "./_shell";
import { useAllProductImages, useUpdateAnyProductImageAlt, type ProductImageWithProductRow } from "@/hooks/useAdminApi";

const accent = ACCENTS.violet;

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>
      {children}
    </div>
  );
}

type RowState = { value: string; saving: boolean; saved: boolean; error: string | null };

function AltTekstRad({
  image,
  initialValue,
  onSave,
}: {
  image: ProductImageWithProductRow;
  initialValue: string;
  onSave: (newAlt: string) => Promise<void>;
}) {
  const [state, setState] = useState<RowState>({ value: initialValue, saving: false, saved: false, error: null });
  const dirty = state.value.trim() !== initialValue.trim();

  // Hvis serveren oppdaterer raden (f.eks. etter at en annen rad lagrer
  // og invaliderer cachen), reset til siste server-verdi når brukeren
  // ikke har gjort endringer.
  useEffect(() => {
    if (!dirty && !state.saving) {
      setState((s) => (s.value === initialValue ? s : { ...s, value: initialValue }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialValue]);

  const handleSave = async () => {
    if (!dirty || state.saving) return;
    setState((s) => ({ ...s, saving: true, saved: false, error: null }));
    try {
      await onSave(state.value);
      setState((s) => ({ ...s, saving: false, saved: true, error: null }));
      setTimeout(() => setState((s) => ({ ...s, saved: false })), 1500);
    } catch (err) {
      setState((s) => ({ ...s, saving: false, error: err instanceof Error ? err.message : "Lagring feilet" }));
    }
  };

  const hasAlt = initialValue.trim().length > 0;

  return (
    <tr className="border-b border-slate-100 hover:bg-slate-50/50" data-testid={`row-image-${image.id}`}>
      <td className="px-3 py-2 align-middle">
        <div
          className="w-14 h-14 rounded border border-slate-200 bg-slate-100 bg-center bg-cover"
          style={{ backgroundImage: image.url ? `url(${image.url})` : undefined }}
          data-testid={`thumb-image-${image.id}`}
        />
      </td>
      <td className="px-3 py-2 align-middle">
        <div className="text-[13px] font-medium text-slate-900 truncate max-w-[220px]" title={image.productName} data-testid={`text-product-${image.id}`}>
          {image.productName}
        </div>
        <div className="text-[11px] text-slate-500 truncate max-w-[220px]" title={image.productSlug}>
          /{image.productSlug}
          {image.isPrimary && <span className="ml-2 inline-block text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">PRIMÆR</span>}
        </div>
      </td>
      <td className="px-3 py-2 align-middle">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={state.value}
            placeholder={hasAlt ? "" : "Mangler alt-tekst — beskriv bildet"}
            onChange={(e) => setState((s) => ({ ...s, value: e.target.value, saved: false, error: null }))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleSave();
              }
            }}
            maxLength={500}
            className={`flex-1 text-[13px] border rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-1 ${
              hasAlt ? "border-slate-200 focus:ring-violet-500" : "border-amber-300 bg-amber-50/30 focus:ring-amber-500"
            }`}
            data-testid={`input-alt-${image.id}`}
          />
          <button
            type="button"
            onClick={handleSave}
            disabled={!dirty || state.saving}
            className={`text-[12px] px-2.5 py-1.5 rounded-md font-medium ${
              dirty && !state.saving ? `${accent.bg} text-white` : "bg-slate-100 text-slate-400 cursor-not-allowed"
            }`}
            data-testid={`btn-save-alt-${image.id}`}
          >
            {state.saving ? "Lagrer…" : "Lagre"}
          </button>
        </div>
        {state.saved && (
          <div className="text-[11px] text-emerald-600 mt-1" data-testid={`status-saved-${image.id}`}>✓ Lagret</div>
        )}
        {state.error && (
          <div className="text-[11px] text-rose-600 mt-1" data-testid={`status-error-${image.id}`}>{state.error}</div>
        )}
      </td>
    </tr>
  );
}

export default function AltTekstKatalog() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const [missingOnly, setMissingOnly] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  // Pagination — vi sider opp i bolker så DOM-noder ikke vokser ut av kontroll
  // for store kataloger (review-fix på Task #1589).
  const PAGE_SIZE = 200;
  const [page, setPage] = useState(0);

  // Debounce søke-input slik at vi ikke fyrer en query per tastetrykk.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Reset til side 0 når filter/søk endres så vi ikke ender på en tom side.
  useEffect(() => {
    setPage(0);
  }, [missingOnly, search]);

  const dataQ = useAllProductImages({
    missingAltOnly: missingOnly,
    search,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  });
  const updateMut = useUpdateAnyProductImageAlt();

  const images = dataQ.data?.images ?? [];
  const coverage = dataQ.data?.coverage ?? { total: 0, withAlt: 0, missing: 0 };
  const coveragePct = coverage.total > 0 ? Math.round((coverage.withAlt / coverage.total) * 100) : 0;
  const pageInfo = dataQ.data?.page;
  const hasNextPage = (pageInfo?.returned ?? 0) >= PAGE_SIZE;
  const hasPrevPage = page > 0;

  const groupedByProduct = useMemo(() => {
    const groups = new Map<string, { name: string; slug: string; rows: ProductImageWithProductRow[] }>();
    for (const img of images) {
      const g = groups.get(img.productId);
      if (g) g.rows.push(img);
      else groups.set(img.productId, { name: img.productName, slug: img.productSlug, rows: [img] });
    }
    return Array.from(groups.values());
  }, [images]);

  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Alt-tekster (katalog)"]}
      pageTitle="Alt-tekster for hele katalogen"
      pageSubtitle="Bulk-rediger alt-tekster på tvers av alle produkter — filtrer på manglende, søk på produktnavn, og lagre rad for rad."
      nav={innholdNav("alt-tekst")}
      accent={accent}
      headerActions={
        <button
          type="button"
          onClick={goto("media")}
          className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
          data-testid="btn-go-media"
        >
          Til mediebibliotek
        </button>
      }
    >
      <div className="grid grid-cols-12 gap-4">
        <KpiCard
          label="SEO-DEKNING"
          value={`${coverage.withAlt} / ${coverage.total}`}
          sub={`${coveragePct} % av produktbildene har alt-tekst`}
          accent={accent}
          testId="kpi-coverage"
        />
        <KpiCard
          label="MANGLER ALT-TEKST"
          value={`${coverage.missing}`}
          sub={coverage.missing === 0 ? "Hele katalogen er dekket — bra jobbet." : "Bilder som krever oppfølging for SEO og tilgjengelighet."}
          accent={accent}
          testId="kpi-missing"
          deltaTone={coverage.missing === 0 ? "up" : "down"}
        />
        <KpiCard
          label="VISES NÅ"
          value={`${images.length}`}
          sub={
            hasNextPage || hasPrevPage
              ? `Side ${page + 1} (${PAGE_SIZE} pr. side) — bla nederst for flere.`
              : missingOnly
                ? "Filtrert på 'mangler alt-tekst'."
                : "Alle bilder i katalogen."
          }
          accent={accent}
          testId="kpi-shown"
        />
      </div>

      <Card
        title="Produktbilder"
        subtitle={dataQ.isSuccess ? `${images.length} bilder vist — gruppert per produkt` : "Henter katalogen…"}
        action={
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-[12px] text-slate-600 select-none">
              <input
                type="checkbox"
                checked={missingOnly}
                onChange={(e) => setMissingOnly(e.target.checked)}
                className="accent-violet-500"
                data-testid="toggle-missing-only"
              />
              Kun uten alt-tekst
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="Søk på produktnavn…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="text-[12px] border border-slate-200 rounded-md pl-7 pr-3 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid="input-search-product"
              />
              <span className="absolute left-2 top-1.5 text-slate-400 text-[11px]">⌕</span>
            </div>
          </div>
        }
      >
        {dataQ.isLoading && <StateNote testId="state-loading">Henter produktbilder…</StateNote>}
        {dataQ.isError && (
          <StateNote testId="state-error">Kunne ikke hente produktbilder: {String((dataQ.error as Error).message)}</StateNote>
        )}
        {dataQ.isSuccess && images.length === 0 && (
          <StateNote testId="state-empty">
            {missingOnly
              ? "Ingen bilder mangler alt-tekst i dette utvalget."
              : search
                ? `Ingen produktbilder matcher "${search}".`
                : "Ingen produktbilder funnet."}
          </StateNote>
        )}
        {dataQ.isSuccess && images.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="px-3 py-2 w-16">Bilde</th>
                  <th className="px-3 py-2 w-[260px]">Produkt</th>
                  <th className="px-3 py-2">Alt-tekst</th>
                </tr>
              </thead>
              <tbody>
                {groupedByProduct.map((g) => (
                  <Fragment key={`group-${g.slug}`}>
                    <tr className="bg-slate-50">
                      <td colSpan={3} className="px-3 py-1.5 text-[11px] font-semibold text-slate-600 uppercase tracking-wider" data-testid={`group-${g.slug}`}>
                        {g.name} <span className="text-slate-400 font-normal normal-case">— {g.rows.length} bilde{g.rows.length === 1 ? "" : "r"}</span>
                      </td>
                    </tr>
                    {g.rows.map((img) => (
                      <AltTekstRad
                        key={img.id}
                        image={img}
                        initialValue={img.alt ?? ""}
                        onSave={async (newAlt) => {
                          await updateMut.mutateAsync({
                            productId: img.productId,
                            imageId: img.id,
                            alt: newAlt.trim().length === 0 ? null : newAlt.trim(),
                          });
                        }}
                      />
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
            {(hasPrevPage || hasNextPage) && (
              <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={!hasPrevPage}
                  className={`text-[12px] px-3 py-1.5 rounded-md border ${
                    hasPrevPage ? "border-slate-200 hover:bg-slate-50" : "border-slate-100 text-slate-300 cursor-not-allowed"
                  }`}
                  data-testid="btn-page-prev"
                >
                  ← Forrige side
                </button>
                <span className="text-[11px] text-slate-500" data-testid="text-page-info">
                  Side {page + 1} — viser {images.length} bilder (rader {page * PAGE_SIZE + 1}–{page * PAGE_SIZE + images.length})
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={!hasNextPage}
                  className={`text-[12px] px-3 py-1.5 rounded-md border ${
                    hasNextPage ? "border-slate-200 hover:bg-slate-50" : "border-slate-100 text-slate-300 cursor-not-allowed"
                  }`}
                  data-testid="btn-page-next"
                >
                  Neste side →
                </button>
              </div>
            )}
          </div>
        )}
      </Card>
    </NerveShell>
  );
}
