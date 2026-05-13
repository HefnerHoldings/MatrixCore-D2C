import { useCallback, useRef, useEffect } from "react";

export interface CoreElement {
  id: string;
  label: string;
  type: "hub" | "program" | "tool" | "panel" | "action";
  hubSlug?: string;
  path?: string;
  selector: string;
  keywords: string[];
}

const HUB_ELEMENTS: CoreElement[] = [
  { id: "hub-netthandel", label: "Netthandel", type: "hub", hubSlug: "netthandel", path: "/hub/netthandel", selector: '[data-testid="hub-icon-netthandel"]', keywords: ["ecommerce", "nettbutikk", "butikk", "handel", "salg"] },
  { id: "hub-customer360", label: "Kunde 360", type: "hub", hubSlug: "customer360", path: "/hub/customer360", selector: '[data-testid="hub-icon-customer360"]', keywords: ["kunde", "crm", "kunderegister", "kundedata"] },
  { id: "hub-innhold", label: "Innhold & Nettsider", type: "hub", hubSlug: "innhold", path: "/hub/innhold", selector: '[data-testid="hub-icon-innhold"]', keywords: ["innhold", "content", "tekst", "artikkel", "blogg", "nettside", "website", "web", "sider", "cms"] },
  { id: "hub-kreatives", label: "Kreatives", type: "hub", hubSlug: "kreatives", path: "/hub/kreatives", selector: '[data-testid="hub-icon-kreatives"]', keywords: ["kreativ", "design", "bilde", "video", "grafikk"] },
  { id: "hub-okonomi", label: "Okonomi", type: "hub", hubSlug: "okonomi", path: "/hub/okonomi", selector: '[data-testid="hub-icon-okonomi"]', keywords: ["okonomi", "regnskap", "faktura", "budsjett", "finans"] },
  { id: "hub-markedsforing", label: "Markedsforing", type: "hub", hubSlug: "markedsforing", path: "/hub/markedsforing", selector: '[data-testid="hub-icon-markedsforing"]', keywords: ["markedsforing", "marketing", "kampanje", "reklame", "annonse"] },
  { id: "hub-annonsenettverket", label: "Annonsenettverket", type: "hub", hubSlug: "annonsenettverket", path: "/hub/annonsenettverket", selector: '[data-testid="hub-icon-annonsenettverket"]', keywords: ["annonse", "annonsenettverk", "ads"] },
  { id: "hub-kundeservice", label: "Kundeservice", type: "hub", hubSlug: "kundeservice", path: "/hub/kundeservice", selector: '[data-testid="hub-icon-kundeservice"]', keywords: ["support", "kundeservice", "hjelp", "ticket", "henvendelse"] },
  { id: "hub-analyse", label: "Analyse", type: "hub", hubSlug: "analyse", path: "/hub/analyse", selector: '[data-testid="hub-icon-analyse"]', keywords: ["analyse", "analytics", "statistikk", "rapport", "data"] },
  { id: "hub-ai-sentral", label: "AI-sentral", type: "hub", hubSlug: "ai-sentral", path: "/hub/ai-sentral", selector: '[data-testid="hub-icon-ai-sentral"]', keywords: ["ai", "kunstig", "intelligens", "maskinlaering", "agent"] },
  { id: "hub-dev", label: "Utvikler", type: "hub", hubSlug: "dev", path: "/hub/dev", selector: '[data-testid="hub-icon-dev"]', keywords: ["utvikler", "developer", "kode", "api", "sdk"] },
  { id: "hub-domener", label: "Domener", type: "hub", hubSlug: "domener", path: "/hub/domener", selector: '[data-testid="hub-icon-domener"]', keywords: ["domene", "dns", "domain"] },
  { id: "hub-hr", label: "HR", type: "hub", hubSlug: "hr", path: "/hub/hr", selector: '[data-testid="hub-icon-hr"]', keywords: ["hr", "ansatte", "personal", "rekruttering", "lonn"] },
  { id: "hub-call", label: "Call", type: "hub", hubSlug: "call", path: "/hub/call", selector: '[data-testid="hub-icon-call"]', keywords: ["call", "telefon", "samtale", "ring"] },
  { id: "hub-drift", label: "Drift", type: "hub", hubSlug: "drift", path: "/hub/drift", selector: '[data-testid="hub-icon-drift"]', keywords: ["drift", "operasjon", "daglig", "oppgaver"] },
  { id: "hub-ledelse", label: "Ledelse", type: "hub", hubSlug: "ledelse", path: "/hub/ledelse", selector: '[data-testid="hub-icon-ledelse"]', keywords: ["ledelse", "strategi", "styring", "executive", "ceo"] },
  { id: "hub-matrix-ai", label: "Matrix AI", type: "hub", hubSlug: "matrix-ai", path: "/hub/matrix-ai", selector: '[data-testid="hub-icon-matrix-ai"]', keywords: ["matrix", "ai-bygger", "agent-bygger"] },
  { id: "hub-workspace", label: "Workspace", type: "hub", hubSlug: "workspace", path: "/hub/workspace", selector: '[data-testid="hub-icon-workspace"]', keywords: ["workspace", "prosjekt", "arbeidsrom", "filer", "dokument"] },
  { id: "hub-flyt", label: "Flyt", type: "hub", hubSlug: "flyt", path: "/hub/flyt", selector: '[data-testid="hub-icon-flyt"]', keywords: ["flyt", "workflow", "automatisering", "arbeidsflyt"] },
  { id: "hub-vibe", label: "Vibe", type: "hub", hubSlug: "vibe", path: "/hub/vibe", selector: '[data-testid="hub-icon-vibe"]', keywords: ["vibe", "koding", "bygge", "deploy"] },
  { id: "hub-reach", label: "Reach", type: "hub", hubSlug: "reach", path: "/hub/reach", selector: '[data-testid="hub-icon-reach"]', keywords: ["reach", "epost", "kampanje", "kontakt"] },
  { id: "hub-outreach", label: "Outreach", type: "hub", hubSlug: "outreach", path: "/hub/outreach", selector: '[data-testid="hub-icon-outreach"]', keywords: ["outreach", "prospektering", "leads", "salg"] },
  { id: "hub-host", label: "Host", type: "hub", hubSlug: "host", path: "/hub/host", selector: '[data-testid="hub-icon-host"]', keywords: ["hosting", "server", "vps", "infrastruktur"] },
];

