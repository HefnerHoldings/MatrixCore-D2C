import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { AdminEmptyState } from "./_states";
import { ProduktDetaljDrawerOverlay, ProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { useProducts, useProductStats, formatRelative, useGenerateMissingProductAlts, type ProductRow } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { formatProductPrice } from "@/lib/format";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;

const nav = nettbutikkNav("prod");

const GRADIENTS = [
  "from-amber-200 to-amber-500",
  "from-orange-200 to-orange-600",
  "from-rose-200 to-rose-500",
  "from-yellow-200 to-yellow-500",
  "from-sky-200 to-sky-500",
  "from-amber-100 to-rose-400",
  "from-amber-300 to-amber-700",
  "from-slate-200 to-slate-500",
];

function gradientFor(slug: string): string {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length];
}

function initialsFor(name: string): string {
  return name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "P";
}

function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" {
  if (s === "active") return "ok";
  if (s === "draft") return "warn";
  if (s === "archived") return "crit";
  return "neutral";
}

function statusText(s: string): string {
  if (s === "active") return "Aktiv";
  if (s === "draft") return "Utkast";
  if (s === "archived") return "Utgått";
  return s;
}

// Task #1101 + #1187 + #1882 — `basePriceOre` lagres i mindre enhet (øre) av
// store-importen, og `currency` er nå NOT NULL DEFAULT 'NOK'. Vi delegerer
// til den felles `formatProductPrice`-helperen som bruker Intl.NumberFormat
// med valutaen fra raden (NOK kun som fallback når `currency` faktisk er
// null). Tom pris vises som "—" slik at uimporterte produkter er tydelige.
const formatPrice = formatProductPrice;

type SortMode = "updated" | "price-asc" | "price-desc";
type AltFilter = "all" | "missing";

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

