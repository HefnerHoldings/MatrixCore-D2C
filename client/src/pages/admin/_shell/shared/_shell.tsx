import { ChangeEvent, ReactNode, createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { WordmarkRule } from "../../matrixcore-logos/WordmarkRule";
import HjelpTour from "./_HjelpTour";
import FrontProvisioningWizard from "../matrixcore/FrontProvisioningWizard";
import { NotifPanel, useNotifUnreadCount } from "./NotifPanel";
import {
  useSidebarCounts,
  useGlobalSearchV2,
  useBadgeCounts,
  useActionItems,
  useAdminUserPrefs,
  reorderFavoriteRoutes,
  toggleFavoriteRoute,
  type SidebarHubKey,
  type GlobalSearchCustomerHit,
  type GlobalSearchOrderHit,
  type GlobalSearchArticleHit,
  type GlobalSearchProduct,
  type GlobalSearchSubscription,
  type GlobalSearchSignal,
  useMarketingStats,
} from "@/hooks/useAdminApi";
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
import { useToast } from "@/hooks/use-toast";
// Task #1668 — Admin i18n: språkbytter i utility-baren + oversettelser
// for de mest synlige strengene (søk-placeholder, system-status,
// hjelp/varsler/bruker-aria). Resten av nav-etikettene migreres
// inkrementelt i oppfølgings-tasks.
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher";
import { useEffectiveFeatures, isFeatureEnabledIn } from "@/hooks/useFeatureToggle";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ADMIN_PAGE_CATALOG } from "@shared/feature-catalogs/admin-pages";
import { BadgeDollarSign, FileText } from "lucide-react";
import { OrgBrandPicker } from "./OrgBrandPicker";

// Auto-vis rundtur ved første pålogging når localStorage ikke har sett-flagget.
// Manuell åpning skjer alltid via "?"-knappen i topbaren.
const TOUR_SEEN_KEY = "matrix_tour_seen";

export type NavSubItem = {
  id: string;
  label: string;
  active?: boolean;
};
export type NavSection = {
  label: string;
  items: { id: string; label: string; icon: ReactNode; badge?: string | number; active?: boolean; dot?: boolean; requiresSuperAdmin?: boolean; notConfigured?: boolean; notConfiguredHint?: string; children?: NavSubItem[] }[];
};

export type NerveNavSelectHandler = (id: string, currentHub?: HubKey) => void;
const NerveNavSelectContext = createContext<NerveNavSelectHandler | null>(null);
export const NerveNavSelectProvider = NerveNavSelectContext.Provider;
export function useNerveNavSelect(): NerveNavSelectHandler | null {
  return useContext(NerveNavSelectContext);
}

export type NerveHubSelectHandler = (hub: HubKey) => void;
const NerveHubSelectContext = createContext<NerveHubSelectHandler | null>(null);
export const NerveHubSelectProvider = NerveHubSelectContext.Provider;
export function useNerveHubSelect(): NerveHubSelectHandler | null {
  return useContext(NerveHubSelectContext);
}

export type NervePaletteSelectHandler = (item: PaletteItem) => void;
const NervePaletteSelectContext = createContext<NervePaletteSelectHandler | null>(null);
export const NervePaletteSelectProvider = NervePaletteSelectContext.Provider;
export function useNervePaletteSelect(): NervePaletteSelectHandler | null {
  return useContext(NervePaletteSelectContext);
}

/**
 * Innlogget admin-bruker som top-rail og audit-loggen tidligere viste med
 * hardkodet placeholder. `null` betyr "ikke lastet enda" og lar shellet vise et lite
 * skeleton i avatar-chipen. Verdien settes av en wrapper rundt
 * `AdminPageRenderer` som leser ekte sesjon via `useAdminMe()`.
 */
export type NerveAdminUser = {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: string;
  roleLabel: string;
  frontId: string | null;
  unlockedHubs?: string[];
  // Task #2929 — Profilbilde for admin (vises i user-chip og chat-widget).
  // null/undefined = ingen avatar; UI viser initialer i stedet.
  avatarUrl?: string | null;
};
const NerveAdminUserContext = createContext<NerveAdminUser | null>(null);
export const NerveAdminUserProvider = NerveAdminUserContext.Provider;
export function useNerveAdminUser(): NerveAdminUser | null {
  return useContext(NerveAdminUserContext);
}

export type NerveAccent = {
  hex: string;
  bg: string;
  text: string;
  ring: string;
  soft: string;
};

export const ACCENTS: Record<string, NerveAccent> = {
  blue:   { hex: "#2563EB", bg: "bg-blue-600",   text: "text-blue-600",   ring: "ring-blue-500",   soft: "bg-blue-50" },
  cyan:   { hex: "#0891B2", bg: "bg-cyan-600",   text: "text-cyan-600",   ring: "ring-cyan-500",   soft: "bg-cyan-50" },
  emerald:{ hex: "#059669", bg: "bg-emerald-600",text: "text-emerald-600",ring: "ring-emerald-500",soft: "bg-emerald-50" },
  pink:   { hex: "#DB2777", bg: "bg-pink-600",   text: "text-pink-600",   ring: "ring-pink-500",   soft: "bg-pink-50" },
  violet: { hex: "#7C3AED", bg: "bg-violet-600", text: "text-violet-600", ring: "ring-violet-500", soft: "bg-violet-50" },
  // Task #262 — amber for "trenger handling"-tilstand (autorisert venter capture).
  amber:  { hex: "#D97706", bg: "bg-amber-600",  text: "text-amber-700",  ring: "ring-amber-500",  soft: "bg-amber-50" },
};

export type HubKey = "matrixcore" | "nettbutikk" | "innhold" | "marked" | "koblinger" | "prosjekter";

// Task #336 — registry over hvilke nav-items som skal vise live tellere fra
// `/api/admin/sidebar-counts`. Items som ikke er listet her får ingen badge
// (ingen hardkodede tall). Hvis backend returnerer en teller for et id som
// ikke står her, blir det ignorert.
const SIDEBAR_LIVE_BADGE_IDS: Record<HubKey, readonly string[]> = {
  nettbutikk: ["ordre", "abo", "svindel", "lager", "anm"],
  innhold: ["art", "produksjon"],
  marked: ["kamp", "ann", "utboks", "studio-ko"],
  // Task #705 — Koblinger-sidebar er ryddet til kun ekte unike sider +
  // én "Oversikt"-lenke. Helse-feil-snarveien er rullet inn i Oversikt-
  // badgen, så vi mapper sidebar-id `oversikt` til count-key
  // `koblinger-helse-feil` via SIDEBAR_BADGE_KEY_REMAP nedenfor.
  koblinger: ["oversikt", "feil"],
  // Task #900 — `storefront-deploy` viser rød pil når
  // `storefrontDown=true` (live-statussjekken har talt threshold mange
  // mislykkede prober på rad). Tellingen kommer fra
  // `hubs.matrixcore["storefront-deploy"]` (1 = nede, 0 = oppe).
  matrixcore: ["driftsko", "storefront-deploy"],
  // Task #2965 — Prosjekter har enda ingen sidebar-tellere på fundament-nivå.
  prosjekter: [],
};

// Task #705 — Per-hub remap fra nav-item-id til count-key i
// /api/admin/sidebar-counts. Brukes når sidebar-id ikke matcher
// backend-key (f.eks. "Oversikt"-lenken viser helse-feil-tellen).
const SIDEBAR_BADGE_KEY_REMAP: Partial<Record<HubKey, Record<string, string>>> = {
  koblinger: { oversikt: "koblinger-helse-feil" },
  // Task #1662 — "Generering-kø" og "Til review" er slått sammen til én
  // sidebar-rad "Produksjon" (med faner Kø/Review inne på siden). Backend
  // teller fortsatt review-køen separat, så vi mapper sidebar-id
  // `produksjon` til count-key `review`.
  innhold: { produksjon: "review" },
};

// Task #799 — Hvilke nav-items er knyttet til /api/admin/badge-counts
// og /api/admin/action-items. Hvis disse endepunktene svarer 4xx/5xx
// skal sidebar-badgen for de listede id-ene rendres som rødt feil-
// punktum (med tooltip), ikke som "0" — ellers ser admin "0 ordrer"
// som ser ut som "alt er greit" mens DB-en faktisk er nede.
const BADGE_COUNTS_SIDEBAR_IDS: ReadonlySet<string> = new Set([
  "ordre",      // badge-counts.orders
  "svindel",    // badge-counts.fraud
  "review",     // badge-counts.pendingReviews (svindel-hub)
  "art",        // badge-counts.pendingReviews (innhold-hub)
  // Task #1662 — sidebar-rad "Produksjon" erstatter de gamle
  // "Generering-kø" + "Til review"-radene under Innhold.
  "produksjon",
]);
const ACTION_ITEMS_SIDEBAR_IDS: ReadonlySet<string> = new Set([
  "ordre",
  "svindel",
  "review",
  "art",
  "produksjon",
]);

/**
 * Unified navigation for the Nettbutikk hub.
 *
 * Every page that sets `activeHub="nettbutikk"` should call this helper with
 * the id of its current page so the sidebar is identical across the hub.
 * Pass `null` (or omit) when no item should be marked active.
 *
 * IDs are stable contracts — do not rename them without updating callers.
 */
export function nettbutikkNav(activeId?: string | null): NavSection[] {
  const isActive = (id: string) => id === activeId;
  return [
    {
      label: "nav.sections.overview",
      items: [
        { id: "puls",     label: "nav.items.dashboard", icon: <span>⌂</span>, active: isActive("puls"), dot: true },
        { id: "rapport",  label: "nav.items.reports",   icon: <span>≡</span>, active: isActive("rapport") },
      ],
    },
    {
      label: "nav.sections.sales",
      // Task #966 — IA-rydding (Fase 1+2):
      // - Refusjoner, gavekort-saldo og abo-kampanjer/-planer er flyttet inn
      //   som faner i Ordre/Rabatter/Abonnementer-hubs.
      // - Svindel-senter er konsolidert med Review-kø/Adferds-profiler/
      //   Signaturer (tidligere RISIKO-seksjon) til "Svindel & risiko".
      // Selve sidene/URL-ene består.
      items: [
        { id: "ordre",    label: "nav.items.orders",                icon: <span>$</span>, active: isActive("ordre") },
        { id: "tilbud",   label: "nav.items.offersDrafts",          icon: <FileText size={14} strokeWidth={1.75} />, active: isActive("tilbud") },
        { id: "b2b",      label: "B2B",                             icon: <span>⌬</span>, active: isActive("b2b") },
        { id: "marketplace", label: "Marketplace",                  icon: <span>⊕</span>, active: isActive("marketplace") },
        { id: "abo",      label: "nav.items.subscriptions",         icon: <span>↻</span>, active: isActive("abo") },
        { id: "svindel",  label: "nav.items.fraudAndRisk",          icon: <span>◔</span>, active: isActive("svindel") },
        { id: "rabatt",   label: "nav.items.discountsAndGiftCards", icon: <span>%</span>, active: isActive("rabatt") },
      ],
    },
    {
      label: "nav.sections.catalog",
      // Task #966 Fase 2 — Lager + Innkjøps-ordrer + Pris-import samlet til
      // én "Lager"-rad. Bundles & kit forblir (produkt-konstruksjon).
      items: [
        { id: "prod",     label: "nav.items.products",        icon: <span>▣</span>, active: isActive("prod") },
        { id: "lager",    label: "nav.items.warehouse",       icon: <span>▦</span>, active: isActive("lager") },
        { id: "bundles",  label: "nav.items.bundlesAndKits",  icon: <span>◇</span>, active: isActive("bundles") },
        { id: "bundles/innsikt", label: "Bundle-innsikt",      icon: <span>◐</span>, active: isActive("bundles/innsikt") },
        { id: "anm",      label: "nav.items.reviews",         icon: <span>★</span>, active: isActive("anm") },
        // Task #937 — Søke-analyse: topp-spørringer + CTR fra Sok-siden.
        { id: "sokeanalyse", label: "nav.items.searchAnalytics", icon: <span>⌕</span>, active: isActive("sokeanalyse") },
        // Task #2444 (G.MVP-1) — Typesense-indeks-status + manuell rebuild.
        { id: "sok-status", label: "Søke-indeks", icon: <span>◈</span>, active: isActive("sok-status") },
      ],
    },
    {
      label: "nav.sections.customers",
      items: [
        { id: "kunder",   label: "nav.items.customers",       icon: <span>◉</span>, active: isActive("kunder") },
        { id: "seg",      label: "nav.items.segments",        icon: <span>◐</span>, active: isActive("seg") },
        { id: "loyal",    label: "nav.items.loyaltyProgram",  icon: <span>★</span>, active: isActive("loyal") },
      ],
    },
    {
      label: "nav.sections.service",
      // Task #1661 — Tomt-snart-prognose flyttet til Lager-fanen, Re-bestillings-
      // invitasjoner flyttet til Abonnementer-fanen. Sidebar-rad fjernet.
      items: [
        { id: "innboks",  label: "nav.items.serviceInbox",    icon: <span>✉</span>, active: isActive("innboks") },
        // Task #2445 — Helpdesk MVP-1.
        { id: "helpdesk-innboks", label: "Helpdesk", icon: <span>☎</span>, active: isActive("helpdesk-innboks") },
        { id: "helpdesk-makroer", label: "Helpdesk-makroer", icon: <span>≡</span>, active: isActive("helpdesk-makroer") },
        { id: "helpdesk-kb", label: "Knowledge-base", icon: <span>📖</span>, active: isActive("helpdesk-kb") },
        { id: "helpdesk-sla", label: "Helpdesk-SLA", icon: <span>⏱</span>, active: isActive("helpdesk-sla") },
        { id: "helpdesk-apningstider", label: "Åpningstider", icon: <span>◷</span>, active: isActive("helpdesk-apningstider") },
        { id: "helpdesk-eskaleringer", label: "Eskaleringer", icon: <span>↑</span>, active: isActive("helpdesk-eskaleringer") },
        { id: "helpdesk-rapporter", label: "Service-rapporter", icon: <span>▤</span>, active: isActive("helpdesk-rapporter") },
        // Task #3067 — Drift-trend for AI-helpdesk-agentens eval-suite (#3025).
        { id: "helpdesk-agent-drift", label: "AI-agent kvalitets-trend", icon: <span>📈</span>, active: isActive("helpdesk-agent-drift") },
        { id: "rma",      label: "nav.items.returns",         icon: <span>↶</span>, active: isActive("rma") },
      ],
    },
    {
      // Task #2302 — Multi-channel salg + POS / retail.
      label: "Salg & retail",
      items: [
        { id: "salgskanaler", label: "Salgskanaler", icon: <span>⊞</span>, active: isActive("salgskanaler") },
        { id: "pos-terminaler", label: "POS-terminaler", icon: <span>▭</span>, active: isActive("pos-terminaler") },
        { id: "pos-kasse", label: "POS-kasse", icon: <span>$</span>, active: isActive("pos-kasse") },
        { id: "pos-kiosk", label: "POS-kiosk", icon: <span>◰</span>, active: isActive("pos-kiosk") },
      ],
    },
    {
      // Task #2298 — Booking + events.
      label: "Booking & events",
      items: [
        { id: "booking-kalender", label: "Booking-kalender", icon: <span>▤</span>, active: isActive("booking-kalender") },
        { id: "booking-tjenester", label: "Tjenester", icon: <span>◇</span>, active: isActive("booking-tjenester") },
        { id: "booking-no-show", label: "No-show-policy", icon: <span>◔</span>, active: isActive("booking-no-show") },
        // Task #2765 — Hver ansatt kobler sin Google/Outlook hit.
        { id: "booking-kalender-sync", label: "Kalender-sync", icon: <span>↻</span>, active: isActive("booking-kalender-sync") },
        // Task #2790 — Kjøkken-skjerm for restaurant-fronter.
        { id: "restaurant-kjokken", label: "Kjøkken-skjerm", icon: <span>♨</span>, active: isActive("restaurant-kjokken") },
        { id: "events", label: "Events", icon: <span>♪</span>, active: isActive("events") },
        { id: "event-scan", label: "Billett-scan", icon: <span>⌖</span>, active: isActive("event-scan") },
      ],
    },
    {
      // Task #2491 — Mobil-app-backend MVP-1.
      label: "Mobil-app",
      items: [
        { id: "mobil-app", label: "Enheter & konfig", icon: <span>▢</span>, active: isActive("mobil-app") },
      ],
    },
    {
      label: "nav.sections.economy",
      // Task #1661 — Avstemming, Tvister, Inkasso, MVA per land og Delbetaling
      // og senere er konsolidert til faner under én "Økonomi-detaljer"-side
      // (OKONOMI_HUB_TABS i HubTabs.tsx). Fakturaer + Regnskap forblir egne
      // rader siden de brukes ofte. URL-ene består — sidemeny-radene er bare
      // fjernet.
      items: [
        { id: "fakturaer", label: "nav.items.invoices",       icon: <span>¶</span>, active: isActive("fakturaer") },
        { id: "regnskap",  label: "nav.items.accounting",     icon: <span>∑</span>, active: isActive("regnskap") },
        { id: "okonomi-detaljer", label: "nav.items.financeDetails", icon: <span>⇌</span>, active: isActive("okonomi-detaljer") },
      ],
    },
    // Task #966 Fase 2 — RISIKO-seksjonen er fjernet. Review-kø, Adferds-
    // profiler og Signaturer er nå faner under "Svindel & risiko" i SALG.
  ];
}

export type ActiveMatch = string | ((id: string) => boolean) | null | undefined;

function matcher(active: ActiveMatch): (id: string) => boolean {
  if (typeof active === "function") return active;
  if (typeof active === "string") return (id) => id === active;
  return () => false;
}

/**
 * Unified navigation for the Innhold & SEO hub.
 * IDs are stable contracts — do not rename without updating callers.
 * Pass a string for single-id active state, or a predicate for tab-alias logic.
 */
export function innholdNav(active?: ActiveMatch): NavSection[] {
  const isActive = matcher(active);
  return [
    {
      label: "nav.sections.overview",
      items: [
        { id: "studio",   label: "nav.items.contentStudio", icon: <span>◧</span>, active: isActive("studio"), dot: isActive("studio") },
        { id: "rapport",  label: "nav.items.reports",       icon: <span>≡</span>, active: isActive("rapport") },
      ],
    },
    {
      label: "nav.sections.content",
      items: [
        { id: "art",      label: "nav.items.articles",           icon: <span>≡</span>, active: isActive("art") },
        { id: "sider",    label: "nav.items.pages",              icon: <span>▤</span>, active: isActive("sider") },
        { id: "lp",       label: "nav.items.landingPageBuilder", icon: <span>▦</span>, active: isActive("lp") },
        // Task #2098 — «Tema» (per-front overrides) er slått sammen med
        // «Temaer» (Hello-Front-håndtering) under MatrixCore → Temaer.
        // Sidebar-oppføringen her er fjernet, og `/admin/innhold/tema`
        // redirecter til den unifiserte hubben med overrides-fanen aktiv.
        // Task #1662 — "Blokk-bibliotek" (data-drevne blokk-varianter) og
        // "Blokk-galleri" (mockup-preview-ruter) er slått sammen til én
        // "Blokker"-rad i sidebaren med faner Bibliotek / Galleri inne på
        // siden. URL-ene `/admin/innhold/blokker` og
        // `/admin/innhold/blokk-galleri` virker fortsatt.
        { id: "blokker",  label: "nav.items.blocks",       icon: <span>◫</span>, active: isActive("blokker") || isActive("blokk-galleri") },
        { id: "prod",     label: "nav.items.productCopy",  icon: <span>▣</span>, active: isActive("prod") },
        { id: "media",    label: "nav.items.mediaLibrary", icon: <span>◧</span>, active: isActive("media") },
        // Task #2751 — DAM rights-administrasjon (lisens-type, utløp, varsel).
        { id: "dam-lisens", label: "DAM-lisenser", icon: <span>©</span>, active: isActive("dam-lisens") },
      ],
    },
    {
      label: "nav.sections.aiProduction",
      items: [
        // Task #1662 — "Generering-kø" og "Til review" er slått sammen til
        // én "Produksjon"-rad med faner (Kø / Review) inne på siden.
        // URL-ene `/admin/innhold/ko` og `/admin/innhold/review` virker
        // fortsatt og åpner samme side på riktig fane.
        { id: "produksjon", label: "nav.items.productionQueue",  icon: <span>↻</span>, active: isActive("produksjon") || isActive("ko") || isActive("review") },
        { id: "auto",     label: "nav.items.contentAutomation",  icon: <span>↻</span>, active: isActive("auto") },
        // Task #639 — Aggregert kvalitets-dashboard for novelty + widget.
        { id: "kvalitet", label: "nav.items.qualityDashboard",   icon: <span>◎</span>, active: isActive("kvalitet") },
      ],
    },
    {
      label: "nav.sections.seo",
      items: [
        { id: "radar",    label: "nav.items.seoRadar",       icon: <span>◎</span>, active: isActive("radar") },
        // Task #1589 — bulk-rediger alt-tekster for hele produktkatalogen.
        { id: "alt-tekst", label: "nav.items.altTextCatalog", icon: <span>◫</span>, active: isActive("alt-tekst") },
        { id: "kalender", label: "nav.items.publishingPlan", icon: <span>▤</span>, active: isActive("kalender") },
      ],
    },
    {
      label: "nav.sections.abTesting",
      items: [
        { id: "abtest",   label: "nav.items.abTestSetup",    icon: <span>◐</span>, active: isActive("abtest") },
      ],
    },
    {
      // Task #1662 — Tidligere PERSONVERN, OVERSETTELSER og INNSTILLINGER
      // hadde kun ett menyvalg hver. Slått sammen til én INNSTILLINGER-
      // seksjon med fire menyvalg for å redusere visuell støy i sidebaren.
      label: "nav.sections.settings",
      items: [
        // Task #449 — CMP-redaktør for cookie-banner og samtykke-kategorier.
        { id: "cmp",      label: "nav.items.cookieBanner",   icon: <span>◔</span>, active: isActive("cmp") },
        // Task #882 — admin-redaktør for storefront-i18n-strenger.
        { id: "sprak",    label: "nav.items.languageStrings", icon: <span>⌨</span>, active: isActive("sprak") },
        // Task #1554 — Superadmin-flate for "for lite data"-terskelen i
        // LandingsBygger-signifikansen (global + per-front).
        { id: "signifikans-terskler", label: "nav.items.significanceThresholds", icon: <span>Σ</span>, active: isActive("signifikans-terskler") },
        // Task #1592 — Admin-flate for retention-konfig til den nattlige
        // `lp_daily_prune`-jobben (hvor lenge LP-dag-data bevares).
        { id: "lp-dag-retensjon", label: "nav.items.lpDailyRetention", icon: <span>⏳</span>, active: isActive("lp-dag-retensjon") },
        // Task #1719 — Admin-flate for retention-konfig til
        // `storefront_product_events_prune` (hvor lenge tracking-events
        // bevares). Speiler LP-dag-retention-mønsteret.
        { id: "storefront-events-retensjon", label: "nav.items.storefrontEventsRetention", icon: <span>⏳</span>, active: isActive("storefront-events-retensjon") },
        // Task #2216 — Admin-flate for retention-konfig til
        // `ai_suggestion_latency_prune` (hvor lenge AI-latency-samples
        // bevares) + last-run/stale-banner.
        { id: "ai-latency-retensjon", label: "AI-latency-retention", icon: <span>⏳</span>, active: isActive("ai-latency-retensjon") },
        // Task #2227 — Drifts-flate for den nattlige
        // `video_review_uploads_cleanup`-jobben (Task #2222). Last-run +
        // stale-watch + manuell trigger.
        { id: "video-cleanup-status", label: "Video-opprydding", icon: <span>⏳</span>, active: isActive("video-cleanup-status") },
        // Task #2233 — Drifts-flate for den nattlige
        // `upload_image_orphans_cleanup`-jobben (Task #2228 / #2230).
        // Last-run + 30-dagers stacked-bar pr. kilde + anomali-varsel.
        { id: "upload-image-orphans-cleanup", label: "Bilde-opprydding", icon: <span>⏳</span>, active: isActive("upload-image-orphans-cleanup") },
        // Task #2610 — Drifts-flate for den nattlige
        // `studio_legacy_videos_cleanup`-jobben (Task #2609). Last-run +
        // stale-watch + manuell trigger. Ingen kilde-fordeling.
        { id: "studio-legacy-videos-cleanup", label: "Studio-legacy-opprydding", icon: <span>⏳</span>, active: isActive("studio-legacy-videos-cleanup") },
      ],
    },
  ];
}

