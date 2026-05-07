// Task #487 — "Funksjoner per front".
//
// La drift skru hver storefront-feature av/på per front. Featuren stammer
// fra `STOREFRONT_FEATURE_CATALOG` på serverside og styrer om
// `/api/storefront/v1/*`-rutene returnerer 404 (`feature_disabled`) eller
// faktisk svar. En "default" rad bruker katalog-defaulten — overrides
// vises som `OVERRIDE`-pille.
//
// Task #702 — "Aktiver-veiviser" på samme side.
//
// Funksjonene er ferdig kodet på fronten, men ligger ofte ubrukt fordi
// admin må skru dem på én og én via API uten å vite hva de gjør eller
// hva som må konfigureres først. Veiviser-panelet over rad-listen, og
// `FEATURE_GUIDE`-tabellen under, gir admin:
//   - kort intro som forklarer hva siden gjør,
//   - tydelig "krever for å skru på"-tekst per funksjon med direkte lenke
//     til relevant innstillingsside (CMP-editor, plan-editor, osv.),
//   - en "se på fronten"-lenke som åpner riktig flate på selve butikken
//     (frontens `domain` brukes når den finnes),
//   - en bekreftelse + testlenke når featuren er på (eller akkurat satt
//     til på, men ikke lagret ennå).
//
// Task #707 — "Fronter som mangler"-utrullingspanel.
//
// Veiviseren over jobber per *valgt* front, men drift trenger også å se
// hvor mange fronter som har skrudd hver enkelt feature på på tvers. Vi
// henter derfor `/api/admin/front-features/:frontId` for ALLE fronter
// parallelt og regner ut "på X / Y fronter" per katalog-rad. Klikk på
// pillen åpner et drawer som lister fronter som mangler featuren, med en
// "Aktiver på alle gjenstående"-knapp som PATCHer hver front som er av
// (med bekreftelse). Eksisterende `disabledMessage` bevares slik at
// admin-tekst ikke forsvinner ved bulk-utrulling.
//
// Task #722 — "Hvilke features halter denne fronten etter på".
//
// Task #707 svarer "hvilke fronter mangler denne featuren?". Den motsatte
// vinkelen — "hvilke features mangler denne fronten vs. de andre?" — er
// like nyttig når admin åpner én bestemt front. Vi gjenbruker det samme
// `coverageByKey`-datasettet som task #707 fyller inn, og regner per
// front ut antall features der fronten er av men minst én annen front er
// på. Tallet vises som en liten klikkbar pille i hvert front-kort i
// "Velg front". Klikk filtrerer Funksjoner-tabellen til kun de radene
// der valgt front er av men minst én annen front er på, slik at admin
// kan rulle ut etterslepet uten å sammenligne kolonner manuelt.
import { useEffect, useMemo, useState } from "react";
import { HubTabs, FUNKSJONER_HUB_TABS } from "./HubTabs";
import { Link } from "wouter";
import {
  useQuery,
  useQueries,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ACCENTS,
  NerveShell,
  Card,
  StatusPill,
  matrixcoreNav,
  useEscClose,
} from "./_shell";
import { LoadingPanel, ErrorBanner, describeError, AdminEmptyState } from "./_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

interface FrontLite {
  id: string;
  slug: string;
  name: string;
  // `domain` er tom på fronter som ikke har koblet eget domene ennå —
  // da bygger vi testlenker uten host-prefiks (relativ URL fungerer fint
  // i mockup, og fall-back til /front/<slug>/... hvis vi trenger det).
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
}

// Task #702 — Veiviser-metadata per feature. Holdes som ren statisk tabell
// her i UI-laget fordi katalog-API-et bare kjenner key/label/description
// (det er bevisst — krav-/lenke-info er en admin-UI-affordance, ikke en
// del av storefront-kontrakten).
interface FeatureGuide {
  // Forklaring som dukker opp under raden — hva må være på plass før det
  // gir mening å skru på? Vises også når featuren allerede er på, slik at
  // admin vet hvor hen kan endre konfig-en etterpå.
  requires: string;
  // Intern lenke til admin-flaten der konfig-en faktisk gjøres. Bruker
  // wouter-router så vi får SPA-navigasjon. `null` = ingen ekstra konfig
  // kreves utover å skru på flagget.
  adminPath: string | null;
  // Etikett på konfig-lenken (kort — vises inline i raden).
  adminLabel: string | null;
  // Path på selve fronten der admin kan se effekten av å skru på featuren.
  // Kombineres med `front.domain` til en absolutt URL hvis fronten har
  // koblet et domene; ellers vises den som relativ path.
  frontPath: string;
  // Etikett på "Se på fronten"-lenken (forteller admin hva hen ser etter).
  frontLabel: string;
}

const FEATURE_GUIDE: Record<string, FeatureGuide> = {
  subscriptions: {
    requires: "Minst én abonnementsplan med pris og fornyelses-intervall.",
    adminPath: "/admin/nettbutikk/abo-planer",
    adminLabel: t("funksjonerPerFront:aapnePlanEditor"),
    frontPath: "/min-side/abonnement",
    frontLabel: "Se abonnement-fanen i kunde-portalen",
  },
  loyalty: {
    requires: t("funksjonerPerFront:lojalitetsreglerPoengOpptjeningInnloesni"),
    adminPath: "/admin/nettbutikk/loyal",
    adminLabel: "Konfigurer lojalitetsprogram",
    frontPath: "/min-side/poeng",
    frontLabel: "Se poeng-fanen i kunde-portalen",
  },
  reviews: {
    requires: t("funksjonerPerFront:moderasjonskoeDuBoerSetteOpp"),
    adminPath: "/admin/nettbutikk/anm",
    adminLabel: t("funksjonerPerFront:aapneAnmeldelsesKoeen"),
    frontPath: "/produkt",
    frontLabel: t("funksjonerPerFront:seAnmeldelserPaaEnProduktside"),
  },
  customer_portal: {
    requires: "Ingen ekstra konfig — krever bare at fronten har innlogging.",
    adminPath: null,
    adminLabel: null,
    frontPath: "/min-side",
    frontLabel: t("funksjonerPerFront:aapneMinSidePaaFronten"),
  },
  partner_portal: {
    requires: "Minst én aktiv affiliate-avtale i Marked → Affiliates.",
    adminPath: "/admin/marked/affiliates",
    adminLabel: t("funksjonerPerFront:aapneAffiliateModulen"),
    frontPath: "/partner",
    frontLabel: t("funksjonerPerFront:aapnePartnerPaaFronten"),
  },
  self_service_refunds: {
    requires: "Refusjonspolicy (vindu + tilstand) i Returer-modulen.",
    adminPath: "/admin/nettbutikk/rma",
    adminLabel: "Sett opp refusjonspolicy",
    frontPath: "/min-side/refusjon",
    frontLabel: "Se refusjons-skjema i kunde-portalen",
  },
  ai_recommendations: {
    requires: t("funksjonerPerFront:minimum50ProdukterIKatalogen"),
    adminPath: null,
    adminLabel: null,
    frontPath: "/produkt",
    frontLabel: t("funksjonerPerFront:seAndreLikerOgsaaPaa"),
  },
  exit_intent_chat: {
    requires: t("funksjonerPerFront:chatBotMaaHaMinst"),
    adminPath: "/admin/matrixcore/kunnskapsbase",
    adminLabel: t("funksjonerPerFront:aapneKunnskapsbasen"),
    frontPath: "/checkout",
    frontLabel: t("funksjonerPerFront:testExitIntentPaaCheckout"),
  },
  csat: {
    requires: "Ingen ekstra konfig — bruker standard 1–5-stjerner-skjema.",
    adminPath: null,
    adminLabel: null,
    frontPath: "/takk",
    frontLabel: t("funksjonerPerFront:seTakkeSidenEtterEt"),
  },
  return_portal: {
    requires: t("funksjonerPerFront:returaarsakerReturAdresseIReturer"),
    adminPath: "/admin/nettbutikk/rma",
    adminLabel: "Sett opp retur-flyt",
    frontPath: "/retur",
    frontLabel: t("funksjonerPerFront:aapneSelvbetjentReturPaaFronten"),
  },
  cookie_banner: {
    requires: "Samtykke-tekst og kategorier i CMP-editoren.",
    adminPath: "/admin/innhold/cmp",
    adminLabel: t("funksjonerPerFront:aapneCmpEditor"),
    frontPath: "/",
    frontLabel: "Last forsiden og se banneret",
  },
  tracking_pixels: {
    requires: "Minst én aktiv tracking-snippet (GA4, Meta CAPI, osv.).",
    adminPath: "/admin/koblinger/tracking",
    adminLabel: t("funksjonerPerFront:aapneSporingsSnippets"),
    frontPath: "/",
    frontLabel: "Last forsiden og verifiser pikslene",
  },
};

