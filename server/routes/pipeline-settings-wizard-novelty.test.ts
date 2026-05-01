// Task #637 — regresjons-test for wizardens novelty-tersklene.
//
// Reviewer (runde 5) fanget at ProductionWizard initialiserte
// promptNoveltyThreshold/articleNoveltyThreshold til defaults
// (0.85 / 0.82) og alltid sendte dem på "Lagre", uten å hydrere
// fra eksisterende `pipeline_settings`. Resultat: åpne + lagre
// uten å ta på sliderne resatte tidligere konfigurerte verdier.
//
// Vi tester ikke et fullt HTTP-løp her (krever DB + auth-stub),
// men låser fast (a) at wizard/recommendations-endepunktet
// returnerer et `current`-objekt med begge threshold-feltene fra
// `pipeline_settings`, og (b) at klient-wizarden faktisk hydrerer
// state fra `recs.current` før den sender body.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

test("wizard/recommendations: response inkluderer current.{prompt,article}NoveltyThreshold fra pipeline_settings", () => {
  const src = readFileSync(
    path.join(ROOT, "server/routes/pipeline-settings.ts"),
    "utf8",
  );
  // Endepunktet må eksponere et current-blokk som speiler de lagrede
  // tersklene, slik at klienten kan hydrere wizard-state og unngå å
  // overskrive med default-verdiene.
  assert.match(
    src,
    /current:\s*\{[\s\S]*?promptNoveltyThreshold:\s*settings\?\.promptNoveltyThreshold[\s\S]*?articleNoveltyThreshold:\s*settings\?\.articleNoveltyThreshold[\s\S]*?\}/,
    "wizard/recommendations må returnere current-blokk med begge threshold-feltene fra settings",
  );
});

test("WizardRecommendations-typen deklarerer current?.{prompt,article}NoveltyThreshold", () => {
  const src = readFileSync(
    path.join(ROOT, "client/src/components/admin/ProductionWizard-types.tsx"),
    "utf8",
  );
  assert.match(src, /current\?\s*:\s*\{[\s\S]*?promptNoveltyThreshold:\s*number\s*\|\s*null[\s\S]*?articleNoveltyThreshold:\s*number\s*\|\s*null[\s\S]*?\}/,
    "WizardRecommendations må deklarere et valgfritt current-objekt med begge threshold-feltene");
});

test("ProductionWizard hydrerer novelty-tersklene fra recs.current før save", () => {
  const src = readFileSync(
    path.join(ROOT, "client/src/components/admin/ProductionWizard.tsx"),
    "utf8",
  );
  // Hydrerings-effekten må lese fra recs.current, sette begge feltene
  // i state, og kjøre én gang per åpning (slik at brukerendringer ikke
  // stadig overskrives av server-verdien).
  assert.match(src, /recs\?\.current/,
    "wizard må sjekke recs?.current før hydrering");
  assert.match(src, /recs\.current!\.promptNoveltyThreshold/,
    "wizard må hydrere promptNoveltyThreshold fra recs.current");
  assert.match(src, /recs\.current!\.articleNoveltyThreshold/,
    "wizard må hydrere articleNoveltyThreshold fra recs.current");
  // Effekten må ha en idempotency-vakt slik at vi ikke trumfer brukerens
  // egne slider-endringer på hver re-render.
  assert.match(src, /setHydrated\(true\)/,
    "wizard må markere hydrering som ferdig (idempotency-vakt)");
  // Og resette flagget når dialogen lukkes igjen, slik at neste åpning
  // hydrerer på nytt fra de lagrede verdiene.
  assert.match(src, /setHydrated\(false\)/,
    "wizard må resette hydrert-flagget når dialog lukkes");
});

test("ProductionWizard sender bare typeof === 'number' verdier (ikke null) til state", () => {
  const src = readFileSync(
    path.join(ROOT, "client/src/components/admin/ProductionWizard.tsx"),
    "utf8",
  );
  // Beskytter mot null-fra-server-tilfellet (ingen pipeline_settings ennå):
  // hydreringa må falle tilbake til prev-state (defaults), ikke skrive null.
  assert.match(
    src,
    /typeof\s+recs\.current!\.promptNoveltyThreshold\s*===\s*"number"/,
    "wizard må gjøre typeof-sjekk før hydrering av promptNoveltyThreshold",
  );
  assert.match(
    src,
    /typeof\s+recs\.current!\.articleNoveltyThreshold\s*===\s*"number"/,
    "wizard må gjøre typeof-sjekk før hydrering av articleNoveltyThreshold",
  );
});