/**
 * Unified navigation for the Markedsføring hub.
 * IDs are stable contracts — do not rename without updating callers.
 * Pass a string for single-id active state, or a predicate for tab-alias logic.
 */
export function markedNav(active?: ActiveMatch): NavSection[] {
  const isActive = matcher(active);
  return [
    {
      label: "nav.sections.overview",
      items: [
        { id: "plass",    label: "nav.items.marketplace",       icon: <span>⌂</span>, active: isActive("plass"), dot: isActive("plass") },
        { id: "attr",     label: "nav.items.attribution",       icon: <span>≡</span>, active: isActive("attr") },
        // Task #1160 — SEO & LLM trafikk-til-konvertering. Bor i samme
        // OVERSIKT-seksjon som Attribusjon siden begge svarer på
        // "hvilken kanal driver salg?" — denne fokuserer på SEO-artikler
        // og AI-plattformer, attribusjons-siden på utm/kampanje-kilder.
        { id: "trafikk-konvertering", label: "nav.items.seoLlmConversion", icon: <span>◉</span>, active: isActive("trafikk-konvertering") },
        { id: "rapport",  label: "nav.items.reports",           icon: <span>▤</span>, active: isActive("rapport") },
      ],
    },
    {
      label: "nav.sections.campaigns",
      items: [
        { id: "kamp",     label: "nav.items.campaigns",         icon: <span>◎</span>, active: isActive("kamp") },
        { id: "ann",      label: "nav.items.ads",               icon: <span>★</span>, active: isActive("ann") },
        { id: "malg",     label: "nav.items.audiences",         icon: <span>◐</span>, active: isActive("malg") },
        { id: "studio",   label: "nav.items.adCreativeStudio",  icon: <span>✎</span>, active: isActive("studio") },
        { id: "studio-ko", label: "nav.items.renderQueue",      icon: <span>↻</span>, active: isActive("studio-ko") },
        { id: "kalender", label: "nav.items.marketingCalendar", icon: <span>▣</span>, active: isActive("kalender") },
      ],
    },
    {
      // Task #2114 — konsoliderer e-post/SMS/push-flyter til ett menyvalg
      // som leser `marketing_flows` med channel-filter. Eldre slugs
      // (epost/sms/push) lever videre som dyp-lenker mot samme side.
      label: "nav.sections.messages",
      items: [
        { id: "meldinger", label: "nav.items.messageFlows", icon: <span>✉</span>,
          active: isActive("meldinger") || isActive("epost") || isActive("sms") || isActive("push") },
        { id: "kryss",    label: "nav.items.crossChannel",      icon: <span>⇄</span>, active: isActive("kryss") },
        { id: "utboks",   label: "nav.items.outbox",            icon: <span>⇆</span>, active: isActive("utboks") },
        { id: "mal",      label: "nav.items.templateLibrary",   icon: <span>▤</span>, active: isActive("mal") },
      ],
    },
    {
      // Task #1663 — "Partner & Live" samler tidligere PARTNER + LIVE
      // (én item hver) i én seksjon. Affiliate-portalen (Task #453) deler
      // partner/utm-attribuering med kampanje-flyten; Live-shopping
      // (Task #820) deler kampanje- og rabattkode-flyten.
      label: "nav.sections.partnerAndLive",
      items: [
        { id: "affiliates", label: "nav.items.affiliates",      icon: <span>$</span>, active: isActive("affiliates") },
        { id: "live",       label: "nav.items.liveShopping",    icon: <span>◉</span>, active: isActive("live") },
      ],
    },
    {
      // Task #1663 — "Innsikt" konsolidert til 2 menyvalg. "Tilfredshet"
      // pakker Oppsett (TilfredshetsUndersokelse) + Rapport
      // (TilfredshetsRapport) som faner. "Undersøkelser" pakker Bygger
      // (UndersokelseBygger) + Status (UndersokelseStatus) + Godkjennings-
      // kø (GodkjenningsKo) som faner. URL-ene består — fanene bytter
      // bare aktiv side innen samme arbeidsflate.
      label: "nav.sections.insight",
      items: [
        {
          id: "tilfredshet",
          label: "nav.items.satisfaction",
          icon: <span>★</span>,
          active: isActive("tilfredshet") || isActive("tilfredshets-rapport"),
        },
        {
          id: "undersokelser",
          label: "nav.items.surveys",
          icon: <span>✎</span>,
          active:
            isActive("undersokelser") ||
            isActive("undersokelse-bygger") ||
            isActive("und-status") ||
            isActive("godkjennings-ko"),
        },
      ],
    },
  ];
}

/**
 * Unified navigation for the Koblinger hub.
 * IDs are stable contracts — do not rename without updating callers.
 * Pass a string for single-id active state, or a predicate for tab-alias logic.
 */
export function koblingerNav(active?: ActiveMatch): NavSection[] {
  const isActive = matcher(active);
  // Task #705 — Sidebar-en under Koblinger er ryddet til kun ekte unike
  // sider + én "Oversikt"-lenke. Filtrene som tidligere lå som åtte egne
  // sidebar-rader (butikker, landings, kanaler, import, webhooks,
  // apinokler, synclog, koblinger-helse-feil) bor nå som klikkbare faner
  // inne på selve KoblingerHub-flaten. URL-ene virker fortsatt, men
  // navigasjonen lover ikke lenger åtte separate sider.
  return [
    {
      label: "nav.sections.overview",
      items: [
        { id: "oversikt",  label: "nav.items.overview", icon: <span>⌂</span>, active: isActive("oversikt"), dot: isActive("oversikt") },
      ],
    },
    {
      label: "nav.sections.infrastructure",
      // Task #1664 — IA-rydding av Koblinger-sidemenyen:
      //  * "Stripe", "Vipps", "Klarna" og "Webhook-replay" er samlet til én
      //    "Betalinger"-rad med faner inne på selve siden.
      //  * "Tjenester" og "Integrasjoner" er bevisst beholdt som to ulike
      //    flater — de har overlappende navn, men distinkt rolle:
      //      - Tjenester = lese-oversikt over status på eksterne credentials
      //        (Twilio, Resend, OpenAI, Anthropic, Stripe, Vipps, Klarna m.fl.)
      //        med "Test tilkobling"-knapp pr. tjeneste.
      //      - Integrasjoner = installer/konfigurer connectors fra connector-
      //        fundamentet (Task #481) + webhook-mappinger + innboks.
      //    For å gjøre forskjellen tydelig i menyen får hver et menytekst-
      //    suffiks ("Status" vs "Connectors") slik at admin ikke trenger å
      //    klikke seg inn for å skjønne hvilken side som gjør hva.
      items: [
        { id: "tjenester", label: "nav.items.servicesStatus",  icon: <span>◉</span>,  active: isActive("tjenester") },
        // Task #704 — "Skru på tracking"-veiviser. Samler Meta CAPI, GA4,
        // VAPID og PostNord/Bring på én flate så admin slipper å gjette
        // hvilken miljøvariabel som mangler.
        { id: "tracking-veiviser", label: "nav.items.trackingWizard", icon: <span>⊙</span>, active: isActive("tracking-veiviser") },
        // Task #392 — dedikert GA4-oppkoblingsflate (OAuth, property-velger,
        // sync-historikk og frakobling) under Koblinger-hub.
        { id: "ga4",       label: "nav.items.ga4Connection",   icon: <span>📈</span>, active: isActive("ga4") },
        { id: "tracking",  label: "nav.items.trackingSnippets", icon: <span>⊙</span>, active: isActive("tracking") },
        { id: "regnskap",  label: "nav.items.accountingSystem", icon: <span>∑</span>, active: isActive("regnskap") },
        // Task #1664 — Samlet Betalinger-rad (faner: Stripe/Vipps/Klarna/
        // Webhook-replay). URL-ene `/admin/koblinger/{stripe|vipps|klarna|
        // betalinger/replay}` virker fortsatt og åpner riktig fane.
        { id: "betalinger", label: "nav.items.payments",       icon: <span>$</span>,  active: isActive("betalinger") || isActive("stripe") || isActive("vipps") || isActive("klarna") || isActive("betalinger/replay") },
        // Task #391 — admin-UI for behavioral-engine-tenants (Invoyo,
        // matrixCORE, kommende partnere). Nøkkelrotasjon + scoring-konfig.
        { id: "engine-tenants", label: "nav.items.engineTenants", icon: <span>⚙</span>, active: isActive("engine-tenants") },
        // Task #481 — universelt connector-fundament: SecretStore + webhook-
        // ingestor + visuell mapping-editor + form-generert konfig pr. provider.
        { id: "integrasjoner", label: "nav.items.integrationsConnectors", icon: <span>⚛</span>, active: isActive("integrasjoner") },
      ],
    },
    {
      label: "nav.sections.syncAndErrors",
      items: [
        { id: "feil",      label: "nav.items.errorReport",     icon: <span>!</span>,  active: isActive("feil") },
        // Task #1536 — Innsiktsdashbord for auto-pause-prompten i
        // CrossFrontSyncIndicator (frekvens, accept/dismiss-rate, snitt
        // burst-størrelse) + tuning av terskler uten redeploy.
        { id: "auto-pause-innsikt", label: "nav.items.crossFrontAutoPause", icon: <span>⏸</span>, active: isActive("auto-pause-innsikt") },
        // Task #1498 — Surface `cross_front_repush_auto_skipped`-rader så
        // editor ser hvilke kopier auto-sync har hoppet over og når.
        { id: "auto-sync-hoppet-over", label: "nav.items.crossFrontAutoSkipped", icon: <span>⤳</span>, active: isActive("auto-sync-hoppet-over") },
      ],
    },
  ];
}

/**
 * Unified navigation for the MatrixCore hub.
 * IDs are stable contracts — do not rename without updating callers.
 * Pass a string for single-id active state, or a predicate for tab-alias logic.
 *
 * The HUBS group is intentionally NOT here — hub switching belongs to the
 * top hub-strip, putting it in the sidebar would duplicate that affordance.
 */
// SetupBanner — sjekker /api/setup/health og viser en gul banner hvis
// påkrevde steg gjenstår. Lukkes per session via sessionStorage. Refresh
// hver 5. minutt så endringer blir synlige uten reload. Task #222.
interface SetupHealthLite { ok: boolean; requiredOutstanding: number; totalDone: number; totalSteps: number; }
function SetupBanner() {
  const { t } = useTranslation();
  const [health, setHealth] = useState<SetupHealthLite | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return sessionStorage.getItem("setup-banner-dismissed") === "1";
  });
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/setup/health", { credentials: "include" });
        if (!res.ok) return;
        const data: SetupHealthLite = await res.json();
        if (!cancelled) setHealth(data);
      } catch {
        // stille — banneret er ikke kritisk
      }
    };
    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);
  if (dismissed) return null;
  if (!health || health.ok) return null;
  return (
    <div className="px-8 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-3 text-[13px] text-amber-900" data-testid="banner-setup">
      <span aria-hidden>⚠</span>
      <span className="font-medium">Setup ufullstendig</span>
      <span className="text-amber-800">{t("_shell.stegGjenstaar", { outstanding: health.requiredOutstanding, done: health.totalDone, total: health.totalSteps })}</span>
      <a href="/admin/matrixcore/setup" className="ml-auto underline font-medium" data-testid="link-banner-setup">{"Gå til setup-wizard →"}</a>
      <button
        type="button"
        onClick={() => { sessionStorage.setItem("setup-banner-dismissed", "1"); setDismissed(true); }}
        className="text-amber-700 hover:text-amber-900 px-1"
        aria-label="Lukk"
        data-testid="btn-dismiss-banner"
      >×</button>
    </div>
  );
}

// Task #1742 — Dev-modus-banner: vises øverst i admin-skjallet når
// serveren rapporterer at BLOCK_OUTBOUND_COMMS er aktivt, slik at admin
// vet at e-post/SMS/push ikke faktisk sendes selv om logikken kjører
// gjennom. Lukkes per session via sessionStorage så den ikke spammer
// hver navigasjon, men kommer tilbake ved ny innlogging / ny fane.
interface EnvFlagsResponse { blockOutboundComms: boolean }
function DevModeBanner() {
  const [flags, setFlags] = useState<EnvFlagsResponse | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return sessionStorage.getItem("dev-mode-banner-dismissed") === "1";
  });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/env-flags", { credentials: "include" });
        if (!res.ok) return;
        const data: EnvFlagsResponse = await res.json();
        if (!cancelled) setFlags(data);
      } catch {
        // stille — banneret er ikke kritisk
      }
    })();
    return () => { cancelled = true; };
  }, []);
  if (dismissed) return null;
  if (!flags?.blockOutboundComms) return null;
  return (
    <div
      className="px-8 py-2 bg-amber-100 border-b border-amber-300 flex items-center gap-3 text-[13px] text-amber-900"
      data-testid="banner-dev-mode"
      role="status"
    >
      <span aria-hidden>⚠</span>
      <span className="font-semibold uppercase tracking-wider text-[11px]">Dev-modus</span>
      <span className="text-amber-900">Utgående e-post, SMS og push er blokkert</span>
      <button
        type="button"
        onClick={() => { sessionStorage.setItem("dev-mode-banner-dismissed", "1"); setDismissed(true); }}
        className="ml-auto text-amber-700 hover:text-amber-900 px-1"
        aria-label="Lukk dev-modus-banner"
        data-testid="btn-dismiss-dev-mode-banner"
      >×</button>
    </div>
  );
}

// Task #1660 — IDs som etter konsolideringen lever som faner på en delt
// "huvud"-side. F.eks. når brukeren er på /admin/matrixcore/workflows
// skal sidebaren markere "Automatisering"-raden (id `auto`) som aktiv.
const AUTOMATISERING_IDS = new Set(["auto", "autobygger", "workflows", "workflows-bygger", "workflows-kjoringer"]);
const AI_SENTER_IDS = new Set(["ai", "ai-stemme", "ai-pol", "ai-prompts", "mcp-klienter", "annonse-dna"]);
const RAPPORTER_IDS = new Set(["rapport", "regnskap-rapport", "nattrapporter", "inntekts-prognose", "skatte-rapporter"]);
const ORG_IDS = new Set(["org-profil", "dom-lok", "domene-providere", "sso", "team", "fakt-abo", "audit", "tilgang-logg", "gdpr", "compliance"]);
// Task #2493 — Skatt-konfig grupperes under "Innstillinger" (innst).
const INNST_IDS = new Set(["innst", "skatt-konfig"]);
const FUNKSJONER_IDS = new Set(["funksjoner", "funksjoner-per-front"]);

export function matrixcoreNav(active?: ActiveMatch): NavSection[] {
  const isActive = matcher(active);
  // Hjelper: marker "huvud"-raden som aktiv når brukeren er på en hvilken
  // som helst av de underliggende sidene som nå lever som faner.
  const groupActive = (ids: Set<string>) => Array.from(ids).some((id) => isActive(id));
  return [
    // Task #1660 — IA-rydding fra 40+ → ~12 sidemeny-valg. Drift-verktøy
    // (Cache, Backup, Jobber, Feature flags, Status & hendelser, Innboks-
    // makroer, Kunnskapsbase, Butikk-importer, Checkout-migrasjon,
    // Hjemskjerm-oppsett, SMS-maler) er flyttet ut av sidemenyen og
    // tilgjengelig via ⌘K-paletten / direkte URL. Alle eksisterende ruter
    // virker fortsatt.
    {
      label: "nav.sections.overview",
      items: [
        { id: "start",     label: "nav.items.start",          icon: <span>⌂</span>, active: isActive("start"), dot: isActive("start") },
        { id: "aktivitet", label: "nav.items.activityStream", icon: <span>≡</span>, active: isActive("aktivitet") },
        { id: "moduler",   label: "nav.items.modules",        icon: <span>◰</span>, active: isActive("moduler") },
        { id: "driftsko",  label: "nav.items.opsQueue",       icon: <span>◫</span>, active: isActive("driftsko") },
        // Task #3097 — Lansering-klar sjekkliste i Drift-seksjonen.
        { id: "lansering-sjekk", label: "Lansering-sjekk",     icon: <span>✓</span>, active: isActive("lansering-sjekk") },
        // Task #3064 — Drift-innboks: alle drift-varsler in-app
        // (default e-post AV; kritiske går fortsatt på e-post).
        // Task #3090 — Egen under-rad for varsel-preferanser slik at admin
        // kan hoppe rett til siden uten å åpne innboksen først.
        {
          id: "drift-innboks",
          label: "Drift-innboks",
          icon: <span>✉</span>,
          active: isActive("drift-innboks") || isActive("varsel-preferanser"),
          children: [
            {
              id: "varsel-preferanser",
              label: "Varsel-preferanser",
              active: isActive("varsel-preferanser"),
            },
          ],
        },
      ],
    },
    {
      label: "nav.sections.work",
      items: [
        { id: "auto",     label: "nav.items.automation", icon: <span>↻</span>, active: groupActive(AUTOMATISERING_IDS) },
        { id: "ai",       label: "nav.items.aiCenter",   icon: <span>◇</span>, active: groupActive(AI_SENTER_IDS) },
        { id: "rapport",  label: "nav.items.reports",    icon: <span>≡</span>, active: groupActive(RAPPORTER_IDS) },
      ],
    },
    {
      label: "nav.sections.brand",
      items: [
        { id: "brandbook", label: "nav.items.brandbook", icon: <span>◈</span>, active: isActive("brandbook") },
        // Task #2299 — Medlemskap & paid community.
        { id: "medlemskap", label: "Medlemskap", icon: <span>♛</span>, active: isActive("medlemskap") },
        // Task #2764 — App marketplace + extensions (kategori N).
        { id: "app-marketplace", label: "App marketplace", icon: <span>◎</span>, active: isActive("app-marketplace") },
      ],
    },
    {
      label: "nav.sections.organization",
      items: [
        { id: "org-profil", label: "nav.items.orgSettings", icon: <span>◉</span>, active: groupActive(ORG_IDS) },
        // Task #607 — Network-admin og Plattform-fakturering er gjemt bak
        // superadmin-rolle-sjekk i NerveShell, så de vises kun for
        // superadmin og teller ikke for vanlig admin.
        { id: "network",               label: "nav.items.networkAdmin",    icon: <span>◑</span>, active: isActive("network"), requiresSuperAdmin: true },
        { id: "plattform-fakturering", label: "nav.items.platformBilling", icon: <span>$</span>, active: isActive("plattform-fakturering"), requiresSuperAdmin: true },
      ],
    },
    {
      label: "nav.sections.multiFront",
      items: [
        { id: "setup",                 label: "nav.items.setupWizard",     icon: <span>◐</span>, active: isActive("setup") },
        { id: "virksomhet",            label: "Virksomhet & Kanaler",      icon: <span>◧</span>, active: isActive("virksomhet") || isActive("fronts") },
        // Task #2100 — «Temaer» har to faner (per-front overstyringer +
        // Hello-Front-håndtering). Sidebaren viser dem som under-rader så
        // brukeren kan navigere direkte til ønsket fane uten å klikke seg
        // gjennom siden først. Aktiv-markering speiler `?tab=`-query-en.
        (() => {
          const themesActive = isActive("temaer");
          const currentTab =
            typeof window !== "undefined"
              ? new URLSearchParams(window.location.search).get("tab")
              : null;
          return {
            id: "temaer",
            label: "nav.items.themes",
            icon: <span>◑</span>,
            active: themesActive,
            children: [
              {
                id: "temaer-overrides",
                label: "nav.items.themesOverrides",
                active: themesActive && currentTab === "overrides",
              },
              {
                id: "temaer-hello",
                label: "nav.items.themesHello",
                active: themesActive && (currentTab === "hello" || currentTab === null),
              },
            ],
          };
        })(),
        // Task #1660 — Funksjons-bryter samles til én side med scope-
        // toggle (alle / per front).
        { id: "funksjoner",            label: "nav.items.features",        icon: <span>⊟</span>, active: groupActive(FUNKSJONER_IDS) },
        { id: "designer-oversikt",     label: "nav.items.designerOverview", icon: <span>▦</span>, active: isActive("designer-oversikt") },
        { id: "storefront-deploy",     label: "nav.items.storefrontDeploy",  icon: <span>⇆</span>, active: isActive("storefront-deploy") },
        { id: "waas-hosting",          label: "WaaS Hosting",                icon: <span>☁</span>, active: isActive("waas-hosting") },
        { id: "waas-builder",          label: "WaaS Builder",                icon: <span>⚡</span>, active: isActive("waas-builder") },
        { id: "design-slot-innhold",   label: "nav.items.designSlotContent", icon: <span>✎</span>, active: isActive("design-slot-innhold") },
      ],
    },
    {
      label: "nav.sections.account",
      items: [
        { id: "innst", label: "nav.items.settings", icon: <span>⚙</span>, active: groupActive(INNST_IDS) },
        // Task #2493 — Skatt-rapporter (OSS, tolldeklarasjoner) +
        // skatt-konfig (per-land providers, VAT-validering).
        { id: "skatte-rapporter", label: "Skatte-rapporter", icon: <span>§</span>, active: isActive("skatte-rapporter") },
        { id: "skatt-konfig",     label: "Skatt-konfig",     icon: <span>%</span>, active: isActive("skatt-konfig") },
      ],
    },
  ];
}

