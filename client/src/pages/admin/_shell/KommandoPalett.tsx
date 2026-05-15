import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  classifyGlobalSearchNl,
  classifyContentNl,
  invalidateContentKeys,
  type ContentNlActionDto,
  recordRecentRoute,
  reorderFavoriteRoutes,
  toggleFavoriteRoute,
  useAdminUserPrefs,
  useGlobalSearchV2,
  type GlobalSearchOrderHit,
  type GlobalSearchArticleHit,
  type GlobalSearchCustomerHit,
  type GlobalSearchProduct,
  type GlobalSearchSubscription,
  type GlobalSearchSignal,
  type NlActionDto,
} from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";

import { useTranslation } from "react-i18next";
type Role = "superadmin" | "admin" | "marketer" | "editor" | "viewer" | string;
const QUICK_ACTION_ROLES: Record<string, ReadonlyArray<Role>> = {
  "act-ny-ordre":    ["superadmin", "admin", "marketer"],
  "act-ny-kampanje": ["superadmin", "admin", "marketer"],
  "act-test-mail":   ["superadmin", "admin", "marketer"],
  "act-pause-front": ["superadmin", "admin"],
};

type PaletteAction =
  | { kind: "navigate"; href: string }
  | { kind: "external"; href: string }
  | { kind: "command"; run: () => void };

type PaletteItem = {
  id: string;
  label: string;
  sub?: string;
  shortcut?: string;
  href?: string;
  action?: PaletteAction;
  favoriteKey?: string;
};

type PaletteGroup = { label: string; items: PaletteItem[] };

const STATIC_PAGES: PaletteItem[] = [
  { id: "p-start",      label: "Hjemskjerm",          sub: "MatrixCore — rolle-tilpasset start", href: "/admin" },
  { id: "p-ordre",      label: "Ordre",               sub: "Nettbutikk", href: "/admin/nettbutikk/ordre" },
  { id: "p-kunder",     label: "Kunder",              sub: "Nettbutikk", href: "/admin/nettbutikk/kunder" },
  { id: "p-prod",       label: "Produkter",           sub: "Nettbutikk", href: "/admin/nettbutikk/prod" },
  { id: "p-abo",        label: "Abonnement",          sub: "Nettbutikk", href: "/admin/nettbutikk/abo" },
  { id: "p-kamp",       label: "Kampanjer",           sub: "Markedsføring", href: "/admin/marked/kamp" },
  { id: "p-art",        label: "Artikler",            sub: "Innhold & SEO", href: "/admin/innhold/art" },
  { id: "p-media",      label: "Mediebibliotek",      sub: "Innhold & SEO", href: "/admin/innhold/media" },
];

// Task #1665 — Drift-verktøy fjernet fra MatrixCore-sidemenyen i task #1660
// (Cache-statistikk, Backup, Jobber, Feature flags, Status & hendelser,
// Innboks-makroer, Kunnskapsbase, Butikk-importer, Checkout-migrasjon,
// Hjemskjerm-oppsett, SMS-maler) lever fortsatt på sine kanoniske ruter,
// men trenger en oppdagbar inngang. Egen DRIFT-kategori i ⌘K-paletten
// dekker dette uten å belaste sidemenyen igjen.
const DRIFT_PAGES: PaletteItem[] = [
  { id: "d-cache-stats",       label: "Cache-statistikk",   sub: "MatrixCore — drift", href: "/admin/matrixcore/cache-stats" },
  { id: "d-backup",            label: "Backup",             sub: "MatrixCore — drift", href: "/admin/matrixcore/backup" },
  { id: "d-jobber",            label: "Jobber",             sub: "MatrixCore — drift", href: "/admin/matrixcore/jobber" },
  { id: "d-feature-flags",     label: "Feature flags",      sub: "MatrixCore — drift", href: "/admin/matrixcore/feature-flags" },
  { id: "d-status-incidenter", label: "Status & hendelser", sub: "MatrixCore — drift", href: "/admin/matrixcore/status-incidenter" },
  { id: "d-innboks-makroer",   label: "Innboks-makroer",    sub: "MatrixCore — drift", href: "/admin/matrixcore/innboks-makroer" },
  { id: "d-kunnskapsbase",     label: "Kunnskapsbase",      sub: "MatrixCore — drift", href: "/admin/matrixcore/kunnskapsbase" },
  { id: "d-store-imports",     label: "Butikk-importer",    sub: "MatrixCore — drift", href: "/admin/matrixcore/store-imports" },
  { id: "d-checkout-migrasjon",label: "Checkout-migrasjon", sub: "MatrixCore — drift", href: "/admin/matrixcore/checkout-migrasjon" },
  { id: "d-hjemskjerm-oppsett",label: "Hjemskjerm-oppsett", sub: "MatrixCore — drift", href: "/admin/matrixcore/hjemskjerm-oppsett" },
  { id: "d-sms-maler",         label: "SMS-maler",          sub: "MatrixCore — drift", href: "/admin/matrixcore/sms-maler" },
];

