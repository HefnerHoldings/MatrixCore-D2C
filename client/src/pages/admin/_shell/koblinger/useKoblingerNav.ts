// Task #1029 — Koblinger-sidebaren skal vise infrastruktur-rader på en
// tydelig "ikke konfigurert"-måte når den underliggende plattformen ikke
// er aktivert/koblet. Vi skjuler ikke radene (deep-link-bookmarks skal
// fortsatt virke), men dempes i farge + får en lite "ikke konfigurert"-pille.
//
// Hooken aggregerer eksisterende, allerede-cachet data:
//   * /api/admin/services            (Stripe/Vipps/Klarna m.fl.)
//   * /api/ga4/status                (GA4-OAuth)
//   * /api/admin/accounting/connectors (regnskapsleverandør)
//   * /api/admin/engine/tenants      (engine-tenants)
//
// Tjenester / Tracking-veiviser / Sporings-snippets / Integrasjoner /
// Oversikt / Feilrapport markeres aldri som "ikke konfigurert" — disse
// er enten oversikts-flater eller setup-veivisere som alltid er nyttige.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { koblingerNav, type NavSection } from "../shared/_shell";
import type { ActiveMatch } from "../shared/_shell";
import { useGa4Status, useEngineTenants } from "@/hooks/useAdminApi";

interface ServiceRow {
  slug: string;
  status: "connected" | "missing" | "error";
}
interface ServicesResp {
  services: ServiceRow[];
}

interface AccountingConnector {
  id: string;
  isActive?: boolean | null;
}
interface AccountingConnectorsResp {
  connectors?: AccountingConnector[];
}

function useKoblingerConnectivity() {
  const services = useQuery<ServicesResp>({
    queryKey: ["/api/admin/services"],
    queryFn: async () => {
      const res = await fetch("/api/admin/services", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 60_000,
  });
  const ga4 = useGa4Status();
  const engineTenants = useEngineTenants();
  const accounting = useQuery<AccountingConnectorsResp | AccountingConnector[]>({
    queryKey: ["/api/admin/accounting/connectors"],
    queryFn: async () => {
      const res = await fetch("/api/admin/accounting/connectors", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 60_000,
  });

  return useMemo(() => {
    // Hjelper — slå opp en service-status fra slug. `undefined` = data ikke
    // lastet enda; vi behandler det optimistisk som "konfigurert" for å
    // unngå at sidebaren flimrer "ikke konfigurert" under lasting.
    const svcStatus = (slug: string): ServiceRow["status"] | undefined => {
      const rows = services.data?.services;
      if (!rows) return undefined;
      return rows.find((s) => s.slug === slug)?.status;
    };
    const isSvcConfigured = (slug: string): boolean => {
      const s = svcStatus(slug);
      if (s === undefined) return true; // data ikke lastet — ikke dempes
      return s === "connected";
    };

    const stripe = isSvcConfigured("stripe");
    const vipps = isSvcConfigured("vipps");
    const klarna = isSvcConfigured("klarna");
    const anyPayment = stripe || vipps || klarna;

    // GA4: behandles som konfigurert mens vi laster eller hvis endpoint feiler.
    const ga4Configured = ga4.data ? ga4.data.connected : true;

    // Regnskap: minst én *aktiv* connector → konfigurert. En kan ha installert
    // en regnskapsleverandør og deretter satt `isActive=false` — da skal raden
    // fortsatt regnes som ikke-konfigurert. Endepunktet kan returnere enten et
    // array eller `{ connectors: [...] }` — håndter begge.
    let regnskapConfigured = true;
    if (accounting.data) {
      const list = Array.isArray(accounting.data)
        ? accounting.data
        : (accounting.data.connectors ?? []);
      regnskapConfigured = list.some((c) => c.isActive !== false);
    }

    // Engine-tenants: minst én tenant registrert → konfigurert.
    let engineTenantsConfigured = true;
    if (engineTenants.data) {
      engineTenantsConfigured = (engineTenants.data.rows?.length ?? 0) > 0;
    }

    return {
      ga4: ga4Configured,
      regnskap: regnskapConfigured,
      stripe,
      vipps,
      klarna,
      payments: anyPayment,
      engineTenants: engineTenantsConfigured,
    };
  }, [services.data, ga4.data, accounting.data, engineTenants.data]);
}

// Task #1673 — Hint-tekstene oversettes via i18n. Map id → i18n-nøkkel
// under `nav.koblingerHints`. Vi løser nøklene ved render-tid via
// `useTranslation()` slik at språkbytte oppdaterer tooltipsene direkte.
// Task #1664 — Stripe/Vipps/Klarna/Webhook-replay er nå faner under
// én "Betalinger"-rad. Vi flagger den samlede raden som "ikke
// konfigurert" når ingen av de tre leverandørene er koblet til.
const NOT_CONFIGURED_HINT_KEY: Record<string, string> = {
  ga4: "nav.koblingerHints.ga4",
  regnskap: "nav.koblingerHints.regnskap",
  betalinger: "nav.koblingerHints.betalinger",
  "engine-tenants": "nav.koblingerHints.engineTenants",
};

/**
 * Wrapper rundt `koblingerNav` som markerer infrastruktur-rader som
 * "ikke konfigurert" basert på live status fra services/GA4/regnskap/engine.
 * Brukes overalt der en Koblinger-side rendrer `<NerveShell nav={...} />`.
 */
export function useKoblingerNav(active?: ActiveMatch): NavSection[] {
  const conn = useKoblingerConnectivity();
  const { t } = useTranslation();
  const base = koblingerNav(active);
  return useMemo(() => {
    const flagged: Record<string, boolean> = {
      ga4: !conn.ga4,
      regnskap: !conn.regnskap,
      // Task #1664 — Samlet Betalinger-rad er "ikke konfigurert" når ingen
      // av Stripe/Vipps/Klarna er koblet til (= ingen betalingsleverandør
      // i drift, og dermed heller ingenting å replay-e webhooks for).
      betalinger: !conn.payments,
      "engine-tenants": !conn.engineTenants,
    };
    return base.map((section) => ({
      ...section,
      items: section.items.map((it) => {
        if (!(it.id in flagged)) return it;
        const notConfigured = flagged[it.id];
        if (!notConfigured) return it;
        const hintKey = NOT_CONFIGURED_HINT_KEY[it.id];
        return {
          ...it,
          notConfigured: true,
          notConfiguredHint: hintKey ? t(hintKey) : undefined,
        };
      }),
    }));
  }, [base, conn, t]);
}