const HubIcon = ({ hub, className = "w-3.5 h-3.5" }: { hub: HubKey; className?: string }) => {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (hub) {
    case "matrixcore":
      return (
        <svg viewBox="0 0 16 16" className={className} {...common}>
          <rect x="2.5" y="2.5" width="4" height="4" rx="0.8" />
          <rect x="9.5" y="2.5" width="4" height="4" rx="0.8" />
          <rect x="2.5" y="9.5" width="4" height="4" rx="0.8" />
          <rect x="9.5" y="9.5" width="4" height="4" rx="0.8" />
        </svg>
      );
    case "nettbutikk":
      return (
        <svg viewBox="0 0 16 16" className={className} {...common}>
          <path d="M3 5h10l-1 8.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1L3 5z" />
          <path d="M5.5 5V3.5a2.5 2.5 0 0 1 5 0V5" />
        </svg>
      );
    case "innhold":
      return (
        <svg viewBox="0 0 16 16" className={className} {...common}>
          <path d="M11 2.5l2.5 2.5L6 12.5l-3 .5.5-3L11 2.5z" />
          <path d="M9.5 4l2.5 2.5" />
        </svg>
      );
    case "marked":
      return (
        <svg viewBox="0 0 16 16" className={className} {...common}>
          <path d="M3 6.5v3l8 4V2.5l-8 4z" />
          <path d="M11 5v6" />
          <path d="M5.5 9.5v2a1.5 1.5 0 0 0 3 0v-1" />
        </svg>
      );
    case "koblinger":
      return (
        <svg viewBox="0 0 16 16" className={className} {...common}>
          <path d="M6.5 9.5L9.5 6.5" />
          <path d="M9 4.5l1-1a2.5 2.5 0 1 1 3.5 3.5l-1 1" />
          <path d="M7 11.5l-1 1a2.5 2.5 0 0 1-3.5-3.5l1-1" />
        </svg>
      );
    case "prosjekter":
      // Task #2965 — Prosjekter & Oppgaver fundament.
      return (
        <svg viewBox="0 0 16 16" className={className} {...common}>
          <rect x="2.5" y="3.5" width="11" height="9.5" rx="1" />
          <path d="M5 6.5h6" />
          <path d="M5 9h4" />
        </svg>
      );
  }
};

export const HUBS: { key: HubKey; label: string; color: string }[] = [
  { key: "matrixcore", label: "MatrixCore",     color: "#94A3B8" },
  { key: "nettbutikk", label: "Nettbutikk",     color: "#3B82F6" },
  { key: "innhold",    label: "Innhold & SEO",  color: "#8B5CF6" },
  { key: "marked",     label: "Markedsføring",  color: "#EC4899" },
  { key: "koblinger",  label: "Koblinger",      color: "#10B981" },
  // Task #2965 — Prosjekter & Oppgaver fundament.
  { key: "prosjekter", label: "Prosjekter",     color: "#F59E0B" },
];

type PropertyKind = "shop" | "landing" | "brand";
// Task #480: WorkspaceKey er nå en plain `string` (front.id) — fronter
// kommer fra /api/admin/me/fronts. Mock-listen lenger ned er kun fallback
// før API har svart.
type WorkspaceKey = string;

type Property = {
  key: WorkspaceKey;
  kind: PropertyKind;
  initials: string;
  name: string;
  org: string;
  role: string;
  members: string;
  color: string;
  defaultEnv: "PROD" | "STAGING" | "DEV";
  /** Live URL for the property — what you actually go look at. */
  domain: string;
  /** Hosting / commerce platform — drives the badge on the avatar. */
  platform: string;
  platformMark: string;
  platformColor: string;
  /** Headline metric shown in the switcher list. */
  metricLabel: string;
  metricValue: string;
  /** Publish status of the property itself (not the admin env). */
  status: "live" | "draft" | "paused";
  /** Task #480 — logo fra fronts.logo_url. Når satt brukes denne i avataren. */
  logoUrl?: string | null;
};

const WORKSPACES: Property[] = [
  // Nettbutikker
  { key: "royal-tan",        kind: "shop",    initials: "RT",  name: "Ditt Produkt",                org: "AS · Norge",    role: "Daglig leder",       members: "12 brukere", color: "#D4AF37", defaultEnv: "PROD",    domain: "royaltan.no",                  platform: "Shopify",     platformMark: "S", platformColor: "#95BF47", metricLabel: "ordre i dag",      metricValue: "234",         status: "live"  },
  { key: "nordic-glow",      kind: "shop",    initials: "NG",  name: "Nordic Glow",              org: "AB · Sverige",  role: "Admin",              members: "8 brukere",  color: "#3B82F6", defaultEnv: "PROD",    domain: "nordicglow.se",                platform: "Shopify",     platformMark: "S", platformColor: "#95BF47", metricLabel: "ordre i dag",      metricValue: "87",          status: "live"  },
  { key: "solskinn-beauty",  kind: "shop",    initials: "SB",  name: "Solskinn Beauty",          org: "ApS · Danmark", role: "Innholds­ansvarlig", members: "5 brukere",  color: "#EC4899", defaultEnv: "PROD",    domain: "solskinnbeauty.dk",            platform: "WooCommerce", platformMark: "W", platformColor: "#7F54B3", metricLabel: "ordre i dag",      metricValue: "42",          status: "live"  },
  { key: "stellar-tan-demo", kind: "shop",    initials: "ST",  name: "Stellar Tan",              org: "Demo · sandbox", role: "Eier",              members: "1 bruker",   color: "#8B5CF6", defaultEnv: "DEV",     domain: "stellartan.dev",               platform: "Shopify",     platformMark: "S", platformColor: "#95BF47", metricLabel: "syntetiske data",  metricValue: "—",           status: "draft" },
  // Landingssider
  { key: "lp-sommer-2026",   kind: "landing", initials: "S26", name: "Sommer 2026 — Bronse",     org: "Ditt Produkt",     role: "Daglig leder",       members: "3 brukere",  color: "#F59E0B", defaultEnv: "PROD",    domain: "royaltan.no/sommer-2026",      platform: "Webflow",     platformMark: "W", platformColor: "#146EF5", metricLabel: "konvertering",     metricValue: "4,2 %",       status: "live"  },
  { key: "lp-vip-klubb",     kind: "landing", initials: "VIP", name: "VIP-klubb innmelding",     org: "Ditt Produkt",     role: "Daglig leder",       members: "3 brukere",  color: "#10B981", defaultEnv: "PROD",    domain: "royaltan.no/vip",              platform: "Webflow",     platformMark: "W", platformColor: "#146EF5", metricLabel: "innmeldinger i dag", metricValue: "18",         status: "live"  },
  { key: "lp-ng-black-week", kind: "landing", initials: "BW",  name: "Black Week — Nordic Glow", org: "Nordic Glow",   role: "Admin",              members: "2 brukere",  color: "#6366F1", defaultEnv: "STAGING", domain: "nordicglow.se/black-week",     platform: "Shopify",     platformMark: "S", platformColor: "#95BF47", metricLabel: "lanseres",         metricValue: "om 3 dager",  status: "draft" },
  // Merkevareside
  { key: "brand-royal-tan",  kind: "brand",   initials: "RT",  name: "Ditt Produkt — om-side",      org: "Ditt Produkt AS",  role: "Daglig leder",       members: "4 brukere",  color: "#A855F7", defaultEnv: "PROD",    domain: "om.royaltan.no",               platform: "Webflow",     platformMark: "W", platformColor: "#146EF5", metricLabel: "besøk i dag",      metricValue: "1 248",       status: "live"  },
];

const KIND_LABEL: Record<PropertyKind, string> = {
  shop:    "Nettbutikk",
  landing: "Landingsside",
  brand:   "Merkevareside",
};
const KIND_PLURAL: Record<PropertyKind, string> = {
  shop:    "Nettbutikker",
  landing: "Landingssider",
  brand:   "Merkevaresider",
};
const KIND_ORDER: PropertyKind[] = ["shop", "landing", "brand"];

const STATUS_PILL: Record<Property["status"], { label: string; dot: string; bg: string; fg: string }> = {
  live:   { label: "Live",   dot: "#10b981", bg: "rgba(16,185,129,0.14)",  fg: "#6ee7b7" },
  draft:  { label: "Utkast", dot: "#71717a", bg: "rgba(113,113,122,0.18)", fg: "#d4d4d8" },
  paused: { label: "Pauset", dot: "#f59e0b", bg: "rgba(245,158,11,0.16)",  fg: "#fcd34d" },
};