function FadedAdminBg() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-25 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200">
          <div className="p-3 space-y-2">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-5 bg-slate-100 rounded" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-8 space-y-3">
          <div className="h-7 w-72 bg-slate-200 rounded" />
          <div className="h-4 w-96 bg-slate-100 rounded" />
        </div>
      </div>
    </div>
  );
}

function fullName(first: string | null | undefined, last: string | null | undefined, fallback = "Ukjent") {
  const name = `${first || ""} ${last || ""}`.trim();
  return name || fallback;
}
function nokFmt(n: number): string { return `kr ${n.toLocaleString("nb-NO")}`; }

function customerToItem(c: GlobalSearchCustomerHit): PaletteItem {
  const name = fullName(c.firstName, c.lastName, c.email || c.phone);
  return {
    id: `cust-${c.id}`,
    label: name,
    sub: `${c.totalOrders} ordre — ${nokFmt(c.totalRevenue || 0)}`,
    href: `/admin/nettbutikk/kunder?focus=${encodeURIComponent(c.id)}`,
  };
}

function orderToItem(o: GlobalSearchOrderHit): PaletteItem {
  const name = fullName(o.firstName, o.lastName, o.email || o.phone);
  const ordreNr = o.wooOrderId ? `#${o.wooOrderId}` : `#${o.id.slice(0, 6)}`;
  return {
    id: `ord-${o.id}`,
    label: `Ordre ${ordreNr}`,
    sub: `${name} — ${nokFmt(o.orderValue || 0)} — ${o.status}`,
    href: `/admin/nettbutikk/ordre?focus=${encodeURIComponent(o.id)}`,
  };
}

function articleToItem(a: GlobalSearchArticleHit): PaletteItem {
  return {
    id: `art-${a.id}`,
    label: a.title || a.slug,
    sub: `Artikkel — ${a.status}${a.publishedAt ? " — publisert" : ""}`,
    href: `/admin/artikkel/${a.id}`,
  };
}

function productToItem(p: GlobalSearchProduct): PaletteItem {
  return {
    id: `prod-${p.id}`,
    label: p.name,
    sub: `Produkt — ${p.slug} — ${p.status}`,
    href: `/admin/nettbutikk/prod?focus=${encodeURIComponent(p.id)}`,
  };
}

function subscriptionToItem(s: GlobalSearchSubscription): PaletteItem {
  const id = s.wooSubscriptionId ? `#${s.wooSubscriptionId}` : `#${s.id.slice(0, 6)}`;
  return {
    id: `sub-${s.id}`,
    label: `Abonnement ${id}`,
    sub: `${s.phone ?? "uten tlf"} — ${s.status}${s.recurringAmount ? ` — ${nokFmt(s.recurringAmount)}` : ""}`,
    href: `/admin/nettbutikk/abo?focus=${encodeURIComponent(s.id)}`,
  };
}

