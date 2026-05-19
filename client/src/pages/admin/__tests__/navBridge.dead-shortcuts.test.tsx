// Task #1030 — Automatisk regresjonsvern for døde nav-snarveier.
//
// Bakgrunn: Task #714 var en manuell rydd-runde der vi krysset nav-bygger-
// id-er (`koblingerNav`/`nettbutikkNav`/`innholdNav`/`markedNav`/
// `matrixcoreNav`) mot `HUB_NAV_MAPS` i `navBridge.ts` for å finne entries
// som ikke lenger emittes fra noen sidebar (orphaned bridge-entries). Hver
// gang en sidebar-rad fjernes risikerer vi den samme drift-en. Denne testen
// fanger det automatisk: vi samler alle id-er som faktisk emittes av
// nav-byggerne + de statiske palette-itemene, og asserter at hver entry i
// `HUB_NAV_MAPS` enten matcher en av disse — eller står oppført i
// `NAV_BRIDGE_WHITELIST` med en kommentar som forklarer hvorfor.
//
// Testen er bevisst ren TS (ingen render): vi kaller bygger-funksjonene
// direkte og inspiserer `NavSection[]`-strukturen.
import { describe, it, expect } from "vitest";
import {
  HUB_NAV_MAPS,
  NAV_BRIDGE_WHITELIST,
  type NerveHubKey,
} from "../navBridge";
import {
  matrixcoreNav,
  nettbutikkNav,
  innholdNav,
  markedNav,
  koblingerNav,
  type NavSection,
} from "../_shell/shared/_shell";

// Statiske palette-items fra `KommandoPalett.tsx`. Holdes inline her
// (synket manuelt) fordi modulen rendrer JSX/icons som drar inn hele
// admin-shellet. Hvis listen vokser bør den eksporteres fra
// KommandoPalett og importeres i stedet.
const STATIC_PALETTE_IDS = [
  "p-start",
  "p-oppsett",
  "p-ordre",
  "p-kunder",
  "p-prod",
  "p-abo",
  "p-kamp",
  "p-art",
  "p-media",
  "act-ny-ordre",
  "act-ny-kampanje",
  "act-test-mail",
  "act-pause-front",
  "a-ordre",
  "a-artikkel",
  "a-kampanje",
  "a-kobling",
] as const;

function collectIds(sections: NavSection[]): Set<string> {
  const ids = new Set<string>();
  for (const section of sections) {
    for (const item of section.items) {
      ids.add(item.id);
      // Task #2100 — Under-rader (children) emittes også fra sidebaren via
      // `useNerveNavSelect`. Inkluder dem så HUB_NAV_MAPS-entries for dem
      // ikke fanges som orphans.
      if (item.children) {
        for (const sub of item.children) {
          ids.add(sub.id);
        }
      }
    }
  }
  return ids;
}

const NAV_BUILDER_IDS: Record<NerveHubKey, Set<string>> = {
  matrixcore: collectIds(matrixcoreNav()),
  nettbutikk: collectIds(nettbutikkNav()),
  innhold: collectIds(innholdNav()),
  marked: collectIds(markedNav()),
  koblinger: collectIds(koblingerNav()),
};

// `_global`-entries kan emittes fra en hvilken som helst nav-bygger
// (matrixcore-rail og hub-snarvei-rail mirrors top-stripen, men deler
// id-rom med matrixcoreNav for sok/varsler/team/innst/start).
const ALL_NAV_BUILDER_IDS = new Set<string>([
  ...NAV_BUILDER_IDS.matrixcore,
  ...NAV_BUILDER_IDS.nettbutikk,
  ...NAV_BUILDER_IDS.innhold,
  ...NAV_BUILDER_IDS.marked,
  ...NAV_BUILDER_IDS.koblinger,
  ...STATIC_PALETTE_IDS,
]);

describe("navBridge — døde nav-snarveier", () => {
  it("alle HUB_NAV_MAPS-entries emittes av en nav-bygger eller står i whitelist", () => {
    const orphans: { hub: string; id: string }[] = [];

    for (const [hub, map] of Object.entries(HUB_NAV_MAPS) as [
      NerveHubKey | "_global",
      Record<string, unknown>,
    ][]) {
      const candidates =
        hub === "_global" ? ALL_NAV_BUILDER_IDS : NAV_BUILDER_IDS[hub];
      const whitelist = new Set(NAV_BRIDGE_WHITELIST[hub] ?? []);

      for (const id of Object.keys(map)) {
        if (candidates.has(id)) continue;
        if (whitelist.has(id)) continue;
        orphans.push({ hub, id });
      }
    }

    if (orphans.length > 0) {
      const lines = orphans
        .map(
          (o) =>
            `  - HUB_NAV_MAPS.${o.hub}["${o.id}"] — ingen sidebar-/palette-bygger emitter denne id-en lenger.`,
        )
        .join("\n");
      throw new Error(
        `Fant ${orphans.length} orphaned nav-bridge-entries:\n${lines}\n` +
          `\nRydd opp ved å enten:\n` +
          `  1) Fjerne entry-en fra HUB_NAV_MAPS i client/src/pages/admin/navBridge.ts, eller\n` +
          `  2) Legge id-en til i NAV_BRIDGE_WHITELIST med en kommentar om hvorfor den beholdes.`,
      );
    }
  });

  // Task #2268 — Positiv regresjon: storefront-deploy-snarveien (og dens
  // designer-naboer) må forbli registrert i `HUB_NAV_MAPS.matrixcore` slik
  // at sidebaren faktisk router videre til riktig admin-side. Hvis noen
  // sletter entry-ene mens de fortsatt emittes av `matrixcoreNav` ville
  // orphaned-testen over ikke fanget det — derfor denne eksplisitte sjekken.
  it("storefront-deploy + designer-snarveiene står i HUB_NAV_MAPS.matrixcore", () => {
    const requiredIds = [
      "storefront-deploy",
      "designer-oversikt",
      "design-slot-innhold",
    ];
    for (const id of requiredIds) {
      expect(
        HUB_NAV_MAPS.matrixcore,
        `Forventet "${id}" i HUB_NAV_MAPS.matrixcore — fjern ikke uten å oppdatere matrixcoreNav også.`,
      ).toHaveProperty(id);
      expect(NAV_BUILDER_IDS.matrixcore.has(id)).toBe(true);
    }
  });

  it("alle whitelist-entries finnes faktisk i HUB_NAV_MAPS (ingen stale whitelist)", () => {
    const stale: { hub: string; id: string }[] = [];

    for (const [hub, ids] of Object.entries(NAV_BRIDGE_WHITELIST) as [
      NerveHubKey | "_global",
      readonly string[],
    ][]) {
      const map = HUB_NAV_MAPS[hub] ?? {};
      for (const id of ids) {
        if (!(id in map)) stale.push({ hub, id });
      }
    }

    if (stale.length > 0) {
      const lines = stale
        .map(
          (s) =>
            `  - NAV_BRIDGE_WHITELIST.${s.hub}: "${s.id}" — finnes ikke i HUB_NAV_MAPS.${s.hub}.`,
        )
        .join("\n");
      throw new Error(
        `Fant ${stale.length} stale whitelist-entries:\n${lines}\n` +
          `\nFjern id-en fra NAV_BRIDGE_WHITELIST i navBridge.ts.`,
      );
    }
  });
});