// Synthesizes a default "meta image" for a property — a small brand-tinted SVG
// that stands in for the site's og:image / favicon in the mockup. In a real
// implementation this is replaced by a fetch of the live og:image from the
// property's domain. The user can override per property by uploading their own
// image (see customIcons state in NerveShell).
function synthesizeMetaIcon(w: Property): string {
  const id = w.key.replace(/[^a-z0-9]/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`
    + `<defs>`
    + `<linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1">`
    + `<stop offset="0%" stop-color="${w.color}"/>`
    + `<stop offset="100%" stop-color="#0e0e13"/>`
    + `</linearGradient>`
    + `<radialGradient id="s${id}" cx="0.3" cy="0.25" r="0.7">`
    + `<stop offset="0%" stop-color="rgba(255,255,255,0.28)"/>`
    + `<stop offset="100%" stop-color="rgba(255,255,255,0)"/>`
    + `</radialGradient>`
    + `</defs>`
    + `<rect width="64" height="64" rx="12" fill="url(#g${id})"/>`
    + `<rect width="64" height="64" rx="12" fill="url(#s${id})"/>`
    + `<text x="32" y="40" font-family="Inter, system-ui, sans-serif" font-weight="800" font-size="22" fill="white" text-anchor="middle" letter-spacing="-0.5">${w.initials}</text>`
    + `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const DEFAULT_META_ICONS: Record<WorkspaceKey, string> = WORKSPACES.reduce((acc, w) => {
  acc[w.key] = synthesizeMetaIcon(w);
  return acc;
}, {} as Record<WorkspaceKey, string>);

type EnvKey = "prod" | "staging" | "dev";
// Task #801 — Verts-navn (host) hentes dynamisk fra `/api/admin/environments`
// (se `useQuery` i `NerveShell`). Statisk metadata (label/desc/color/warn)
// blir liggende her siden de er rent presentasjonelle. `host` er alltid
// `null` her — `mergedEnvs` i komponenten erstatter feltet med ekte verdi
// fra endepunktet, eller "—" mens dataen laster.
const ENV_META: { key: EnvKey; label: string; desc: string; color: string; warn?: string }[] = [
  { key: "prod",    label: "PROD",    desc: "Live · 8 kilder synket nå",                 color: "#10b981" },
  { key: "staging", label: "STAGING", desc: "Speiling av prod · sist sync 12 min siden", color: "#f59e0b", warn: "Trygg sandkasse — endringer påvirker ikke kunder" },
  { key: "dev",     label: "DEV",     desc: "Utviklingsmiljø · syntetiske data",         color: "#3b82f6", warn: "Kun for utviklere — ingen ekte ordre eller kunder" },
];
type EnvEntry = (typeof ENV_META)[number] & { host: string; hostLoading: boolean };

type SourceStatus = "live" | "ok" | "warn" | "off";
const SOURCES: { key: string; label: string; sub: string; status: SourceStatus; mark: string; markBg: string }[] = [
  { key: "shopify",  label: "Shopify",       sub: "Hovedbutikk · 234 ordre i dag",         status: "live", mark: "S", markBg: "#95BF47" },
  { key: "woo",      label: "WooCommerce",   sub: "Eldre butikk · 12 ordre i dag",         status: "live", mark: "W", markBg: "#7F54B3" },
  { key: "klaviyo",  label: "Klaviyo",       sub: "E-post + flows · synket 2 t siden",     status: "ok",   mark: "K", markBg: "#FF6900" },
  { key: "meta",     label: "Meta Ads",      sub: "Facebook + Instagram · 4 kampanjer",    status: "live", mark: "M", markBg: "#0668E1" },
  { key: "google",   label: "Google Ads",    sub: "Search + PMax · 6 kampanjer",           status: "live", mark: "G", markBg: "#4285F4" },
  { key: "tiktok",   label: "TikTok Ads",    sub: "3 kampanjer · ROAS 5.8x",               status: "warn", mark: "T", markBg: "#000000" },
  { key: "resend",   label: "Resend (e-post)", sub: "Transaksjons-e-post · 1 248 sendt",   status: "ok",   mark: "R", markBg: "#000000" },
  { key: "twilio",   label: "Twilio (SMS)",  sub: "OTP + varsler · 432 sendt",             status: "ok",   mark: "T", markBg: "#F22F46" },
];

export type PaletteItem = {
  id: string;
  label: string;
  sub?: string;
  shortcut?: string;
  hub?: HubKey;
  kind: "page" | "action" | "customer" | "order" | "article" | "product" | "subscription" | "signal";
  customerId?: string;
  /**
   * Task #802 — direkte URL for dynamiske treff (kunde-/ordre-/artikkel-rader
   * fra `useGlobalSearch`). Når satt, ruter `useAdminPaletteSelect` rett til
   * URL-en istedet for å bruke kind-spesifikk fallback.
   */
  href?: string;
  /**
   * Task #1111 — Stjernemerk-knapp i shell-paletten. Når satt brukes denne
   * pathen som nøkkel mot `/api/admin/user-prefs/favorite` og rendrer en ★-
   * knapp i raden. Settes på rader bygget fra brukerens favoritter / nylig
   * besøkte ruter slik at admin kan justere lista direkte fra ⌘K.
   */
  favoriteKey?: string;
};

// Task #1111 — Pene labels for kjente admin-ruter slik at "/admin/marked/kamp"
// vises som "Markedsføring → kamp" i FAVORITTER- og NYLIG BESØKT-listene.
// Holder samme oppførsel som `KommandoPalett.tsx::labelForRoute`.
const ROUTE_LABELS_PALETTE: Record<string, string> = {
  "/admin": "Hjemskjerm",
  "/admin/nettbutikk": "Nettbutikk",
  "/admin/innhold": "Innhold & SEO",
  "/admin/marked": "Markedsføring",
  "/admin/koblinger": "Koblinger",
};
// Task #1181 — Sortable wrapper for favoritt-rader i shell-paletten. Bruker en
// render-prop slik at handle-bindings kan vises inni rad-markup uten å måtte
// dele opp DOM-strukturen.
function ShellSortableFavRow({
  id,
  children,
}: {
  id: string;
  children: (handleProps: { attributes: Record<string, unknown>; listeners: Record<string, unknown> | undefined }) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <div ref={setNodeRef} style={style} data-testid={`shell-fav-sortable-${id}`}>
      {children({ attributes: attributes as Record<string, unknown>, listeners: listeners as Record<string, unknown> | undefined })}
    </div>
  );
}

function labelForAdminRoute(path: string): string {
  if (ROUTE_LABELS_PALETTE[path]) return ROUTE_LABELS_PALETTE[path];
  const parts = path.split("/").filter(Boolean);
  if (parts.length >= 3) return `${parts[1]} → ${parts.slice(2).join(" → ")}`;
  if (parts.length === 2) return parts[1];
  return path;
}

// Task #1182 — utled HubKey fra første path-segment under /admin slik at
// favoritt-/nylig-rader i ⌘K-paletten kan farges med samme hub-markør som
// de statiske Hubs-radene. `/admin` (uten segment) regnes som MatrixCore.
function hubFromAdminPath(path: string): HubKey | undefined {
  const parts = path.split("/").filter(Boolean);
  if (parts[0] !== "admin") return undefined;
  if (parts.length < 2) return "matrixcore";
  const seg = parts[1];
  if (seg === "nettbutikk" || seg === "innhold" || seg === "marked" || seg === "koblinger") {
    return seg;
  }
  return "matrixcore";
}

const STATIC_PALETTE_GROUPS: { group: string; items: PaletteItem[] }[] = [
  { group: "Hubs", items: [
    { id: "h-mc", label: "MatrixCore",     sub: "Sentralt panel · alle hubs",         hub: "matrixcore", kind: "page" },
    { id: "h-nb", label: "Nettbutikk",     sub: "Hovedoversikt · 485k i dag",         hub: "nettbutikk", kind: "page" },
    { id: "h-in", label: "Innhold & SEO",  sub: "Generering · publisering",            hub: "innhold",    kind: "page" },
    { id: "h-ma", label: "Markedsføring",  sub: "Aktive kampanjer · 14",               hub: "marked",     kind: "page" },
    { id: "h-ko", label: "Koblinger",      sub: "8 kilder · alle synker",              hub: "koblinger",  kind: "page" },
  ]},
  { group: "Handlinger", items: [
    { id: "a-ordre",     label: "Ny ordre",          sub: "Manuell registrering",       shortcut: "⌘N", kind: "action" },
    { id: "a-artikkel",  label: "Generer artikkel",  sub: "AI-flyt fra prompt",          shortcut: "⌘G", kind: "action" },
    { id: "a-kampanje",  label: "Lansér kampanje",   sub: "Velg kanal + budsjett",       shortcut: "⌘L", kind: "action" },
    { id: "a-kobling",   label: "Koble ny kilde",    sub: "Shopify, Klaviyo, Meta…",     shortcut: "⌘+", kind: "action" },
  ]},
  // Task #1665 — Drift-verktøy fjernet fra MatrixCore-sidemenyen i task #1660
  // får en egen oppdagbar gruppe i ⌘K. Hver oppføring deep-linker rett til
  // /admin/matrixcore/<slug> via `href`, som `useAdminPaletteSelect` ruter
  // direkte (kind:"page" + hub:"matrixcore" sikrer hub-markøren i raden).
  { group: "Drift", items: [
    { id: "d-cache-stats",        label: "Cache-statistikk",   sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/cache-stats" },
    { id: "d-backup",             label: "Backup",             sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/backup" },
    { id: "d-jobber",             label: "Jobber",             sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/jobber" },
    { id: "d-feature-flags",      label: "Feature flags",      sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/feature-flags" },
    { id: "d-status-incidenter",  label: "Status & hendelser", sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/status-incidenter" },
    { id: "d-innboks-makroer",    label: "Innboks-makroer",    sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/innboks-makroer" },
    { id: "d-kunnskapsbase",      label: "Kunnskapsbase",      sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/kunnskapsbase" },
    { id: "d-store-imports",      label: "Butikk-importer",    sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/store-imports" },
    { id: "d-checkout-migrasjon", label: "Checkout-migrasjon", sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/checkout-migrasjon" },
    { id: "d-hjemskjerm-oppsett", label: "Hjemskjerm-oppsett", sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/hjemskjerm-oppsett" },
    { id: "d-sms-maler",          label: "SMS-maler",          sub: "MatrixCore — drift", kind: "page", hub: "matrixcore", href: "/admin/matrixcore/sms-maler" },
  ]},
];

const STATUS_CFG: Record<SourceStatus, { dot: string; label: string }> = {
  live: { dot: "#10b981", label: "Live" },
  ok:   { dot: "#10b981", label: "OK" },
  warn: { dot: "#f59e0b", label: "Advarsel" },
  off:  { dot: "#71717a", label: "Av" },
};

export function NerveShell({
  brand,
  productName,
  pageCrumbs,
  pageTitle,
  pageSubtitle,
  nav,
  accent,
  activeHub,
  headerActions,
  liveLabel = "LIVE",
  user: userOverride,
  children,
}: {
  brand: string;
  productName: string;
  pageCrumbs: string[];
  pageTitle: string;
  pageSubtitle: string;
  nav: NavSection[];
  accent: NerveAccent;
  activeHub?: HubKey;
  headerActions?: ReactNode;
  liveLabel?: string;
  /**
   * Overstyr innlogget bruker (sjelden — brukes kun for snapshots/storybook).
   * Normalt skal komponenten lese ekte sesjon via `NerveAdminUserProvider` og
   * `useAdminMe()`. Hvis verdien er `null` viser shellet skeleton i avatar.
   */
  user?: NerveAdminUser | null;
  children: ReactNode;
}) {
  // Read real session from context. Override (`userOverride`) tar precedens
  // dersom forelder eksplisitt har sendt inn en bruker (snapshots/preview).
  const ctxUser = useNerveAdminUser();
  const user = userOverride !== undefined ? userOverride : ctxUser;
  const { toast } = useToast();
  const { t } = useTranslation();
  const onNavSelect = useNerveNavSelect();
  const onHubSelect = useNerveHubSelect();
  // Task #783 / #1071 — Leser `/api/admin/feature-toggles/effective` via
  // den felles `useEffectiveFeatures`-hooken (samme cache-key, TTL og
  // retry-strategi som `useFeatureMode`/`useFeatureEnabled`). Filter-
  // logikken under bruker `isFeatureEnabledIn` som default-on når data
  // mangler — bevisst valg så hele sidemenyen ikke "blinker bort" mens
  // cachen primes. Se doc-kommentar over `useEffectiveFeatures` for
  // hvordan denne defaulten skiller seg fra siden-nivå-bruken.
  const featureEffectiveQ = useEffectiveFeatures();
  const featureEffective = featureEffectiveQ.data ?? null;
  // Task #801 — Henter ekte verts-navn for prod/staging/dev fra
  // `/api/admin/environments`. Disse erstatter den hardkodede "—"-placeholderen
  // i miljø-velgeren slik at admin-brukere ser hvilket faktisk domene hvert
  // miljø peker på. Cacher i 5 min siden hosts svært sjelden endrer seg.
  type EnvHostsResponse = { environments: { key: EnvKey; host: string | null }[] };
  const envHostsQ = useQuery<EnvHostsResponse>({
    queryKey: ["/api/admin/environments"],
    queryFn: async (): Promise<EnvHostsResponse> => {
      const res = await fetch("/api/admin/environments", { credentials: "include" });
      if (!res.ok) throw new Error(`environments: ${res.status}`);
      return res.json();
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  const envHostsData = envHostsQ.data ?? null;

  // Task #944 — Henter ekte build-info fra `/api/admin/build-info` slik at
  // miljø-velgeren og system-status-footeren viser faktisk app-versjon
  // (fra package.json) og siste deploy (fra git-commit / build-mtime /
  // env-overstyring). Mens query-en laster viser UI-et "—" i stedet for
  // en hardkodet placeholder.
  type BuildInfoResponse = {
    version: string;
    lastDeployAt: string;
    commitSha: string | null;
    source: "build-artifact" | "env" | "git" | "dist-mtime" | "process-start";
  };
  const buildInfoQ = useQuery<BuildInfoResponse>({
    queryKey: ["/api/admin/build-info"],
    queryFn: async (): Promise<BuildInfoResponse> => {
      const res = await fetch("/api/admin/build-info", { credentials: "include" });
      if (!res.ok) throw new Error(`build-info: ${res.status}`);
      return res.json();
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  const buildInfo = buildInfoQ.data ?? null;
  const buildVersionLabel = buildInfo ? `v${buildInfo.version}` : "—";
  const buildDeployLabel = useMemo(() => {
    if (!buildInfo) return "—";
    const d = new Date(buildInfo.lastDeployAt);
    if (Number.isNaN(d.getTime())) return "—";
    const months = ["JAN", "FEB", "MAR", "APR", "MAI", "JUN", "JUL", "AUG", "SEP", "OKT", "NOV", "DES"];
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = months[d.getMonth()];
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${dd} ${mm} ${hh}:${mi}`;
  }, [buildInfo]);
  const onPaletteSelect = useNervePaletteSelect();

  // Task #336 — Live sidebar-tellere fra `/api/admin/sidebar-counts`. Polls
  // hvert 60. sek. når tab-en er synlig, pauses i bakgrunnen. Items uten
  // registrert live-id i SIDEBAR_LIVE_BADGE_IDS får ingen badge.
  const sidebarHubKey: SidebarHubKey = (activeHub ?? "matrixcore") as SidebarHubKey;
  const sidebarCounts = useSidebarCounts(sidebarHubKey);
  // Task #799 — abonner også på badge-counts og action-items, slik at
  // sidebar-badger som er knyttet til disse endepunktene får rødt
  // feil-punktum (ikke "0") når DB-/backend-svar feiler.
  const badgeCountsQ = useBadgeCounts();
  const actionItemsQ = useActionItems();
  const liveBadgeIds = useMemo(
    () => new Set(SIDEBAR_LIVE_BADGE_IDS[sidebarHubKey] ?? []),
    [sidebarHubKey],
  );
  const badgeKeyRemap = SIDEBAR_BADGE_KEY_REMAP[sidebarHubKey] ?? {};
  const computeBadge = (
    id: string,
  ): { value: string | number | null; isError: boolean; errorReason?: string } | null => {
    // Task #799 — badge-counts/action-items-feil overstyrer sidebar-counts
    // for relevante nav-items, slik at admin oppdager backend-/DB-
    // problemer i stedet for å se "0".
    const badgeCountsRelevant = BADGE_COUNTS_SIDEBAR_IDS.has(id);
    const actionItemsRelevant = ACTION_ITEMS_SIDEBAR_IDS.has(id);
    if (badgeCountsRelevant && badgeCountsQ.isError) {
      return { value: null, isError: true, errorReason: "Klarte ikke hente badge-tellinger fra serveren" };
    }
    if (actionItemsRelevant && actionItemsQ.isError) {
      return { value: null, isError: true, errorReason: "Klarte ikke hente handlingspunkter fra serveren" };
    }
    if (!liveBadgeIds.has(id)) return null;
    if (sidebarCounts.isError) return { value: null, isError: true, errorReason: "Klarte ikke hente live-teller" };
    if (sidebarCounts.isLoading) return { value: "—", isError: false };
    // Task #705 — Noen sidebar-id-er bruker en annen count-key (f.eks.
    // "oversikt"-lenken under Koblinger viser helse-feil-tellen).
    const lookupKey = badgeKeyRemap[id] ?? id;
    const n = sidebarCounts.counts[lookupKey];
    return { value: typeof n === "number" ? n : 0, isError: false };
  };
  // Interactive state for hub-strip pop-overs
  const [envOpen, setEnvOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifBtnRef = useRef<HTMLButtonElement | null>(null);
  const notifUnread = useNotifUnreadCount();
  const notifCount = notifUnread.data?.count ?? 0;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteIdx, setPaletteIdx] = useState(0);
  const [activeEnv, setActiveEnv] = useState<EnvKey>("prod");
  const [enabledSources, setEnabledSources] = useState<Set<string>>(new Set(SOURCES.map((s) => s.key)));
  const [sourceQuery, setSourceQuery] = useState("");
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  // Task #483 — front-provisjonerings-wizard. Åpnes fra "+ Ny front" i
  // site-switcheren og fra Fronts-siden via en custom event.
  const [frontWizardOpen, setFrontWizardOpen] = useState(false);
  const [frontWizardResumeId, setFrontWizardResumeId] = useState<string | null>(null);
  // Task #1496 — `focusStep` lar callers (f.eks. DNS-badge i front-listen) be
  // wizarden om å åpne et bestemt steg direkte (typisk "domain" som inneholder
  // DNS-re-trigger-panelet) i stedet for default første steg.
  const [frontWizardFocusStep, setFrontWizardFocusStep] = useState<string | null>(null);
  useEffect(() => {
    function onOpen(e: Event) {
      const detail = (e as CustomEvent<{ frontId?: string | null; focusStep?: string | null }>).detail ?? {};
      setFrontWizardResumeId(detail.frontId ?? null);
      setFrontWizardFocusStep(detail.focusStep ?? null);
      setFrontWizardOpen(true);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("matrixcore:open-front-wizard", onOpen as EventListener);
      return () => window.removeEventListener("matrixcore:open-front-wizard", onOpen as EventListener);
    }
  }, []);

  // Task #480 — site-switcher henter ekte fronter via /api/admin/me/fronts.
  // Hver rad mappes til Property-formen den eksisterende dropdown-en bruker
  // (kind defaultes til "shop" siden vi ikke skiller på dette i schema enda).
  const queryClient = useQueryClient();
  type ApiFront = {
    id: string;
    slug: string;
    name: string;
    domain: string | null;
    primaryColor: string | null;
    logoUrl: string | null;
    isDefault: boolean | null;
    role: "owner" | "editor" | "viewer" | "custom";
    customLabel: string | null;
  };
  type ApiFrontsResponse = { activeFrontId: string | null; fronts: ApiFront[] };
  const { data: frontsData } = useQuery<ApiFrontsResponse>({
    queryKey: ["/api/admin/me/fronts"],
    staleTime: 30_000,
  });
  const FRONT_ROLE_LABEL: Record<string, string> = {
    owner: "Eier",
    editor: "Redaktør",
    viewer: "Leser",
    custom: "Tilpasset",
  };
  const apiWorkspaces = useMemo<Property[]>(() => {
    const list = frontsData?.fronts ?? [];
    if (list.length === 0) return [];
    return list.map((f, i) => {
      const initials = (f.name.match(/\b[A-ZÆØÅ]/g) || [f.name[0] ?? "?"]).join("").slice(0, 3).toUpperCase();
      const color = f.primaryColor || ["#D4AF37","#3B82F6","#EC4899","#8B5CF6","#10B981","#A855F7","#F59E0B","#6366F1"][i % 8];
      return {
        key: f.id,
        kind: "shop" as PropertyKind,
        initials,
        name: f.name,
        org: f.domain || f.slug,
        role: f.role === "custom" && f.customLabel ? f.customLabel : (FRONT_ROLE_LABEL[f.role] ?? f.role),
        members: f.isDefault ? "Standard-front" : "—",
        color,
        defaultEnv: "PROD" as const,
        domain: f.domain || `${f.slug}.example.com`,
        platform: "Matrixcore",
        platformMark: "M",
        platformColor: "#6366F1",
        metricLabel: f.isDefault ? "standard" : "front",
        metricValue: f.slug,
        status: "live" as const,
        logoUrl: f.logoUrl ?? null,
      };
    });
  }, [frontsData]);

  // Bruk ekte fronter når de er lastet, ellers mock for å unngå tom UI.
  const effectiveWorkspaces: Property[] = apiWorkspaces.length > 0 ? apiWorkspaces : WORKSPACES;
  const initialActive: WorkspaceKey = (frontsData?.activeFrontId ?? frontsData?.fronts[0]?.id ?? "royal-tan") as WorkspaceKey;
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceKey>(initialActive);
  // Synk inn aktiv front fra API når den endrer seg (f.eks. ved første last).
  useEffect(() => {
    const next = frontsData?.activeFrontId ?? frontsData?.fronts[0]?.id;
    if (next && next !== activeWorkspace) setActiveWorkspace(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frontsData?.activeFrontId, frontsData?.fronts.length]);

  // Bytt aktiv front: POST + invalider alle admin-spørringer.
  async function switchActiveFront(frontId: string) {
    setActiveWorkspace(frontId);
    setWorkspaceOpen(false);
    if (apiWorkspaces.length === 0) return; // mock-modus, ingen API-call
    try {
      const res = await fetch("/api/admin/me/active-front", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frontId }),
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast({ title: "Kunne ikke bytte front", description: err.error ?? "Ukjent feil", variant: "destructive" });
        return;
      }
      // Tving alle admin-data til å re-hente med ny aktiv front.
      queryClient.invalidateQueries();
    } catch (err) {
      toast({ title: "Kunne ikke bytte front", description: String(err), variant: "destructive" });
    }
  }
  const [workspaceQuery, setWorkspaceQuery] = useState("");
  const [workspaceFilter, setWorkspaceFilter] = useState<"all" | PropertyKind>("all");
  // Per-property uploaded image overrides. When a key is absent, the property
  // falls back to its default meta image (DEFAULT_META_ICONS).
  const [customIcons, setCustomIcons] = useState<Partial<Record<WorkspaceKey, string>>>({});
  const [uploadTarget, setUploadTarget] = useState<WorkspaceKey | null>(null);
  const iconFileInputRef = useRef<HTMLInputElement>(null);
  // Hjelp-rundtur: åpnes manuelt via "?"-knappen, eller automatisk på første
  // besøk når brukeren ikke har sett tour-en før.
  const [hjelpAapen, setHjelpAapen] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (!window.localStorage.getItem(TOUR_SEEN_KEY)) {
        setHjelpAapen(true);
      }
    } catch {
      // localStorage kan være blokkert (privat-modus, sandbox); behold default.
    }
  }, []);
  const lukkHjelp = () => {
    setHjelpAapen(false);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(TOUR_SEEN_KEY, "1");
    } catch {
      // ignorer — neste sesjon vil bare vise tour på nytt.
    }
  };

  // Task #480: Front-spesifikk logo (logo_url) tar prioritet over user-uploaded
  // override og generert default. Dette gjør at site-switcher viser ekte
  // brand-thumbnails per front så snart de er konfigurert.
  const getPropertyIcon = (w: Property): string =>
    w.logoUrl || customIcons[w.key] || DEFAULT_META_ICONS[w.key] || synthesizeMetaIcon(w);
  const hasCustomIcon = (w: Property): boolean => customIcons[w.key] !== undefined;

  const triggerIconUpload = (key: WorkspaceKey) => {
    setUploadTarget(key);
    requestAnimationFrame(() => iconFileInputRef.current?.click());
  };

  const handleIconFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = uploadTarget;
    e.target.value = "";
    if (!file || !target) {
      setUploadTarget(null);
      return;
    }
    // Guardrail: reject files above ~2 MB to avoid bloating state with massive
    // base64 data URLs. Real implementation would resize/compress server-side.
    const MAX_BYTES = 2 * 1024 * 1024;
    if (file.size > MAX_BYTES) {
      setUploadTarget(null);
      toast({
        variant: "destructive",
        title: "For stort bilde",
        description: "Bildet overstiger grensen på 2 MB. Velg et mindre bilde og prøv igjen.",
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCustomIcons((prev) => ({ ...prev, [target]: reader.result as string }));
      }
      setUploadTarget(null);
    };
    reader.onerror = () => setUploadTarget(null);
    reader.readAsDataURL(file);
  };

  const clearCustomIcon = (key: WorkspaceKey) => {
    setCustomIcons((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const envRef = useRef<HTMLDivElement>(null);
  const sourcesRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const paletteOverlayRef = useRef<HTMLDivElement>(null);
  const paletteTriggerRef = useRef<HTMLElement | null>(null);

  // Task #801 — Slå sammen statisk env-metadata med live verts-navn fra
  // `/api/admin/environments`. Mens spørringen pågår viser vi "—" som
  // placeholder (skeleton); når data er på plass byttes det ut med ekte
  // host fra runtime-config / `site_settings`. Hvis et miljø ikke har en
  // konfigurert vert (f.eks. ingen staging-domene satt) viser vi "ikke
  // konfigurert" i stedet for å lyve med "—".
  const mergedEnvs: EnvEntry[] = useMemo(() => {
    const byKey = new Map(envHostsData?.environments?.map((e) => [e.key, e.host]) ?? []);
    return ENV_META.map((meta) => {
      const liveHost = byKey.get(meta.key);
      const isLoading = envHostsQ.isLoading;
      const host = isLoading
        ? "—"
        : (liveHost && liveHost.length > 0 ? liveHost : "ikke konfigurert");
      return { ...meta, host, hostLoading: isLoading };
    });
  }, [envHostsData, envHostsQ.isLoading]);
  const env = mergedEnvs.find((e) => e.key === activeEnv) || mergedEnvs[0];
  const workspace = effectiveWorkspaces.find((w) => w.key === activeWorkspace) || effectiveWorkspaces[0];
  const enabledCount = enabledSources.size;

  const filteredSources = SOURCES.filter((s) =>
    !sourceQuery ? true : (s.label + " " + s.sub).toLowerCase().includes(sourceQuery.toLowerCase())
  );

  // Property-switcher filter pipeline — kind-tab + free-text search across name/domain/org.
  const filteredProperties = effectiveWorkspaces.filter((w) => {
    if (workspaceFilter !== "all" && w.kind !== workspaceFilter) return false;
    if (!workspaceQuery) return true;
    const q = workspaceQuery.toLowerCase();
    return (w.name + " " + w.domain + " " + w.org).toLowerCase().includes(q);
  });
  const kindCounts: Record<PropertyKind, number> = {
    shop:    effectiveWorkspaces.filter((w) => w.kind === "shop").length,
    landing: effectiveWorkspaces.filter((w) => w.kind === "landing").length,
    brand:   effectiveWorkspaces.filter((w) => w.kind === "brand").length,
  };

  // Task #802 — debounce paletteQuery slik at vi ikke spammer
  // /api/admin/search ved hvert tastetrykk. Speiler 50ms-debouncen som
  // KommandoPalett.tsx bruker for fullskjerm-versjonen.
  const [paletteDebounced, setPaletteDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setPaletteDebounced(paletteQuery.trim()), 50);
    return () => clearTimeout(t);
  }, [paletteQuery]);

  // Live globalt søk når paletten er åpen og brukeren har skrevet ≥2 tegn.
  // Hooken er selv enabled-gated på denne grensen, så vi unngår tomme kall.
  const paletteSearch = useGlobalSearchV2(paletteOpen ? paletteDebounced : "");
  const paletteSearchHits = paletteSearch.data;
  // Klamp markert rad til 0 når søk-resultatene endrer seg slik at ↑↓
  // ikke står på en rad som ble fjernet av en nyere respons.
  useEffect(() => {
    setPaletteIdx(0);
  }, [paletteDebounced, paletteSearchHits]);

  const customerNameFor = (c: GlobalSearchCustomerHit): string => {
    const name = `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim();
    return name || c.email || c.phone || "Ukjent kunde";
  };
  const orderNameFor = (o: GlobalSearchOrderHit): string => {
    const name = `${o.firstName ?? ""} ${o.lastName ?? ""}`.trim();
    return name || o.email || o.phone || "Ukjent kunde";
  };
  const fmtNok = (n: number): string => `kr ${Math.round(n).toLocaleString("nb-NO")}`;

  const customerToPaletteItem = (c: GlobalSearchCustomerHit): PaletteItem => ({
    id: `cust-${c.id}`,
    label: customerNameFor(c),
    sub: `${c.totalOrders} ordre · ${fmtNok(c.totalRevenue || 0)}${c.rfmSegment ? ` · ${c.rfmSegment}` : ""}`,
    kind: "customer",
    customerId: c.id,
  });
  const orderToPaletteItem = (o: GlobalSearchOrderHit): PaletteItem => {
    const ordreNr = o.wooOrderId ? `#${o.wooOrderId}` : `#${o.id.slice(0, 6)}`;
    return {
      id: `ord-${o.id}`,
      label: `Ordre ${ordreNr}`,
      sub: `${orderNameFor(o)} · ${fmtNok(o.orderValue || 0)} · ${o.status}`,
      kind: "order",
      hub: "nettbutikk",
      href: `/admin/nettbutikk/ordre?focus=${encodeURIComponent(o.id)}`,
    };
  };
  const articleToPaletteItem = (a: GlobalSearchArticleHit): PaletteItem => ({
    id: `art-${a.id}`,
    label: a.title || a.slug,
    sub: `Artikkel · ${a.status}${a.publishedAt ? " · publisert" : ""}`,
    kind: "article",
    hub: "innhold",
    href: `/admin/artikkel/${a.id}`,
  });
  const productToPaletteItem = (p: GlobalSearchProduct): PaletteItem => ({
    id: `prod-${p.id}`,
    label: p.name,
    sub: `Produkt · ${p.slug} · ${p.status}`,
    kind: "product",
    hub: "nettbutikk",
    href: `/admin/nettbutikk/prod?focus=${encodeURIComponent(p.id)}`,
  });
  const subscriptionToPaletteItem = (s: GlobalSearchSubscription): PaletteItem => {
    const id = s.wooSubscriptionId ? `#${s.wooSubscriptionId}` : `#${s.id.slice(0, 6)}`;
    return {
      id: `sub-${s.id}`,
      label: `Abonnement ${id}`,
      sub: `${s.phone ?? "uten tlf"} · ${s.status}${s.recurringAmount ? ` · ${fmtNok(s.recurringAmount)}` : ""}`,
      kind: "subscription",
      hub: "nettbutikk",
      href: `/admin/nettbutikk/abo?focus=${encodeURIComponent(s.id)}`,
    };
  };
  const signalToPaletteItem = (s: GlobalSearchSignal): PaletteItem => ({
    id: `sig-${s.id}`,
    label: s.title,
    sub: `Smart-inbox · ${s.severity} — ${s.body.slice(0, 80)}`,
    kind: "signal",
    hub: "nettbutikk",
    href: `/admin/nettbutikk/smart-inboks?tab=smart&focus=${encodeURIComponent(s.id)}`,
  });

  // Task #1111 — Brukerens favoritter og siste besøkte ruter for tom-søk-
  // visningen. Samme kilde (`/api/admin/user-prefs`) som fullskjerm-paletten
  // (`KommandoPalett.tsx`) bruker, slik at ⌘K viser samme lista uansett
  // hvor den åpnes fra.
  const userPrefsQ = useAdminUserPrefs();
  const serverFavoritesRaw = userPrefsQ.data?.favorites ?? null;
  // Task #1181 — optimistisk lokal rekkefølge på favoritter for drag-and-drop /
  // Alt+↑↓. Resettes så snart server-data faktisk endrer seg.
  const [localFavOrder, setLocalFavOrder] = useState<string[] | null>(null);
  useEffect(() => { setLocalFavOrder(null); }, [serverFavoritesRaw?.join("|")]);
  const userFavorites = useMemo(() => {
    const base = serverFavoritesRaw ?? [];
    if (!localFavOrder) return base;
    const baseSet = new Set(base);
    const ordered = localFavOrder.filter((p) => baseSet.has(p));
    const seen = new Set(ordered);
    for (const p of base) if (!seen.has(p)) ordered.push(p);
    return ordered;
  }, [serverFavoritesRaw, localFavOrder]);
  const userRecentRoutes = userPrefsQ.data?.recentRoutes ?? [];
  const toggleFavoritePath = async (path: string) => {
    const isFav = userFavorites.includes(path);
    await toggleFavoriteRoute(path, isFav ? "remove" : "add");
    queryClient.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
  };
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
      queryClient.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
    });
  };
  const favDndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onFavDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIdx = userFavorites.indexOf(String(active.id));
    const newIdx = userFavorites.indexOf(String(over.id));
    if (oldIdx < 0 || newIdx < 0) return;
    persistFavoriteOrder(arrayMove(userFavorites, oldIdx, newIdx));
  };

  // Task #2112 — Live KPI i ⌘K-paletten: Markedsføring-raden viste tidligere
  // "Aktive kampanjer · 14" som hardkodet tekst. Henter nå antallet fra
  // `useMarketingStats` og faller tilbake til "—" mens query-en laster /
  // feiler, slik at vi aldri viser feil tall.
  const marketingStats = useMarketingStats();
  const paletteGroups = useMemo(() => {
    const liveCount = marketingStats.data?.activeCampaigns;
    const subText = typeof liveCount === "number"
      ? `Aktive kampanjer · ${liveCount}`
      : "Aktive kampanjer · —";
    return STATIC_PALETTE_GROUPS.map((g) => ({
      ...g,
      items: g.items.map((it) => (it.id === "h-ma" ? { ...it, sub: subText } : it)),
    }));
  }, [marketingStats.data?.activeCampaigns]);

  // Flat palette list — dynamiske live-treff når brukeren søker, ellers
  // de statiske side-/handlings-gruppene som "tomt søk"-visning.
  const flatPalette = useMemo<{ groupLabel: string; item: PaletteItem }[]>(() => {
    const out: { groupLabel: string; item: PaletteItem }[] = [];
    const q = paletteDebounced.toLowerCase();
    if (paletteDebounced.length >= 2) {
      const customers = paletteSearchHits?.customers ?? [];
      const orders = paletteSearchHits?.orders ?? [];
      const articles = paletteSearchHits?.articles ?? [];
      const products = paletteSearchHits?.products ?? [];
      const subscriptions = paletteSearchHits?.subscriptions ?? [];
      const signals = paletteSearchHits?.signals ?? [];
      customers.slice(0, 5).forEach((c) =>
        out.push({ groupLabel: "Kunder", item: customerToPaletteItem(c) }),
      );
      orders.slice(0, 5).forEach((o) =>
        out.push({ groupLabel: "Ordrer", item: orderToPaletteItem(o) }),
      );
      products.slice(0, 5).forEach((p) =>
        out.push({ groupLabel: "Produkter", item: productToPaletteItem(p) }),
      );
      subscriptions.slice(0, 5).forEach((s) =>
        out.push({ groupLabel: "Abonnement", item: subscriptionToPaletteItem(s) }),
      );
      signals.slice(0, 5).forEach((s) =>
        out.push({ groupLabel: "Smart-inbox", item: signalToPaletteItem(s) }),
      );
      articles.slice(0, 5).forEach((a) =>
        out.push({ groupLabel: "Artikler", item: articleToPaletteItem(a) }),
      );
      // Behold matchende statiske handlinger/sider som sekundære treff slik
      // at brukeren fortsatt kan hoppe til Hubs eller utløse handlinger
      // mens de skriver et søk (f.eks. "kampanje" → "Lansér kampanje").
      paletteGroups.forEach((g) => {
        g.items.forEach((it) => {
          if ((it.label + " " + (it.sub || "")).toLowerCase().includes(q)) {
            out.push({ groupLabel: g.group, item: it });
          }
        });
      });
      return out;
    }
    // Tomt/for kort søk → vis brukerens favoritter og nylig besøkte ruter
    // først (Task #1111), deretter statiske Hubs og Handlinger.
    userFavorites.forEach((path) => {
      out.push({
        groupLabel: "Favoritter",
        item: {
          id: `fav-${path}`,
          label: labelForAdminRoute(path),
          sub: path,
          kind: "page",
          hub: hubFromAdminPath(path),
          href: path,
          favoriteKey: path,
        },
      });
    });
    // Filtrer bort favoritter fra "nylig besøkt" så samme rute ikke
    // dukker opp to ganger på rad i tom-søk-visningen.
    const favSet = new Set(userFavorites);
    userRecentRoutes
      .filter((p) => !favSet.has(p))
      .slice(0, 8)
      .forEach((path, i) => {
        out.push({
          groupLabel: "Nylig besøkt",
          item: {
            id: `recent-${i}-${path}`,
            label: labelForAdminRoute(path),
            sub: path,
            kind: "page",
            hub: hubFromAdminPath(path),
            href: path,
            favoriteKey: path,
          },
        });
      });
    paletteGroups.forEach((g) => {
      g.items.forEach((it) => {
        if (!paletteQuery || (it.label + " " + (it.sub || "")).toLowerCase().includes(q)) {
          out.push({ groupLabel: g.group, item: it });
        }
      });
    });
    return out;
  }, [paletteDebounced, paletteQuery, paletteSearchHits, userFavorites, userRecentRoutes, paletteGroups]);

  // Keyboard: ⌘K toggles palette globally, Esc closes any open overlay,
  // ↑↓ navigates palette items, Enter selects, Tab is trapped inside palette.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMeta = e.metaKey || e.ctrlKey;
      // Global ⌘K — intentional global shortcut, works even from inputs
      if (isMeta && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        setPaletteQuery("");
        setPaletteIdx(0);
        return;
      }
      if (e.key === "Escape") {
        setPaletteOpen(false);
        setEnvOpen(false);
        setSourcesOpen(false);
        setWorkspaceOpen(false);
        return;
      }
      if (!paletteOpen) return;
      // Task #1181 — Alt+↑/↓ flytter valgt favoritt opp/ned uten å forlate
      // paletten, så reorder kan gjøres uten musa.
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        const sel = flatPalette[paletteIdx];
        const favKey = sel?.item?.favoriteKey;
        if (sel?.groupLabel === "Favoritter" && favKey && userFavorites.includes(favKey)) {
          e.preventDefault();
          const idx = userFavorites.indexOf(favKey);
          const target = e.key === "ArrowUp" ? idx - 1 : idx + 1;
          if (target < 0 || target >= userFavorites.length) return;
          persistFavoriteOrder(arrayMove(userFavorites, idx, target));
          const delta = target - idx;
          setPaletteIdx((i) => Math.max(0, Math.min(flatPalette.length - 1, i + delta)));
          return;
        }
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setPaletteIdx((i) => Math.min(i + 1, Math.max(0, flatPalette.length - 1)));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setPaletteIdx((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const selected = flatPalette[paletteIdx];
        if (selected && onPaletteSelect) onPaletteSelect(selected.item);
        setPaletteOpen(false);
      } else if (e.key === "Tab") {
        // Focus trap inside palette modal
        const modal = paletteOverlayRef.current;
        if (!modal) return;
        const focusables = modal.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [paletteOpen, flatPalette, paletteIdx, onPaletteSelect, userFavorites]);

  // Click outside to close env/sources/workspace dropdowns
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (envOpen && envRef.current && !envRef.current.contains(t)) setEnvOpen(false);
      if (sourcesOpen && sourcesRef.current && !sourcesRef.current.contains(t)) setSourcesOpen(false);
      if (workspaceOpen && workspaceRef.current && !workspaceRef.current.contains(t)) setWorkspaceOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [envOpen, sourcesOpen, workspaceOpen]);

  // Auto-focus palette input on open; restore focus to trigger on close
  useEffect(() => {
    if (paletteOpen) {
      paletteTriggerRef.current = (document.activeElement as HTMLElement) || null;
      const id = setTimeout(() => paletteInputRef.current?.focus(), 10);
      return () => clearTimeout(id);
    } else if (paletteTriggerRef.current) {
      const el = paletteTriggerRef.current;
      paletteTriggerRef.current = null;
      // Defer to allow modal unmount to complete
      setTimeout(() => el.focus(), 0);
    }
  }, [paletteOpen]);

  const toggleSource = (key: string) => {
    setEnabledSources((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* Task #3064 — Engangs cutover-banner som forklarer at drift-varsler
          ikke lenger spammer e-post. Kan skjules per bruker. */}
      <DriftInboxCutoverBanner />
      {/* Hub-strip — global hub-velger (spans full width above everything) */}
      <div
        className="relative flex items-stretch h-12 shrink-0 px-3 z-20"
        style={{
          background: "linear-gradient(180deg, #0b0b0f 0%, #0a0a0d 100%)",
          boxShadow: "inset 0 -1px 0 rgba(255,255,255,0.06), 0 1px 0 rgba(0,0,0,0.4)",
        }}
      >
        {/* Workspace switcher */}
        <div ref={workspaceRef} className="relative z-10 self-center mr-2">
          <button
            type="button"
            onClick={() => { setWorkspaceOpen((o) => !o); setEnvOpen(false); setSourcesOpen(false); }}
            className="flex items-center gap-2.5 pr-3 pl-1 py-1.5 transition rounded-md group"
            style={{
              width: "228px",
              background: workspaceOpen ? "rgba(255,255,255,0.06)" : "transparent",
              boxShadow: workspaceOpen ? "inset 0 0 0 1px rgba(255,255,255,0.10)" : "inset 0 0 0 1px transparent",
            }}
            onMouseEnter={(e) => { if (!workspaceOpen) e.currentTarget.style.background = "rgba(255,255,255,0.04)"; }}
            onMouseLeave={(e) => { if (!workspaceOpen) e.currentTarget.style.background = "transparent"; }}
            data-testid="btn-workspace"
            aria-haspopup="menu"
            aria-expanded={workspaceOpen}
            aria-label={t("_shell.byttSideButikkNaa", { workspacename: workspace.name, workspacedomain: workspace.domain })}
          >
            <div className="relative shrink-0 ml-0.5">
              <div
                className="w-7 h-7 rounded-md overflow-hidden bg-zinc-900"
                style={{ boxShadow: `inset 0 0 0 1px ${workspace.color}55, 0 4px 10px -4px ${workspace.color}aa` }}
                aria-hidden="true"
              >
                <img
                  src={getPropertyIcon(workspace)}
                  alt=""
                  className="w-full h-full object-cover"
                  draggable={false}
                  data-testid={`img-property-icon-trigger-${workspace.key}`}
                />
              </div>
              {/* Platform badge — bottom-right corner */}
              <span
                className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded grid place-items-center text-[7px] font-bold text-white"
                style={{ background: workspace.platformColor, boxShadow: "0 0 0 1.5px #0b0b0f" }}
                aria-hidden="true"
                title={workspace.platform}
              >
                {workspace.platformMark}
              </span>
            </div>
            <div className="flex flex-col items-start min-w-0">
              <div className="text-[11.5px] font-semibold text-zinc-100 leading-none tracking-tight truncate w-full">{workspace.name}</div>
              <div className="text-[9px] text-zinc-500 font-mono tracking-tight mt-0.5 truncate w-full">{workspace.domain}</div>
            </div>
            <svg viewBox="0 0 16 16" className="w-3 h-3 text-zinc-600 group-hover:text-zinc-400 transition ml-auto shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 6l3 3 3-3" />
            </svg>
          </button>

          {workspaceOpen && (
            <div
              role="menu"
              className="absolute left-0 top-[calc(100%+6px)] w-[440px] rounded-lg overflow-hidden z-50"
              style={{
                background: "linear-gradient(180deg, #0e0e13 0%, #08080c 100%)",
                boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08), 0 18px 50px -10px rgba(0,0,0,0.7), 0 0 0 1px rgba(0,0,0,0.4)",
                backdropFilter: "blur(20px)",
              }}
              data-testid="menu-workspace"
            >
              {/* Header — title + result count + search */}
              <div className="px-4 py-3 border-b border-white/5">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <div className="text-[9px] font-mono tracking-[0.2em] text-zinc-500 uppercase">Hopp til</div>
                    <div className="text-[12px] text-zinc-200 mt-0.5">Mine sider og butikker</div>
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                    <span className="text-white font-semibold">{filteredProperties.length}</span>
                    <span className="text-zinc-600"> / {effectiveWorkspaces.length}</span>
                  </div>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    value={workspaceQuery}
                    onChange={(e) => setWorkspaceQuery(e.target.value)}
                    placeholder={"Søk på navn eller domene…"}
                    className="w-full pl-7 pr-2 py-1.5 text-[11px] rounded font-mono bg-white/[0.04] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:bg-white/[0.07]"
                    style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)" }}
                    data-testid="input-workspace-search"
                  />
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-zinc-500 text-[11px]">⌕</span>
                </div>
              </div>

              {/* Filter tabs — kind */}
              <div className="flex items-center gap-1 px-2 py-2 border-b border-white/5 overflow-x-auto">
                {([
                  { k: "all" as const,     label: "Alle",          n: effectiveWorkspaces.length },
                  { k: "shop" as const,    label: "Nettbutikker",  n: kindCounts.shop },
                  { k: "landing" as const, label: "Landingssider", n: kindCounts.landing },
                  { k: "brand" as const,   label: "Merkevare",     n: kindCounts.brand },
                ]).map((t) => {
                  const isOn = workspaceFilter === t.k;
                  return (
                    <button
                      key={t.k}
                      type="button"
                      onClick={() => setWorkspaceFilter(t.k)}
                      className={`shrink-0 px-2.5 py-1 rounded text-[11px] transition flex items-center gap-1.5 ${
                        isOn
                          ? "text-white"
                          : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.05]"
                      }`}
                      style={isOn ? { background: "rgba(255,255,255,0.10)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.14)" } : undefined}
                      data-testid={`workspace-filter-${t.k}`}
                      aria-pressed={isOn}
                    >
                      <span className="font-medium">{t.label}</span>
                      <span className={`text-[9px] font-mono tabular-nums ${isOn ? "text-zinc-300" : "text-zinc-600"}`}>{t.n}</span>
                    </button>
                  );
                })}
              </div>

              {/* List — grouped by kind when "Alle" is on, otherwise flat */}
              <div className="py-1.5 max-h-[420px] overflow-y-auto">
                {filteredProperties.length === 0 && (
                  <div className="px-4 py-8 text-center text-[11px] text-zinc-500">
                    Ingen treff for «{workspaceQuery}»
                  </div>
                )}
                {KIND_ORDER.map((kind) => {
                  const items = filteredProperties.filter((w) => w.kind === kind);
                  if (items.length === 0) return null;
                  const showHeader = workspaceFilter === "all";
                  return (
                    <div key={kind} className="mb-1 last:mb-0">
                      {showHeader && (
                        <div className="px-4 pt-2 pb-1.5 text-[9px] font-mono tracking-[0.22em] text-zinc-600 uppercase flex items-center justify-between">
                          <span>{KIND_PLURAL[kind]}</span>
                          <span className="text-zinc-700">{items.length}</span>
                        </div>
                      )}
                      {items.map((w) => {
                        const active = w.key === activeWorkspace;
                        const pill = STATUS_PILL[w.status];
                        const isCustom = hasCustomIcon(w);
                        return (
                          <div
                            key={w.key}
                            role="menuitemradio"
                            aria-checked={active}
                            tabIndex={0}
                            onClick={() => {
                              // Property selection does not change the active env —
                              // env is a separate, intentional choice (avoids silently
                              // moving a STAGING/DEV session into PROD on switch).
                              switchActiveFront(w.key);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                switchActiveFront(w.key);
                              }
                            }}
                            className="w-full text-left px-3 py-2.5 transition flex items-center gap-3 hover:bg-white/[0.04] group cursor-pointer focus:outline-none focus:bg-white/[0.05]"
                            data-testid={`workspace-option-${w.key}`}
                          >
                            {/* Avatar — meta image (default) or uploaded override, with platform badge + hover upload affordance */}
                            <div className="relative shrink-0">
                              <div
                                className="w-9 h-9 rounded-md overflow-hidden bg-zinc-900"
                                style={{ boxShadow: `inset 0 0 0 1px ${w.color}55, 0 4px 10px -4px ${w.color}aa` }}
                                aria-hidden="true"
                              >
                                <img
                                  src={getPropertyIcon(w)}
                                  alt=""
                                  className="w-full h-full object-cover"
                                  draggable={false}
                                  data-testid={`img-property-icon-${w.key}`}
                                />
                              </div>
                              {/* Upload overlay — appears on row hover */}
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); triggerIconUpload(w.key); }}
                                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); }}
                                className="absolute inset-0 rounded-md grid place-items-center opacity-0 group-hover:opacity-100 transition focus:opacity-100 focus:outline-none"
                                style={{ background: "rgba(8,8,12,0.72)" }}
                                title={isCustom ? "Bytt bilde" : "Last opp eget bilde (default: nettstedets meta-bilde)"}
                                aria-label={isCustom ? `Bytt bilde for ${w.name}` : `Last opp eget bilde for ${w.name}`}
                                data-testid={`btn-upload-icon-${w.key}`}
                              >
                                <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M2.5 12.5V13a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-.5" />
                                  <path d="M8 10V2.5M5 5.5L8 2.5l3 3" />
                                </svg>
                              </button>
                              {/* Reset to default — only when a custom image is set */}
                              {isCustom && (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); clearCustomIcon(w.key); }}
                                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); }}
                                  className="absolute -top-1 -left-1 w-3.5 h-3.5 rounded-full grid place-items-center opacity-0 group-hover:opacity-100 transition focus:opacity-100 focus:outline-none"
                                  style={{ background: "#18181b", boxShadow: "0 0 0 1.5px #0e0e13, inset 0 0 0 1px rgba(255,255,255,0.18)" }}
                                  title="Tilbakestill til meta-bilde"
                                  aria-label={`Tilbakestill bilde for ${w.name}`}
                                  data-testid={`btn-reset-icon-${w.key}`}
                                >
                                  <svg viewBox="0 0 8 8" className="w-2 h-2 text-zinc-300" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                                    <path d="M2 2l4 4M6 2l-4 4" />
                                  </svg>
                                </button>
                              )}
                              {/* Platform badge — bottom-right */}
                              <span
                                className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded grid place-items-center text-[8px] font-bold text-white pointer-events-none"
                                style={{ background: w.platformColor, boxShadow: "0 0 0 1.5px #0e0e13" }}
                                aria-hidden="true"
                                title={w.platform}
                              >
                                {w.platformMark}
                              </span>
                            </div>

                            {/* Body — name + status pill / domain */}
                            <span className="flex-1 min-w-0">
                              <span className="flex items-center gap-2">
                                <span className="text-[12.5px] font-semibold text-zinc-100 tracking-tight truncate">{w.name}</span>
                                <span
                                  className="text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded shrink-0 flex items-center gap-1"
                                  style={{ background: pill.bg, color: pill.fg }}
                                >
                                  <span className="w-1 h-1 rounded-full" style={{ background: pill.dot }} />
                                  {pill.label}
                                </span>
                                {isCustom && (
                                  <span
                                    className="text-[8.5px] font-mono tracking-wider px-1 py-0.5 rounded shrink-0 uppercase"
                                    style={{ background: "rgba(255,255,255,0.06)", color: "#a1a1aa", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08)" }}
                                    title="Bruker eget opplastet bilde"
                                  >
                                    Egen
                                  </span>
                                )}
                              </span>
                              <span className="flex items-center gap-1.5 mt-0.5 text-[10.5px] font-mono text-zinc-500 truncate">
                                <span className="truncate">{w.domain}</span>
                                <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 text-zinc-600 opacity-0 group-hover:opacity-100 transition shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M4.5 2.5h5v5M9.5 2.5L4 8M2.5 4v5.5h5.5" />
                                </svg>
                              </span>
                            </span>

                            {/* Right rail — active badge or metric */}
                            <span className="flex flex-col items-end gap-1 shrink-0 min-w-[88px]">
                              {active ? (
                                <span className="text-[9px] font-mono font-semibold tracking-[0.15em] px-1.5 py-0.5 rounded" style={{ background: `${w.color}22`, color: w.color, boxShadow: `inset 0 0 0 1px ${w.color}44` }}>
                                  AKTIV
                                </span>
                              ) : (
                                <span className="text-[9px] font-mono tracking-wider uppercase text-zinc-700 group-hover:text-zinc-400 transition">
                                  Hopp →
                                </span>
                              )}
                              <span className="text-[10px] tabular-nums text-right leading-tight">
                                <span className="text-zinc-200 font-mono font-semibold">{w.metricValue}</span>
                                <span className="block text-[9px] text-zinc-600">{w.metricLabel}</span>
                              </span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              {/* Footer — add new + manage. Task #480: lenker til Matrixcore-
                  hubens fronts-side og det nye Network-admin-panelet. */}
              <div className="border-t border-white/5 px-2 py-2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceOpen(false);
                    setFrontWizardResumeId(null);
                    setFrontWizardOpen(true);
                  }}
                  className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded text-[11px] text-zinc-200 hover:bg-white/[0.06] transition text-left"
                  data-testid="btn-workspace-new"
                >
                  <span className="w-5 h-5 rounded grid place-items-center text-zinc-300" style={{ background: "rgba(255,255,255,0.06)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.10)" }} aria-hidden="true">+</span>
                  Ny front
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceOpen(false);
                    if (typeof window !== "undefined") window.location.href = "/admin/matrixcore/network";
                  }}
                  className="px-2.5 py-1.5 rounded text-[10px] font-mono tracking-wider uppercase text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06] transition"
                  data-testid="btn-workspace-manage"
                >
                  {"Administrer"}
                </button>
              </div>
            </div>
          )}
          {/* Hidden file input — shared by all per-property upload buttons */}
          <input
            ref={iconFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
            className="hidden"
            onChange={handleIconFileChange}
            data-testid="input-property-icon-file"
            aria-hidden="true"
          />
        </div>

        {/* Task #2294 — Selskap/Brand-pickere. Vises kun når brukeren har
            multi-org/-brand tilgang; ellers er begge knappene disabled. */}
        <div className="self-center mr-2">
          <OrgBrandPicker />
        </div>

        {/* Divider */}
        <div className="self-center w-px h-6 bg-white/[0.06] mr-1" />

        {/* Hub tabs */}
        <div className="relative z-10 flex items-stretch">
          {HUBS.filter((h) => {
            // Task #783 — Skjul hub-faner som er av i feature_toggles for
            // innlogget bruker. Superadmin ser alt. Mapping under matcher
            // ADMIN_MODULE_CATALOG.hubId → key. Task #1071: bruker den
            // felles `isFeatureEnabledIn`-helperen så `=== false`-sjekken
            // ikke dupliseres med `useFeatureMode`-hooken.
            if (user?.role === "superadmin") return true;

            // Task #2294 - Subscription limits
            if (user?.unlockedHubs && !user.unlockedHubs.includes(h.key)) {
              return false;
            }

            const moduleKey =
              h.key === "matrixcore" ? "hub:matrix-core"
                : `hub:${h.key}`;
            return isFeatureEnabledIn(featureEffective, moduleKey);
          }).map((h) => {
            const isActive = activeHub === h.key;
            return (
              <button
                key={h.key}
                type="button"
                onClick={onHubSelect ? () => onHubSelect(h.key) : undefined}
                className="relative group flex items-center gap-2 px-3.5 transition-colors"
                style={{ color: isActive ? "#ffffff" : "rgba(228,228,231,0.6)" }}
                onMouseEnter={(e) => { if (!isActive) (e.currentTarget as HTMLElement).style.color = "rgba(255,255,255,0.9)"; }}
                onMouseLeave={(e) => { if (!isActive) (e.currentTarget as HTMLElement).style.color = "rgba(228,228,231,0.6)"; }}
                data-testid={`hub-tab-${h.key}`}
              >
                {!isActive && (
                  <span
                    aria-hidden
                    className="absolute inset-y-2 inset-x-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity"
                    style={{ background: "rgba(255,255,255,0.04)" }}
                  />
                )}
                <span
                  className="relative z-10 transition-colors"
                  style={{ color: isActive ? h.color : undefined }}
                >
                  <HubIcon hub={h.key} />
                </span>
                <span className="relative z-10 text-[12.5px] font-medium tracking-tight">
                  {h.label}
                </span>
                {isActive && (
                  <>
                    <span
                      aria-hidden
                      className="absolute bottom-0 left-3 right-3 h-[2px] rounded-full"
                      style={{
                        background: `linear-gradient(90deg, transparent, ${h.color} 20%, ${h.color} 80%, transparent)`,
                        boxShadow: `0 0 10px ${h.color}, 0 0 20px ${h.color}80`,
                      }}
                    />
                    <span
                      aria-hidden
                      className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full"
                      style={{ background: h.color, boxShadow: `0 0 8px ${h.color}` }}
                    />
                  </>
                )}
              </button>
            );
          })}
        </div>

        {/* Right side cluster — interactive */}
        <div className="ml-auto relative z-10 flex items-center gap-1.5">

          {/* Environment switcher */}
          <div ref={envRef} className="relative">
            <button
              type="button"
              onClick={() => { setEnvOpen((o) => !o); setSourcesOpen(false); }}
              className="flex items-center gap-1.5 px-2.5 h-7 rounded-md transition"
              style={{
                background: envOpen
                  ? `linear-gradient(180deg, ${env.color}28, ${env.color}10)`
                  : `linear-gradient(180deg, ${env.color}1f, ${env.color}0d)`,
                boxShadow: `inset 0 0 0 1px ${env.color}40`,
              }}
              data-testid="btn-env-switcher"
              aria-haspopup="menu"
              aria-expanded={envOpen}
              aria-label={t("_shell.byttMiljoeNaa", { envlabel: env.label })}
            >
              <span className="relative flex w-1.5 h-1.5">
                <span className="absolute inset-0 rounded-full animate-ping opacity-60" style={{ background: env.color }} />
                <span className="relative w-1.5 h-1.5 rounded-full" style={{ background: env.color, boxShadow: `0 0 6px ${env.color}` }} />
              </span>
              <span className="text-[10px] font-mono font-semibold tracking-[0.1em]" style={{ color: env.color }}>{env.label}</span>
              <svg viewBox="0 0 16 16" className="w-3 h-3 opacity-60" style={{ color: env.color }} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 6l3 3 3-3" />
              </svg>
            </button>

            {envOpen && (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+6px)] w-[320px] rounded-lg overflow-hidden z-50"
                style={{
                  background: "linear-gradient(180deg, #0e0e13 0%, #08080c 100%)",
                  boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08), 0 18px 50px -10px rgba(0,0,0,0.7), 0 0 0 1px rgba(0,0,0,0.4)",
                  backdropFilter: "blur(20px)",
                }}
                data-testid="menu-env"
              >
                <div className="px-4 py-3 border-b border-white/5">
                  <div className="text-[9px] font-mono tracking-[0.2em] text-zinc-500 uppercase">{"Miljø"}</div>
                  <div className="text-[12px] text-zinc-200 mt-0.5">{"Bytt aktivt miljø"}</div>
                </div>
                <div className="py-1.5">
                  {mergedEnvs.map((e) => {
                    const active = e.key === activeEnv;
                    return (
                      <button
                        key={e.key}
                        type="button"
                        onClick={() => { setActiveEnv(e.key); setEnvOpen(false); }}
                        className="w-full text-left px-4 py-2.5 transition flex items-start gap-3 hover:bg-white/[0.04]"
                        data-testid={`env-option-${e.key}`}
                        role="menuitemradio"
                        aria-checked={active}
                      >
                        <span className="mt-1 relative flex w-2 h-2 shrink-0">
                          <span className="absolute inset-0 rounded-full animate-ping opacity-50" style={{ background: e.color }} />
                          <span className="relative w-2 h-2 rounded-full" style={{ background: e.color, boxShadow: `0 0 8px ${e.color}` }} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="text-[11px] font-mono font-semibold tracking-[0.1em]" style={{ color: e.color }}>{e.label}</span>
                            <span
                              className={`text-[10px] text-zinc-500 font-mono truncate ${e.hostLoading ? "animate-pulse" : ""}`}
                              data-testid={`text-env-host-${e.key}`}
                            >
                              {e.host}
                            </span>
                          </span>
                          <span className="block text-[11px] text-zinc-400 mt-0.5">{e.desc}</span>
                          {e.warn && <span className="block text-[10px] text-amber-400/80 mt-1">! {e.warn}</span>}
                        </span>
                        {active && (
                          <span className="text-[9px] font-mono font-semibold tracking-[0.15em] px-1.5 py-0.5 rounded shrink-0 mt-0.5" style={{ background: `${e.color}22`, color: e.color, boxShadow: `inset 0 0 0 1px ${e.color}44` }}>
                            AKTIV
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="px-4 py-2.5 border-t border-white/5 text-[10px] font-mono text-zinc-500 tracking-wider flex items-center justify-between">
                  <span data-testid="text-env-last-deploy">Sist deploy: {buildDeployLabel}</span>
                  <span className="text-zinc-600" data-testid="text-env-version">{buildVersionLabel}</span>
                </div>
              </div>
            )}
          </div>

          {/* Source filter */}
          <div ref={sourcesRef} className="relative">
            <button
              type="button"
              onClick={() => { setSourcesOpen((o) => !o); setEnvOpen(false); }}
              className="flex items-center gap-1.5 px-2.5 h-7 rounded-md transition group"
              style={{
                background: sourcesOpen ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.03)",
                boxShadow: sourcesOpen ? "inset 0 0 0 1px rgba(255,255,255,0.14)" : "inset 0 0 0 1px rgba(255,255,255,0.06)",
              }}
              onMouseEnter={(e) => { if (!sourcesOpen) e.currentTarget.style.background = "rgba(255,255,255,0.06)"; }}
              onMouseLeave={(e) => { if (!sourcesOpen) e.currentTarget.style.background = "rgba(255,255,255,0.03)"; }}
              data-testid="btn-source-filter"
              aria-haspopup="menu"
              aria-expanded={sourcesOpen}
              aria-label={"Filtrer på kilde"}
            >
              <svg viewBox="0 0 16 16" className="w-3 h-3 text-zinc-400" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 4h10M5 8h6M7 12h2" />
              </svg>
              <span className="text-[11px] font-medium text-zinc-200">
                {enabledCount === SOURCES.length ? "Alle kilder" : enabledCount === 0 ? "Ingen kilder" : "Kilder"}
              </span>
              <span
                className="text-[9px] font-mono font-semibold tabular-nums px-1.5 py-0.5 rounded"
                style={{
                  background: enabledCount === 0 ? "rgba(244,63,94,0.18)" : "rgba(255,255,255,0.08)",
                  color: enabledCount === 0 ? "#fda4af" : "#fafafa",
                }}
              >
                {enabledCount}
              </span>
              <svg viewBox="0 0 16 16" className="w-3 h-3 text-zinc-500" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 6l3 3 3-3" />
              </svg>
            </button>

            {sourcesOpen && (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+6px)] w-[380px] rounded-lg overflow-hidden z-50"
                style={{
                  background: "linear-gradient(180deg, #0e0e13 0%, #08080c 100%)",
                  boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08), 0 18px 50px -10px rgba(0,0,0,0.7), 0 0 0 1px rgba(0,0,0,0.4)",
                  backdropFilter: "blur(20px)",
                }}
                data-testid="menu-sources"
              >
                <div className="px-4 py-3 border-b border-white/5">
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <div className="text-[9px] font-mono tracking-[0.2em] text-zinc-500 uppercase">Filter</div>
                      <div className="text-[12px] text-zinc-200 mt-0.5">Vis data fra kilder</div>
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                      <span className="text-white font-semibold">{enabledCount}</span>
                      <span className="text-zinc-600"> / {SOURCES.length}</span>
                    </div>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      value={sourceQuery}
                      onChange={(e) => setSourceQuery(e.target.value)}
                      placeholder={"Søk kilder…"}
                      className="w-full pl-7 pr-2 py-1.5 text-[11px] rounded font-mono bg-white/[0.04] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:bg-white/[0.07]"
                      style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)" }}
                      data-testid="input-source-search"
                    />
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-zinc-500 text-[11px]">⌕</span>
                  </div>
                </div>

                <div className="max-h-[340px] overflow-y-auto py-1">
                  {filteredSources.length === 0 && (
                    <div className="px-4 py-6 text-center text-[11px] text-zinc-500">Ingen treff for «{sourceQuery}»</div>
                  )}
                  {filteredSources.map((s) => {
                    const on = enabledSources.has(s.key);
                    const st = STATUS_CFG[s.status];
                    return (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => toggleSource(s.key)}
                        className="w-full text-left px-3 py-2 transition flex items-center gap-2.5 hover:bg-white/[0.04]"
                        data-testid={`source-toggle-${s.key}`}
                        role="menuitemcheckbox"
                        aria-checked={on}
                      >
                        <span
                          className="w-4 h-4 rounded shrink-0 grid place-items-center transition"
                          style={{
                            background: on ? "#fafafa" : "transparent",
                            boxShadow: on ? "0 0 0 1px #fafafa" : "inset 0 0 0 1px rgba(255,255,255,0.18)",
                          }}
                          aria-hidden="true"
                        >
                          {on && (
                            <svg viewBox="0 0 12 12" className="w-3 h-3 text-zinc-900" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M2.5 6.5l2.5 2.5 5-5.5" />
                            </svg>
                          )}
                        </span>
                        <span
                          className="w-6 h-6 rounded grid place-items-center text-[10px] font-bold text-white shrink-0"
                          style={{ background: s.markBg, opacity: on ? 1 : 0.5 }}
                          aria-hidden="true"
                        >
                          {s.mark}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className={`block text-[12px] truncate ${on ? "text-zinc-100" : "text-zinc-500"}`}>{s.label}</span>
                          <span className={`block text-[10px] truncate ${on ? "text-zinc-500" : "text-zinc-600"}`}>{s.sub}</span>
                        </span>
                        <span className="flex items-center gap-1 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: st.dot, boxShadow: `0 0 4px ${st.dot}` }} />
                          <span className="text-[9px] font-mono tracking-wider uppercase" style={{ color: st.dot }}>{st.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="border-t border-white/5 px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEnabledSources(new Set(SOURCES.map((s) => s.key)))}
                      className="text-[10px] font-mono tracking-wider uppercase px-2 py-1 rounded text-zinc-300 hover:text-white hover:bg-white/[0.06] transition"
                      data-testid="btn-sources-all"
                    >
                      {"Velg alle"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnabledSources(new Set())}
                      className="text-[10px] font-mono tracking-wider uppercase px-2 py-1 rounded text-zinc-300 hover:text-white hover:bg-white/[0.06] transition"
                      data-testid="btn-sources-none"
                    >
                      {"Tøm"}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSourcesOpen(false)}
                    className="text-[10px] font-mono font-semibold tracking-wider uppercase px-2.5 py-1 rounded transition"
                    style={{
                      background: "linear-gradient(180deg, rgba(255,255,255,0.95), rgba(255,255,255,0.85))",
                      color: "#0a0a0d",
                      boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
                    }}
                    data-testid="btn-sources-apply"
                  >
                    Bruk filter
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>
      </div>
      {/* Body — sidebar + main */}
      <div className="flex flex-1 min-h-0">
      {/* Sidebar */}
      <aside
        className="w-[240px] shrink-0 text-zinc-100 flex flex-col relative overflow-hidden"
        style={{
          background:
            "radial-gradient(120% 80% at 0% 0%, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 60%), linear-gradient(180deg, #050507 0%, #0a0a0f 35%, #08080c 100%)",
          boxShadow: "inset -1px 0 0 rgba(255,255,255,0.04)",
        }}
      >
        {/* Ambient glow that follows the accent color */}
        <div
          aria-hidden
          className="absolute -top-24 -left-16 w-72 h-72 rounded-full opacity-30 blur-3xl pointer-events-none"
          style={{ background: `radial-gradient(closest-side, ${accent.hex}55, transparent)` }}
        />
        <div
          aria-hidden
          className="absolute -bottom-20 -right-10 w-56 h-56 rounded-full opacity-20 blur-3xl pointer-events-none"
          style={{ background: `radial-gradient(closest-side, ${accent.hex}33, transparent)` }}
        />
        {/* Right edge hairline gradient */}
        <div
          aria-hidden
          className="absolute top-0 right-0 bottom-0 w-px pointer-events-none"
          style={{ background: `linear-gradient(180deg, transparent 0%, ${accent.hex}55 30%, ${accent.hex}55 70%, transparent 100%)` }}
        />
        {/* Faint scanline texture */}
        <div
          aria-hidden
          className="absolute inset-0 pointer-events-none opacity-[0.04]"
          style={{ backgroundImage: "repeating-linear-gradient(180deg, rgba(255,255,255,0.6) 0px, rgba(255,255,255,0.6) 1px, transparent 1px, transparent 3px)" }}
        />

        {/* Brand — matrixCORE platform logo (canonical WordmarkRule, see matrixcore-logos/) */}
        <div className="relative px-5 pt-5 pb-5 border-b border-white/5">
          <WordmarkRule size={32} variant="dark" />
        </div>

        {/* Nav */}
        <nav className="relative flex-1 overflow-y-auto py-4">
          {nav.map((section) => {
            // Task #607 — Filtrer ut nav-items som krever superadmin når
            // innlogget bruker ikke har rollen. Tomme seksjoner skjules helt
            // så vi ikke etterlater en overskrift uten innhold.
            // Task #783 — Filtrer også ut sider som er av i feature_toggles
            // (page:<menuId>). Hubs er filtrert separat på hub-strippen via
            // samme `effective`-kall (se HUB_STRIP_FILTER nedenfor). Task
            // #1071: filtreringen går via `isFeatureEnabledIn` så vi har én
            // kanonisk lese-vei mot `effective`-payloaden.
            const visibleItems = section.items.filter((it) => {
              if (it.requiresSuperAdmin && user?.role !== "superadmin") return false;
              if (user?.role === "superadmin") return true;
              // Slå opp katalog-rad via menuId — id-en på nav-rader matcher
              // catalog.menuId, IKKE alltid `page:<id>` (f.eks. "ai" → page:ai-copilot,
              // "designer-oversikt" → page:designer).
              const meta = ADMIN_PAGE_CATALOG.find((m) => m.menuId === it.id);
              if (!meta) return true; // Ikke katalogisert = ingen toggle, alltid synlig.
              return isFeatureEnabledIn(featureEffective, meta.key);
            });
            if (visibleItems.length === 0) return null;
            return (
            <div key={section.label} className="mb-5">
              <div className="px-5 text-[9px] tracking-[0.3em] text-zinc-600 mb-2 font-mono">{section.label.startsWith("nav.") ? t(section.label) : section.label}</div>
              <ul className="px-2.5 space-y-0.5">
                {visibleItems.map((it) => (
                  <li key={it.id}>
                    <button
                      data-testid={`nav-${it.id}`}
                      type="button"
                      onClick={onNavSelect ? () => onNavSelect(it.id, activeHub) : undefined}
                      title={it.notConfigured ? (it.notConfiguredHint ?? t("nav.badges.notConfiguredTitle")) : undefined}
                      className={`group relative w-full flex items-center gap-3 px-3 py-2 rounded-md text-[13px] transition-all ${
                        it.active
                          ? "text-white"
                          : it.notConfigured
                            ? "text-zinc-600 hover:text-zinc-300 hover:bg-white/[0.03]"
                            : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                      }`}
                      style={
                        it.active
                          ? {
                              background: `linear-gradient(90deg, ${accent.hex}25 0%, ${accent.hex}08 60%, transparent 100%)`,
                              boxShadow: `inset 0 0 0 1px ${accent.hex}40, 0 4px 18px -8px ${accent.hex}80`,
                            }
                          : undefined
                      }
                    >
                      {/* Left rail highlight */}
                      {it.active && (
                        <span
                          aria-hidden
                          className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r"
                          style={{
                            background: `linear-gradient(180deg, ${accent.hex} 0%, ${accent.hex}66 100%)`,
                            boxShadow: `0 0 8px ${accent.hex}, 0 0 14px ${accent.hex}80`,
                          }}
                        />
                      )}
                      <span
                        className={`w-5 h-5 grid place-items-center text-[12px] ${it.active ? "" : "opacity-70 group-hover:opacity-100"}`}
                        style={it.active ? { color: accent.hex, filter: `drop-shadow(0 0 6px ${accent.hex}aa)` } : undefined}
                      >
                        {it.icon}
                      </span>
                      <span className="flex-1 text-left tracking-tight">{it.label.startsWith("nav.") ? t(it.label) : it.label}</span>
                      {it.notConfigured && !it.active && (
                        <span
                          data-testid={`badge-not-configured-${it.id}`}
                          className="text-[8px] uppercase tracking-wider px-1.5 py-0.5 rounded-sm font-mono"
                          style={{ background: "rgba(255,255,255,0.04)", color: "rgb(113 113 122)", border: "1px solid rgba(255,255,255,0.06)" }}
                        >
                          {t("nav.badges.notConfigured")}
                        </span>
                      )}
                      {(() => {
                        if (it.notConfigured) return null;
                        const live = computeBadge(it.id);
                        if (live?.isError) {
                          // Task #799 — eksponer kilden til feilen i tooltip
                          // (badge-counts vs action-items vs sidebar-counts).
                          return (
                            <span
                              data-testid={`badge-error-${it.id}`}
                              title={t("_shell.talletVaere", { liveerrorReasonKlart: live.errorReason ?? "Klarte ikke hente live-teller" })}
                              role="img"
                              aria-label={live.errorReason ?? "Klarte ikke hente live-teller"}
                              className="w-1.5 h-1.5 rounded-full bg-red-500"
                              style={{ boxShadow: "0 0 6px rgba(239,68,68,0.9)" }}
                            />
                          );
                        }
                        const value = live ? live.value : it.badge;
                        if (value == null) return null;
                        // Task #705 — Skjul "0"-tellere på Koblinger-oversikt
                        // sidebar-lenken; den skal være ren med mindre det
                        // faktisk finnes uleste helse-feil.
                        if (
                          sidebarHubKey === "koblinger" &&
                          it.id === "oversikt" &&
                          typeof value === "number" &&
                          value === 0
                        ) {
                          return null;
                        }
                        // Task #900 — Samme prinsipp for storefront-deploy:
                        // ingen "0"-pille når storefront er oppe. Pillen
                        // dukker opp i rødt først når live-statussjekken
                        // rapporterer utfall.
                        if (
                          sidebarHubKey === "matrixcore" &&
                          it.id === "storefront-deploy" &&
                          typeof value === "number" &&
                          value === 0
                        ) {
                          return null;
                        }
                        // Task #393 — kritiske helse-feil rendres rødt så
                        // driftsteamet ser dem uten å åpne hub-en.
                        // Task #705 — Etter sidebar-rydding ligger samme
                        // teller på Koblinger → "Oversikt" i stedet for en
                        // egen "Helse-feil"-rad. Begge id-ene gir rødt.
                        // Task #900 — Storefront-deploy får samme rød-
                        // pil-behandling: når live-statussjekken rapporterer
                        // utfall (value=1) skal raden lyse rødt så drift
                        // ser det fra venstre rail uten å åpne fanen.
                        const isCriticalBadge =
                          (it.id === "koblinger-helse-feil" ||
                            (sidebarHubKey === "koblinger" && it.id === "oversikt") ||
                            (sidebarHubKey === "matrixcore" && it.id === "storefront-deploy")) &&
                          typeof value === "number" &&
                          value > 0;
                        if (isCriticalBadge) {
                          return (
                            <span
                              data-testid={`badge-${it.id}`}
                              className="text-[9px] px-1.5 py-0.5 rounded-sm font-mono tabular-nums text-white"
                              style={{ background: "rgb(244 63 94)", boxShadow: "0 0 8px rgba(244,63,94,0.6)" }}
                            >
                              {value}
                            </span>
                          );
                        }
                        return (
                          <span
                            data-testid={`badge-${it.id}`}
                            className="text-[9px] px-1.5 py-0.5 rounded-sm font-mono tabular-nums"
                            style={
                              it.active
                                ? { background: `${accent.hex}30`, color: "#fff", boxShadow: `inset 0 0 0 1px ${accent.hex}55` }
                                : { background: "rgba(255,255,255,0.06)", color: "rgb(161 161 170)" }
                            }
                          >
                            {value}
                          </span>
                        );
                      })()}
                      {it.dot && (
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: accent.hex, boxShadow: `0 0 8px ${accent.hex}, 0 0 14px ${accent.hex}80` }}
                        />
                      )}
                    </button>
                    {/* Task #2100 — Under-rader for nav-items med
                        children (f.eks. Temaer-fanene). Vises alltid så
                        brukeren kan hoppe direkte til ønsket fane fra
                        en hvilken som helst side, uten å først åpne
                        parent-raden. */}
                    {it.children && it.children.length > 0 ? (
                      <ul className="mt-0.5 mb-1 ml-7 border-l border-white/5 pl-2 space-y-0.5">
                        {it.children.map((sub) => (
                          <li key={sub.id}>
                            <button
                              data-testid={`nav-${sub.id}`}
                              type="button"
                              onClick={onNavSelect ? () => onNavSelect(sub.id, activeHub) : undefined}
                              className={`group relative w-full text-left px-2 py-1 rounded-md text-[12px] transition-all ${
                                sub.active
                                  ? "text-white"
                                  : "text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.03]"
                              }`}
                              style={
                                sub.active
                                  ? {
                                      background: `linear-gradient(90deg, ${accent.hex}1f 0%, transparent 100%)`,
                                      boxShadow: `inset 0 0 0 1px ${accent.hex}33`,
                                    }
                                  : undefined
                              }
                            >
                              {sub.active && (
                                <span
                                  aria-hidden
                                  className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r"
                                  style={{
                                    background: accent.hex,
                                    boxShadow: `0 0 6px ${accent.hex}`,
                                  }}
                                />
                              )}
                              <span className="tracking-tight">{sub.label.startsWith("nav.") ? t(sub.label) : sub.label}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
            );
          })}
        </nav>

        {/* User chip — flyttet ned fra topp-headeren. Viser ekte sesjon
            (via NerveAdminUserProvider). Hvis konteksten ikke er satt enda
            (f.eks. mens `useAdminMe()` laster) viser vi et skeleton. */}
        <button
          type="button"
          className="relative w-full text-left px-3 py-3 border-t border-white/5 flex items-center gap-2.5 transition hover:bg-white/[0.04] focus:bg-white/[0.05] focus:outline-none"
          data-testid="btn-user-chip"
          aria-label={user ? `${t("common.user")}: ${user.name} — ${user.roleLabel}` : t("common.loadingUser")}
          aria-busy={user ? undefined : true}
        >
          <div className="relative shrink-0">
            {user ? (
              user.avatarUrl ? (
                /* Task #2929 — Bruk profilbildet i user-chipen når admin har
                   lastet opp ett. Vi beholder ramme/glow så det matcher
                   initialer-versjonen visuelt. */
                <img
                  src={user.avatarUrl}
                  alt=""
                  className="w-9 h-9 rounded-md object-cover"
                  style={{
                    boxShadow: `0 0 0 1px ${accent.hex}66, 0 4px 14px -4px ${accent.hex}aa`,
                  }}
                  data-testid="avatar-user-photo"
                />
              ) : (
                <div
                  className="w-9 h-9 rounded-md text-white text-xs grid place-items-center font-bold font-mono tracking-wider"
                  style={{
                    background: `linear-gradient(135deg, ${accent.hex} 0%, #18181b 120%)`,
                    boxShadow: `0 0 0 1px ${accent.hex}66, 0 4px 14px -4px ${accent.hex}aa`,
                  }}
                  aria-hidden="true"
                  data-testid="avatar-user-initials"
                >
                  {user.initials}
                </div>
              )
            ) : (
              <div
                className="w-9 h-9 rounded-md bg-white/[0.06] animate-pulse"
                aria-hidden="true"
                data-testid="skeleton-user-avatar"
              />
            )}
            {user && (
              <span
                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full"
                style={{
                  background: "#10b981",
                  boxShadow: "0 0 0 2px #08080c, 0 0 6px #10b981",
                }}
                aria-hidden="true"
              />
            )}
          </div>
          <div className="flex-1 min-w-0 text-xs leading-tight">
            {user ? (
              <>
                <div className="font-semibold text-zinc-100 tracking-tight truncate" data-testid="text-user-name">{user.name}</div>
                <div className="text-zinc-500 text-[10px] font-mono tracking-wider uppercase truncate" data-testid="text-user-role">{user.roleLabel}</div>
              </>
            ) : (
              <>
                <div className="h-2.5 w-24 rounded bg-white/[0.06] animate-pulse mb-1.5" />
                <div className="h-2 w-16 rounded bg-white/[0.04] animate-pulse" />
              </>
            )}
          </div>
          <svg viewBox="0 0 16 16" className="w-3 h-3 text-zinc-500 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 6l3 3 3-3" />
          </svg>
        </button>

        {/* System status footer */}
        <div className="relative px-5 py-3.5 border-t border-white/5 bg-black/20 backdrop-blur-sm">
          <div className="flex items-center justify-between text-[10px]">
            <div className="flex items-center gap-2 text-emerald-400 font-mono tracking-wider">
              <span className="relative flex w-1.5 h-1.5">
                <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-60" />
                <span className="relative w-1.5 h-1.5 rounded-full bg-emerald-400" />
              </span>
              {t("common.system.online")}
            </div>
            <div className="text-zinc-600 font-mono" data-testid="text-system-version">{buildVersionLabel}</div>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1">
            {[78, 92, 64].map((v, i) => (
              <div key={i} className="space-y-0.5">
                <div className="text-[8px] text-zinc-600 font-mono tracking-wider">
                  {["CPU", "MEM", "I/O"][i]}
                </div>
                <div className="h-1 bg-white/[0.05] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${v}%`,
                      background: `linear-gradient(90deg, ${accent.hex}, ${accent.hex}88)`,
                      boxShadow: `0 0 6px ${accent.hex}80`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Utility bar — global context (crumbs · ID · clock · search · help · notif) */}
        <div
          className="relative px-8 py-1.5 flex items-center gap-4 border-b border-slate-200/70"
          style={{ background: "linear-gradient(180deg, #fbfbfc 0%, #f6f6f8 100%)" }}
        >
          <div className="flex-1 min-w-0 flex items-center gap-1.5 text-[10px] text-slate-400 font-mono tracking-wider uppercase">
            <span className="opacity-60 shrink-0">⌂</span>
            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden whitespace-nowrap">
              {pageCrumbs.map((c, i) => (
                <span key={i} className="flex items-center gap-1.5 min-w-0">
                  <span className="text-slate-300 shrink-0">/</span>
                  <span className={`truncate ${i === pageCrumbs.length - 1 ? "text-slate-700 font-semibold" : ""}`}>{c}</span>
                </span>
              ))}
            </div>
            <span className="text-slate-300 shrink-0">·</span>
            <span className="text-slate-400 shrink-0">ID: <span className="text-slate-600">RT-{(Math.abs(pageTitle.split("").reduce((a,c)=>a+c.charCodeAt(0),0)) % 9000 + 1000)}</span></span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-[10px] text-slate-500 font-mono tabular-nums tracking-wider mr-1 hidden lg:block">
              <span className="text-slate-400">[</span>
              <span className="text-slate-700 font-semibold">19:42:08</span>
              <span className="text-slate-400">]</span>
              <span className="text-slate-300 mx-1.5">·</span>
              <span className="text-slate-400 tracking-[0.15em] uppercase">FRE 24 APR</span>
            </div>

            <div className="relative group hidden md:block">
              <input
                placeholder={t("common.searchPlaceholder")}
                className="pl-7 pr-12 py-1 text-[12px] bg-white/80 border border-slate-200 rounded-md w-56 font-mono placeholder:text-slate-400 focus:outline-none focus:bg-white transition-all"
                style={{ boxShadow: "inset 0 1px 2px rgba(0,0,0,0.03)" }}
                onFocus={(e) => { e.currentTarget.style.boxShadow = `inset 0 1px 2px rgba(0,0,0,0.03), 0 0 0 3px ${accent.hex}20, 0 0 0 1px ${accent.hex}80`; }}
                onBlur={(e) => { e.currentTarget.style.boxShadow = "inset 0 1px 2px rgba(0,0,0,0.03)"; }}
              />
              <span className="absolute left-2 top-1 text-slate-400 text-sm">⌕</span>
              <kbd className="absolute right-1.5 top-0.5 text-[9px] font-mono text-slate-400 bg-white border border-slate-200 rounded px-1.5 py-0.5 shadow-sm">
                ⌘K
              </kbd>
            </div>

            <button
              className="relative w-7 h-7 grid place-items-center rounded-md text-slate-500 hover:text-slate-800 hover:bg-white transition border border-transparent hover:border-slate-200 font-mono text-sm"
              data-testid="btn-help"
              onClick={() => setHjelpAapen(true)}
              aria-label={t("common.openHelp")}
            >?</button>

            {/* Task #1668 — Språkbytter (NO/EN). Skriver til localStorage
                og lagrer i admin-profilen så valget følger med på nye
                enheter. Ingen full reload — alle synlige i18n-strenger
                oppdateres in-place. */}
            <LanguageSwitcher />

            <div className="relative">
              <button
                ref={notifBtnRef}
                type="button"
                className={`relative w-7 h-7 grid place-items-center rounded-md transition border ${
                  notifOpen
                    ? "text-slate-800 bg-white border-slate-200"
                    : "text-slate-500 hover:text-slate-800 hover:bg-white border-transparent hover:border-slate-200"
                }`}
                onClick={() => setNotifOpen((v) => !v)}
                aria-label={
                  notifCount > 0
                    ? t("common.notificationsCount", { count: notifCount })
                    : t("common.notifications")
                }
                aria-haspopup="dialog"
                aria-expanded={notifOpen}
                data-testid="btn-notif"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
                {notifCount > 0 && (
                  <span
                    className="absolute -top-0.5 -right-0.5 text-white text-[9px] rounded-full min-w-[16px] h-4 grid place-items-center font-bold font-mono px-1"
                    style={{
                      background: "linear-gradient(135deg, #f43f5e, #e11d48)",
                      boxShadow: "0 0 0 2px #f6f6f8, 0 0 8px rgba(244, 63, 94, 0.6)",
                    }}
                    data-testid="text-notif-count"
                  >
                    {notifCount > 99 ? "99+" : notifCount}
                  </span>
                )}
              </button>
              <NotifPanel
                open={notifOpen}
                onClose={() => setNotifOpen(false)}
                anchorRef={notifBtnRef}
              />
            </div>
          </div>
        </div>

        {/* Page header — title · status · subtitle · page actions */}
        <header
          className="relative px-8 py-3 flex items-center gap-4 flex-wrap"
          style={{
            background: "linear-gradient(180deg, #ffffff 0%, #fafafa 100%)",
            boxShadow: "0 1px 0 rgba(0,0,0,0.04), 0 4px 24px -12px rgba(0,0,0,0.06)",
          }}
        >
          <div
            aria-hidden
            className="absolute left-0 bottom-0 h-px pointer-events-none"
            style={{
              width: "180px",
              background: `linear-gradient(90deg, ${accent.hex}cc 0%, ${accent.hex}55 60%, transparent 100%)`,
              boxShadow: `0 0 12px ${accent.hex}80`,
            }}
          />

          <div className="flex-1 min-w-0 flex items-center gap-3 whitespace-nowrap overflow-hidden">
            <h1 className="tracking-tight text-slate-900 shrink-0 text-[13px] font-medium">{pageTitle}</h1>
            <span
              className="inline-flex items-center gap-1.5 text-[9px] uppercase tracking-[0.15em] font-mono font-semibold px-2 py-0.5 rounded-md shrink-0"
              style={{
                color: accent.hex,
                background: `${accent.hex}10`,
                boxShadow: `inset 0 0 0 1px ${accent.hex}30, 0 0 12px -4px ${accent.hex}80`,
              }}
            >
              <span className="relative flex w-1.5 h-1.5">
                <span className="absolute inset-0 rounded-full animate-ping opacity-75" style={{ background: accent.hex }} />
                <span className="relative w-1.5 h-1.5 rounded-full" style={{ background: accent.hex, boxShadow: `0 0 6px ${accent.hex}` }} />
              </span>
              {liveLabel}
            </span>
            <span className="text-[10px] text-slate-400 font-mono tracking-wider shrink-0 hidden xl:inline">
              <span className="text-emerald-600">●</span> 99.98% UPTIME
            </span>
            {pageSubtitle && (
              <>
                <span className="text-slate-300 shrink-0 hidden md:inline">·</span>
                <span className="text-[12px] text-slate-500 truncate min-w-0 hidden md:inline">{pageSubtitle}</span>
              </>
            )}
          </div>

          {(activeHub || headerActions) && (
            <div className="flex items-center gap-2 shrink-0">
              {/* Task #1675 — «Drift-verktøy»-knapp som åpner ⌘K-paletten
                  forhåndsfiltrert på «drift» slik at DRIFT-gruppen vises
                  øverst. Gir musa-brukere én klikk-rute til drift-flatene
                  (Cache-statistikk, Backup, Jobber, Feature flags, Status
                  & hendelser, Innboks-makroer, Kunnskapsbase, Butikk-
                  importer, Checkout-migrasjon, Hjemskjerm-oppsett, SMS-
                  maler) uten å måtte huske ⌘K-snarveien. Knappen rendres
                  kun på MatrixCore-hubene (alle NerveShell-sider som setter
                  `activeHub`), ikke på flater uten hub-kontekst. */}
              {activeHub && (
                <button
                  type="button"
                  onClick={() => {
                    setPaletteQuery("drift");
                    setPaletteIdx(0);
                    setPaletteOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono uppercase tracking-wider text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-md transition"
                  title={"Åpne kommando-paletten filtrert på drift-verktøy"}
                  aria-label={"Åpne drift-verktøy"}
                  data-testid="btn-open-drift-tools"
                >
                  <span aria-hidden="true">⚙</span>
                  <span>{"Drift-verktøy"}</span>
                </button>
              )}
              {headerActions}
            </div>
          )}
        </header>

        {/* Dev-modus — vises kun når BLOCK_OUTBOUND_COMMS er aktivt (Task #1742) */}
        <DevModeBanner />

        {/* Setup-status — vises kun når påkrevde steg gjenstår (Task #222) */}
        <SetupBanner />

        {/* Content */}
        <main className="flex-1 min-h-0 overflow-y-auto px-8 py-6 space-y-6">
          {user && user.role !== "superadmin" && activeHub && activeHub !== "matrixcore" && user.unlockedHubs && !user.unlockedHubs.includes(activeHub) ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-20">
              <div className="w-16 h-16 rounded-full bg-slate-100 grid place-items-center mb-4">
                <svg viewBox="0 0 24 24" className="w-8 h-8 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0110 0v4"></path>
                </svg>
              </div>
              <h2 className="text-xl font-semibold text-slate-900 mb-2">Modulen er låst</h2>
              <p className="text-slate-500 max-w-sm mx-auto mb-6">
                Din nåværende plan gir ikke tilgang til {HUBS.find((h) => h.key === activeHub)?.label || "denne modulen"}.
                Oppgrader abonnementet for å låse opp flere funksjoner.
              </p>
              <a
                href="/admin/matrixcore/fakturering"
                className="px-4 py-2 bg-slate-900 text-white rounded-md text-[13px] font-medium hover:bg-slate-800 transition shadow-sm inline-flex items-center gap-2"
              >
                Se oppgraderingsvalg
              </a>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
      </div>
      {/* Command palette overlay */}
      {paletteOpen && (
        <div
          ref={paletteOverlayRef}
          className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh] px-4"
          style={{ background: "rgba(5,5,8,0.55)", backdropFilter: "blur(6px)" }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setPaletteOpen(false); }}
          role="dialog"
          aria-modal="true"
          aria-label="Kommando-palett"
          data-testid="overlay-palette"
        >
          <div
            className="w-full max-w-[640px] rounded-xl overflow-hidden"
            style={{
              background: "linear-gradient(180deg, #0e0e13 0%, #08080c 100%)",
              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08), 0 30px 80px -20px rgba(0,0,0,0.8), 0 0 0 1px rgba(0,0,0,0.5)",
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-white/5">
              <span className="text-zinc-500 text-base" aria-hidden="true">⌕</span>
              <input
                ref={paletteInputRef}
                type="text"
                value={paletteQuery}
                onChange={(e) => { setPaletteQuery(e.target.value); setPaletteIdx(0); }}
                placeholder={"Søk i kunder, ordrer, artikler …"}
                className="flex-1 bg-transparent text-[14px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none font-mono"
                data-testid="input-palette-query"
              />
              {paletteSearch.isFetching && paletteDebounced.length >= 2 && (
                <span className="text-[9px] font-mono text-zinc-500" data-testid="status-palette-loading">{"søker…"}</span>
              )}
              <kbd className="text-[9px] font-mono text-zinc-400 bg-white/[0.06] rounded px-1.5 py-0.5 leading-none" style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08)" }}>esc</kbd>
            </div>

            <div className="max-h-[55vh] overflow-y-auto py-2">
              {flatPalette.length === 0 && (
                <div className="px-4 py-8 text-center" data-testid="empty-palette-no-results">
                  <div className="text-[12px] text-zinc-400">Ingen treff for «{paletteQuery}»</div>
                  <div className="text-[10px] text-zinc-600 mt-1 font-mono">{"Prøv: «kampanje», «kunde», «ny ordre»"}</div>
                </div>
              )}
              {(() => {
                // Task #1181 — Grupper flatPalette etter groupLabel slik at vi
                // kan wrappe Favoritter-gruppa i DndContext og rendre alle
                // items i sortable-kontekst (rest beholder gammel logikk).
                type Run = { label: string; items: { item: PaletteItem; idx: number }[] };
                const runs: Run[] = [];
                flatPalette.forEach(({ groupLabel, item }, idx) => {
                  const last = runs[runs.length - 1];
                  if (!last || last.label !== groupLabel) {
                    runs.push({ label: groupLabel, items: [{ item, idx }] });
                  } else {
                    last.items.push({ item, idx });
                  }
                });
                const renderItem = (item: PaletteItem, runningIdx: number, dragHandle?: React.ReactNode) => {
                  const active = runningIdx === paletteIdx;
                  const hubColor = item.hub ? HUBS.find((h) => h.key === item.hub)?.color : undefined;
                  const kindIcon =
                    item.kind === "action" ? "+" :
                    item.kind === "customer" ? "○" :
                    item.kind === "order" ? "#" :
                    item.kind === "article" ? "¶" : "→";
                  const favKey = item.favoriteKey ?? (item.href && item.href.startsWith("/admin") ? item.href : null);
                  const isFav = favKey ? userFavorites.includes(favKey) : false;
                  return (
                    <div
                      className="mx-1 my-0.5 rounded-md flex items-center transition"
                      style={{
                        background: active ? "rgba(255,255,255,0.06)" : "transparent",
                        boxShadow: active ? "inset 0 0 0 1px rgba(255,255,255,0.08)" : "none",
                      }}
                      onMouseEnter={() => setPaletteIdx(runningIdx)}
                    >
                      {dragHandle}
                      <button
                        type="button"
                        onClick={() => {
                          if (onPaletteSelect) onPaletteSelect(item);
                          setPaletteOpen(false);
                        }}
                        className="flex-1 min-w-0 text-left px-3 py-2 flex items-center gap-3"
                        data-testid={`palette-item-${item.id}`}
                        role="option"
                        aria-selected={active}
                      >
                        <span
                          className="w-7 h-7 rounded grid place-items-center text-[12px] shrink-0 font-mono"
                          style={{
                            background: hubColor ? `${hubColor}1f` : "rgba(255,255,255,0.06)",
                            color: hubColor || "#a1a1aa",
                            boxShadow: hubColor ? `inset 0 0 0 1px ${hubColor}33` : "inset 0 0 0 1px rgba(255,255,255,0.06)",
                          }}
                          aria-hidden="true"
                        >
                          {kindIcon}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[13px] text-zinc-100 truncate">{item.label}</span>
                          {item.sub && <span className="block text-[10px] text-zinc-500 truncate font-mono">{item.sub}</span>}
                        </span>
                        {item.shortcut && (
                          <kbd className="text-[9px] font-mono text-zinc-400 bg-white/[0.04] rounded px-1.5 py-0.5 leading-none shrink-0" style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)" }}>
                            {item.shortcut}
                          </kbd>
                        )}
                        {active && (
                          <span className="text-[9px] font-mono text-zinc-500 shrink-0 ml-1">↵</span>
                        )}
                      </button>
                      {favKey && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleFavoritePath(favKey);
                          }}
                          className={`shrink-0 mr-2 ml-1 text-[12px] leading-none px-1.5 py-1 rounded border transition ${
                            isFav
                              ? "border-amber-400/60 text-amber-300 hover:text-amber-200"
                              : "border-white/10 text-zinc-500 hover:text-zinc-200 hover:border-white/30"
                          }`}
                          data-testid={`btn-palette-fav-${item.id}`}
                          title={isFav ? "Fjern fra favoritter" : "Legg til favoritter"}
                          aria-label={isFav ? "Fjern fra favoritter" : "Legg til favoritter"}
                          aria-pressed={isFav}
                        >
                          ★
                        </button>
                      )}
                    </div>
                  );
                };
                return runs.map((run) => {
                  const isFavGroup = run.label === "Favoritter";
                  const header = (
                    <div className="px-4 pt-3 pb-1 text-[9px] font-mono tracking-[0.25em] text-zinc-600 uppercase flex items-center gap-2">
                      <span>{run.label}</span>
                      {isFavGroup && userFavorites.length > 1 && (
                        <span className="text-[8px] tracking-normal normal-case text-zinc-600 font-mono" data-testid="hint-shell-fav-reorder">
                          dra · alt+↑↓
                        </span>
                      )}
                    </div>
                  );
                  if (!isFavGroup) {
                    return (
                      <div key={`run-${run.label}`}>
                        {header}
                        {run.items.map(({ item, idx }) => (
                          <div key={item.id}>{renderItem(item, idx)}</div>
                        ))}
                      </div>
                    );
                  }
                  return (
                    <div key={`run-${run.label}`}>
                      {header}
                      <DndContext sensors={favDndSensors} collisionDetection={closestCenter} onDragEnd={onFavDragEnd}>
                        <SortableContext items={userFavorites} strategy={verticalListSortingStrategy}>
                          <div data-testid="list-shell-favorites">
                            {run.items.map(({ item, idx }) => {
                              const sortableId = item.favoriteKey ?? null;
                              if (!sortableId) {
                                return <div key={item.id}>{renderItem(item, idx)}</div>;
                              }
                              return (
                                <ShellSortableFavRow key={item.id} id={sortableId}>
                                  {(handleProps) => renderItem(item, idx, (
                                    <button
                                      type="button"
                                      className="text-zinc-600 hover:text-zinc-300 cursor-grab active:cursor-grabbing px-2 select-none touch-none"
                                      aria-label={"Dra for å endre rekkefølge"}
                                      title={"Dra for å endre rekkefølge"}
                                      data-testid={`drag-handle-shell-fav-${sortableId}`}
                                      {...handleProps.attributes}
                                      {...handleProps.listeners}
                                    >
                                      ⋮⋮
                                    </button>
                                  ))}
                                </ShellSortableFavRow>
                              );
                            })}
                          </div>
                        </SortableContext>
                      </DndContext>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="border-t border-white/5 px-4 py-2.5 flex items-center justify-between text-[10px] font-mono text-zinc-500 tracking-wider">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1"><kbd className="bg-white/[0.05] rounded px-1 py-0.5" style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)" }}>↑↓</kbd> naviger</span>
                <span className="flex items-center gap-1"><kbd className="bg-white/[0.05] rounded px-1 py-0.5" style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)" }}>↵</kbd> {t("_shell.velg")}</span>
                <span className="flex items-center gap-1"><kbd className="bg-white/[0.05] rounded px-1 py-0.5" style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)" }}>esc</kbd> lukk</span>
              </div>
              <span className="tracking-[0.2em] text-zinc-600">matrixCORE</span>
            </div>
          </div>
        </div>
      )}

      {hjelpAapen && <HjelpTour onClose={lukkHjelp} />}

      {/* Task #483 — front-provisjonerings-wizard. Renderes som overlay
          (z-200) så den ligger over alt annet. Lukker via knapp eller etter
          fullføring. */}
      {frontWizardOpen && (
        <FrontProvisioningWizard
          initialFrontId={frontWizardResumeId}
          focusStep={frontWizardFocusStep}
          onClose={() => { setFrontWizardOpen(false); setFrontWizardResumeId(null); setFrontWizardFocusStep(null); }}
        />
      )}
    </div>
  );
}

// Task #1135 — `anomaly` viser en rød prikk med tooltip når dagens KPI
// avviker > 2σ fra rullerende 28-dagers baseline (samme ukedag). Tooltip
// vises som <title> + en synlig hover-tooltip via en absolutt-posisjonert div.
export function KpiCard({
  label, value, sub, delta, deltaTone = "up", icon, accent, onClick, testId, anomaly, sparkline,
}: {
  label: string; value: string; sub?: string; delta?: string; deltaTone?: "up" | "down" | "neutral"; icon?: ReactNode; accent: NerveAccent;
  onClick?: () => void;
  testId?: string;
  anomaly?: { z: number; expected: number; actual: number; sub?: string } | null;
  sparkline?: ReactNode;
}) {
  const toneClass = deltaTone === "up" ? "text-emerald-600" : deltaTone === "down" ? "text-rose-600" : "text-slate-500";
  const arrow = deltaTone === "up" ? "↗" : deltaTone === "down" ? "↘" : "→";
  const interactive = typeof onClick === "function";
  const Tag: "button" | "div" = interactive ? "button" : "div";
  const interactiveClasses = interactive
    ? "cursor-pointer text-left hover:border-slate-300 hover:shadow-md transition w-full"
    : "";
  const anomalyTooltip = anomaly
    ? `Avvik: ${anomaly.z.toFixed(2)}σ — faktisk ${anomaly.actual.toLocaleString("nb-NO")} vs forventet ${anomaly.expected.toLocaleString("nb-NO")}${anomaly.sub ? `\n${anomaly.sub}` : ""}`
    : undefined;
  return (
    <Tag
      className={`bg-white rounded-lg border ${anomaly ? "border-rose-300" : "border-slate-200"} p-4 relative overflow-hidden ${interactiveClasses}`}
      onClick={onClick}
      data-testid={testId}
      title={anomalyTooltip}
    >
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${accent.bg}`} />
      <div className="flex items-start justify-between mb-3">
        <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase flex items-center gap-1.5">
          {label}
          {anomaly && (
            <span
              className="inline-block w-2 h-2 rounded-full bg-rose-500"
              data-testid={testId ? `${testId}-anomaly` : "kpi-anomaly"}
              aria-label={anomalyTooltip}
            />
          )}
        </div>
        {icon && <div className={`w-8 h-8 grid place-items-center rounded-md ${accent.soft} ${accent.text}`}>{icon}</div>}
      </div>
      <div className="text-2xl font-semibold text-slate-900 leading-none">{value}</div>
      {sub && <div className="text-[11px] text-slate-500 mt-1">{sub}</div>}
      {sparkline && (
        <div className="mt-2" data-testid={testId ? `${testId}-sparkline` : undefined}>
          {sparkline}
        </div>
      )}
      {delta && (
        <div className={`text-[11px] mt-3 ${toneClass}`}>
          {arrow} <span className="font-semibold">{delta}</span>
        </div>
      )}
      {anomaly && (
        <div className="text-[10px] mt-1 text-rose-600 font-mono" data-testid={testId ? `${testId}-anomaly-text` : undefined}>
          {anomaly.z > 0 ? "↑" : "↓"} {Math.abs(anomaly.z).toFixed(1)}σ avvik
        </div>
      )}
    </Tag>
  );
}

export function AiInsightRow({
  title = "AI-innsikt — Dagens anbefalinger",
  updated = "OPPDATERT 08:45",
  items,
}: {
  title?: string; updated?: string;
  items: {
    tone: "kritisk" | "mulighet" | "advarsel";
    label: string;
    text: string;
    sub?: string;
    onClick?: () => void;
    testId?: string;
    primaryAction?: {
      label: string;
      onClick: () => void;
      pending?: boolean;
      tone?: "primary" | "neutral" | "danger";
      testId?: string;
    };
    secondaryAction?: {
      label: string;
      onClick: () => void;
      pending?: boolean;
      tone?: "primary" | "neutral" | "danger";
      testId?: string;
    };
  }[];
}) {
  const toneCfg = {
    kritisk: { color: "text-rose-600", icon: "!", bg: "bg-rose-50" },
    mulighet: { color: "text-emerald-600", icon: "↗", bg: "bg-emerald-50" },
    advarsel: { color: "text-amber-600", icon: "!", bg: "bg-amber-50" },
  } as const;
  const actionToneCls = {
    primary: "bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-60",
    neutral: "border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-60",
    danger: "bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-60",
  } as const;
  return (
    <div className="bg-white rounded-lg border border-slate-200 p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-md bg-blue-50 text-blue-600 grid place-items-center text-sm">◇</div>
          <div className="font-semibold text-slate-800 text-sm">{title}</div>
        </div>
        <div className="text-[10px] tracking-wider text-slate-400">{updated}</div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {items.map((it, i) => {
          const hasActions = !!(it.primaryAction || it.secondaryAction);
          const interactive = !hasActions && typeof it.onClick === "function";
          const header = (
            <>
              <div className="flex items-start gap-2 mb-1">
                <div className={`w-5 h-5 rounded ${toneCfg[it.tone].bg} ${toneCfg[it.tone].color} grid place-items-center text-[11px] shrink-0`}>{toneCfg[it.tone].icon}</div>
                <div className={`text-[10px] tracking-[0.15em] uppercase font-semibold ${toneCfg[it.tone].color}`}>{it.label}</div>
              </div>
              <div className="text-sm font-medium text-slate-800 leading-snug">{it.text}</div>
              {it.sub && <div className="text-[11px] text-slate-500 mt-1">{it.sub}</div>}
            </>
          );
          if (interactive) {
            return (
              <button
                key={i}
                type="button"
                onClick={it.onClick}
                data-testid={it.testId}
                className="text-left border border-slate-200 rounded-md p-3 hover:border-slate-300 hover:bg-slate-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                {header}
              </button>
            );
          }
          return (
            <div key={i} data-testid={it.testId} className="border border-slate-200 rounded-md p-3 flex flex-col">
              {header}
              {hasActions && (
                <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-slate-100">
                  {it.primaryAction && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); it.primaryAction!.onClick(); }}
                      disabled={it.primaryAction.pending}
                      data-testid={it.primaryAction.testId}
                      className={`text-[11px] font-medium rounded-md px-2.5 py-1 transition ${actionToneCls[it.primaryAction.tone ?? "primary"]}`}
                    >
                      {it.primaryAction.label}
                    </button>
                  )}
                  {it.secondaryAction && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); it.secondaryAction!.onClick(); }}
                      disabled={it.secondaryAction.pending}
                      data-testid={it.secondaryAction.testId}
                      className={`text-[11px] font-medium rounded-md px-2.5 py-1 transition ${actionToneCls[it.secondaryAction.tone ?? "neutral"]}`}
                    >
                      {it.secondaryAction.label}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Card({ id, title, subtitle, action, children, className = "" }: { id?: string; title?: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div id={id} className={`bg-white rounded-lg border border-slate-200 ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100">
          <div>
            {title && <div className="font-semibold text-slate-800 text-[13px] leading-tight">{title}</div>}
            {subtitle && <div className="text-[10px] text-slate-500 mt-0.5">{subtitle}</div>}
          </div>
          {action}
        </div>
      )}
      <div className="p-4">{children}</div>
    </div>
  );
}

export function Sparkline({ data, color = "#2563EB", height = 32 }: { data: number[]; color?: string; height?: number }) {
  const w = 80;
  const safe = (data || []).filter((v) => Number.isFinite(v));
  if (safe.length === 0) {
    return <svg width={w} height={height} className="overflow-visible"><line x1="0" y1={height / 2} x2={w} y2={height / 2} stroke={color} strokeOpacity="0.25" strokeWidth="1" strokeDasharray="2 2" /></svg>;
  }
  const max = Math.max(...safe), min = Math.min(...safe);
  const range = max - min || 1;
  const denom = Math.max(safe.length - 1, 1);
  const pts = safe.map((v, i) => `${(i / denom) * w},${height - ((v - min) / range) * height}`).join(" ");
  return (
    <svg width={w} height={height} className="overflow-visible">
      <polyline fill="none" stroke={color} strokeWidth="1.5" points={pts} />
    </svg>
  );
}

export function LineChart({ series, previousSeries, height = 200, color = "#2563EB", previousColor = "#CBD5E1", labels }: { series: number[]; previousSeries?: number[]; height?: number; color?: string; previousColor?: string; labels?: string[] }) {
  const w = 600;
  const safeSeries = (series || []).filter((v) => Number.isFinite(v));
  const safePrev = (previousSeries || []).filter((v) => Number.isFinite(v));
  if (safeSeries.length === 0) {
    return (
      <svg viewBox={`0 0 ${w} ${height + 20}`} className="w-full">
        <line x1="0" y1={height / 2} x2={w} y2={height / 2} stroke={color} strokeOpacity="0.25" strokeWidth="1" strokeDasharray="4 3" />
        <text x={w / 2} y={height / 2 - 6} textAnchor="middle" className="text-[10px] fill-slate-400">Ingen data</text>
      </svg>
    );
  }
  const all = safePrev.length ? [...safeSeries, ...safePrev] : safeSeries;
  const max = Math.max(...all), min = Math.min(...all);
  const range = max - min || 1;
  const toPts = (s: number[]) => {
    const denom = Math.max(s.length - 1, 1);
    return s.map((v, i) => `${(i / denom) * w},${height - ((v - min) / range) * (height - 30) - 10}`).join(" ");
  };
  const pts = toPts(safeSeries);
  const prevPts = safePrev.length === safeSeries.length && safePrev.length > 0 ? toPts(safePrev) : null;
  const area = `${pts} ${w},${height} 0,${height}`;
  return (
    <svg viewBox={`0 0 ${w} ${height + 20}`} className="w-full">
      <defs>
        <linearGradient id={`lg-${color.slice(1)}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#lg-${color.slice(1)})`} />
      {prevPts && (
        <polyline points={prevPts} fill="none" stroke={previousColor} strokeWidth="1.5" strokeDasharray="4 3" />
      )}
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" />
      {labels && labels.length > 0 && (
        <g className="text-[9px] fill-slate-400">
          {labels.map((l, i) => (
            <text key={i} x={(i / Math.max(labels.length - 1, 1)) * w} y={height + 14} textAnchor="middle">{l}</text>
          ))}
        </g>
      )}
    </svg>
  );
}

export function Bars({ data, color = "#2563EB", labels, height = 140, highlight = -1 }: { data: number[]; color?: string; labels?: string[]; height?: number; highlight?: number }) {
  const max = Math.max(...data) || 1;
  return (
    <div className="w-full">
      <div className="flex items-end gap-2" style={{ height }}>
        {data.map((v, i) => (
          <div key={i} className="flex-1 flex flex-col items-center justify-end">
            <div
              className="w-full rounded-t-sm transition"
              style={{
                height: `${(v / max) * 100}%`,
                background: i === highlight ? "#F59E0B" : color,
                opacity: i === highlight ? 1 : 0.9,
              }}
            />
          </div>
        ))}
      </div>
      {labels && (
        <div className="flex gap-2 mt-2">
          {labels.map((l, i) => (
            <div key={i} className="flex-1 text-center text-[10px] text-slate-500">{l}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Donut({ value, label, sub, color = "#2563EB", size = 140 }: { value: number; label: string; sub?: string; color?: string; size?: number }) {
  const r = size / 2 - 12, c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#E5E7EB" strokeWidth="10" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="10" fill="none" strokeDasharray={`${(value / 100) * c} ${c}`} strokeLinecap="round" />
      </svg>
      <div className="absolute text-center">
        <div className="text-xl font-semibold text-slate-900 leading-none">{label}</div>
        {sub && <div className="text-[10px] text-slate-500 mt-0.5 tracking-wider uppercase">{sub}</div>}
      </div>
    </div>
  );
}

// Module-level counter so simultaneous overlays (e.g. a drawer that opens a
// modal on top) all share one body-scroll lock. We only touch
// `document.body.style.overflow` on the 0↔1 transitions, and we remember the
// caller's original value so unrelated styles are preserved on restore.
//
// On desktop browsers (Windows/Linux) that reserve a permanent vertical
// scrollbar gutter, switching `overflow` to `hidden` removes the scrollbar and
// causes the page content to jump horizontally by the scrollbar's width. We
// compensate by adding an equivalent `padding-right` to the body while the
// lock is active, so the content stays in place. The compensation is computed
// at lock time as the difference between `window.innerWidth` and
// `document.documentElement.clientWidth`, which is 0 when no scrollbar is
// present (e.g. mobile/overlay scrollbars), so the fix is a no-op there.
let overlayLockCount = 0;
let overlayLockPrevOverflow: string | null = null;
let overlayLockPrevPaddingRight: string | null = null;

export function useEscClose(onClose: () => void) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  // Lock background scroll while any overlay using this hook is mounted.
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (overlayLockCount === 0) {
      const scrollbarWidth =
        window.innerWidth - document.documentElement.clientWidth;
      overlayLockPrevOverflow = document.body.style.overflow;
      overlayLockPrevPaddingRight = document.body.style.paddingRight;
      if (scrollbarWidth > 0) {
        const currentPaddingRight = parseFloat(
          window.getComputedStyle(document.body).paddingRight || "0",
        );
        document.body.style.paddingRight = `${currentPaddingRight + scrollbarWidth}px`;
      }
      document.body.style.overflow = "hidden";
    }
    overlayLockCount += 1;
    return () => {
      overlayLockCount -= 1;
      if (overlayLockCount <= 0) {
        overlayLockCount = 0;
        document.body.style.overflow = overlayLockPrevOverflow ?? "";
        document.body.style.paddingRight = overlayLockPrevPaddingRight ?? "";
        overlayLockPrevOverflow = null;
        overlayLockPrevPaddingRight = null;
      }
    };
  }, []);
}

export function StatusPill({ tone, children }: { tone: "ok" | "warn" | "crit" | "info" | "neutral"; children: ReactNode }) {
  const map = {
    ok: "bg-emerald-50 text-emerald-800",
    warn: "bg-amber-100 text-amber-900",
    crit: "bg-rose-100 text-rose-900",
    info: "bg-blue-50 text-blue-800",
    neutral: "bg-slate-100 text-slate-700",
  };
  return <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${map[tone]}`}>{children}</span>;
}

// Task #636 — Felles "ærlig" sist-kjørt-status for admin-automatikkene.
//
// Sannhetstabell (jf. kravspec for grønn/gul/rød):
//   - ingen runs ennå + isActive            → gul  "Aldri kjørt"
//   - ingen runs ennå + !isActive           → null (Pauset-pillen forteller alt)
//   - last.status === "running"             → gul  "Kjører nå"
//   - last.status === "failed"              → rød  "Sist feilet"
//   - last.status === "skipped"             → nøytral "Sist hoppet over"
//   - last.status === "completed" + fersk   → grønn "Sist OK"
//   - last.status === "completed" + foreldet (>2× schedule-intervall)
//                                            → gul  "Forsinket"
//
// `schedule` er valgfri: SmsFlows og automation_flows er event-trigget
// (ingen schedule), så foreldet-sjekken er kun aktiv for content-pipelines
// og report-definitions som har en faktisk planleggings-kadens.
export type RunStatus = "running" | "completed" | "failed" | "skipped" | string;
export interface RunPillInput {
  isActive: boolean;
  lastStatus: RunStatus | null;
  lastFinishedAt: Date | string | null;
  schedule?: string | null;
}
export interface RunPillData {
  tone: "ok" | "warn" | "crit" | "neutral";
  label: string;
}
function scheduleIntervalMs(schedule?: string | null): number | null {
  if (!schedule) return null;
  const s = schedule.toLowerCase();
  if (s === "hour" || s === "hourly" || s === "time") return 60 * 60 * 1000;
  if (s === "daily" || s === "daglig") return 24 * 60 * 60 * 1000;
  if (s === "weekly" || s === "ukentlig") return 7 * 24 * 60 * 60 * 1000;
  if (s === "monthly" || s === "manedlig" || s === "månedlig") return 30 * 24 * 60 * 60 * 1000;
  return null;
}
export function runStatusPill(input: RunPillInput): RunPillData | null {
  const { isActive, lastStatus, lastFinishedAt, schedule } = input;
  if (!lastStatus) {
    if (!isActive) return null;
    return { tone: "warn", label: "Aldri kjørt" };
  }
  if (lastStatus === "running") return { tone: "warn", label: "Kjører nå" };
  if (lastStatus === "failed") return { tone: "crit", label: "Sist feilet" };
  if (lastStatus === "skipped") return { tone: "neutral", label: "Sist hoppet over" };
  if (lastStatus === "completed") {
    const interval = scheduleIntervalMs(schedule);
    if (interval && lastFinishedAt) {
      const ts = lastFinishedAt instanceof Date ? lastFinishedAt.getTime() : new Date(lastFinishedAt).getTime();
      if (Number.isFinite(ts) && Date.now() - ts > interval * 2) {
        return { tone: "warn", label: "Forsinket" };
      }
    }
    return { tone: "ok", label: "Sist OK" };
  }
  return { tone: "neutral", label: lastStatus };
}

export type { ReactNode } from "react";

/** Task #3064 — Engangs cutover-banner: forklarer at drift-varsler
 *  ikke lenger sendes på e-post som default. Henter status fra
 *  `/api/admin/drift-inbox/banner` og lar brukeren skjule det. */
export function DriftInboxCutoverBanner() {
  const [state, setState] = useState<{ active: boolean; dismissed: boolean } | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/drift-inbox/banner", { credentials: "include" });
        if (!res.ok) return;
        const data = (await res.json()) as { active?: boolean; dismissed?: boolean };
        if (!cancelled) setState({ active: data.active === true, dismissed: data.dismissed === true });
      } catch {
        // stille feil — banner er ikke kritisk
      }
    })();
    return () => { cancelled = true; };
  }, []);
  if (hidden || !state || !state.active || state.dismissed) return null;
  const dismiss = async () => {
    setHidden(true);
    try {
      await fetch("/api/admin/drift-inbox/banner/dismiss", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // ignore — vi har allerede skjult lokalt
    }
  };
  return (
    <div
      className="flex items-center justify-between gap-3 px-4 py-2 text-xs bg-amber-50 border-b border-amber-200 text-amber-900"
      data-testid="banner-drift-inbox-cutover"
    >
      <span>
        <strong>Drift-varsler i admin.</strong>{" "}
        Vi har sluttet å sende drift-varsler på e-post som standard. Alle varsler
        finnes nå i Drift-innboksen. Kritiske varsler går fortsatt på e-post.
        Du kan endre dette under varsel-preferanser.
      </span>
      <div className="flex items-center gap-2 shrink-0">
        <a
          href="/admin/matrixcore/drift-innboks"
          className="underline hover:no-underline"
          data-testid="link-banner-open-inbox"
        >
          Åpne drift-innboks
        </a>
        <button
          type="button"
          onClick={dismiss}
          className="px-2 py-0.5 border border-amber-300 rounded hover:bg-amber-100"
          data-testid="button-banner-dismiss"
        >
          Skjul
        </button>
      </div>
    </div>
  );
}