// Bygg en absolutt URL til fronten hvis fronten har et eget domene. Ellers
// returner relativ path — den har lite verdi for "se på fronten" siden
// admin sitter på admin-domenet, så vi viser den som disablet i UI-en.
function buildFrontUrl(domain: string | null, path: string): string | null {
  if (!domain || domain.trim().length === 0) return null;
  const cleanDomain = domain.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `https://${cleanDomain}${cleanPath}`;
}

// Task #723 — kritisk vs valgfri-merking propageres fra serveren slik at
// drift kan filtrere drawer-en og tabellen på prioritet uten å åpne hver
// rad. Eldre svar uten feltet behandles som "optional" (sikker default —
// ikke eskaler hvis serveren ikke vet bedre).
type FeatureSeverity = "required" | "recommended" | "optional";
const SEVERITY_META: Record<FeatureSeverity, { label: string; chip: string; badge: string }> = {
  required: {
    label: "Kritisk",
    chip:
      "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100",
    badge:
      "border-rose-200 bg-rose-50 text-rose-700",
  },
  recommended: {
    label: "Anbefalt",
    chip:
      "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100",
    badge:
      "border-amber-200 bg-amber-50 text-amber-700",
  },
  optional: {
    label: "Valgfri",
    chip:
      "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100",
    badge:
      "border-slate-200 bg-slate-50 text-slate-600",
  },
};

interface FeatureRow {
  key: string;
  label: string;
  description: string;
  isEnabled: boolean;
  source: "override" | "default";
  defaultEnabled: boolean;
  // Task #537 — butikk-spesifikk tekst som vises på fronten når featuren
  // er av. Null = bruk default-banner.
  disabledMessage: string | null;
  // Task #574 — butikk-spesifikk under-tekst i av-banneret. Null =
  // bruk default-fallback ("Butikken har slått av denne funksjonen.").
  disabledDescription: string | null;
  // Task #723 — kritisk-/valgfri-merking fra katalog-en.
  severity?: FeatureSeverity;
}

interface FeaturesResponse {
  front: { id: string; slug: string; name: string };
  rows: FeatureRow[];
}

// Task #708 — Audit-event som beskriver én toggle-endring.
type EventValue = "on" | "off" | "default";
interface FeatureEvent {
  id: string;
  featureKey: string;
  featureLabel: string;
  fromValue: EventValue;
  toValue: EventValue;
  disabledMessage: string | null;
  // Task #574 — under-tekst-snapshot ved tidspunktet for endringen.
  disabledDescription: string | null;
  actorId: string | null;
  actorLabel: string;
  createdAt: string;
}
interface EventsResponse {
  front: { id: string; slug: string; name: string };
  events: FeatureEvent[];
}

type Choice = "default" | "on" | "off";

function rowToChoice(r: FeatureRow): Choice {
  if (r.source === "default") return "default";
  return r.isEnabled ? "on" : "off";
}