const PROGRAM_ELEMENTS: CoreElement[] = [
  { id: "prog-ordrer", label: "Ordrer", type: "program", hubSlug: "netthandel", path: "/hub/netthandel/ordrer", selector: '[data-testid="flyout-program-netthandel-ordrer"]', keywords: ["ordre", "bestilling", "kjop"] },
  { id: "prog-produkter", label: "Produkter", type: "program", hubSlug: "netthandel", path: "/hub/netthandel/produkter", selector: '[data-testid="flyout-program-netthandel-produkter"]', keywords: ["produkt", "vare", "inventar", "lager"] },
  { id: "prog-logistikk", label: "Logistikk", type: "program", hubSlug: "netthandel", path: "/hub/netthandel/logistikk", selector: '[data-testid="flyout-program-netthandel-logistikk"]', keywords: ["logistikk", "frakt", "levering", "lager"] },
  { id: "prog-kampanjer-nett", label: "Kampanjer (Netthandel)", type: "program", hubSlug: "netthandel", path: "/hub/netthandel/kampanjer", selector: '[data-testid="flyout-program-netthandel-kampanjer"]', keywords: ["kampanje", "tilbud", "rabatt", "kupong"] },
  { id: "prog-abo", label: "Abonnement", type: "program", hubSlug: "netthandel", path: "/hub/netthandel/abo", selector: '[data-testid="flyout-program-netthandel-abo"]', keywords: ["abonnement", "subscription", "gjentakende"] },
  { id: "prog-kunderegister", label: "Kunderegister", type: "program", hubSlug: "customer360", path: "/hub/customer360/kunderegister", selector: '[data-testid="flyout-program-customer360-kunderegister"]', keywords: ["kunderegister", "kundeoversikt", "kontakter"] },
  { id: "prog-churnguard", label: "ChurnGuard", type: "program", hubSlug: "customer360", path: "/hub/customer360/churnguard", selector: '[data-testid="flyout-program-customer360-churnguard"]', keywords: ["churn", "frafall", "kundetap"] },
  { id: "prog-regnskap", label: "Regnskap", type: "program", hubSlug: "okonomi", path: "/hub/okonomi/regnskap", selector: '[data-testid="flyout-program-okonomi-regnskap"]', keywords: ["regnskap", "bilag", "bokforing"] },
  { id: "prog-daglig", label: "Daglig Okonomi", type: "program", hubSlug: "okonomi", path: "/hub/okonomi/daglig-okonomi", selector: '[data-testid="flyout-program-okonomi-daglig-okonomi"]', keywords: ["daglig", "kontostrom", "bank"] },
  { id: "prog-budsjett", label: "Budsjett", type: "program", hubSlug: "okonomi", path: "/hub/okonomi/budsjett", selector: '[data-testid="flyout-program-okonomi-budsjett"]', keywords: ["budsjett", "planlegging", "prognose"] },
  { id: "prog-fakturering", label: "Fakturering", type: "program", hubSlug: "okonomi", path: "/hub/okonomi/workspace-fakturering", selector: '[data-testid="flyout-program-okonomi-workspace-fakturering"]', keywords: ["faktura", "fakturering", "betaling"] },
  { id: "prog-kampanjer-mf", label: "Kampanjer (Markedsforing)", type: "program", hubSlug: "markedsforing", path: "/hub/markedsforing/kampanjer", selector: '[data-testid="flyout-program-markedsforing-kampanjer"]', keywords: ["kampanje", "marketing"] },
  { id: "prog-annonsering", label: "Annonsering", type: "program", hubSlug: "markedsforing", path: "/hub/markedsforing/annonsering", selector: '[data-testid="flyout-program-markedsforing-annonsering"]', keywords: ["annonse", "ads", "google", "meta", "facebook"] },
  { id: "prog-nyhetsbrev", label: "Nyhetsbrev", type: "program", hubSlug: "markedsforing", path: "/hub/markedsforing/nyhetsbrev", selector: '[data-testid="flyout-program-markedsforing-nyhetsbrev"]', keywords: ["nyhetsbrev", "newsletter", "epost-kampanje"] },
  { id: "prog-sosiale", label: "Sosiale medier", type: "program", hubSlug: "markedsforing", path: "/hub/markedsforing/sosiale-medier", selector: '[data-testid="flyout-program-markedsforing-sosiale-medier"]', keywords: ["sosiale", "medier", "facebook", "instagram", "tiktok"] },
  { id: "prog-innholdsmotor", label: "Innholdsmotor", type: "program", hubSlug: "innhold", path: "/hub/innhold/innholdsmotor", selector: '[data-testid="flyout-program-innhold-innholdsmotor"]', keywords: ["innholdsmotor", "content-engine"] },
  { id: "prog-sokeord", label: "SEO Sentral - Nokkelord", type: "program", hubSlug: "innhold", path: "/hub/innhold/seo/nokkelord", selector: '[data-testid="flyout-program-innhold-seo"]', keywords: ["sokeord", "keyword", "seo", "sentral"] },
  { id: "prog-innholdskalender", label: "Innholdskalender", type: "program", hubSlug: "innhold", path: "/hub/innhold/innholdskalender", selector: '[data-testid="flyout-program-innhold-innholdskalender"]', keywords: ["kalender", "planlegging", "publisering"] },
  { id: "prog-support", label: "Support", type: "program", hubSlug: "kundeservice", path: "/hub/kundeservice/support", selector: '[data-testid="flyout-program-kundeservice-support"]', keywords: ["support", "ticket", "henvendelse"] },
  { id: "prog-samlet-innboks", label: "Samlet innboks", type: "program", hubSlug: "kundeservice", path: "/hub/kundeservice/samlet", selector: '[data-testid="flyout-program-kundeservice-samlet"]', keywords: ["innboks", "samlet", "alle-kanaler"] },
  { id: "prog-analysesenter", label: "Analysesenter", type: "program", hubSlug: "analyse", path: "/hub/analyse/analysesenter", selector: '[data-testid="flyout-program-analyse-analysesenter"]', keywords: ["analyse", "statistikk", "dashboard"] },
  { id: "prog-konkurrenter", label: "Konkurrenter", type: "program", hubSlug: "analyse", path: "/hub/analyse/konkurrenter", selector: '[data-testid="flyout-program-analyse-konkurrenter"]', keywords: ["konkurrent", "benchmark"] },
  { id: "prog-seo", label: "SEO Sentral", type: "program", hubSlug: "innhold", path: "/hub/innhold/seo/nokkelord", selector: '[data-testid="flyout-program-innhold-seo"]', keywords: ["seo", "sokemotor", "rangering", "sentral", "konsolidert"] },
  { id: "prog-medarbeidere", label: "Medarbeidere", type: "program", hubSlug: "hr", path: "/hub/hr/medarbeidere", selector: '[data-testid="flyout-program-hr-medarbeidere"]', keywords: ["ansatt", "medarbeider", "personal", "organisasjon", "stillinger", "kompetanse"] },
  { id: "prog-rekruttering", label: "Rekruttering", type: "program", hubSlug: "hr", path: "/hub/hr/rekruttering", selector: '[data-testid="flyout-program-hr-rekruttering"]', keywords: ["rekruttering", "stilling", "kandidat", "ansettelse"] },
  { id: "prog-timeregistrering", label: "Timeregistrering", type: "program", hubSlug: "hr", path: "/hub/hr/tid", selector: '[data-testid="flyout-program-hr-tid"]', keywords: ["timer", "tid", "timeregistrering"] },
  { id: "prog-lonn", label: "Lonn", type: "program", hubSlug: "hr", path: "/hub/hr/lonn", selector: '[data-testid="flyout-program-hr-lonn"]', keywords: ["lonn", "utbetaling", "salary"] },
  { id: "prog-fravaer", label: "Fravaer", type: "program", hubSlug: "hr", path: "/hub/hr/fravaer", selector: '[data-testid="flyout-program-hr-fravaer"]', keywords: ["fravaer", "sykmelding", "permisjon"] },
  { id: "prog-vakt", label: "Vaktplanlegging", type: "program", hubSlug: "hr", path: "/hub/hr/vakt", selector: '[data-testid="flyout-program-hr-vakt"]', keywords: ["vakt", "skift", "turnus"] },
  { id: "prog-executive", label: "Executive Dashboard", type: "program", hubSlug: "ledelse", path: "/hub/ledelse/executive-dashboard", selector: '[data-testid="flyout-program-ledelse-executive-dashboard"]', keywords: ["dashboard", "oversikt", "kpi"] },
  { id: "prog-strategi", label: "Strategimotor", type: "program", hubSlug: "ledelse", path: "/hub/ledelse/strategimotor", selector: '[data-testid="flyout-program-ledelse-strategimotor"]', keywords: ["strategi", "planlegging", "mal"] },
  { id: "prog-arbeidsflyter", label: "Arbeidsflyter", type: "program", hubSlug: "flyt", path: "/hub/flyt/arbeidsflyter", selector: '[data-testid="flyout-program-flyt-arbeidsflyter"]', keywords: ["workflow", "automatisering", "flyt"] },
  { id: "prog-ai-oversikt", label: "AI Oversikt", type: "program", hubSlug: "ai-sentral", path: "/hub/ai-sentral/oversikt", selector: '[data-testid="flyout-program-ai-sentral-oversikt"]', keywords: ["ai", "oversikt", "modell"] },
  { id: "prog-ai-agenter", label: "AI Agenter", type: "program", hubSlug: "ai-sentral", path: "/hub/ai-sentral/agenter", selector: '[data-testid="flyout-program-ai-sentral-agenter"]', keywords: ["agent", "ai-agent", "bot"] },
  { id: "prog-bilderedigering", label: "Bilderedigering", type: "program", hubSlug: "kreatives", path: "/hub/kreatives/bilderedigering", selector: '[data-testid="flyout-program-kreatives-bilderedigering"]', keywords: ["bilde", "foto", "redigering"] },
  { id: "prog-video", label: "Video", type: "program", hubSlug: "kreatives", path: "/hub/kreatives/video", selector: '[data-testid="flyout-program-kreatives-video"]', keywords: ["video", "film", "klipp"] },
  { id: "prog-mine-sider", label: "Mine sider", type: "program", hubSlug: "innhold", path: "/hub/innhold/mine-sider", selector: '[data-testid="flyout-program-innhold-mine-sider"]', keywords: ["sider", "nettside"] },
  { id: "prog-domener", label: "Mine domener", type: "program", hubSlug: "domener", path: "/hub/domener/mine-domener", selector: '[data-testid="flyout-program-domener-mine-domener"]', keywords: ["domene", "dns"] },
];

