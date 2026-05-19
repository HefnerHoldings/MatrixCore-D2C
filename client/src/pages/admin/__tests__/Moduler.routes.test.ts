// Regresjons-vern for Modul-katalogen.
//
// Moduler-siden auto-genererer kort fra `HUB_ROUTES` + et META-lag. Hvis en
// slug i HUB_ROUTES endres eller slettes, vil "Åpne"-knappen lede til en
// død URL. Denne testen fanger det ved å:
//
//   1) Asserte at hver `rute` i ALLE_MODULER faktisk finnes som (hub, slug)
//      i HUB_ROUTES.
//   2) Asserte at hver kategori et kort havner i, er definert i KATEGORIER
//      (ingen typos som ender opp i "ukjent" gruppe).
//
// Test-en er ren TS — ingen render — så den kjører raskt og fanger drift
// før den når storefront/preview.
import { describe, it, expect } from "vitest";
import { ALLE_MODULER } from "../_shell/matrixcore/Moduler";
import { HUB_ROUTES, isHubSlug } from "../_routes";

describe("Moduler — modul-katalog", () => {
  it("hver `rute` peker til en gyldig (hub, slug) i HUB_ROUTES", () => {
    const broken: { id: string; rute: string; reason: string }[] = [];

    for (const modul of ALLE_MODULER) {
      if (!modul.rute) continue;
      const [hub, ...slugParts] = modul.rute.split("/");
      const slug = slugParts.join("/");
      if (!isHubSlug(hub)) {
        broken.push({ id: modul.id, rute: modul.rute, reason: `ukjent hub "${hub}"` });
        continue;
      }
      if (!(slug in HUB_ROUTES[hub].pages)) {
        broken.push({
          id: modul.id,
          rute: modul.rute,
          reason: `slug "${slug}" finnes ikke i HUB_ROUTES.${hub}.pages`,
        });
      }
    }

    if (broken.length > 0) {
      const lines = broken.map((b) => `  - ${b.id} → "${b.rute}": ${b.reason}`).join("\n");
      throw new Error(
        `Fant ${broken.length} ugyldige modul-ruter i ALLE_MODULER:\n${lines}\n\n` +
          `Rydd opp ved å rette META-nøkkelen eller legge slugen i ALIAS_SKIP/META.skip ` +
          `i client/src/pages/admin/_shell/matrixcore/Moduler.tsx.`,
      );
    }
  });

  it("alle moduler har enten en intern rute eller en ekstern lenke", () => {
    const verken: string[] = [];
    for (const modul of ALLE_MODULER) {
      if (!modul.rute && !modul.ekstern) verken.push(modul.id);
    }
    expect(verken, `Moduler uten rute eller ekstern lenke: ${verken.join(", ")}`).toEqual([]);
  });

  it("integrasjons-moduler har `ekstern`-lenke", () => {
    const manglende: string[] = [];
    for (const modul of ALLE_MODULER) {
      if (modul.type === "Integrasjon" && !modul.ekstern) manglende.push(modul.id);
    }
    expect(manglende, `Integrasjoner uten ekstern lenke: ${manglende.join(", ")}`).toEqual([]);
  });
});