export default function FunksjonerPerFront() {
  const qc = useQueryClient();
  const frontsQ = useQuery({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontLite[]>("/api/admin/fronts"),
  });

  const [selectedFrontId, setSelectedFrontId] = useState<string | null>(null);

  // Sett standard-front første gang fronts lastes.
  useEffect(() => {
    if (!selectedFrontId && frontsQ.data && frontsQ.data.length > 0) {
      const def = frontsQ.data.find((f) => f.isDefault) ?? frontsQ.data[0];
      setSelectedFrontId(def.id);
    }
  }, [frontsQ.data, selectedFrontId]);

  const featuresQ = useQuery({
    queryKey: ["/api/admin/front-features", selectedFrontId],
    queryFn: () => fetchJson<FeaturesResponse>(`/api/admin/front-features/${selectedFrontId}`),
    enabled: !!selectedFrontId,
  });

  // Task #707 — hent features for alle fronter parallelt slik at vi kan
  // regne ut "på X / Y fronter" per feature på tvers. Bruker samme
  // query-key-mønster som single-front-fetchen over (`/api/admin/
  // front-features/<id>`) slik at react-query deler cache: når admin
  // endrer en front, slipper vi å re-fetche den.
  const fronts = frontsQ.data ?? [];
  const allFrontFeaturesQs = useQueries({
    queries: fronts.map((f) => ({
      queryKey: ["/api/admin/front-features", f.id],
      queryFn: () => fetchJson<FeaturesResponse>(`/api/admin/front-features/${f.id}`),
      staleTime: 30_000,
    })),
  });

  // Task #707 — drawer state. Holder feature-key som åpner drawer-en;
  // null = lukket. Når key er satt slår vi opp katalog-meta + per-front-
  // status i `coverageByKey` under.
  //
  // Task #721 — leser også `?rollout=<key>` fra URL-en ved første mount
  // slik at lenken fra "Utrullings-gap"-kortet på MatrixCore-startsiden
  // åpner drawer-en for riktig feature uten ytterligere klikk. Vi leser
  // bare én gang (lazy initial value) så bruker som lukker drawer-en
  // ikke får den re-åpnet ved hver re-render.
  const [rolloutKey, setRolloutKey] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("rollout");
  });

  // Task #708 — siste 5 toggle-endringer for valgt front. Vises i et
  // utvidbart panel under «Aktiver-veiviser» slik at admin kan svare på
  // «hvem skrudde av lojalitet i forrige uke?».
  const eventsQ = useQuery({
    queryKey: ["/api/admin/front-features/events", selectedFrontId],
    queryFn: () =>
      fetchJson<EventsResponse>(
        `/api/admin/front-features/${selectedFrontId}/events?limit=5`,
      ),
    enabled: !!selectedFrontId,
  });

  // Task #722 — filter-state for "vis bare features der valgt front er av
  // men minst én annen front er på". Aktiveres når admin klikker
  // halter-pillen i et front-kort, og persisterer mellom front-bytter slik
  // at admin kan klikke seg gjennom flere fronter etter hverandre uten å
  // re-aktivere filteret. Tømmes manuelt med "Vis alle"-knappen i
  // tabell-headeren.
  const [laggingFilterActive, setLaggingFilterActive] = useState(false);

  // Task #723 — severity-filter. `null` = vis alle. Verdiene matcher
  // katalog-feltet `severity` ("required" | "recommended" | "optional"),
  // og brukes både til å snevre tabellen og til å snevre fronter-listen
  // i utrullings-drawer-en (slik at drift kan jobbe ned kritiske gap
  // først). Persisterer mellom front-bytter på samme måte som
  // halter-filteret over.
  const [severityFilter, setSeverityFilter] = useState<FeatureSeverity | null>(null);

  // Lokal state per feature-key → valg. Reset når data lastes på nytt.
  const [draft, setDraft] = useState<Record<string, Choice>>({});
  // Task #537 — egen draft for butikk-meldingen per feature.
  const [messageDraft, setMessageDraft] = useState<Record<string, string>>({});
  // Task #574 — egen draft for butikk-spesifikk under-tekst per feature,
  // parallelt med messageDraft over.
  const [descriptionDraft, setDescriptionDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    if (featuresQ.data) {
      const next: Record<string, Choice> = {};
      const nextMsg: Record<string, string> = {};
      const nextDesc: Record<string, string> = {};
      for (const r of featuresQ.data.rows) {
        next[r.key] = rowToChoice(r);
        nextMsg[r.key] = r.disabledMessage ?? "";
        nextDesc[r.key] = r.disabledDescription ?? "";
      }
      setDraft(next);
      setMessageDraft(nextMsg);
      setDescriptionDraft(nextDesc);
    }
  }, [featuresQ.data]);

  const dirtyKeys = useMemo(() => {
    if (!featuresQ.data) return [] as string[];
    const originalChoice = new Map(featuresQ.data.rows.map((r) => [r.key, rowToChoice(r)] as const));
    const originalMsg = new Map(featuresQ.data.rows.map((r) => [r.key, r.disabledMessage ?? ""] as const));
    const originalDesc = new Map(featuresQ.data.rows.map((r) => [r.key, r.disabledDescription ?? ""] as const));
    const keys = new Set<string>();
    for (const [k, v] of Object.entries(draft)) {
      if (originalChoice.get(k) !== v) keys.add(k);
    }
    for (const [k, v] of Object.entries(messageDraft)) {
      // Bare regn meldings-endringer som "dirty" når featuren er overstyrt
      // (dvs. ikke "default"); for default-rader skriver vi ikke meldingen.
      if (draft[k] !== "default" && (originalMsg.get(k) ?? "") !== v) keys.add(k);
    }
    for (const [k, v] of Object.entries(descriptionDraft)) {
      // Samme regel for under-teksten — den er kun aktuell når raden
      // faktisk har en overstyring.
      if (draft[k] !== "default" && (originalDesc.get(k) ?? "") !== v) keys.add(k);
    }
    return Array.from(keys);
  }, [draft, messageDraft, descriptionDraft, featuresQ.data]);

  const enabledCount = useMemo(() => {
    return Object.entries(draft).filter(([k, v]) => {
      if (v === "on") return true;
      if (v === "off") return false;
      const r = featuresQ.data?.rows.find((row) => row.key === k);
      return r?.defaultEnabled ?? false;
    }).length;
  }, [draft, featuresQ.data]);

  const overrideCount = useMemo(() => {
    return Object.values(draft).filter((v) => v !== "default").length;
  }, [draft]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFrontId) throw new Error("Ingen front valgt");
      const updates = dirtyKeys.map((k) => {
        const v = draft[k];
        // Task #537: send butikk-meldingen sammen med toggle. Når featuren
        // settes tilbake til "default" sendes ingen melding (raden slettes).
        const trimmed = (messageDraft[k] ?? "").trim();
        const trimmedDesc = (descriptionDraft[k] ?? "").trim();
        return {
          key: k,
          isEnabled: v === "default" ? null : v === "on",
          disabledMessage: v === "default" ? null : (trimmed.length === 0 ? null : trimmed),
          // Task #574 — send under-teksten sammen med toggle. Tom streng
          // og default-valg nullstiller overstyringen på server-siden.
          disabledDescription: v === "default" ? null : (trimmedDesc.length === 0 ? null : trimmedDesc),
        };
      });
      const res = await apiRequest("PATCH", `/api/admin/front-features/${selectedFrontId}`, {
        updates,
      });
      return res.json() as Promise<FeaturesResponse>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/front-features", selectedFrontId] });
      // Task #708 — re-hent audit-logg slik at de nye eventene vises i
      // panelet med én gang admin har lagret.
      qc.invalidateQueries({ queryKey: ["/api/admin/front-features/events", selectedFrontId] });
    },
  });

  const rows = featuresQ.data?.rows ?? [];
  const events = eventsQ.data?.events ?? [];
  // Task #708 — historikk-panel er kollapset til admin trenger det.
  const [historyOpen, setHistoryOpen] = useState(false);

  // Task #707 — bygg coverage-map per feature-key.
  // For hver katalog-rad samler vi hvilke fronter som har featuren *på*
  // (effektivt) og hvilke som mangler den. "Effektivt på" betyr enten en
  // override som er på, eller en default-rad der katalog-defaulten er på.
  // Vi tar bare med fronter der features-fetchen har lykkes — fronter som
  // fortsatt laster eller har feilet vises som "ukjent" i drawer-en, slik
  // at admin ikke roller ut basert på halve datasettet.
  interface CoverageBucket {
    front: FrontLite;
    row: FeatureRow | null; // null = ikke lastet ennå / feilet
  }
  interface CoverageEntry {
    enabled: CoverageBucket[];
    missing: CoverageBucket[]; // effektivt av
    unknown: CoverageBucket[]; // ikke lastet / feilet
  }
  const coverageByKey = useMemo(() => {
    const map = new Map<string, CoverageEntry>();
    if (!featuresQ.data) return map;
    for (const meta of featuresQ.data.rows) {
      map.set(meta.key, { enabled: [], missing: [], unknown: [] });
    }
    fronts.forEach((front, i) => {
      const q = allFrontFeaturesQs[i];
      const data = q?.data;
      for (const [key, entry] of map.entries()) {
        if (!data) {
          entry.unknown.push({ front, row: null });
          continue;
        }
        const row = data.rows.find((r) => r.key === key);
        if (!row) {
          entry.unknown.push({ front, row: null });
          continue;
        }
        if (row.isEnabled) entry.enabled.push({ front, row });
        else entry.missing.push({ front, row });
      }
    });
    return map;
  }, [featuresQ.data, fronts, allFrontFeaturesQs]);

  const coverageLoading = allFrontFeaturesQs.some((q) => q.isLoading);

  // Task #722 — per-front etterslep. For hver front telles antall features
  // der fronten er effektivt av, men minst én annen front er effektivt på.
  // Vi gjenbruker `coverageByKey`-bucketene fra task #707 og iterer over
  // alle features: hvis featuren har minst én front i `enabled`, så er
  // hver front i `missing` "halter etter" på den featuren. Resultatet
  // brukes til pillen i hvert front-kort og til filteret som åpnes når
  // admin klikker pillen.
  const laggingByFrontId = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of fronts) map.set(f.id, 0);
    for (const entry of coverageByKey.values()) {
      if (entry.enabled.length === 0) continue;
      for (const b of entry.missing) {
        map.set(b.front.id, (map.get(b.front.id) ?? 0) + 1);
      }
    }
    return map;
  }, [coverageByKey, fronts]);

  // Task #722 — features der valgt front er av men minst én annen front
  // er på. Brukes når laggingFilterActive er på for å snevre tabellen.
  const laggingRows = useMemo(() => {
    if (!selectedFrontId) return [] as FeatureRow[];
    return rows.filter((r) => {
      const cov = coverageByKey.get(r.key);
      if (!cov || cov.enabled.length === 0) return false;
      return cov.missing.some((b) => b.front.id === selectedFrontId);
    });
  }, [rows, coverageByKey, selectedFrontId]);

  // Task #723 — anvend severity-filteret etter halter-filteret slik at
  // de stables (admin kan f.eks. se "kritiske features denne fronten
  // halter etter på"). Severity som mangler i payload behandles som
  // "optional" — samme default som SEVERITY_META.
  const visibleRows = useMemo(() => {
    const base = laggingFilterActive ? laggingRows : rows;
    if (!severityFilter) return base;
    return base.filter((r) => (r.severity ?? "optional") === severityFilter);
  }, [laggingFilterActive, laggingRows, rows, severityFilter]);

  // Task #723 — antall features pr. severity for filter-chipsenes counters.
  const severityCounts = useMemo(() => {
    const counts: Record<FeatureSeverity, number> = {
      required: 0,
      recommended: 0,
      optional: 0,
    };
    for (const r of rows) {
      counts[r.severity ?? "optional"] += 1;
    }
    return counts;
  }, [rows]);

  // Task #707 — bulk-utrull-mutasjon. Itererer over de fronter admin
  // bekrefter, og kaller PATCH per front med en update for den valgte
  // feature-key-en. Bevarer eksisterende `disabledMessage` per front
  // slik at admin-tekst ikke blir nullet ut når featuren skrus på.
  // Task #725 — bulk-aktiver alle features denne fronten halter etter på.
  // Speiler `rolloutMutation` over (som ruller én feature ut til mange
  // fronter), men i motsatt retning: én front, alle manglende features.
  // Sender ETT PATCH-kall med hele `updates`-arrayet, slik at admin får
  // én atomisk operasjon i stedet for N parallelle requests. Bevarer
  // eksisterende `disabledMessage`/`disabledDescription` per rad slik at
  // admin-tekst ikke nullstilles når featuren skrus på (samme regel som
  // task #707 sin per-front-bulk).
  const bulkLaggingMutation = useMutation({
    mutationFn: async ({
      frontId,
      laggingRows,
    }: {
      frontId: string;
      laggingRows: FeatureRow[];
    }) => {
      const updates = laggingRows.map((r) => ({
        key: r.key,
        isEnabled: true,
        disabledMessage: r.disabledMessage,
        disabledDescription: r.disabledDescription,
      }));
      const res = await apiRequest("PATCH", `/api/admin/front-features/${frontId}`, {
        updates,
      });
      const data = (await res.json()) as FeaturesResponse;
      // Sjekk hvilke nøkler som faktisk er på etter PATCH-en — server-en
      // svarer med oppdatert rad-liste, så vi kan rapportere per-feature
      // uten å gjette.
      const errors: string[] = [];
      let okCount = 0;
      for (const r of laggingRows) {
        const after = data.rows.find((x) => x.key === r.key);
        if (after && after.isEnabled) okCount += 1;
        else errors.push(r.key);
      }
      return { okCount, errors, response: data };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/front-features", selectedFrontId] });
      qc.invalidateQueries({ queryKey: ["/api/admin/front-features/events", selectedFrontId] });
      qc.invalidateQueries({ queryKey: ["/api/admin/front-features"] });
    },
  });

  // Task #725 — nullstill resultat-banneret når admin bytter front, slik
  // at "Aktiverte X features"-meldingen ikke henger igjen og forvirrer
  // når neste front lastes.
  useEffect(() => {
    bulkLaggingMutation.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFrontId]);

  const handleBulkActivateLagging = () => {
    if (!selectedFrontId || laggingRows.length === 0) return;
    const ok = window.confirm(
      t("funksjonerPerFront:aktivereCountFeaturesAaDenneFronten", { count: laggingRows.length }) + " " +
  t("funksjonerPerFront:detteSetterPerFrontFlagget") +
  t("funksjonerPerFront:bryterenTilbakeTilDefaultEller"),
    );
    if (!ok) return;
    bulkLaggingMutation.mutate({ frontId: selectedFrontId, laggingRows });
  };

  const rolloutMutation = useMutation({
    mutationFn: async ({
      key,
      buckets,
    }: {
      key: string;
      buckets: CoverageBucket[];
    }) => {
      let okCount = 0;
      const errors: string[] = [];
      for (const b of buckets) {
        try {
          const existing = b.row?.disabledMessage ?? null;
          // Task #574 — bevar også eksisterende under-tekst slik at admin-
          // tekst ikke nullstilles når featuren skrus på via bulk-utrull.
          const existingDesc = b.row?.disabledDescription ?? null;
          await apiRequest("PATCH", `/api/admin/front-features/${b.front.id}`, {
            updates: [
              {
                key,
                isEnabled: true,
                disabledMessage: existing,
                disabledDescription: existingDesc,
              },
            ],
          });
          okCount += 1;
        } catch (err) {
          errors.push(`${b.front.name}: ${describeError(err)}`);
        }
      }
      return { okCount, errors };
    },
    onSuccess: () => {
      // Invalider alle per-front-caches + selve listen, og lukk drawer
      // når alt er ferdig (med mindre noen fronter feilet — da lar vi
      // admin lukke selv etter å ha lest feilen).
      qc.invalidateQueries({ queryKey: ["/api/admin/front-features"] });
    },
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Multi-front"
      pageCrumbs={["matrixCORE", "Multi-front", "Funksjoner per front"]}
      pageTitle="Funksjoner per front"
      pageSubtitle={t("funksjonerPerFront:skruStorefrontFunksjonerAvPaa")}
      nav={matrixcoreNav("funksjoner-per-front")}
      accent={accent}
      activeHub="matrixcore"
      headerActions={
        <button
          disabled={dirtyKeys.length === 0 || saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
          className="text-sm bg-slate-900 text-white px-3 py-1.5 rounded-md hover:bg-slate-700 disabled:opacity-40"
          data-testid="button-save-features"
        >
          {saveMutation.isPending ? "Lagrer …" : t("funksjonerPerFront:lagreEndringerDirtykeyslength", { dirtyKeyslength: dirtyKeys.length })}
        </button>
      }
    >
      <HubTabs activeId="funksjoner-per-front" tabs={FUNKSJONER_HUB_TABS} />
      {/* Task #702 — Veiviser-intro. Forklarer hva siden faktisk gjør så
          admin slipper å lese kommentarer i koden eller lete i wiki-en. */}
      <div className="mb-4">
        <Card title="Aktiver-veiviser" subtitle={t("funksjonerPerFront:slaaPaaStorefrontFunksjonerFor")}>
          <div className="text-[13px] text-slate-700 leading-relaxed" data-testid="text-wizard-intro">
            Hver av de 12 funksjonene under er allerede kodet i fronten — de
            {t("funksjonerPerFront:liggerBareOgVenterPaa")}
            {t("funksjonerPerFront:oeverstLesHvaFunksjonenGjoer")}
            {t("funksjonerPerFront:paaBryterenForAaAktivere")}
            {t("funksjonerPerFront:butikkenSaaDuKanVerifisere")}
          </div>
          <ul className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-2 text-[12px] text-slate-600">
            <li className="flex gap-2"><span className="text-cyan-600">①</span><span>{t("funksjonerPerFront:velgFrontenDuVilEndre")}</span></li>
            <li className="flex gap-2"><span className="text-cyan-600">②</span><span>{t("funksjonerPerFront:sjekkKreverForAaSkru")}</span></li>
            <li className="flex gap-2"><span className="text-cyan-600">③</span><span>{t("funksjonerPerFront:settBryterenPaaPaaOg")}</span></li>
          </ul>
          {/* Task #708 — Utvidbart panel med de siste 5 toggle-endringene
              for valgt front, slik at admin kan svare på «hvem skrudde av
              lojalitet i forrige uke?» uten å lete i logger. */}
          <div className="mt-4 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setHistoryOpen((o) => !o)}
              className="flex items-center gap-2 text-[12px] font-semibold text-slate-700 hover:text-slate-900"
              data-testid="button-toggle-history"
              aria-expanded={historyOpen}
            >
              <span aria-hidden>{historyOpen ? "▾" : "▸"}</span>
              Siste endringer{selectedFrontId ? ` (${events.length})` : ""}
              <span className="text-[11px] font-normal text-slate-500">
                {t("funksjonerPerFront:hvemSkruddeFunksjonerAvPaa")}
              </span>
            </button>
            {historyOpen && (
              <div className="mt-2" data-testid="panel-history">
                {!selectedFrontId && (
                  <div className="text-[12px] text-slate-500" data-testid="text-history-no-selection">
                    {t("funksjonerPerFront:velgEnFrontForAa2")}
                  </div>
                )}
                {selectedFrontId && eventsQ.isLoading && (
                  <div className="text-[12px] text-slate-500" data-testid="text-history-loading">
                    Henter historikk …
                  </div>
                )}
                {selectedFrontId && eventsQ.isError && (
                  <ErrorBanner detail={describeError(eventsQ.error)} />
                )}
                {selectedFrontId && !eventsQ.isLoading && events.length === 0 && (
                  <div className="text-[12px] text-slate-500" data-testid="text-history-empty">
                    {t("funksjonerPerFront:ingenToggleEndringerErLogget")}
                    {t("funksjonerPerFront:endringerDuGjoerOgLagrer")}
                  </div>
                )}
                {selectedFrontId && (
                  <div className="mb-2 flex justify-end">
                    <a
                      href={`/api/admin/front-features/${selectedFrontId}/events.csv`}
                      download
                      className="inline-flex items-center gap-1.5 rounded-md border border-cyan-300 bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100"
                      data-testid="link-download-history-csv"
                    >
                      <span aria-hidden>⬇</span>
                      Last ned full historikk (CSV)
                    </a>
                  </div>
                )}
                {events.length > 0 && (
                  <ul className="space-y-2" data-testid="list-history">
                    {events.map((e) => (
                      <li
                        key={e.id}
                        className="flex items-start justify-between gap-3 text-[12px] bg-slate-50 border border-slate-200 rounded-md px-3 py-2"
                        data-testid={`history-event-${e.id}`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800">
                            {e.featureLabel}{" "}
                            <span className="font-mono text-[11px] text-slate-400">
                              {e.featureKey}
                            </span>
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            <EventValuePill value={e.fromValue} />
                            <span className="mx-1 text-slate-400">→</span>
                            <EventValuePill value={e.toValue} />
                            <span className="ml-2 text-slate-500">
                              av <span className="font-medium text-slate-700" data-testid={`history-actor-${e.id}`}>{e.actorLabel}</span>
                            </span>
                          </div>
                          {e.disabledMessage && (
                            <div
                              className="mt-1 text-[11px] text-slate-500 italic"
                              data-testid={`history-message-${e.id}`}
                            >
                              «{e.disabledMessage}»
                            </div>
                          )}
                          {e.disabledDescription && (
                            <div
                              className="mt-0.5 text-[11px] text-slate-500 italic"
                              data-testid={`history-description-${e.id}`}
                            >
                              «{e.disabledDescription}»
                            </div>
                          )}
                        </div>
                        <div
                          className="text-[11px] text-slate-500 shrink-0 tabular-nums"
                          title={new Date(e.createdAt).toISOString()}
                          data-testid={`history-time-${e.id}`}
                        >
                          {formatEventTime(e.createdAt)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>
      <div className="grid grid-cols-12 gap-4">
        <Card title={t("funksjonerPerFront:velgFront")} className="col-span-6">
          {frontsQ.isLoading && <LoadingPanel label={t("funksjonerPerFront:henterFronter")} />}
          {frontsQ.isError && <ErrorBanner message={describeError(frontsQ.error)} />}
          {fronts.length === 0 && !frontsQ.isLoading && (
            <AdminEmptyState />
          )}
          <div className="grid grid-cols-2 gap-2">
            {fronts.map((f) => {
              // Task #722 — antall features der denne fronten er av men
              // minst én annen front er på. Vi rendrer ikke pillen før
              // coverage-dataen er ferdig lastet for å unngå at admin
              // klikker på et tall som hopper i etterkant. Pillen er
              // klikkbar selv når den ikke er valgt-frontens kort: klikk
              // velger fronten OG aktiverer halter-filteret i tabellen.
              const laggingN = laggingByFrontId.get(f.id) ?? 0;
              const showLaggingPill = !coverageLoading && laggingN > 0;
              return (
                <div
                  key={f.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedFrontId(f.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedFrontId(f.id);
                    }
                  }}
                  className={[
                    "text-left rounded-md border px-3 py-2 transition cursor-pointer",
                    selectedFrontId === f.id
                      ? "border-cyan-500 bg-cyan-50 text-cyan-900"
                      : "border-slate-200 hover:border-slate-300 bg-white",
                  ].join(" ")}
                  data-testid={`button-pick-front-${f.slug}`}
                >
                  <div className="text-sm font-semibold">{f.name}</div>
                  <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
                    <span>{f.slug}</span>
                    {f.isDefault && <StatusPill tone="ok">DEFAULT</StatusPill>}
                    {!f.isActive && <StatusPill tone="warn">INAKTIV</StatusPill>}
                  </div>
                  {showLaggingPill && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedFrontId(f.id);
                        setLaggingFilterActive(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          e.stopPropagation();
                          setSelectedFrontId(f.id);
                          setLaggingFilterActive(true);
                        }
                      }}
                      title={t("funksjonerPerFront:klikkForAaFiltrereTabellen", { laggingN: laggingN })}
                      className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 text-amber-800 px-2 py-0.5 text-[11px] font-medium hover:bg-amber-100 hover:border-amber-300 cursor-pointer"
                      data-testid={`tag-lagging-${f.slug}`}
                    >
                      <span aria-hidden>▾</span>
                      <span className="tabular-nums" data-testid={`text-lagging-count-${f.slug}`}>
                        mangler {laggingN}
                      </span>
                      <span className="opacity-70">vs. de andre</span>
                    </span>
                  )}
                  {!coverageLoading && laggingN === 0 && fronts.length > 1 && (
                    <span
                      className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800 px-2 py-0.5 text-[11px] font-medium"
                      title={t("funksjonerPerFront:denneFrontenHarAlleFeatures")}
                      data-testid={`tag-lagging-none-${f.slug}`}
                    >
                      ingen etterslep
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
        <Card title="Aktive funksjoner" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-enabled">{enabledCount}</div>
          <div className="text-[12px] text-slate-500 mt-1">av {rows.length} totalt</div>
        </Card>
        <Card title="Overrides" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-overrides">{overrideCount}</div>
          <div className="text-[12px] text-slate-500 mt-1">avviker fra default</div>
        </Card>
      </div>

      <div className="mt-5">
        <Card
          title="Funksjoner"
          subtitle={t("funksjonerPerFront:defaultBetyrArveKatalogDefaulten")}
        >
          {featuresQ.isLoading && <LoadingPanel label={t("funksjonerPerFront:henterFunksjoner")} />}
          {featuresQ.isError && <ErrorBanner message={describeError(featuresQ.error)} />}
          {!selectedFrontId && (
            <div className="text-sm text-slate-500" data-testid="text-no-selection">{t("funksjonerPerFront:velgEnFrontForAa")}</div>
          )}
          {/* Task #723 — severity-filter-chips. Lar drift jobbe ned listen
              i prioritert rekkefølge: «kritiske» (cookie_banner,
              tracking_pixels, customer_portal …) → «anbefalte» → «valgfri».
              Filteret påvirker både tabellen under og fronter-listen i
              utrullings-drawer-en (kun fronter som mangler en feature i
              valgt severity vises). */}
          {selectedFrontId && rows.length > 0 && (
            <div
              className="mb-3 flex items-center gap-2 flex-wrap"
              data-testid="severity-filter-bar"
            >
              <span className="text-[11px] uppercase tracking-wider text-slate-500">
                Filtrer:
              </span>
              <button
                type="button"
                onClick={() => setSeverityFilter(null)}
                className={[
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition",
                  severityFilter === null
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                ].join(" ")}
                data-testid="chip-severity-all"
              >
                Alle
                <span className="tabular-nums opacity-70">{rows.length}</span>
              </button>
              {(["required", "recommended", "optional"] as FeatureSeverity[]).map((sev) => {
                const meta = SEVERITY_META[sev];
                const active = severityFilter === sev;
                const count = severityCounts[sev];
                return (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setSeverityFilter(active ? null : sev)}
                    className={[
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition",
                      active
                        ? sev === "required"
                          ? "border-rose-500 bg-rose-600 text-white"
                          : sev === "recommended"
                            ? "border-amber-500 bg-amber-600 text-white"
                            : "border-slate-700 bg-slate-700 text-white"
                        : meta.chip,
                    ].join(" ")}
                    aria-pressed={active}
                    data-testid={`chip-severity-${sev}`}
                  >
                    {meta.label}
                    <span className="tabular-nums opacity-80">{count}</span>
                  </button>
                );
              })}
              {severityFilter !== null && (
                <button
                  type="button"
                  onClick={() => setSeverityFilter(null)}
                  className="text-[11px] text-slate-500 underline hover:text-slate-700 ml-1"
                  data-testid="button-clear-severity-filter"
                >
                  {t("funksjonerPerFront:toemFilter")}
                </button>
              )}
            </div>
          )}
          {/* Task #722 — banner som viser at halter-filteret er aktivt
              (med "Vis alle"-knapp for å gå tilbake til hele tabellen).
              Vises bare når filteret faktisk er på, slik at default-vyen
              er identisk med før task #722. */}
          {selectedFrontId && laggingFilterActive && rows.length > 0 && (
            <div
              className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900"
              data-testid="banner-lagging-filter"
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span>
                  Viser bare{" "}
                  <span className="font-semibold tabular-nums" data-testid="text-lagging-filter-count">
                    {laggingRows.length}
                  </span>{" "}
                  {t("funksjonerPerFront:avRowsLengthFunksjoner", { count: rows.length })}
                </span>
                <div className="flex items-center gap-3">
                  {/* Task #725 — bulk-aktiver alle features denne fronten
                      halter etter på. Knappen vises kun når det faktisk
                      finnes rader å aktivere; ellers ville den bare vært
                      en disablet stub ved siden av "Vis alle". */}
                  {laggingRows.length > 0 && (
                    <button
                      type="button"
                      onClick={handleBulkActivateLagging}
                      disabled={bulkLaggingMutation.isPending}
                      className="text-[12px] bg-amber-700 text-white px-3 py-1 rounded-md hover:bg-amber-800 disabled:opacity-40 disabled:cursor-not-allowed"
                      data-testid="button-bulk-activate-lagging"
                    >
                      {bulkLaggingMutation.isPending
                        ? "Aktiverer …"
                        : t("funksjonerPerFront:aktiverAlleLaggingrowslengthHalterFeatures", { laggingRowslength: laggingRows.length })}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLaggingFilterActive(false)}
                    className="text-[12px] text-amber-900 underline hover:text-amber-700"
                    data-testid="button-clear-lagging-filter"
                  >
                    Vis alle
                  </button>
                </div>
              </div>
              {/* Task #725 — resultat-banner. Vises etter at PATCH-en er
                  ferdig: viser hvor mange features som ble aktivert + en
                  liste med feature-keys som feilet (typisk fordi server-en
                  avviste dem). Holdes inne i halter-banner-en slik at
                  resultatet er synlig nær knappen som utløste det. */}
              {bulkLaggingMutation.isSuccess && bulkLaggingMutation.data && (
                <div
                  className={[
                    "mt-2 text-[12px] rounded-md px-3 py-2 border",
                    bulkLaggingMutation.data.errors.length === 0
                      ? "bg-emerald-50 border-emerald-100 text-emerald-800"
                      : "bg-amber-100 border-amber-200 text-amber-900",
                  ].join(" ")}
                  data-testid="text-bulk-lagging-result"
                >
                  <div className="font-semibold">
                    {t("funksjonerPerFront:aktiverteOkCountFeaturesAaDenneFronten", { okCount: bulkLaggingMutation.data.okCount })}
                  </div>
                  {bulkLaggingMutation.data.errors.length > 0 && (
                    <div className="mt-1">
                      <div>Feilet for {bulkLaggingMutation.data.errors.length}:</div>
                      <ul className="mt-0.5 list-disc list-inside font-mono text-[11px]">
                        {bulkLaggingMutation.data.errors.map((k) => (
                          <li key={k} data-testid={`text-bulk-lagging-error-${k}`}>{k}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
              {bulkLaggingMutation.isError && (
                <div
                  className="mt-2 text-[12px] rounded-md px-3 py-2 border bg-rose-50 border-rose-200 text-rose-800"
                  data-testid="text-bulk-lagging-error"
                >
                  Kunne ikke aktivere features: {describeError(bulkLaggingMutation.error)}
                </div>
              )}
            </div>
          )}
          {selectedFrontId && laggingFilterActive && laggingRows.length === 0 && rows.length > 0 && (
            <div
              className="text-[13px] text-emerald-800 bg-emerald-50 border border-emerald-100 rounded-md px-3 py-2"
              data-testid="text-lagging-filter-empty"
            >
              {t("funksjonerPerFront:denneFrontenHalterIkkeEtter")}
            </div>
          )}
          {/* Task #723 — eget tomstate når severity-filteret skjuler alt
              (f.eks. "Kritisk" valgt sammen med halter-filteret som ikke
              har noen kritiske rader). Vises bare når filteret er aktivt
              og ingen rader treffer, slik at admin vet at filteret kappet
              listen — ikke at det ikke finnes data. */}
          {selectedFrontId && severityFilter !== null && visibleRows.length === 0 && rows.length > 0 && (
            <div
              className="text-[13px] text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3 py-2"
              data-testid="text-severity-filter-empty"
            >
              Ingen funksjoner i kategorien «{SEVERITY_META[severityFilter].label}»
              {laggingFilterActive ? t("funksjonerPerFront:somDenneFrontenHalterEtter") : ""}.
              {" "}
              <button
                type="button"
                onClick={() => setSeverityFilter(null)}
                className="underline hover:text-slate-900"
                data-testid="button-clear-severity-filter-empty"
              >
                Vis alle severity-kategorier
              </button>
            </div>
          )}
          {selectedFrontId && rows.length > 0 && visibleRows.length > 0 && (
            <table className="w-full text-sm" data-testid="table-features">
              <thead className="border-b border-slate-200 text-[11px] text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="text-left py-2">Funksjon</th>
                  <th className="text-left py-2">Beskrivelse</th>
                  <th className="text-left py-2 w-32">Default</th>
                  <th className="text-left py-2 w-72">Per-front</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r) => {
                  const cur = draft[r.key] ?? rowToChoice(r);
                  const isDirty = dirtyKeys.includes(r.key);
                  // Task #537 — meldings-feltet er bare relevant når featuren
                  // faktisk kan være av (overstyrt). For "default" skjuler vi
                  // det så admin ikke skriver tekst som aldri vil vises.
                  const showMessageInput = cur !== "default";
                  // Task #702 — beregn effektiv på/av-status for valgte
                  // draft-tilstand. Brukes både for å vise bekreftelses-
                  // banneret og for å sjekke om vi nettopp skrudde på
                  // featuren (slik at admin får et visuelt nudge).
                  const effectiveOn =
                    cur === "on" || (cur === "default" && r.defaultEnabled);
                  const wasOriginallyOn = r.isEnabled;
                  const justTurnedOn = effectiveOn && !wasOriginallyOn;
                  const guide = FEATURE_GUIDE[r.key];
                  const selectedFront = fronts.find((f) => f.id === selectedFrontId);
                  const frontUrl = guide
                    ? buildFrontUrl(selectedFront?.domain ?? null, guide.frontPath)
                    : null;
                  // Task #707 — coverage-pille: hvor mange fronter har
                  // featuren effektivt på? Når data fortsatt laster viser
                  // vi en dempet "..." for å unngå å hoppe i tall. Klikk
                  // åpner drawer-en under tabellen.
                  const cov = coverageByKey.get(r.key);
                  const enabledN = cov?.enabled.length ?? 0;
                  const missingN = cov?.missing.length ?? 0;
                  const unknownN = cov?.unknown.length ?? 0;
                  const totalN = fronts.length;
                  const allOn =
                    !coverageLoading &&
                    unknownN === 0 &&
                    missingN === 0 &&
                    totalN > 0;
                  // Task #723 — severity-merking. Vises som liten badge ved
                  // siden av label, og row-en får et `data-severity`-attr
                  // slik at testene kan asserte sortering/filtrering uten
                  // å lese DOM-tekst.
                  const sev: FeatureSeverity = r.severity ?? "optional";
                  const sevMeta = SEVERITY_META[sev];
                  return (
                    <tr
                      key={r.key}
                      className={`border-b border-slate-100 ${isDirty ? "bg-amber-50" : ""}`}
                      data-testid={`row-feature-${r.key}`}
                      data-severity={sev}
                    >
                      <td className="py-2 align-top">
                        <div className="font-mono text-[12px]" data-testid={`text-feature-key-${r.key}`}>{r.key}</div>
                        <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                          <span>{r.label}</span>
                          <span
                            className={`inline-flex items-center rounded border px-1 py-0 text-[10px] font-semibold uppercase tracking-wider ${sevMeta.badge}`}
                            data-testid={`badge-severity-${r.key}`}
                          >
                            {sevMeta.label}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setRolloutKey(r.key)}
                          disabled={totalN === 0}
                          title={
                            allOn
                              ? t("funksjonerPerFront:aktivertPaaAlleFronter")
                              : t("funksjonerPerFront:klikkForAaSeMissingn", { missingN1er: missingN === 1 ? "" : "er" })
                          }
                          className={[
                            "mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition",
                            "disabled:opacity-50 disabled:cursor-default",
                            allOn
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                              : "border-slate-200 bg-white text-slate-700 hover:border-cyan-400 hover:text-cyan-800",
                          ].join(" ")}
                          data-testid={`button-rollout-${r.key}`}
                        >
                          <span
                            className="tabular-nums"
                            data-testid={`text-rollout-count-${r.key}`}
                          >
                            {coverageLoading && enabledN === 0 && missingN === 0
                              ? "…"
                              : t("funksjonerPerFront:paaEnablednTotaln", { totalN: totalN })}
                          </span>
                          <span className="text-[10px] opacity-70">fronter</span>
                          {unknownN > 0 && (
                            <span
                              className="text-[10px] text-amber-700"
                              title={t("funksjonerPerFront:unknownNFronterLasterFortsattEller", { unknownN: unknownN })}
                              data-testid={`text-rollout-unknown-${r.key}`}
                            >
                              · ukjent: {unknownN}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="py-2 align-top text-[12px] text-slate-600 max-w-md">
                        <div>{r.description}</div>
                        {guide && (
                          <div
                            className="mt-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2 py-1.5"
                            data-testid={`guide-${r.key}`}
                          >
                            <div className="flex gap-1">
                              <span className="font-semibold text-slate-700 shrink-0">{t("funksjonerPerFront:kreverForAaSkruPaa")}</span>
                              <span data-testid={`guide-requires-${r.key}`}>{guide.requires}</span>
                            </div>
                            {guide.adminPath && guide.adminLabel && (
                              <Link
                                href={guide.adminPath}
                                className="inline-flex items-center gap-1 mt-1 text-cyan-700 hover:text-cyan-900 hover:underline"
                                data-testid={`link-config-${r.key}`}
                              >
                                <span aria-hidden>⚙</span>
                                {guide.adminLabel} →
                              </Link>
                            )}
                          </div>
                        )}
                        {effectiveOn && guide && (
                          <div
                            className={[
                              "mt-2 text-[11px] rounded-md px-2 py-1.5 border",
                              justTurnedOn
                                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                : "bg-white border-slate-200 text-slate-600",
                            ].join(" ")}
                            data-testid={`confirm-${r.key}`}
                          >
                            <div className="font-semibold">
                              {justTurnedOn
                                ? isDirty
                                  ? t("funksjonerPerFront:klarTilAaAktiveresVed")
                                  : "Aktivert"
                                : t("funksjonerPerFront:aktivPaaDenneFronten")}
                            </div>
                            {frontUrl ? (
                              <a
                                href={frontUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 mt-1 text-cyan-700 hover:text-cyan-900 hover:underline"
                                data-testid={`link-front-${r.key}`}
                              >
                                <span aria-hidden>↗</span>
                                {guide.frontLabel}
                              </a>
                            ) : (
                              <div
                                className="mt-1 text-slate-500"
                                data-testid={`text-no-front-url-${r.key}`}
                              >
                                {t("funksjonerPerFront:frontenHarIkkeKobletEt")}
                                {t("funksjonerPerFront:testPaaFrontPath", { frontPath: guide.frontPath })}
                                opp.
                              </div>
                            )}
                          </div>
                        )}
                        {showMessageInput && (
                          <div className="mt-2">
                            <label
                              htmlFor={`input-disabled-message-${r.key}`}
                              className="block text-[11px] text-slate-500 uppercase tracking-wider mb-1"
                            >
                              {t("funksjonerPerFront:meldingNaarFunksjonenErAv")}
                            </label>
                            <input
                              id={`input-disabled-message-${r.key}`}
                              type="text"
                              maxLength={500}
                              value={messageDraft[r.key] ?? ""}
                              onChange={(e) =>
                                setMessageDraft((m) => ({ ...m, [r.key]: e.target.value }))
                              }
                              placeholder={t("funksjonerPerFront:fEksViSamlerIkke")}
                              className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                              data-testid={`input-disabled-message-${r.key}`}
                            />
                            <div className="text-[11px] text-slate-400 mt-1">
                              Vises i fronten i stedet for default-banner. Tom = bruk standardteksten.
                            </div>
                            <div className="mt-2">
                              <label
                                htmlFor={`input-disabled-description-${r.key}`}
                                className="block text-[11px] text-slate-500 uppercase tracking-wider mb-1"
                              >
                                Under-tekst i av-banneret (valgfri)
                              </label>
                              <input
                                id={`input-disabled-description-${r.key}`}
                                type="text"
                                maxLength={500}
                                value={descriptionDraft[r.key] ?? ""}
                                onChange={(e) =>
                                  setDescriptionDraft((m) => ({ ...m, [r.key]: e.target.value }))
                                }
                                placeholder={t("funksjonerPerFront:fEksViVurdererAa")}
                                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                                data-testid={`input-disabled-description-${r.key}`}
                              />
                              <div className="text-[11px] text-slate-400 mt-1">
                                Vises som forklaring under hovedteksten. Tom = bruk standardteksten.
                              </div>
                            </div>
                            <DisabledMessagePreview
                              featureKey={r.key}
                              featureLabel={r.label}
                              message={messageDraft[r.key] ?? ""}
                              description={descriptionDraft[r.key] ?? ""}
                            />
                          </div>
                        )}
                      </td>
                      <td className="py-2 align-top">
                        <StatusPill tone={r.defaultEnabled ? "ok" : "neutral"}>
                          {r.defaultEnabled ? t("funksjonerPerFront:paa") : "AV"}
                        </StatusPill>
                      </td>
                      <td className="py-2 align-top">
                        <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
                          {(["default", "on", "off"] as Choice[]).map((c) => (
                            <button
                              key={c}
                              onClick={() => setDraft((d) => ({ ...d, [r.key]: c }))}
                              className={[
                                "px-3 py-1 text-[12px]",
                                cur === c
                                  ? c === "on"
                                    ? "bg-emerald-600 text-white"
                                    : c === "off"
                                      ? "bg-rose-600 text-white"
                                      : "bg-slate-700 text-white"
                                  : "bg-white text-slate-600 hover:bg-slate-50",
                              ].join(" ")}
                              data-testid={`choice-${r.key}-${c}`}
                            >
                              {c === "default" ? "Default" : c === "on" ? t("funksjonerPerFront:paa2") : "Av"}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      {saveMutation.isError && (
        <div className="mt-4">
          <ErrorBanner message={describeError(saveMutation.error)} />
        </div>
      )}
      {saveMutation.isSuccess && dirtyKeys.length === 0 && (
        <div className="mt-4 text-[12px] text-emerald-700" data-testid="text-save-ok">
          Endringene er lagret. Storefront-API-et bruker nye verdier umiddelbart.
        </div>
      )}

      {/* Task #707 — Utrullings-drawer for "fronter som mangler". */}
      {rolloutKey && (() => {
        const meta = rows.find((r) => r.key === rolloutKey);
        const cov = coverageByKey.get(rolloutKey);
        if (!meta || !cov) return null;
        return (
          <RolloutDrawer
            featureKey={rolloutKey}
            featureLabel={meta.label}
            featureDescription={meta.description}
            featureSeverity={meta.severity ?? "optional"}
            coverage={cov}
            isPending={rolloutMutation.isPending}
            result={rolloutMutation.data ?? null}
            isError={rolloutMutation.isError}
            errorMessage={
              rolloutMutation.isError
                ? describeError(rolloutMutation.error)
                : null
            }
            onClose={() => {
              setRolloutKey(null);
              rolloutMutation.reset();
            }}
            onActivateAll={(buckets) =>
              rolloutMutation.mutate({ key: rolloutKey, buckets })
            }
          />
        );
      })()}
    </NerveShell>
  );
}

// Task #707 — Drawer som viser hvilke fronter som mangler featuren og lar
// admin rulle den ut til alle gjenstående med ett klikk. Holdes som en
// underkomponent i samme fil for å bo nær koden som åpner den; bruker
// samme overlay-stil som de andre drawer-ene i admin-shell-en
// (`fixed inset-0` + bakgrunns-clikk for å lukke).
interface RolloutBucket {
  front: FrontLite;
  row: FeatureRow | null;
}
interface RolloutCoverage {
  enabled: RolloutBucket[];
  missing: RolloutBucket[];
  unknown: RolloutBucket[];
}
interface RolloutDrawerProps {
  featureKey: string;
  featureLabel: string;
  featureDescription: string;
  // Task #723 — så drawer-en kan vise samme severity-badge som tabellen
  // og gjøre "kritisk vs valgfri" tydelig før admin trykker "Aktiver
  // på alle". Brukes også til å eskalere fargen på CTA-en under.
  featureSeverity: FeatureSeverity;
  coverage: RolloutCoverage;
  isPending: boolean;
  result: { okCount: number; errors: string[] } | null;
  isError: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onActivateAll: (buckets: RolloutBucket[]) => void;
}

function RolloutDrawer({
  featureKey,
  featureLabel,
  featureDescription,
  featureSeverity,
  coverage,
  isPending,
  result,
  isError,
  errorMessage,
  onClose,
  onActivateAll,
}: RolloutDrawerProps) {
  useEscClose(onClose);
  const { enabled, missing, unknown } = coverage;
  const totalKnown = enabled.length + missing.length;
  const total = totalKnown + unknown.length;

  const handleActivateAll = () => {
    if (missing.length === 0) return;
    const ok = window.confirm(
  t("funksjonerPerFront:aktivereFeaturelabelPaaMissingLength", { missinglength1frontf: missing.length === 1 ? "front" : "fronter" }) +
  t("funksjonerPerFront:detteOverstyrerPerFrontFlagget") +
  t("funksjonerPerFront:bryterenTilbakeTilDefaultEller"),
    );
    if (!ok) return;
    onActivateAll(missing);
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-rollout-drawer">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        data-testid="backdrop-rollout-drawer"
      />
      <div
        className="absolute right-0 top-0 bottom-0 w-[520px] bg-white shadow-2xl border-l border-slate-200 flex flex-col"
        data-testid="drawer-rollout"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold tracking-wider text-cyan-700 uppercase">
              Utrullings-status
            </div>
            <div
              className="text-base font-semibold text-slate-900 flex items-center gap-2 flex-wrap"
              data-testid="text-rollout-title"
            >
              <span>{featureLabel}</span>
              {/* Task #723 — severity-badge i drawer-headeren slik at admin
                  ser umiddelbart om dette er en kritisk eller valgfri
                  feature før de bekrefter en bulk-utrulling. */}
              <span
                className={`inline-flex items-center rounded border px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wider ${SEVERITY_META[featureSeverity].badge}`}
                data-testid="badge-rollout-severity"
                data-severity={featureSeverity}
              >
                {SEVERITY_META[featureSeverity].label}
              </span>
            </div>
            <div
              className="font-mono text-[11px] text-slate-500"
              data-testid="text-rollout-key"
            >
              {featureKey}
            </div>
            <div className="text-[12px] text-slate-600 mt-1">
              {featureDescription}
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
            data-testid="button-close-rollout"
          >
            Lukk
          </button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-md bg-emerald-50 border border-emerald-100 p-2">
              <div className="text-[9px] tracking-wider text-emerald-700 uppercase">
                Aktivert
              </div>
              <div
                className="text-2xl font-semibold text-emerald-700 tabular-nums"
                data-testid="kpi-rollout-enabled"
              >
                {enabled.length}
              </div>
            </div>
            <div className="rounded-md bg-rose-50 border border-rose-100 p-2">
              <div className="text-[9px] tracking-wider text-rose-700 uppercase">
                Mangler
              </div>
              <div
                className="text-2xl font-semibold text-rose-700 tabular-nums"
                data-testid="kpi-rollout-missing"
              >
                {missing.length}
              </div>
            </div>
            <div className="rounded-md bg-slate-50 border border-slate-200 p-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">
                Totalt
              </div>
              <div
                className="text-2xl font-semibold text-slate-700 tabular-nums"
                data-testid="kpi-rollout-total"
              >
                {total}
              </div>
            </div>
          </div>

          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">
                Fronter som mangler featuren ({missing.length})
              </div>
              <button
                type="button"
                disabled={missing.length === 0 || isPending}
                onClick={handleActivateAll}
                className="text-[12px] bg-cyan-600 text-white px-3 py-1.5 rounded-md hover:bg-cyan-700 disabled:opacity-40 disabled:cursor-not-allowed"
                data-testid="button-activate-remaining"
              >
                {isPending
                  ? "Aktiverer …"
                  : t("funksjonerPerFront:aktiverPaaAlleGjenstaaendeMissinglength", { missinglength: missing.length })}
              </button>
            </div>
            {missing.length === 0 ? (
              <div
                className="text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-md px-3 py-2"
                data-testid="text-rollout-all-on"
              >
                {t("funksjonerPerFront:featurenErAktivertPaaAlleTotalKnownFronter", { totalKnown })}
              </div>
            ) : (
              <ul
                className="divide-y divide-slate-100 border border-slate-200 rounded-md"
                data-testid="list-rollout-missing"
              >
                {missing.map((b) => (
                  <li
                    key={b.front.id}
                    className="flex items-center justify-between px-3 py-2 text-[12px]"
                    data-testid={`row-rollout-missing-${b.front.slug}`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">
                        {b.front.name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {b.front.slug}
                        {b.front.isDefault && (
                          <span className="ml-2 text-[10px] font-semibold text-emerald-700">
                            DEFAULT
                          </span>
                        )}
                        {!b.front.isActive && (
                          <span className="ml-2 text-[10px] font-semibold text-amber-700">
                            INAKTIV
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-100 px-1.5 py-0.5 rounded">
                      {b.row?.source === "override" ? "OVERSTYRT AV" : "DEFAULT AV"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {enabled.length > 0 && (
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
                Allerede aktivert ({enabled.length})
              </div>
              <ul
                className="divide-y divide-slate-100 border border-slate-200 rounded-md"
                data-testid="list-rollout-enabled"
              >
                {enabled.map((b) => (
                  <li
                    key={b.front.id}
                    className="flex items-center justify-between px-3 py-2 text-[12px]"
                    data-testid={`row-rollout-enabled-${b.front.slug}`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">
                        {b.front.name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {b.front.slug}
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded">
                      {b.row?.source === "override" ? t("funksjonerPerFront:oVERSTYRTPaa") : t("funksjonerPerFront:dEFAULTPaa")}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {unknown.length > 0 && (
            <div
              className="text-[12px] text-amber-800 bg-amber-50 border border-amber-100 rounded-md px-3 py-2"
              data-testid="text-rollout-unknown"
            >
              Status er ukjent for {unknown.length} {unknown.length === 1 ? "front" : "fronter"} (laster fortsatt eller fikk feil ved henting). De inkluderes ikke i utrullingen.
            </div>
          )}

          {result && !isPending && (
            <div
              className={[
                "text-[12px] rounded-md px-3 py-2 border",
                result.errors.length === 0
                  ? "bg-emerald-50 border-emerald-100 text-emerald-800"
                  : "bg-amber-50 border-amber-100 text-amber-800",
              ].join(" ")}
              data-testid="text-rollout-result"
            >
              <div className="font-semibold">
                {t("funksjonerPerFront:aktiverteFeaturenPaaResultOkCount", { okCount: result.okCount })}
              </div>
              {result.errors.length > 0 && (
                <ul className="mt-1 list-disc list-inside space-y-0.5">
                  {result.errors.map((e, i) => (
                    <li key={i} data-testid={`text-rollout-error-${i}`}>{e}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {isError && errorMessage && (
            <ErrorBanner detail={errorMessage} />
          )}
        </div>
      </div>
    </div>
  );
}

// Live forhåndsvisning av butikk-banneret som vises på fronten når
// featuren er av. Etterligner stilingen til
// `artifacts/storefront-template/src/components/FeatureOffBanner.tsx` slik
// at admin ser tilnærmet samme pixel-resultat før de lagrer. Tom input
// = vis default-fallback (samme tekst som customer faktisk ville sett).
interface DisabledMessagePreviewProps {
  featureKey: string;
  featureLabel: string;
  message: string;
  // Task #574 — under-tekst-draft. Tom streng = vis default-fallback.
  description?: string;
}

function DisabledMessagePreview({ featureKey, featureLabel, message, description = "" }: DisabledMessagePreviewProps) {
  const trimmed = message.trim();
  const isUsingDefault = trimmed.length === 0;
  const title = isUsingDefault
    ? t("funksjonerPerFront:featureLabelErIkkeTilgjengeligPaa", { featureLabel: featureLabel })
    : trimmed;
  // Task #574 — under-tekst-fallback må holdes synkronisert med
  // FeatureOffBanner sin default i artifacts/storefront-template.
  const trimmedDesc = description.trim();
  const isUsingDefaultDesc = trimmedDesc.length === 0;
  const descriptionText = isUsingDefaultDesc
    ? t("funksjonerPerFront:butikkenHarSlaattAvDenne")
    : trimmedDesc;
  return (
    <div className="mt-2" data-testid={`preview-disabled-message-${featureKey}`}>
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400 mb-1">
        <span>{t("funksjonerPerFront:forhaandsvisningPaaFronten")}</span>
        {isUsingDefault && isUsingDefaultDesc && (
          <span
            className="text-[10px] normal-case tracking-normal text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded"
            data-testid={`preview-fallback-tag-${featureKey}`}
          >
            standardtekst
          </span>
        )}
      </div>
      <aside
        role="status"
        data-testid={`preview-banner-${featureKey}`}
        style={{
          border: "1px solid #d9d9d9",
          background: "#f7f7f5",
          color: "#444",
          padding: "0.75rem 1rem",
          borderRadius: 6,
          margin: "0.5rem 0",
        }}
      >
        <strong data-testid={`preview-banner-title-${featureKey}`}>{title}</strong>
        <div
          style={{ fontSize: "0.9em", opacity: 0.8, marginTop: "0.25rem" }}
          data-testid={`preview-banner-description-${featureKey}`}
        >
          {descriptionText}
        </div>
      </aside>
    </div>
  );
}

// Task #708 — Visuell pille for tristate-verdi i historikk-panelet.
// Holder samme farge-vokabular som hoved-bryteren (emerald=på, rose=av,
// slate=default) så admin kan tolke loggen i ett blikk.
function EventValuePill({ value }: { value: EventValue }) {
  const map: Record<EventValue, { label: string; cls: string }> = {
    on: { label: t("funksjonerPerFront:paa2"), cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
    off: { label: "Av", cls: "bg-rose-100 text-rose-800 border-rose-200" },
    default: { label: "Default", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  };
  const m = map[value];
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[11px] font-medium ${m.cls}`}
      data-testid={`event-value-${value}`}
    >
      {m.label}
    </span>
  );
}

// Task #708 — Relativ tid for ferske endringer ("for 12 minutter siden")
// med fall-back til lokal dato/tid for eldre rader. Holder UI tett uten
// å skjule det presise tidspunktet (vises i `title`-attributtet).
function formatEventTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return iso;
  const diffMs = Date.now() - then;
  const diffMin = Math.round(diffMs / 60_000);
  if (diffMin < 1) return t("funksjonerPerFront:naaNettopp");
  if (diffMin < 60) return `for ${diffMin} min siden`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `for ${diffH} t siden`;
  const diffD = Math.round(diffH / 24);
  if (diffD < 7) return `for ${diffD} d siden`;
  return new Date(iso).toLocaleString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