const TOOL_ELEMENTS: CoreElement[] = [
  { id: "tool-home", label: "Hjem", type: "tool", path: "/", selector: '[data-testid="hub-home-icon"]', keywords: ["hjem", "home", "forside", "dashboard"] },
  { id: "tool-search", label: "Globalt sok", type: "action", selector: '[data-testid="button-global-search"], [data-testid="global-search-trigger"]', keywords: ["sok", "search", "finn"] },
  { id: "tool-notifications", label: "Varsler", type: "tool", selector: '[data-testid="button-notifications"], [data-testid="notifications-trigger"]', keywords: ["varsel", "notification", "alarm"] },
  { id: "tool-sidebar-toggle", label: "Sidebar", type: "action", selector: '[data-testid="button-sidebar-toggle"]', keywords: ["sidebar", "meny", "navigasjon"] },
];

const ALL_ELEMENTS: CoreElement[] = [...HUB_ELEMENTS, ...PROGRAM_ELEMENTS, ...TOOL_ELEMENTS];

export interface ElementPosition {
  element: CoreElement;
  rect: DOMRect;
  centerX: number;
  centerY: number;
  visible: boolean;
}

export function useCoreElementRegistry() {
  const cacheRef = useRef<Map<string, ElementPosition>>(new Map());

  const locateElement = useCallback((elementId: string): ElementPosition | null => {
    const el = ALL_ELEMENTS.find((e) => e.id === elementId);
    if (!el) return null;

    const selectors = el.selector.split(",").map((s) => s.trim());
    for (const sel of selectors) {
      const dom = document.querySelector(sel);
      if (dom) {
        const rect = dom.getBoundingClientRect();
        const visible = rect.width > 0 && rect.height > 0;
        const pos: ElementPosition = {
          element: el,
          rect,
          centerX: rect.left + rect.width / 2,
          centerY: rect.top + rect.height / 2,
          visible,
        };
        if (visible) {
          cacheRef.current.set(elementId, pos);
        }
        return pos;
      }
    }

    return null;
  }, []);

  const findElement = useCallback((query: string): CoreElement | null => {
    const q = query.toLowerCase().replace(/[^a-z0-9æøå\- ]/g, "");

    let match = ALL_ELEMENTS.find((e) => e.id === query);
    if (match) return match;

    match = ALL_ELEMENTS.find((e) => e.label.toLowerCase() === q);
    if (match) return match;

    match = ALL_ELEMENTS.find((e) => e.hubSlug === q || e.path === query);
    if (match) return match;

    match = ALL_ELEMENTS.find(
      (e) => e.label.toLowerCase().includes(q) || e.keywords.some((k) => k.includes(q))
    );
    if (match) return match;

    match = ALL_ELEMENTS.find(
      (e) => e.keywords.some((k) => q.includes(k)) || q.includes(e.label.toLowerCase())
    );
    return match || null;
  }, []);

  const getAllElements = useCallback((): CoreElement[] => ALL_ELEMENTS, []);

  const getElementsForAIContext = useCallback((): string => {
    const hubList = HUB_ELEMENTS.map(
      (h) => `- ${h.id}: "${h.label}" (${h.path})`
    ).join("\n");
    const progList = PROGRAM_ELEMENTS.map(
      (p) => `- ${p.id}: "${p.label}" i ${p.hubSlug} (${p.path})`
    ).join("\n");
    return `ELEMENTER DU KAN REFERERE TIL:\n\nHUBER:\n${hubList}\n\nPROGRAMMER:\n${progList}`;
  }, []);

  return {
    locateElement,
    findElement,
    getAllElements,
    getElementsForAIContext,
    ALL_ELEMENTS,
  };
}