function signalToItem(s: GlobalSearchSignal): PaletteItem {
  return {
    id: `sig-${s.id}`,
    label: s.title,
    sub: `Smart-inbox · ${s.severity} — ${s.body.slice(0, 80)}`,
    href: `/admin/nettbutikk/smart-inboks?tab=smart&focus=${encodeURIComponent(s.id)}`,
  };
}

const ROUTE_LABELS: Record<string, string> = {
  "/admin": "Hjemskjerm",
  "/admin/nettbutikk": "Nettbutikk",
  "/admin/innhold": "Innhold & SEO",
  "/admin/marked": "Markedsføring",
  "/admin/koblinger": "Koblinger",
};
function labelForRoute(path: string): string {
  if (ROUTE_LABELS[path]) return ROUTE_LABELS[path];
  const parts = path.split("/").filter(Boolean);
  if (parts.length >= 3) return `${parts[1]} → ${parts[2]}`;
  if (parts.length === 2) return parts[1];
  return path;
}

// Task #1181 — Sortable wrapper for favoritt-rader. Bruker en separat
// drag-handle slik at hovedklikket fortsatt navigerer til ruta.
function SortableFavRow({ id, children }: { id: string; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <li ref={setNodeRef} style={style} className="flex items-stretch">
      <button
        type="button"
        className="text-white/30 hover:text-white/70 cursor-grab active:cursor-grabbing px-1.5 select-none touch-none"
        aria-label={"Dra for å endre rekkefølge"}
        title={"Dra for å endre rekkefølge"}
        data-testid={`drag-handle-fav-${id}`}
        {...attributes}
        {...listeners}
      >
        ⋮⋮
      </button>
      <div className="flex-1 min-w-0">{children}</div>
    </li>
  );
}

