import { Fragment, useMemo, useState, useEffect } from "react";
import { NerveShell, KpiCard, Card, ACCENTS, innholdNav, useNerveNavSelect } from "../shared/_shell";
import { useAllProductImages, useUpdateAnyProductImageAlt, type ProductImageWithProductRow } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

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
  selected,
  onToggleSelect,
  bulkBusy,
  onSave,
}: {
  image: ProductImageWithProductRow;
  initialValue: string;
  selected: boolean;
  onToggleSelect: (next: boolean) => void;
  bulkBusy: boolean;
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
    <tr className={`border-b border-slate-100 hover:bg-slate-50/50 ${selected ? "bg-violet-50/40" : ""}`} data-testid={`row-image-${image.id}`}>
      <td className="px-3 py-2 align-middle">
        <input
          type="checkbox"
          checked={selected}
          disabled={bulkBusy}
          onChange={(e) => onToggleSelect(e.target.checked)}
          className="accent-violet-500"
          data-testid={`checkbox-image-${image.id}`}
          aria-label={`Velg bilde for ${image.productName}`}
        />
      </td>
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

  // Task #2190 — nullstill valg ved filter/side-bytte for å unngå at en
  // bulk-handling treffer rader som ikke lenger er synlige.
  useEffect(() => {
    setSelected(new Set());
  }, [missingOnly, search, page]);

  const dataQ = useAllProductImages({
    missingAltOnly: missingOnly,
    search,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  });
  const updateMut = useUpdateAnyProductImageAlt();
  const { toast } = useToast();

  // Task #2190 — bulk-redigering. Multi-select + AI-foreslå/lagre i sekvens
  // for valgte bilder, slik at admin slipper å gå rad for rad gjennom store
  // utvalg uten alt-tekst.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number; failed: number } | null>(null);
  const bulkBusy = bulkProgress !== null;
  const toggleSelect = (imageId: string, next: boolean) => {
    setSelected((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(imageId);
      else copy.delete(imageId);
      return copy;
    });
  };
  const clearSelection = () => setSelected(new Set());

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

  // Task #2190 — per-gruppe og total "velg alle". Returnerer både
  // antall valgte i gruppen og en toggler. Visning bruker dette til å
  // vise checked/indeterminate-tilstand i UI-en.
  const allVisibleSelected = images.length > 0 && images.every((img) => selected.has(img.id));
  const toggleAllVisible = (next: boolean) => {
    setSelected((prev) => {
      if (next) {
        const copy = new Set(prev);
        for (const img of images) copy.add(img.id);
        return copy;
      }
      const copy = new Set(prev);
      for (const img of images) copy.delete(img.id);
      return copy;
    });
  };

  // Bulk-AI: hent forslag fra serveren for hvert valgte bilde, og lagre
  // forslaget. Vi prosesserer sekvensielt for å unngå å hamre AI-API-et og
  // for at progressen skal være forutsigbar. Feil på enkeltbilder
  // stopper ikke resten — vi teller dem og rapporterer i toast.
  const runBulkAiSuggest = async () => {
    const ids = Array.from(selected);
    const targets = images.filter((img) => ids.includes(img.id));
    if (targets.length === 0) return;
    setBulkProgress({ done: 0, total: targets.length, failed: 0 });
    let done = 0;
    let failed = 0;
    for (const img of targets) {
      try {
        const res = await apiRequest("POST", `/api/admin/products/${img.productId}/images/${img.id}/suggest-alt`);
        const json = (await res.json()) as { alt?: string };
        const alt = (json.alt ?? "").trim();
        if (!alt) throw new Error("Tomt forslag fra AI");
        await updateMut.mutateAsync({ productId: img.productId, imageId: img.id, alt });
      } catch {
        failed += 1;
      }
      done += 1;
      setBulkProgress({ done, total: targets.length, failed });
    }
    setBulkProgress(null);
    clearSelection();
    toast({
      title: failed === 0 ? "Bulk-AI fullført" : "Bulk-AI fullført med feil",
      description:
        failed === 0
          ? `Genererte og lagret alt-tekst for ${done} bilder.`
          : `${done - failed} bilder oppdatert, ${failed} feilet.`,
      variant: failed === 0 ? "default" : "destructive",
    });
  };

  // Bulk-tøm: nullstiller alt-tekst på valgte bilder. Brukbart når man har
  // generert dårlige tekster og vil starte friskt.
  const runBulkClear = async () => {
    const ids = Array.from(selected);
    const targets = images.filter((img) => ids.includes(img.id));
    if (targets.length === 0) return;
    if (!window.confirm(`Tøm alt-tekst på ${targets.length} bilder?`)) return;
    setBulkProgress({ done: 0, total: targets.length, failed: 0 });
    let done = 0;
    let failed = 0;
    for (const img of targets) {
      try {
        await updateMut.mutateAsync({ productId: img.productId, imageId: img.id, alt: null });
      } catch {
        failed += 1;
      }
      done += 1;
      setBulkProgress({ done, total: targets.length, failed });
    }
    setBulkProgress(null);
    clearSelection();
    toast({
      title: failed === 0 ? "Bulk-tøm fullført" : "Bulk-tøm fullført med feil",
      description:
        failed === 0
          ? `Tømte alt-tekst på ${done} bilder.`
          : `${done - failed} bilder tømt, ${failed} feilet.`,
      variant: failed === 0 ? "default" : "destructive",
    });
  };

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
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
        {(selected.size > 0 || bulkBusy) && (
          <div
            className="sticky top-2 z-10 mb-3 flex items-center justify-between gap-3 rounded-md border border-violet-200 bg-violet-50/90 px-3 py-2 backdrop-blur"
            data-testid="bulk-action-bar"
          >
            <div className="text-[12px] text-violet-900" data-testid="text-bulk-selection">
              {bulkBusy ? (
                <>
                  Behandler {bulkProgress?.done ?? 0} / {bulkProgress?.total ?? 0}
                  {bulkProgress && bulkProgress.failed > 0 ? ` (${bulkProgress.failed} feilet)` : ""}…
                </>
              ) : (
                <>
                  <span className="font-semibold">{selected.size}</span> bilde{selected.size === 1 ? "" : "r"} valgt
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={runBulkAiSuggest}
                disabled={bulkBusy || selected.size === 0}
                className={`text-[12px] px-3 py-1.5 rounded-md font-medium ${
                  bulkBusy || selected.size === 0 ? "bg-slate-100 text-slate-400 cursor-not-allowed" : `${accent.bg} text-white`
                }`}
                data-testid="btn-bulk-ai-suggest"
              >
                {bulkBusy ? "Behandler…" : "AI-foreslå og lagre"}
              </button>
              <button
                type="button"
                onClick={runBulkClear}
                disabled={bulkBusy || selected.size === 0}
                className={`text-[12px] px-3 py-1.5 rounded-md border ${
                  bulkBusy || selected.size === 0 ? "border-slate-100 text-slate-300 cursor-not-allowed" : "border-rose-200 text-rose-700 hover:bg-rose-50"
                }`}
                data-testid="btn-bulk-clear"
              >
                Tøm alt-tekst
              </button>
              <button
                type="button"
                onClick={clearSelection}
                disabled={bulkBusy}
                className="text-[12px] px-2.5 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50"
                data-testid="btn-bulk-cancel"
              >
                Avbryt valg
              </button>
            </div>
          </div>
        )}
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
                  <th className="px-3 py-2 w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      disabled={bulkBusy || images.length === 0}
                      onChange={(e) => toggleAllVisible(e.target.checked)}
                      className="accent-violet-500"
                      data-testid="checkbox-select-all"
                      aria-label="Velg alle bilder på siden"
                    />
                  </th>
                  <th className="px-3 py-2 w-16">Bilde</th>
                  <th className="px-3 py-2 w-[260px]">Produkt</th>
                  <th className="px-3 py-2">Alt-tekst</th>
                </tr>
              </thead>
              <tbody>
                {groupedByProduct.map((g) => {
                  const groupAllSelected = g.rows.every((img) => selected.has(img.id));
                  const toggleGroup = (next: boolean) => {
                    setSelected((prev) => {
                      const copy = new Set(prev);
                      for (const img of g.rows) {
                        if (next) copy.add(img.id);
                        else copy.delete(img.id);
                      }
                      return copy;
                    });
                  };
                  return (
                    <Fragment key={`group-${g.slug}`}>
                      <tr className="bg-slate-50">
                        <td className="px-3 py-1.5">
                          <input
                            type="checkbox"
                            checked={groupAllSelected}
                            disabled={bulkBusy}
                            onChange={(e) => toggleGroup(e.target.checked)}
                            className="accent-violet-500"
                            data-testid={`checkbox-group-${g.slug}`}
                            aria-label={`Velg alle bilder for ${g.name}`}
                          />
                        </td>
                        <td colSpan={3} className="px-3 py-1.5 text-[11px] font-semibold text-slate-600 uppercase tracking-wider" data-testid={`group-${g.slug}`}>
                          {g.name} <span className="text-slate-400 font-normal normal-case">— {g.rows.length} bilde{g.rows.length === 1 ? "" : "r"}</span>
                        </td>
                      </tr>
                      {g.rows.map((img) => (
                        <AltTekstRad
                          key={img.id}
                          image={img}
                          initialValue={img.alt ?? ""}
                          selected={selected.has(img.id)}
                          onToggleSelect={(next) => toggleSelect(img.id, next)}
                          bulkBusy={bulkBusy}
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
                  );
                })}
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
