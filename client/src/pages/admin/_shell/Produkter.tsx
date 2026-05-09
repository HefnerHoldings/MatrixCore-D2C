import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { AdminEmptyState } from "./_states";
import { ProduktDetaljDrawerOverlay, ProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import {
  useProductsCursor,
  useProductStats,
  formatRelative,
  useGenerateMissingProductAlts,
  useProductSalesLeaderboard,
  useProductInventoryPrediction,
  useProductMissingDataStats,
  useBulkUpdateProducts,
  useExportProductsCsv,
  useSavedViews,
  useCreateSavedView,
  useDeleteSavedView,
  type ProductRow,
} from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { formatProductPrice } from "@/lib/format";
import { formatOreAsKr } from "@/hooks/useAdminApi";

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
  const [sortMode, setSortMode] = useState<SortMode>("updated");
  const [altFilter, setAltFilter] = useState<AltFilter>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "draft" | "archived">("all");
  const [searchInput, setSearchInput] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState<string>("");
  // Task #1885 — Søk debouncer 250 ms slik at vi ikke fyrer cursor-kall
  // pr. tastetrykk når admin skriver inn produktnavn.
  useEffect(() => {
    const t = setTimeout(() => setSearchTerm(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Task #1885 — Server-side cursor-paginering (erstatter klient-side
  // `useProducts({limit:100})` + `slice`). Filtre (status, missingImage,
  // search) sendes til serveren så vi alltid ser hele katalogen, ikke
  // bare de første 100 radene.
  const productsQ = useProductsCursor({
    limit: 60,
    missingImage: missingImageOnly || undefined,
    status: statusFilter === "all" ? undefined : statusFilter,
    search: searchTerm || undefined,
  });
  const statsQ = useProductStats();

  // Flett alle hentede sider sammen.
  const all = useMemo<ProductRow[]>(() => {
    const pages = productsQ.data?.pages ?? [];
    return pages.flatMap((p) => p.rows);
  }, [productsQ.data]);
  const stats = statsQ.data;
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

  // Task #1885 — status og missingImage filtreres server-side via
  // useProductsCursor. altFilter er fortsatt klient-side fordi serveren
  // ikke har eget filter for det enda.
  const filtered = useMemo(() => {
    if (altFilter === "missing") {
      return all.filter((p) => (p.missingAltCount ?? 0) > 0);
    }
    return all;
  }, [all, altFilter]);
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
  // Task #1885 — Server-side cursor-paginering: alle hentede sider
  // vises; "Vis flere"-knappen henter neste side via fetchNextPage().
  const visible = sorted;
  const hasMore = productsQ.hasNextPage === true;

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

  // Task #1885 — bulk-handlinger, saved views, hotkeys, hot/slow, prediksjon, missing-data-strip.
  const leaderboardQ = useProductSalesLeaderboard(30, 5);
  const predictionQ = useProductInventoryPrediction({ horizonDays: 60 });
  const missingDataQ = useProductMissingDataStats();
  const bulkUpdate = useBulkUpdateProducts();
  const exportCsv = useExportProductsCsv();
  const [bulkAltsRunning, setBulkAltsRunning] = useState(false);
  const [bulkPercent, setBulkPercent] = useState<string>("");
  const [bulkDeltaKr, setBulkDeltaKr] = useState<string>("");
  const savedViewsQ = useSavedViews("products");
  const createView = useCreateSavedView("products");
  const deleteView = useDeleteSavedView("products");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkPriceKr, setBulkPriceKr] = useState<string>("");
  const [showSavedViews, setShowSavedViews] = useState(false);
  const [focusIdx, setFocusIdx] = useState<number>(-1);
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  function applyView(query: string) {
    try {
      const parsed = JSON.parse(query) as { statusFilter?: typeof statusFilter; sortMode?: SortMode; missingImageOnly?: boolean; altFilter?: AltFilter };
      if (parsed.statusFilter) setStatusFilter(parsed.statusFilter);
      if (parsed.sortMode) setSortMode(parsed.sortMode);
      if (typeof parsed.missingImageOnly === "boolean") setMissingImageOnly(parsed.missingImageOnly);
      if (parsed.altFilter) setAltFilter(parsed.altFilter);
    } catch { /* ignore malformed view */ }
    setShowSavedViews(false);
  }

  async function saveCurrentView() {
    const name = window.prompt("Navn på lagret visning?")?.trim();
    if (!name) return;
    const query = JSON.stringify({ statusFilter, sortMode, missingImageOnly, altFilter });
    try {
      await createView.mutateAsync({ name, query });
      setShowSavedViews(false);
      toast({ title: "Visning lagret", description: name });
    } catch (err) {
      toast({ title: "Kunne ikke lagre visning", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  async function applyBulkStatus(status: "active" | "draft" | "archived") {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    try {
      const res = await bulkUpdate.mutateAsync({ ids, status });
      toast({ title: "Bulk-oppdatering fullført", description: `${res.updated} produkter satt til ${statusText(status)}.` });
      clearSelection();
    } catch (err) {
      toast({ title: "Bulk-oppdatering feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  async function applyBulkPrice() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const kr = Number(bulkPriceKr.replace(",", "."));
    if (!Number.isFinite(kr) || kr < 0) {
      toast({ title: "Ugyldig pris", description: "Skriv pris i kroner (f.eks. 299 eller 299,50).", variant: "destructive" });
      return;
    }
    const basePriceOre = Math.round(kr * 100);
    try {
      const res = await bulkUpdate.mutateAsync({ ids, basePriceOre });
      toast({ title: "Pris oppdatert", description: `${res.updated} produkter satt til ${formatOreAsKr(basePriceOre)}.` });
      setBulkPriceKr("");
      clearSelection();
    } catch (err) {
      toast({ title: "Pris-oppdatering feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  // Task #1885 — Pris-justering i prosent (negativ = rabatt). Backend
  // beregner ny pris pr. produkt basert på `basePriceOre`-snapshot.
  async function applyBulkPercent() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const pct = Number(bulkPercent.replace(",", "."));
    if (!Number.isFinite(pct)) {
      toast({ title: "Ugyldig prosent", description: "Skriv f.eks. -10 for 10 % rabatt eller 5 for 5 % økning.", variant: "destructive" });
      return;
    }
    try {
      const res = await bulkUpdate.mutateAsync({ ids, pricePercent: pct });
      toast({ title: "Pris justert", description: `${res.updated} produkter justert med ${pct} %.` });
      setBulkPercent("");
      clearSelection();
    } catch (err) {
      toast({ title: "Pris-justering feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  // Task #1885 — Pris-justering i kroner (kan være negativt).
  async function applyBulkDelta() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const kr = Number(bulkDeltaKr.replace(",", "."));
    if (!Number.isFinite(kr) || kr === 0) {
      toast({ title: "Ugyldig delta", description: "Skriv beløp i kroner (negativt for rabatt).", variant: "destructive" });
      return;
    }
    const priceDeltaOre = Math.round(kr * 100);
    try {
      const res = await bulkUpdate.mutateAsync({ ids, priceDeltaOre });
      toast({ title: "Pris justert", description: `${res.updated} produkter justert med ${kr} kr.` });
      setBulkDeltaKr("");
      clearSelection();
    } catch (err) {
      toast({ title: "Pris-justering feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  // Task #1885 — Eksport: hvis ingen er valgt eksporteres hele
  // katalogen (capped 5000 på serveren). Trigges som nedlastet CSV.
  async function applyBulkExport() {
    const ids = Array.from(selectedIds);
    try {
      const blob = await exportCsv.mutateAsync(ids.length > 0 ? { ids } : {});
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `produkter-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ title: "Eksport klar", description: `${ids.length || "Hele"} ${ids.length ? "valgte" : "katalogen"} eksportert.` });
    } catch (err) {
      toast({ title: "Eksport feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  // Task #1885 — Bulk AI alt-tekst: kjør generator for hvert valgte
  // produkt sekvensielt (gjenbruker eksisterende per-produkt-endpoints
  // for å unngå å bygge en ny kode-sti for AI-trafikk).
  async function applyBulkGenerateAlts() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkAltsRunning(true);
    let totalDone = 0, totalFailed = 0;
    for (const productId of ids) {
      try {
        const r = await generateAlts.mutateAsync({ productId });
        totalDone += r.done;
        totalFailed += r.failed;
      } catch {
        totalFailed += 1;
      }
    }
    setBulkAltsRunning(false);
    toast({
      title: "Alt-tekst-batch fullført",
      description: `${totalDone} bilder oppdatert${totalFailed > 0 ? `, ${totalFailed} feilet` : ""} på tvers av ${ids.length} produkter.`,
      variant: totalFailed > 0 && totalDone === 0 ? "destructive" : undefined,
    });
  }

  // Task #1885 — Hurtigtaster (j/k navigerer, e åpner valgt rad,
  // n = nytt produkt, / = søk-fokus). Ignorerer tasting i input/textarea.
  useEffect(() => {
    function isTypingTarget(el: EventTarget | null): boolean {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    }
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (e.key === "j") {
        e.preventDefault();
        setFocusIdx((i) => Math.min((i < 0 ? -1 : i) + 1, visible.length - 1));
      } else if (e.key === "k") {
        e.preventDefault();
        setFocusIdx((i) => Math.max(i - 1, 0));
      } else if (e.key === "e" || e.key === "Enter") {
        if (focusIdx >= 0 && focusIdx < visible.length) {
          e.preventDefault();
          const p = visible[focusIdx];
          setValgtProdukt(
            { id: p.id, navn: p.name, sku: p.slug, pris: formatPrice(p.basePriceOre, p.currency), lager: statusText(p.status), initialer: initialsFor(p.name), grad: gradientFor(p.slug), basePrice: p.basePriceOre, currency: p.currency, marginPct: p.marginPct, costPriceOre: p.costPriceOre },
            p.id,
          );
        }
      } else if (e.key === "n") {
        e.preventDefault();
        const btn = document.querySelector('[data-testid="btn-nytt-produkt"]');
        (btn as HTMLButtonElement | null)?.focus();
      } else if (e.key === "/") {
        e.preventDefault();
        const search = document.querySelector('[data-testid="input-sok-produkt"]') as HTMLInputElement | null;
        search?.focus();
      } else if (e.key === "x" && focusIdx >= 0 && focusIdx < visible.length) {
        e.preventDefault();
        toggleSelect(visible[focusIdx].id);
      } else if (e.key === "Escape") {
        if (selectedIds.size > 0) {
          e.preventDefault();
          clearSelection();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, focusIdx, setValgtProdukt, toggleSelect, selectedIds.size, clearSelection]);

  // Task #1885 — scroll fokusert kort i view ved tastatur-navigasjon.
  useEffect(() => {
    if (focusIdx < 0 || focusIdx >= visible.length) return;
    const id = visible[focusIdx]?.id;
    if (!id) return;
    const el = document.querySelector(`[data-testid="card-produkt-${id}"]`);
    if (el && "scrollIntoView" in el) (el as HTMLElement).scrollIntoView({ block: "nearest" });
  }, [focusIdx, visible]);

  // Task #357 — håndter `?focus=<slug>` så snart produktlisten er lastet:
  // åpne drawer, scroll raden i view, og fjern `focus`/`from`/`name` fra
  // URL-en (uten å rote med `?produkt=` som useOverlayParam eier).
  useEffect(() => {
    if (!focusSlug) return;
    if (handledFocusRef.current === focusSlug) return;
    if (productsQ.isLoading) return;
    const target = all.find((p) => p.slug === focusSlug);
    if (!target) {
      // Task #1885 — Med cursor-paginering kan target ligge på en
      // senere side. Fortsett å hente neste side til vi finner det
      // eller har uttømt pagineringen, før vi gir opp og rydder URL.
      if (productsQ.hasNextPage && !productsQ.isFetchingNextPage) {
        productsQ.fetchNextPage();
        return;
      }
      if (!productsQ.hasNextPage) {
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
  }, [focusSlug, productsQ.isLoading, productsQ.isSuccess, productsQ.hasNextPage, productsQ.isFetchingNextPage, productsQ.fetchNextPage, all, setValgtProdukt]);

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
        <div className="text-[11px] text-slate-400 mt-1">Hurtigtaster: <kbd className="px-1 bg-slate-100 rounded">j</kbd>/<kbd className="px-1 bg-slate-100 rounded">k</kbd> naviger · <kbd className="px-1 bg-slate-100 rounded">e</kbd> åpne · <kbd className="px-1 bg-slate-100 rounded">x</kbd> velg · <kbd className="px-1 bg-slate-100 rounded">/</kbd> søk · <kbd className="px-1 bg-slate-100 rounded">n</kbd> nytt</div>
      </div>

      {/* Task #1885 — Missing-data-strip øverst: viser raskt hvor mye
          rydding katalogen krever (manglende bilde / beskrivelse / pris
          / alt-tekst). Skjules helt hvis alt er rent. */}
      {missingDataQ.data && (missingDataQ.data.missingImage + missingDataQ.data.missingDescription + missingDataQ.data.missingPrice + missingDataQ.data.totalMissingAltImages > 0) && (
        <div
          className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-md border border-amber-200 bg-amber-50 text-amber-900 text-[12px]"
          data-testid="strip-missing-data"
          role="status"
        >
          <span className="font-semibold uppercase tracking-wider text-[10px]">Mangler innhold</span>
          {missingDataQ.data.missingImage > 0 && (
            <button type="button" onClick={() => setMissingImageOnly(true)} className="hover:underline" data-testid="strip-missing-image">
              {missingDataQ.data.missingImage} uten bilde
            </button>
          )}
          {missingDataQ.data.missingDescription > 0 && (
            <button type="button" onClick={() => { setStatusFilter("draft"); setSearchInput(""); }} className="hover:underline" data-testid="strip-missing-description" title="Filtrér på utkast — ofte er det disse som mangler beskrivelse">
              {missingDataQ.data.missingDescription} uten beskrivelse
            </button>
          )}
          {missingDataQ.data.missingPrice > 0 && (
            <button type="button" onClick={() => { setStatusFilter("draft"); setSearchInput(""); }} className="hover:underline" data-testid="strip-missing-price" title="Filtrér på utkast — produkter uten pris er typisk uten publisering">
              {missingDataQ.data.missingPrice} uten pris
            </button>
          )}
          {missingDataQ.data.totalMissingAltImages > 0 && (
            <button type="button" onClick={() => setAltFilter("missing")} className="hover:underline" data-testid="strip-missing-alt">
              {missingDataQ.data.totalMissingAltImages} bilder uten alt-tekst ({missingDataQ.data.productsWithMissingAlt} produkter)
            </button>
          )}
        </div>
      )}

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

      {/* Task #1885 — Hot-/slow-sellers widget (siste 30 dager). */}
      <Card title="Topp- og bunn-selgere" subtitle={leaderboardQ.data ? `Siste ${leaderboardQ.data.days} dager` : "Henter…"} className="col-span-6">
        {leaderboardQ.isLoading && <StateNote testId="state-leaderboard-loading">Henter salgsdata…</StateNote>}
        {leaderboardQ.error && <StateNote testId="state-leaderboard-error">Kunne ikke hente: {(leaderboardQ.error as Error).message}</StateNote>}
        {leaderboardQ.data && (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-emerald-700 font-semibold mb-2">▲ Hot-sellers</div>
              <ul className="space-y-1.5">
                {leaderboardQ.data.hot.length === 0 && <li className="text-[12px] text-slate-400">Ingen salg i perioden.</li>}
                {leaderboardQ.data.hot.map((p, i) => (
                  <li key={`hot-${i}`} data-testid={`row-hot-${i}`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (p.productSlug) setSearchInput(p.productSlug);
                      }}
                      className="w-full flex items-center justify-between text-[12px] gap-2 hover:bg-emerald-50 rounded px-1 py-0.5 text-left"
                      title="Filtrér katalogen til dette produktet"
                      data-testid={`btn-hot-${i}`}
                    >
                      <span className="truncate text-slate-800">{p.productName}</span>
                      <span className="tabular-nums font-medium text-slate-700">{p.unitsSold} stk · {formatOreAsKr(p.revenueOre)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-rose-700 font-semibold mb-2">▼ Slow-sellers</div>
              <ul className="space-y-1.5">
                {leaderboardQ.data.slow.length === 0 && <li className="text-[12px] text-slate-400">Alle aktive produkter selger.</li>}
                {leaderboardQ.data.slow.map((p, i) => (
                  <li key={`slow-${i}`} data-testid={`row-slow-${i}`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (p.productSlug) setSearchInput(p.productSlug);
                      }}
                      className="w-full flex items-center justify-between text-[12px] gap-2 hover:bg-rose-50 rounded px-1 py-0.5 text-left"
                      title="Filtrér katalogen til dette produktet"
                      data-testid={`btn-slow-${i}`}
                    >
                      <span className="truncate text-slate-800">{p.productName}</span>
                      <span className="tabular-nums text-slate-500">{p.unitsSold} stk</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Card>

      {/* Task #1885 — Lager-prediksjon: estimert antall dager til
          tomt lager basert på snitt-salg siste 30 dager. */}
      <Card title="Lager-prediksjon" subtitle={predictionQ.data ? `${predictionQ.data.items.length} produkter under ${predictionQ.data.horizonDays} dager` : "Henter…"} className="col-span-6">
        {predictionQ.isLoading && <StateNote testId="state-prediction-loading">Beregner velocity…</StateNote>}
        {predictionQ.error && <StateNote testId="state-prediction-error">Kunne ikke hente: {(predictionQ.error as Error).message}</StateNote>}
        {predictionQ.data && predictionQ.data.items.length === 0 && (
          <div className="text-[12px] text-slate-500">Ingen produkter under prognose-horisonten — alt godt.</div>
        )}
        {predictionQ.data && predictionQ.data.items.length > 0 && (
          <ul className="space-y-1.5">
            {predictionQ.data.items.slice(0, 8).map((p) => (
              <li key={p.sku} className="flex items-center justify-between text-[12px] gap-2" data-testid={`row-prediction-${p.sku}`}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`inline-block w-1.5 h-1.5 rounded-full ${p.severity === "crit" ? "bg-rose-500" : p.severity === "warn" ? "bg-amber-500" : "bg-emerald-500"}`} aria-label={`severity: ${p.severity}`} />
                  <span className="truncate text-slate-800">{p.productName}</span>
                </div>
                <span className={`tabular-nums ${p.severity === "crit" ? "text-rose-700 font-semibold" : p.severity === "warn" ? "text-amber-700" : "text-slate-500"}`}>
                  {p.daysOfStock !== null ? `${p.daysOfStock} d igjen` : "ikke salg"} · {p.stockQuantity} stk · {p.velocityPerDay}/d
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Task #1885 — Bulk-bar vises når én eller flere produkter er valgt. */}
      {selectedIds.size > 0 && (
        <div
          className="col-span-12 sticky top-2 z-10 flex flex-wrap items-center gap-2 px-3 py-2 rounded-md border border-sky-300 bg-sky-50 text-sky-900 shadow-sm"
          data-testid="bar-bulk-actions"
          role="region"
          aria-label="Bulk-handlinger"
        >
          <span className="text-[12px] font-medium" data-testid="text-selected-count">{selectedIds.size} valgt</span>
          <button onClick={clearSelection} className="text-[11px] underline text-sky-700" data-testid="btn-clear-selection">Tøm</button>
          <span className="mx-1 h-4 w-px bg-sky-200" />
          <span className="text-[11px] uppercase tracking-wider text-sky-700">Sett status:</span>
          <button onClick={() => applyBulkStatus("active")} className="text-[11px] px-2 py-1 rounded border border-sky-300 hover:bg-white" disabled={bulkUpdate.isPending} data-testid="btn-bulk-active">Aktiv</button>
          <button onClick={() => applyBulkStatus("draft")} className="text-[11px] px-2 py-1 rounded border border-sky-300 hover:bg-white" disabled={bulkUpdate.isPending} data-testid="btn-bulk-draft">Utkast</button>
          <button onClick={() => applyBulkStatus("archived")} className="text-[11px] px-2 py-1 rounded border border-sky-300 hover:bg-white" disabled={bulkUpdate.isPending} data-testid="btn-bulk-archived">Utgått</button>
          <span className="mx-1 h-4 w-px bg-sky-200" />
          <label className="text-[11px] uppercase tracking-wider text-sky-700">Pris (kr):</label>
          <input
            type="text"
            inputMode="decimal"
            value={bulkPriceKr}
            onChange={(e) => setBulkPriceKr(e.target.value)}
            placeholder="299"
            className="text-[12px] px-2 py-1 rounded border border-sky-300 w-24 outline-none focus:ring-2 focus:ring-sky-300"
            data-testid="input-bulk-price"
          />
          <button onClick={applyBulkPrice} disabled={bulkUpdate.isPending || !bulkPriceKr.trim()} className="text-[11px] px-2 py-1 rounded bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50" data-testid="btn-bulk-apply-price">Sett pris</button>
          <span className="mx-1 h-4 w-px bg-sky-200" />
          <label className="text-[11px] uppercase tracking-wider text-sky-700">Endre %:</label>
          <input
            type="text"
            inputMode="decimal"
            value={bulkPercent}
            onChange={(e) => setBulkPercent(e.target.value)}
            placeholder="-10"
            className="text-[12px] px-2 py-1 rounded border border-sky-300 w-16 outline-none focus:ring-2 focus:ring-sky-300"
            data-testid="input-bulk-percent"
          />
          <button onClick={applyBulkPercent} disabled={bulkUpdate.isPending || !bulkPercent.trim()} className="text-[11px] px-2 py-1 rounded bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50" data-testid="btn-bulk-apply-percent">Juster %</button>
          <span className="mx-1 h-4 w-px bg-sky-200" />
          <label className="text-[11px] uppercase tracking-wider text-sky-700">±kr:</label>
          <input
            type="text"
            inputMode="decimal"
            value={bulkDeltaKr}
            onChange={(e) => setBulkDeltaKr(e.target.value)}
            placeholder="-50"
            className="text-[12px] px-2 py-1 rounded border border-sky-300 w-16 outline-none focus:ring-2 focus:ring-sky-300"
            data-testid="input-bulk-delta"
          />
          <button onClick={applyBulkDelta} disabled={bulkUpdate.isPending || !bulkDeltaKr.trim()} className="text-[11px] px-2 py-1 rounded bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50" data-testid="btn-bulk-apply-delta">Juster kr</button>
          <span className="mx-1 h-4 w-px bg-sky-200" />
          <button onClick={applyBulkExport} disabled={exportCsv.isPending} className="text-[11px] px-2 py-1 rounded border border-sky-300 hover:bg-white" data-testid="btn-bulk-export-csv" title="Last ned CSV med valgte produkter">↧ CSV</button>
          <button onClick={applyBulkGenerateAlts} disabled={bulkAltsRunning} className="text-[11px] px-2 py-1 rounded border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100" data-testid="btn-bulk-generate-alts" title="Generer manglende alt-tekst for alle valgte produkter">{bulkAltsRunning ? "AI-alt kjører…" : "AI alt-tekst"}</button>
          {bulkUpdate.isPending && <span className="text-[11px] text-sky-700">Oppdaterer…</span>}
        </div>
      )}

      <Card title="Katalog" subtitle={all.length ? (statusFilter === "all" ? `Viser ${visible.length} av ${all.length} produkter${hasMore ? " — last flere nederst" : ""}` : `Viser ${visible.length} av ${filtered.length} (filter: ${filterChips.find(c => c.value === statusFilter)?.label})${hasMore ? " — last flere nederst" : ""}`) : "Henter…"} className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="flex items-center border border-slate-200 rounded-md px-2 py-1 text-[11px] text-slate-500">
              <span className="mr-1.5">⌕</span>
              <input
                className="outline-none w-40 placeholder:text-slate-400"
                placeholder={"Søk navn eller slug…"}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                data-testid="input-sok-produkt"
              />
            </div>
            {/* Task #1885 — lagrede visninger (gjenbruker scope-mønsteret fra Ordre #1864). */}
            <div className="relative">
              <button
                onClick={() => setShowSavedViews((v) => !v)}
                className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50"
                data-testid="btn-saved-views"
                aria-haspopup="menu"
                aria-expanded={showSavedViews}
              >Lagrede visninger</button>
              {showSavedViews && (
                <div role="menu" className="absolute right-0 top-full mt-1 z-10 w-72 bg-white border border-slate-200 rounded-md shadow-lg p-2" data-testid="popover-saved-views">
                  <button
                    onClick={saveCurrentView}
                    className={`w-full text-left text-[12px] px-2 py-1 rounded ${accent.text} font-medium hover:bg-slate-50`}
                    data-testid="btn-save-view"
                  >+ Lagre nåværende</button>
                  <div className="h-px bg-slate-100 my-1" />
                  {(savedViewsQ.data?.views ?? []).length === 0 && (
                    <div className="text-[11px] text-slate-400 px-2 py-1.5" data-testid="text-no-views">Ingen lagrede visninger ennå.</div>
                  )}
                  {(savedViewsQ.data?.views ?? []).map((v) => (
                    <div key={v.id} className="flex items-center gap-1 group">
                      <button
                        onClick={() => applyView(v.query)}
                        className="flex-1 text-left text-[12px] px-2 py-1 rounded hover:bg-slate-50 truncate"
                        data-testid={`btn-apply-view-${v.id}`}
                        title={v.query}
                      >{v.name}</button>
                      <button
                        onClick={() => { if (confirm(`Slette visningen "${v.name}"?`)) deleteView.mutate(v.id); }}
                        className="text-[10px] text-slate-400 hover:text-rose-700 px-1"
                        data-testid={`btn-delete-view-${v.id}`}
                        aria-label={`Slett visning ${v.name}`}
                      >×</button>
                    </div>
                  ))}
                </div>
              )}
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
            {visible.map((p, idx) => {
              const init = initialsFor(p.name);
              const grad = gradientFor(p.slug);
              const missingAlt = p.missingAltCount ?? 0;
              const totalImages = p.imageCount ?? 0;
              const pending = batchPending[p.id] === true;
              const isSelected = selectedIds.has(p.id);
              const isFocused = idx === focusIdx;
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
                  className={`relative text-left border rounded-md p-3 transition bg-white cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-300 ${isSelected ? "border-sky-500 ring-1 ring-sky-300" : isFocused ? "border-slate-400 ring-1 ring-slate-300" : "border-slate-200 hover:border-slate-300"}`}
                  data-testid={`card-produkt-${p.id}`}
                  aria-selected={isSelected}
                >
                  {/* Task #1885 — selection-checkbox for bulk-handlinger. */}
                  <label
                    onClick={(e) => e.stopPropagation()}
                    className="absolute top-2 right-2 z-10 cursor-pointer p-1"
                    title="Velg for bulk-handling"
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(p.id)}
                      onKeyDown={(e) => e.stopPropagation()}
                      className="w-4 h-4 accent-sky-600 cursor-pointer"
                      data-testid={`checkbox-produkt-${p.id}`}
                      aria-label={`Velg ${p.name}`}
                    />
                  </label>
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
              onClick={() => productsQ.fetchNextPage()}
              disabled={productsQ.isFetchingNextPage}
              className="text-[12px] border border-slate-200 rounded-md px-4 py-1.5 hover:bg-slate-50 text-slate-700 disabled:opacity-60"
              data-testid="btn-vis-flere-produkter"
            >
              {productsQ.isFetchingNextPage ? "Henter neste side…" : "Vis flere"}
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
