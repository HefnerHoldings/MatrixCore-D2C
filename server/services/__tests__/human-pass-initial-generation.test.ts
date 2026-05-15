// Task #2430 — Regresjonsguard: human-pass-diffen for første-utkast må
// returneres fra AI-genereringsfunksjonene OG logges av kall-stedene
// som faktisk persisterer artikkelen, slik at "Tilbakestill"-knappen
// i AI-historikk-fanen også fungerer for første generering.
//
// Testen er hovedsakelig statisk (leser kildefilene) for å unngå
// avhengighet til Anthropic-API og DB. Den fanger regresjonen tasken
// adresserer: hvis noen fjerner enten retur-feltet `humanPassDiff` fra
// en av generatorene eller `logHumanPassAudit`-kallet fra en av
// kall-stedene, vil testen feile umiddelbart.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { applyHumanPassWithDiff } from "../content-human-pass";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const read = (p: string) => readFileSync(resolve(repoRoot, p), "utf8");

test("Task #2430: applyHumanPassWithDiff returnerer original + polert + endrings-flagg", () => {
  const html = "<p>Det er viktig å merke seg at solen er gul.</p>";
  const diff = applyHumanPassWithDiff(html);
  assert.equal(diff.originalHtml, html);
  assert.notEqual(diff.polishedHtml, html);
  assert.equal(diff.changed, true);
  assert.ok(diff.removedPhrases.length > 0);
});

test("Task #2430: applyHumanPassWithDiff er idempotent når det ikke er noe å rense", () => {
  const html = "<p>Solen skinner over fjorden.</p>";
  const diff = applyHumanPassWithDiff(html);
  assert.equal(diff.changed, false);
  assert.equal(diff.polishedHtml, html);
  assert.deepEqual(diff.removedPhrases, []);
});

const generators = [
  "server/anthropic/article-generation.ts",
  "server/anthropic/article-complete.ts",
];
for (const file of generators) {
  test(`Task #2430: ${file} eksponerer humanPassDiff i retur-objektet`, () => {
    const src = read(file);
    assert.ok(src.includes("applyHumanPassWithDiff"), `${file} må kalle applyHumanPassWithDiff`);
    assert.ok(/humanPassDiff/.test(src), `${file} må returnere humanPassDiff`);
  });
}

// Hvert (fil, source-tag) er et kall-sted som genererer en artikkel
// med AI og deretter persisterer den. Alle MÅ logge human-pass-diffen
// slik at AI-historikk-fanen kan tilby "Tilbakestill".
const callSites: Array<{ file: string; source: string }> = [
  { file: "server/scheduler/content-pipeline.ts", source: "initial_generation_pipeline" },
  { file: "server/scheduler/content-generation.ts", source: "manual_pipeline_generation" },
  { file: "server/scheduler/content-generation.ts", source: "scheduled_generation" },
  { file: "server/scheduler/content-generation.ts", source: "run_now_generation" },
  { file: "server/routes/pipeline-proposals.ts", source: "pipeline_proposal_publish" },
  { file: "server/routes/pipeline-proposals.ts", source: "pipeline_run_publish" },
  { file: "server/routes/content-articles.ts", source: "ai_generate_article" },
  { file: "server/routes/article-optimize.ts", source: "generate_from_outline" },
];
for (const { file, source } of callSites) {
  test(`Task #2430: ${file} logger human-pass-diff med source="${source}"`, () => {
    const src = read(file);
    assert.ok(src.includes("logHumanPassAudit"), `${file} må kalle logHumanPassAudit`);
    assert.ok(
      src.includes(`source: "${source}"`),
      `${file} mangler logHumanPassAudit-kall med source="${source}"`,
    );
  });
}

test("Task #2430: rollback-endepunktet håndterer human_pass-rader uniformt", () => {
  const src = read("server/routes/article-hub.ts");
  assert.ok(/\/human-pass\/:auditId\/rollback/.test(src), "rollback-endepunkt mangler");
  assert.ok(src.includes('action !== "human_pass"'), "rollback må validere action=human_pass");
});
