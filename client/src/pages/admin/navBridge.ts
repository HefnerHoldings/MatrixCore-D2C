import { useCallback } from "react";
import { useLocation } from "wouter";
import type { HubKey as NerveShellHubKey, PaletteItem } from "@admin-nerve/_shell";

export type HubKey = "v1" | "v2" | "v3" | "v4" | "v5";
export type NerveHubKey = NerveShellHubKey;

type NavTarget =
  | { kind: "tab"; hub: HubKey }
  | { kind: "page"; component: string }
  | { kind: "root" };

export const NAV_ID_MAP: Record<string, NavTarget> = {
  puls: { kind: "tab", hub: "v1" },
  kunder: { kind: "tab", hub: "v2" },
  abo: { kind: "tab", hub: "v3" },
  plass: { kind: "tab", hub: "v4" },
  studio: { kind: "tab", hub: "v5" },
  // Globale rail-snarveier som finnes på sub-sider (matrixcore-seksjonen)
  start: { kind: "root" },
  varsler: { kind: "page", component: "Varsler" },
  // Hub-snarveier på sub-sider (samme mål som top-hub-stripen)
  "hub-nett": { kind: "tab", hub: "v1" },
  "hub-innhold": { kind: "tab", hub: "v5" },
  "hub-marked": { kind: "tab", hub: "v4" },
  "hub-kobl": { kind: "page", component: "KoblingerHub" },
  // Verktøy-seksjonen
  rapport: { kind: "page", component: "RapportBygger" },
  ordre: { kind: "page", component: "Ordre" },
  ref: { kind: "page", component: "Refusjoner" },
  svindel: { kind: "page", component: "SvindelSenter" },
  rabatt: { kind: "page", component: "Rabatter" },
  prod: { kind: "page", component: "Produkter" },
  lager: { kind: "page", component: "Lager" },
  anm: { kind: "page", component: "Anmeldelser" },
  review: { kind: "page", component: "Anmeldelser" },
  seg: { kind: "page", component: "Malgrupper" },
  malg: { kind: "page", component: "Malgrupper" },
  "nytt-segment": { kind: "page", component: "SegmentBygger" },
  innboks: { kind: "page", component: "KundeserviceInnboks" },
  rma: { kind: "page", component: "Returbehandling" },
  loyal: { kind: "page", component: "Lojalitetsprogram" },
  gavekort: { kind: "page", component: "Gavekort" },
  ai: { kind: "page", component: "AiAssistent" },
  ann: { kind: "page", component: "Annonser" },
  art: { kind: "page", component: "Artikler" },
  attr: { kind: "page", component: "Attribusjon" },
  auto: { kind: "page", component: "Automatiseringer" },
  epost: { kind: "page", component: "EpostFlows" },
  kalender: { kind: "page", component: "Publiseringsplan" },
  lp: { kind: "page", component: "LandingsBygger" },
  media: { kind: "page", component: "Mediebibliotek" },
  radar: { kind: "page", component: "SeoRadar" },
  sider: { kind: "page", component: "Sider" },
  ko: { kind: "page", component: "KoblingerHub" },
  google: { kind: "page", component: "KoblingerHub" },
  meta: { kind: "page", component: "KoblingerHub" },
  tiktok: { kind: "page", component: "KoblingerHub" },
  kamp: { kind: "page", component: "KampanjeWizard" },
  // Admin-seksjonen
  team: { kind: "page", component: "TeamRoller" },
  innst: { kind: "page", component: "Innstillinger" },
  // Intentionally unmapped (no dedicated component exists yet — buttons will be silent no-ops):
  // - sms (SMS-flows)
  // - aff (Affiliater)
  // - sok (Global søk — bør åpne cmd+k-paletten; krever egen context)
};

export type AdminNavOptions = {
  currentHub?: HubKey;
  onTabSwitch?: (hub: HubKey) => void;
};

export function useAdminNavSelect(opts: AdminNavOptions = {}) {
  const [, setLocation] = useLocation();
  return useCallback(
    (id: string) => {
      const target = NAV_ID_MAP[id];
      if (!target) return;
      if (target.kind === "tab") {
        if (opts.onTabSwitch && opts.currentHub === target.hub) return;
        if (opts.onTabSwitch) {
          opts.onTabSwitch(target.hub);
        }
        setLocation(`/admin?v=${target.hub}`);
        return;
      }
      if (target.kind === "root") {
        setLocation("/admin");
        return;
      }
      setLocation(`/admin/p/${target.component}`);
    },
    [opts.currentHub, opts.onTabSwitch, setLocation],
  );
}

// Hub-strip i toppen av NerveShell: matrixcore / nettbutikk / innhold / marked / koblinger.
// Mapper til admin-shellens fane-system eller en dedikert side.
type HubStripTarget =
  | { kind: "tab"; hub: HubKey }
  | { kind: "page"; component: string };

const HUB_STRIP_MAP: Record<NerveHubKey, HubStripTarget> = {
  matrixcore: { kind: "page", component: "MatrixCorePanel" },
  nettbutikk: { kind: "tab", hub: "v1" },
  innhold: { kind: "tab", hub: "v5" },
  marked: { kind: "tab", hub: "v4" },
  koblinger: { kind: "page", component: "KoblingerHub" },
};

export function useAdminHubStripSelect(opts: AdminNavOptions = {}) {
  const [, setLocation] = useLocation();
  return useCallback(
    (hub: NerveHubKey) => {
      const target = HUB_STRIP_MAP[hub];
      if (!target) return;
      if (target.kind === "tab") {
        if (opts.onTabSwitch && opts.currentHub === target.hub) return;
        if (opts.onTabSwitch) {
          opts.onTabSwitch(target.hub);
        }
        setLocation(`/admin?v=${target.hub}`);
        return;
      }
      setLocation(`/admin/p/${target.component}`);
    },
    [opts.currentHub, opts.onTabSwitch, setLocation],
  );
}

// Kommando-paletten (cmd+k): handlinger og kunde-snarveier mappes til sider.
const PALETTE_ACTION_MAP: Record<string, string> = {
  "a-ordre": "NyOrdreModal",
  "a-artikkel": "ArtikkelEditorFullskjerm",
  "a-kampanje": "KampanjeWizard",
  "a-kobling": "KoblingerHub",
};

export function useAdminPaletteSelect(opts: AdminNavOptions = {}) {
  const [, setLocation] = useLocation();
  const hubStripSelect = useAdminHubStripSelect(opts);
  return useCallback(
    (item: PaletteItem) => {
      // "page" med hub: rut via samme hub-strip-mapping for konsistens
      if (item.kind === "page" && item.hub) {
        hubStripSelect(item.hub);
        return;
      }
      // "action": forhåndsdefinert komponent-mapping
      if (item.kind === "action") {
        const component = PALETTE_ACTION_MAP[item.id];
        if (component) setLocation(`/admin/p/${component}`);
        return;
      }
      // "customer": gå til kundedetaljer (mock — alle peker til samme demo)
      if (item.kind === "customer") {
        setLocation("/admin/p/KundeDetalj");
        return;
      }
    },
    [hubStripSelect, setLocation],
  );
}