export default function Produkter() {
  const { t } = useTranslation();
  const [missingImageOnly, setMissingImageOnly] = useState(false);
  // Task #1424 — Sender `missingImage`-flagget til hook-en så backend
  // returnerer kun bildeløse produkter (kan være flere enn de første 100
  // ved overskridende katalog). Telleren leses fra `stats.missingImages`.
  const productsQ = useProducts({ limit: 100, missingImage: missingImageOnly });
  const statsQ = useProductStats();

  const all = productsQ.data || [];
  const stats = statsQ.data;
  const [sortMode, setSortMode] = useState<SortMode>("updated");
  // Task #1702 — filter "kun produkter med manglende alt-tekst" lar
  // admin prioritere alt-tekst-gjelden uten å bla gjennom hele katalogen.
  const [altFilter, setAltFilter] = useState<AltFilter>("all");
  // Task #1171 — status-chip-filter (Alle/Aktive/Utkast/Utgått).
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "draft" | "archived">("all");
  // Task #1173 — paginert visning av katalogen ("Vis flere"-knapp).
  const PAGE_SIZE = 16;
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);
  const { toast } = useToast();
  const generateAlts = useGenerateMissingProductAlts();
  // Task #1702 — pr.-produkt pending-state slik at flere kvikk-batcher
  // kan kjøre samtidig uten å skjule fremdriften for hver enkelt rad.
  const [batchPending, setBatchPending] = useState<Record<string, boolean>>({});

  const totalMissingAlt = useMemo(
    () => all.reduce((sum, p) => sum + (p.missingAltCount ?? 0), 0),
    [all],
  );

  async function handleQuickBatch(productId: string, productName: string, missing: number) {
    if (batchPending[productId]) return;
    setBatchPending((prev) => ({ ...prev, [productId]: true }));
    try {
      const result = await generateAlts.mutateAsync({ productId });
      const desc = `${result.done} oppdatert${result.failed > 0 ? `, ${result.failed} feilet` : ""} av ${result.total} bilder.`;
      toast({
        title: `Alt-tekst-batch fullført for ${productName}`,
        description: desc,
        variant: result.failed > 0 && result.done === 0 ? "destructive" : undefined,
      });
    } catch (err) {
      toast({
        title: `Kunne ikke generere alt-tekst for ${productName}`,
        description: err instanceof Error ? err.message : `Prøv igjen senere (${missing} bilder gjenstår).`,
        variant: "destructive",
      });
    } finally {
      setBatchPending((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
    }
  }

  // Task #1101 — sortering på pris. Produkter uten basePrice plasseres
  // alltid sist (uavhengig av retning) slik at den importerte katalogen
  // er sammenligningsbar.
  // Task #1171 + #1702 — kombinerer status-filter (Alle/Aktive/Utkast/Utgått)
  // og alt-tekst-mangel-filter i samme pipeline (AND).
  const filtered = useMemo(() => {
    let rows: ProductRow[] = all;
    if (statusFilter !== "all") {
      rows = rows.filter((p) => p.status === statusFilter);
    }
    if (altFilter === "missing") {
      rows = rows.filter((p) => (p.missingAltCount ?? 0) > 0);
    }
    return rows;
  }, [all, statusFilter, altFilter]);
  // Task #357 — `?focus=<slug>` fra Salgs-dashbordet auto-åpner drawer for
  // matchende produkt og scroller raden i view. Cleant opp etter første
  // håndtering så reload ikke åpner igjen.
  const [focusSlug, setFocusSlug] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("focus");
  });
  const handledFocusRef = useRef<string | null>(null);

  const sorted = useMemo(() => {
    const copy = [...filtered];
    if (sortMode === "updated") {
      copy.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } else {
      const dir = sortMode === "price-asc" ? 1 : -1;
      copy.sort((a, b) => {
        const av = a.basePriceOre;
        const bv = b.basePriceOre;
        if (av === null || av === undefined) return bv === null || bv === undefined ? 0 : 1;
        if (bv === null || bv === undefined) return -1;
        return (av - bv) * dir;
      });
    }
    return copy;
  }, [filtered, sortMode]);
  // Task #1173 + #357 — paginert vindu, og hvis `?focus=<slug>` peker på et
  // produkt utenfor vinduet prepender vi det så drawer/scroll-håndteringen
  // alltid finner raden.
  const visible = useMemo(() => {
    const top = sorted.slice(0, visibleCount);
    if (focusSlug) {
      const focused = sorted.find((p) => p.slug === focusSlug);
      if (focused && !top.some((p) => p.id === focused.id)) {
        return [focused, ...top];
      }
    }
    return top;
  }, [sorted, visibleCount, focusSlug]);
  const hasMore = sorted.length > sorted.slice(0, visibleCount).length;

  const filterChips: { label: string; value: "all" | "active" | "draft" | "archived" }[] = [
    { label: "Alle", value: "all" },
    { label: "Aktive", value: "active" },
    { label: "Utkast", value: "draft" },
    { label: "Utgått", value: "archived" },
  ];

  const productsMissingAlt = useMemo(
    () => all.filter((p) => (p.missingAltCount ?? 0) > 0).length,
    [all],
  );

  const recentlyUpdated = useMemo(() => {
    const sorted = [...filtered].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return sorted.slice(0, 5);
  }, [filtered]);

  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    const p = all.find((x: ProductRow) => x.id === id);
    if (!p) return null;
    return { id: p.id, navn: p.name, sku: p.slug, pris: formatPrice(p.basePriceOre, p.currency), lager: statusText(p.status), initialer: initialsFor(p.name), grad: gradientFor(p.slug), basePrice: p.basePriceOre, currency: p.currency, marginPct: p.marginPct, costPriceOre: p.costPriceOre };
  }, [all]);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  // Task #357 — håndter `?focus=<slug>` så snart produktlisten er lastet:
  // åpne drawer, scroll raden i view, og fjern `focus`/`from`/`name` fra
  // URL-en (uten å rote med `?produkt=` som useOverlayParam eier).
  useEffect(() => {
    if (!focusSlug) return;
    if (handledFocusRef.current === focusSlug) return;
    if (productsQ.isLoading) return;
    const target = all.find((p) => p.slug === focusSlug);
    if (!target) {
      if (productsQ.isSuccess) {
        handledFocusRef.current = focusSlug;
        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          url.searchParams.delete("focus");
          url.searchParams.delete("from");
          url.searchParams.delete("name");
          window.history.replaceState(window.history.state, "", url.toString());
        }
        setFocusSlug(null);
      }
      return;
    }
    handledFocusRef.current = focusSlug;
    // Rydd `?focus`/`from`/`name` FØR vi åpner drawer-en, slik at history-
    // entry-en useOverlayParam pusher (?produkt=<id>) — og dens back-target
    // — begge er rene. Ellers ville close kalt history.back() og dratt oss
    // tilbake til en URL med ?focus=... som ville auto-åpnet drawer-en på
    // nytt.
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("focus");
      url.searchParams.delete("from");
      url.searchParams.delete("name");
      window.history.replaceState(window.history.state, "", url.toString());
    }
    setValgtProdukt(
      {
        id: target.id,
        navn: target.name,
        sku: target.slug,
        pris: formatPrice(target.basePriceOre, target.currency),
        lager: statusText(target.status),
        initialer: initialsFor(target.name),
        grad: gradientFor(target.slug),
      },
      target.id,
    );
    if (typeof window !== "undefined") {
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-testid="card-produkt-${target.id}"]`);
        if (el && "scrollIntoView" in el) {
          (el as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }
    setFocusSlug(null);
  }, [focusSlug, productsQ.isLoading, productsQ.isSuccess, all, setValgtProdukt]);

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Produkter"]}
      pageTitle={"Produkter"}
      pageSubtitle={stats ? `${stats.total} produkter i katalogen` : "Henter katalog…"}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-importer">↧ Importer CSV</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-nytt-produkt">+ Nytt produkt</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{"Produkter"}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? t("produkter.statsSummary", { total: stats.total, active: stats.active, draft: stats.draft, archived: stats.archived }) : "Henter statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={"Produkter"} value={stats ? String(stats.total) : "—"} sub={"i katalogen"} delta={stats ? t("produkter.activePublisert", { count: stats.active }) : "henter…"} deltaTone={stats ? "up" : "neutral"} icon="▣" />
        <KpiCard accent={accent} label="AKTIVE" value={stats ? String(stats.active) : "—"} sub="publisert" delta={stats && stats.total ? `${Math.round((stats.active / stats.total) * 100)}% av katalog` : ""} deltaTone="up" icon="●" />
        <KpiCard accent={accent} label="UTKAST" value={stats ? String(stats.draft) : "—"} sub="venter publisering" delta={stats && stats.draft > 0 ? "krever oppfølging" : "ingen utkast"} deltaTone={stats && stats.draft > 0 ? "neutral" : "up"} icon="✎" />
        <KpiCard accent={accent} label={"UTGÅTT"} value={stats ? String(stats.archived) : "—"} sub="ute av sortiment" delta={stats && stats.archived > 0 ? "arkivert" : "ingen arkiverte"} deltaTone="neutral" icon="◯" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "PRODUKT-FORSLAG",
            text: statsQ.isError ? "Produktstatistikk utilgjengelig" : (statsQ.isSuccess ? (stats!.draft > 0 ? `${stats!.draft} produkter venter publisering` : "Ingen utkast — katalog er oppdatert") : "Henter katalogdata…"),
            sub: statsQ.isError ? `Feil: ${(statsQ.error as Error).message}` : "Gå gjennom utkast og publiser klare produkter for å øke synlighet.", onClick: goto("rapport"), testId: "ai-prod-0" },
          { tone: "advarsel", label: "INNHOLD",
            text: statsQ.isError ? "Innholdsstatus utilgjengelig" : (statsQ.isSuccess ? (stats!.total > 0 ? `Sjekk at alle ${stats!.active} aktive produkter har bilde og beskrivelse` : "Ingen produkter ennå") : "Henter katalogdata…"),
            sub: statsQ.isError ? `Feil: ${(statsQ.error as Error).message}` : "Manglende innhold reduserer konverteringsrate på produktsiden.", onClick: goto("prod"), testId: "ai-prod-1" },
        ]}
      />

      <Card title="Katalog" subtitle={all.length ? (statusFilter === "all" ? `Viser ${visible.length} av ${all.length} produkter${hasMore ? " — last flere nederst" : ""}` : `Viser ${visible.length} av ${filtered.length} (filter: ${filterChips.find(c => c.value === statusFilter)?.label})${hasMore ? " — last flere nederst" : ""}`) : "Henter…"} className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="flex items-center border border-slate-200 rounded-md px-2 py-1 text-[11px] text-slate-500">
              <span className="mr-1.5">⌕</span>
              <input
                className="outline-none w-40 placeholder:text-slate-400"
                placeholder={"Søk navn eller slug…"}
                data-testid="input-sok-produkt"
              />
            </div>
            <div className="flex gap-1.5">
              {/* Task #1171 — status-chip-filter (Alle/Aktive/Utkast/Utgått). */}
              {filterChips.map((c) => {
                const isActive = statusFilter === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setStatusFilter(c.value)}
                    aria-pressed={isActive}
                    className={`text-[11px] px-2.5 py-1 rounded-full border ${isActive ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                    data-testid={`chip-status-${c.label.toLowerCase()}`}
                  >
                    {c.label}
                  </button>
                );
              })}
              {/* Task #1424 — Filterchip for produkter uten bilder med
                  teller fra `stats.missingImages`. Toggler refetch via
                  `missingImage`-query-paramet på `/api/admin/products`. */}
              <button
                type="button"
                onClick={() => setMissingImageOnly((v) => !v)}
                className={`text-[11px] px-2.5 py-1 rounded-full border inline-flex items-center gap-1 ${missingImageOnly ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid="chip-missing-image"
                aria-pressed={missingImageOnly}
              >
                <span>Mangler bilde</span>
                {stats && (
                  <span
                    className={`text-[10px] tabular-nums px-1 rounded ${missingImageOnly ? "bg-white/60" : "bg-slate-100 text-slate-600"}`}
                    data-testid="count-missing-image"
                  >
                    {stats.missingImages}
                  </span>
                )}
              </button>
            </div>
            {/* Task #1702 — kvikk-filter "kun produkter som mangler
                alt-tekst" lar admin prioritere ryddingen. Disabled når
                hele katalogen er ferdig så toggle ikke lurer brukeren. */}
            <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-200">
              <button
                type="button"
                onClick={() => setAltFilter((m) => (m === "missing" ? "all" : "missing"))}
                disabled={productsMissingAlt === 0 && altFilter === "all"}
                className={`text-[11px] px-2.5 py-1 rounded-full border flex items-center gap-1 ${
                  altFilter === "missing"
                    ? "bg-amber-100 text-amber-800 border-amber-300"
                    : "border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-transparent"
                }`}
                data-testid="chip-filter-missing-alt"
                title={
                  productsMissingAlt === 0
                    ? "Alle produkter har alt-tekst på alle bilder"
                    : `${productsMissingAlt} produkter med totalt ${totalMissingAlt} bilder uten alt-tekst`
                }
              >
                <span>Mangler alt-tekst</span>
                {productsMissingAlt > 0 && (
                  <span
                    className="text-[10px] bg-amber-500 text-white rounded-full px-1.5 py-px font-semibold"
                    data-testid="badge-missing-alt-products-count"
                  >
                    {productsMissingAlt}
                  </span>
                )}
              </button>
            </div>
            <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-200">
              <span className="text-[10px] uppercase tracking-wide text-slate-400 mr-1">Sortér</span>
              {([
                { key: "updated", label: "Sist endret" },
                { key: "price-asc", label: "Pris ↑" },
                { key: "price-desc", label: "Pris ↓" },
              ] as { key: SortMode; label: string }[]).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSortMode(opt.key)}
                  className={`text-[11px] px-2.5 py-1 rounded-full border ${sortMode === opt.key ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                  data-testid={`chip-sort-${opt.key}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        }
      >
        {productsQ.isLoading && <StateNote testId="state-prod-loading">Henter produktkatalog…</StateNote>}
        {productsQ.error && <StateNote testId="state-prod-error">Kunne ikke hente produkter: {String((productsQ.error as Error).message)}</StateNote>}
        {!productsQ.isLoading && !productsQ.error && visible.length === 0 && (
          <AdminEmptyState />
        )}
        {visible.length > 0 && (
          <div className="grid grid-cols-4 gap-3">
            {visible.map((p) => {
              const init = initialsFor(p.name);
              const grad = gradientFor(p.slug);
              const missingAlt = p.missingAltCount ?? 0;
              const totalImages = p.imageCount ?? 0;
              const pending = batchPending[p.id] === true;
              const openDrawer = () =>
                setValgtProdukt(
                  { id: p.id, navn: p.name, sku: p.slug, pris: formatPrice(p.basePriceOre, p.currency), lager: statusText(p.status), initialer: init, grad, basePrice: p.basePriceOre, currency: p.currency, marginPct: p.marginPct, costPriceOre: p.costPriceOre },
                  p.id,
                );
              return (
                // Task #1702 — endret fra <button> til <div role="button">
                // for å kunne nøste en kvikk-handlings-knapp inni kortet
                // uten å bryte HTML-validering (button-i-button er
                // ulovlig). Tastatur-aktivering bevart via Enter/Space.
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  onClick={openDrawer}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDrawer();
                    }
                  }}
                  className="relative text-left border border-slate-200 rounded-md p-3 hover:border-slate-300 transition bg-white cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-300"
                  data-testid={`card-produkt-${p.id}`}
                >
                  <div className={`relative w-full aspect-square rounded-md bg-gradient-to-br ${grad} grid place-items-center mb-3 overflow-hidden`}>
                    {p.primaryImageUrl ? (
                      <img
                        src={p.primaryImageUrl}
                        alt={p.name}
                        loading="lazy"
                        className="absolute inset-0 w-full h-full object-cover"
                        data-testid={`img-produkt-${p.id}`}
                      />
                    ) : (
                      <>
                        <span className="text-white text-2xl font-bold tracking-tight drop-shadow-sm">{init}</span>
                        <span
                          className="absolute bottom-1 right-1 text-[9px] uppercase tracking-wider bg-white/90 text-slate-600 rounded px-1.5 py-0.5 font-semibold"
                          data-testid={`badge-no-image-${p.id}`}
                        >
                          Mangler bilde
                        </span>
                      </>
                    )}
                    {/* Task #1702 — alt-tekst-gjeld vises som badge på
                        produktbildet slik at admin ser hvilke produkter
                        som trenger rydding uten å åpne dem. */}
                    {missingAlt > 0 && (
                      <span
                        className="absolute top-1 left-1 text-[9px] uppercase tracking-wider bg-amber-500 text-white rounded px-1.5 py-0.5 font-semibold pointer-events-none shadow-sm"
                        data-testid={`badge-missing-alt-${p.id}`}
                        title={`${missingAlt} av ${totalImages} bilder mangler alt-tekst`}
                      >
                        {missingAlt} mangler alt
                      </span>
                    )}
                  </div>
                  <div className="font-medium text-sm text-slate-800 truncate">{p.name}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">slug: {p.slug}</div>
                  <div
                    className={`mt-1.5 text-sm font-semibold ${p.basePriceOre === null || p.basePriceOre === undefined ? "text-slate-400" : "text-slate-800"}`}
                    data-testid={`text-pris-${p.id}`}
                  >
                    {formatPrice(p.basePriceOre, p.currency)}
                  </div>
                  {/* Task #1882 — Margin-tag på katalog-kort. Vises bare
                      når både base og kost er satt; "—" ellers så admin
                      ser at kost-pris mangler. */}
                  {p.marginPct !== null && p.marginPct !== undefined ? (
                    <div
                      className={`mt-0.5 text-[11px] tabular-nums font-medium ${p.marginPct < 30 ? "text-rose-600" : p.marginPct < 50 ? "text-amber-600" : "text-emerald-600"}`}
                      data-testid={`text-margin-${p.id}`}
                      title={`Margin = (basis − kost) / basis. Kost-kilde: ${p.costBasisSource}`}
                    >
                      Margin {p.marginPct.toFixed(1)}%
                    </div>
                  ) : (
                    <div className="mt-0.5 text-[11px] text-slate-400" data-testid={`text-margin-${p.id}`}>
                      Margin —
                    </div>
                  )}
                  <div className="flex items-center justify-between mt-2">
                    <div className="text-[11px] text-slate-500">{formatRelative(p.updatedAt)}</div>
                    <StatusPill tone={statusTone(p.status)}>{statusText(p.status)}</StatusPill>
                  </div>
                  {/* Task #1702 — kvikk-handling: trigger batch-generering
                      av alt-tekst direkte fra listen uten å åpne drawer.
                      stopPropagation hindrer at klikket åpner produktet. */}
                  {missingAlt > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleQuickBatch(p.id, p.name, missingAlt);
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      disabled={pending}
                      className="mt-2 w-full text-[11px] bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded px-2 py-1 font-medium disabled:opacity-60 disabled:cursor-progress"
                      data-testid={`button-generate-missing-alts-${p.id}`}
                      title={`Generer alt-tekst for ${missingAlt} bilder uten å åpne produktet`}
                    >
                      {pending ? "Genererer …" : `Generer alle som mangler (${missingAlt})`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {hasMore && (
          <div className="flex justify-center mt-4">
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className="text-[12px] border border-slate-200 rounded-md px-4 py-1.5 hover:bg-slate-50 text-slate-700"
              data-testid="btn-vis-flere-produkter"
            >
              Vis flere ({sorted.length - visible.length} igjen)
            </button>
          </div>
        )}
      </Card>

      <Card title="Sist oppdatert" subtitle="5 nyeste endringer" className="col-span-12">
        {recentlyUpdated.length === 0 && <StateNote testId="state-updated-empty">{"Ingen oppdateringer å vise."}</StateNote>}
        {recentlyUpdated.length > 0 && (
          <ul className="space-y-2.5">
            {recentlyUpdated.map((r, i) => (
              <li key={r.id} className="flex items-center gap-2.5 pb-2.5 border-b border-slate-50 last:border-0 last:pb-0" data-testid={`row-oppdatering-${i}`}>
                {r.primaryImageUrl ? (
                  <img
                    src={r.primaryImageUrl}
                    alt={r.name}
                    loading="lazy"
                    className="w-9 h-9 rounded object-cover border border-slate-100 shrink-0"
                    data-testid={`img-oppdatering-${r.id}`}
                  />
                ) : (
                  <div
                    className={`w-9 h-9 rounded bg-gradient-to-br ${gradientFor(r.slug)} grid place-items-center shrink-0`}
                    data-testid={`placeholder-oppdatering-${r.id}`}
                  >
                    <span className="text-white text-[10px] font-bold tracking-tight">{initialsFor(r.name)}</span>
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{r.name}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">slug: {r.slug} · {formatRelative(r.updatedAt)}</div>
                </div>
                <div
                  className={`text-[12px] tabular-nums ${r.basePriceOre === null || r.basePriceOre === undefined ? "text-slate-400" : "text-slate-700 font-medium"}`}
                  data-testid={`text-pris-oppdatering-${r.id}`}
                >
                  {formatPrice(r.basePriceOre, r.currency)}
                </div>
                <StatusPill tone={statusTone(r.status)}>{statusText(r.status)}</StatusPill>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </NerveShell>
    {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
    </>
  );
}