function PaletteRowInner({
  item,
  isSelected,
  isFav,
  favKey,
  onRun,
  onToggleFav,
}: {
  item: PaletteItem;
  isSelected: boolean;
  isFav: boolean;
  favKey: string | null;
  onRun: () => void;
  onToggleFav: () => void;
}) {
  return (
    <div className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-md text-left ${isSelected ? "bg-white/10" : "hover:bg-white/5"}`}>
      <button
        type="button"
        className="flex-1 flex items-center gap-3 min-w-0 text-left"
        onClick={onRun}
        data-testid={`btn-palette-item-${item.id}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? "bg-emerald-400" : "bg-white/20"}`} />
        <span className="flex-1 min-w-0">
          <span className="block text-[13px] font-medium text-white truncate">{item.label}</span>
          {item.sub && <span className="block text-[11px] text-white/40 truncate">{item.sub}</span>}
        </span>
        {item.shortcut && (
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-white/15 text-white/60">{item.shortcut}</kbd>
        )}
      </button>
      {favKey && favKey.startsWith("/admin") && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onToggleFav(); }}
          className={`text-[11px] font-mono px-1.5 py-0.5 rounded border ${isFav ? "border-amber-400/60 text-amber-300" : "border-white/15 text-white/40 hover:text-white/80"}`}
          data-testid={`btn-fav-${item.id}`}
          title={isFav ? "Fjern fra favoritter" : "Legg til favoritter"}
        >
          ★
        </button>
      )}
    </div>
  );
}

// Task #2385 — Plukk ut nåværende hub fra URL-en så ⌘K kan løfte sider
// fra samme arbeidsflate øverst når brukeren ikke har skrevet noe.
function currentHubFromPath(path: string): string | null {
  const parts = path.split("/").filter(Boolean);
  if (parts.length >= 2 && parts[0] === "admin") {
    const hub = parts[1];
    if (hub === "matrixcore" || hub === "nettbutikk" || hub === "innhold" || hub === "marked" || hub === "koblinger") {
      return hub;
    }
  }
  return null;
}

function hubLabelFromSub(sub: string | undefined): string | null {
  if (!sub) return null;
  if (sub.startsWith("Nettbutikk")) return "nettbutikk";
  if (sub.startsWith("Markedsføring")) return "marked";
  if (sub.startsWith("Innhold")) return "innhold";
  if (sub.startsWith("MatrixCore")) return "matrixcore";
  if (sub.startsWith("Koblinger")) return "koblinger";
  return null;
}

export default function KommandoPalett() {
  const { t } = useTranslation();
  const [location, setLocation] = useLocation();
  const activeHub = currentHubFromPath(location);
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAdminMe();
  const role: Role = user?.role ?? "viewer";
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    // 50ms debounce per task spec.
    debounceRef.current = setTimeout(() => setDebounced(query.trim()), 50);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [query]);

  const { data, isFetching } = useGlobalSearchV2(debounced);
  const prefsQ = useAdminUserPrefs();

  // Task #1181 — optimistisk lokal rekkefølge på favoritter, slik at drag-
  // and-drop / Alt+↑↓ føles umiddelbart selv før serveren bekrefter den
  // nye rekkefølgen. Resettes når server-data faktisk endres.
  const serverFavorites = prefsQ.data?.favorites ?? null;
  const [localFavOrder, setLocalFavOrder] = useState<string[] | null>(null);
  useEffect(() => { setLocalFavOrder(null); }, [serverFavorites?.join("|")]);
  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Task #1135 — naturlig språk → palette-handling. Kalles separat fra
  // tradisjonelt søk så vi også kan vise treff som "vis ordre i dag".
  const [nlAction, setNlAction] = useState<NlActionDto | null>(null);
  // Task #2088 — parallelt content-NL-treff («mangler meta»,
  // «planlegg artikkel om kollagen», osv). Surfaces som egen INNHOLD-AI-gruppe.
  const [contentNlAction, setContentNlAction] = useState<ContentNlActionDto | null>(null);
  useEffect(() => {
    if (debounced.length < 2) { setNlAction(null); setContentNlAction(null); return; }
    let cancelled = false;
    void classifyGlobalSearchNl(debounced).then((res) => {
      if (!cancelled) setNlAction(res);
    });
    void classifyContentNl(debounced).then((res) => {
      if (!cancelled) setContentNlAction(res);
    });
    return () => { cancelled = true; };
  }, [debounced]);
  const favorites = useMemo(() => {
    const base = serverFavorites ?? [];
    if (!localFavOrder) return base;
    // Hold lokal rekkefølge i sync med dagens server-set: respekter eksisterende
    // entries og legg på nye som server har men lokal ikke (f.eks. nettopp lagt til).
    const baseSet = new Set(base);
    const ordered = localFavOrder.filter((p) => baseSet.has(p));
    const seen = new Set(ordered);
    for (const p of base) if (!seen.has(p)) ordered.push(p);
    return ordered;
  }, [serverFavorites, localFavOrder]);
  const recentRoutes = prefsQ.data?.recentRoutes ?? [];

  const persistFavoriteOrder = (next: string[]) => {
    const previous = localFavOrder;
    setLocalFavOrder(next);
    void reorderFavoriteRoutes(next).then((ok) => {
      if (!ok) {
        setLocalFavOrder(previous);
        toast({
          title: "Kunne ikke lagre rekkefølgen",
          description: "Favorittene ble rullet tilbake. Prøv igjen.",
          variant: "destructive",
        });
        return;
      }
      qc.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
    });
  };
  const onFavDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIdx = favorites.indexOf(String(active.id));
    const newIdx = favorites.indexOf(String(over.id));
    if (oldIdx < 0 || newIdx < 0) return;
    persistFavoriteOrder(arrayMove(favorites, oldIdx, newIdx));
  };

  const quickActions: PaletteItem[] = useMemo(() => {
    const all: PaletteItem[] = [
      { id: "act-ny-ordre",    label: "Ny ordre",            sub: "Manuell registrering", href: "/admin/nettbutikk/ordre?action=new", shortcut: "N" },
      { id: "act-ny-kampanje", label: "Ny kampanje",         sub: "Velg kanal og budsjett", href: "/admin/marked/kamp?action=new" },
      { id: "act-test-mail",   label: "Send test-e-post",    sub: "Bekreftelse til valgt mottaker", href: "/admin/marked/epost?action=test" },
      { id: "act-pause-front", label: "Pause front",         sub: "Sett aktiv front i vedlikehold", href: "/admin/matrixcore/fronts?action=pause" },
    ];
    // Rolle-filter: hindrer at f.eks. viewer ser «Pause front».
    return all.filter((a) => {
      const allowed = QUICK_ACTION_ROLES[a.id];
      return !allowed || allowed.includes(role);
    });
  }, [role]);

  const groups = useMemo<PaletteGroup[]>(() => {
    if (!debounced) {
      const out: PaletteGroup[] = [];
      if (favorites.length > 0) {
        out.push({
          label: "FAVORITTER",
          items: favorites.map((path) => ({
            id: `fav-${path}`, label: labelForRoute(path), sub: path, href: path, favoriteKey: path,
          })),
        });
      }
      if (recentRoutes.length > 0) {
        out.push({
          label: "NYLIG BESØKT",
          items: recentRoutes.slice(0, 10).map((path, i) => ({
            id: `recent-${i}`, label: labelForRoute(path), sub: path, href: path, favoriteKey: path,
          })),
        });
      }
      // Task #2385 — Hub-bevisst SIDER-gruppe: når brukeren står i en hub,
      // vises sider fra samme hub først, og resten samles i en sekundær gruppe.
      if (activeHub) {
        const sameHub = STATIC_PAGES.filter((p) => hubLabelFromSub(p.sub) === activeHub);
        const otherHubs = STATIC_PAGES.filter((p) => hubLabelFromSub(p.sub) !== activeHub);
        if (sameHub.length > 0) out.push({ label: `DENNE HUB-EN — ${activeHub.toUpperCase()}`, items: sameHub });
        if (otherHubs.length > 0) out.push({ label: "ANDRE SIDER", items: otherHubs });
      } else {
        out.push({ label: "SIDER", items: STATIC_PAGES });
      }
      out.push({ label: "DRIFT", items: DRIFT_PAGES });
      out.push({ label: "HURTIGHANDLINGER", items: quickActions });
      return out;
    }
    const dyn: PaletteGroup[] = [];
    if (nlAction && nlAction.href) {
      dyn.push({
        label: "AI-FORSLAG",
        items: [{
          id: `nl-${nlAction.intent}`,
          label: nlAction.label,
          sub: nlAction.hint || nlAction.href,
          href: nlAction.href,
        }],
      });
    }
    if (contentNlAction && contentNlAction.href) {
      dyn.push({
        label: "INNHOLD-AI",
        items: [{
          id: `content-nl-${contentNlAction.intent}`,
          label: contentNlAction.message || `Innhold: ${contentNlAction.intent}`,
          sub: contentNlAction.href,
          href: contentNlAction.href,
        }],
      });
    }
    if (data?.customers?.length)     dyn.push({ label: "KUNDER",         items: data.customers.slice(0, 5).map(customerToItem) });
    if (data?.orders?.length)        dyn.push({ label: "ORDRER",         items: data.orders.slice(0, 5).map(orderToItem) });
    if (data?.products?.length)      dyn.push({ label: "PRODUKTER",      items: data.products.slice(0, 5).map(productToItem) });
    if (data?.subscriptions?.length) dyn.push({ label: "ABONNEMENT",     items: data.subscriptions.slice(0, 5).map(subscriptionToItem) });
    if (data?.signals?.length)       dyn.push({ label: "SMART-INBOX",    items: data.signals.slice(0, 5).map(signalToItem) });
    if (data?.articles?.length)      dyn.push({ label: "ARTIKLER",       items: data.articles.slice(0, 5).map(articleToItem) });
    // Filtrer hurtighandlinger på fri-tekst-match.
    const lower = debounced.toLowerCase();
    const matchingActions = quickActions.filter((a) => a.label.toLowerCase().includes(lower));
    // Task #1665 — la "drift", "cache", "backup" osv. surfaces drift-sidene
    // også når brukeren skriver i ⌘K.
    const matchingDrift = DRIFT_PAGES.filter((p) =>
      p.label.toLowerCase().includes(lower) || (p.sub ?? "").toLowerCase().includes(lower)
    );
    if (matchingDrift.length > 0) dyn.push({ label: "DRIFT", items: matchingDrift });
    if (matchingActions.length > 0) dyn.push({ label: "HURTIGHANDLINGER", items: matchingActions });
    return dyn;
  }, [debounced, data, favorites, recentRoutes, quickActions, nlAction, contentNlAction, activeHub]);

  // Flat liste for tastatur-navigasjon.
  const flatItems = useMemo(() => groups.flatMap((g) => g.items.map((it) => ({ ...it, _group: g.label }))), [groups]);
  useEffect(() => { setSelectedIdx(0); }, [debounced, groups.length]);

  const totalHits =
    (data?.customers?.length ?? 0) + (data?.orders?.length ?? 0) +
    (data?.articles?.length ?? 0) + (data?.products?.length ?? 0) +
    (data?.subscriptions?.length ?? 0) + (data?.signals?.length ?? 0);
  const showEmptyState = debounced.length >= 2 && !isFetching && totalHits === 0;

  const runItem = (it: PaletteItem | undefined) => {
    if (!it) return;
    // Task #2093 — hvis dette er en INNHOLD-AI-handling fra nl-command,
    // invalider query-keys serveren ba om så f.eks. dashboardet oppdaterer
    // tallene umiddelbart etter «publiser …» uten manuell refresh.
    if (it.id.startsWith("content-nl-") && contentNlAction?.invalidate?.length) {
      invalidateContentKeys(qc, contentNlAction.invalidate);
    }
    const href = it.href ?? (it.action?.kind === "navigate" ? it.action.href : undefined);
    if (href && href.startsWith("/admin")) {
      void recordRecentRoute(href).then(() => qc.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] }));
      setLocation(href);
      return;
    }
    if (it.action?.kind === "command") it.action.run();
    if (it.action?.kind === "external") window.location.assign(it.action.href);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Task #1181 — Alt+↑/↓ flytter valgt favoritt opp/ned uten å miste fokus
    // i input-feltet, så brukere kan reorder fra tastaturet alene.
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const sel = flatItems[selectedIdx];
      const favKey = sel?.favoriteKey;
      if (favKey && favorites.includes(favKey) && sel?.id?.startsWith("fav-")) {
        e.preventDefault();
        const idx = favorites.indexOf(favKey);
        const target = e.key === "ArrowUp" ? idx - 1 : idx + 1;
        if (target < 0 || target >= favorites.length) return;
        persistFavoriteOrder(arrayMove(favorites, idx, target));
        const delta = target - idx;
        setSelectedIdx((i) => Math.max(0, Math.min(flatItems.length - 1, i + delta)));
        return;
      }
    }
    if (e.key === "ArrowDown") { e.preventDefault(); setSelectedIdx((i) => Math.min(i + 1, Math.max(flatItems.length - 1, 0))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSelectedIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); runItem(flatItems[selectedIdx]); }
  };

  const toggleFav = async (path: string) => {
    const has = favorites.includes(path);
    await toggleFavoriteRoute(path, has ? "remove" : "add");
    qc.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
  };

  let runningIdx = -1;

  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedAdminBg />
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" />
      <div className="relative z-10 min-h-screen px-4" style={{ paddingTop: "12vh" }}>
        <div
          className="mx-auto w-full max-w-[640px] rounded-xl shadow-2xl border border-white/10 text-white overflow-hidden"
          style={{ background: "linear-gradient(180deg, #0e0e13 0%, #08080c 100%)" }}
          data-testid="modal-kommando-palett"
        >
          <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
            <span className="text-white/60 text-sm">⌕</span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKey}
              autoFocus
              placeholder={"Søk i kunder, ordrer, produkter, abonnement, smart-inbox…"}
              className="flex-1 bg-transparent text-[14px] text-white placeholder-white/30 outline-none"
              data-testid="input-palette-query"
            />
            {isFetching && debounced.length >= 2 && (
              <span className="text-[10px] text-white/40" data-testid="status-palette-loading">{"søker…"}</span>
            )}
            <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-white/15 text-white/60">esc</kbd>
          </div>

          <div className="max-h-[60vh] overflow-y-auto py-2">
            {groups.map((g) => {
              const isFavGroup = g.label === "FAVORITTER";
              const renderRow = (it: PaletteItem) => {
                runningIdx += 1;
                const isSel = runningIdx === selectedIdx;
                const favKey = it.favoriteKey ?? it.href;
                const isFav = favKey ? favorites.includes(favKey) : false;
                const inner = (
                  <PaletteRowInner
                    item={it}
                    isSelected={isSel}
                    isFav={isFav}
                    favKey={favKey ?? null}
                    onRun={() => runItem(it)}
                    onToggleFav={() => favKey && void toggleFav(favKey)}
                  />
                );
                if (isFavGroup && it.favoriteKey) {
                  return <SortableFavRow key={it.id} id={it.favoriteKey}>{inner}</SortableFavRow>;
                }
                return <li key={it.id}>{inner}</li>;
              };
              return (
                <div key={g.label} className="px-2 pt-2">
                  <div className="text-[10px] tracking-wider text-white/40 uppercase px-2 pb-1 flex items-center gap-2">
                    <span>{g.label}</span>
                    {isFavGroup && favorites.length > 1 && (
                      <span className="text-[9px] text-white/30 font-normal normal-case tracking-normal" data-testid="hint-fav-reorder">
                        {"Dra eller bruk Alt+↑/↓ for å sortere"}
                      </span>
                    )}
                  </div>
                  {isFavGroup ? (
                    <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={onFavDragEnd}>
                      <SortableContext items={favorites} strategy={verticalListSortingStrategy}>
                        <ul data-testid="list-palette-favorites">{g.items.map(renderRow)}</ul>
                      </SortableContext>
                    </DndContext>
                  ) : (
                    <ul>{g.items.map(renderRow)}</ul>
                  )}
                </div>
              );
            })}
            {showEmptyState && (
              <div className="px-4 py-8 text-center text-[12px] text-white/40" data-testid="empty-palette-no-results">
                Ingen treff for «{debounced}»
              </div>
            )}
            {debounced.length === 0 && favorites.length === 0 && recentRoutes.length === 0 && (
              <div className="px-4 py-3 text-[10px] text-white/30" data-testid="hint-palette-empty">
                {"Skriv minst 2 tegn for å søke. Stjernemerk sider for å samle dem under Favoritter."}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between px-4 py-2.5 border-t border-white/10 text-[10px] text-white/40">
            <div className="flex items-center gap-3">
              <span><kbd className="font-mono">↑↓</kbd> naviger</span>
              <span><kbd className="font-mono">↵</kbd> {t("kommandoPalett.velg")}</span>
              <span><kbd className="font-mono">esc</kbd> lukk</span>
            </div>
            <span className="font-mono tracking-wider text-white/50">matrixCORE</span>
          </div>
        </div>
      </div>
    </div>
  );
}
