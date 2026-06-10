#!/usr/bin/env node
// Task #1560 — Lint-guard: hindrer at nye nakne `fetch(...)`-kall sniker
// seg inn i kunde-portalen (Min side). Alle kall til
// `/api/customer-portal/*` (og andre Min side-endepunkter som
// `/api/account/*`) MÅ gå gjennom `portalFetch`/`portalFetchRaw` i
// `lib/portalFetch.ts`, slik at `credentials: "include"` og tenant-
// headeren `x-front-slug` settes konsekvent. Ellers bryter SMS/e-post-
// login stille når en ny seksjon glemmer ett flagg.
//
// Samme mønster som `scripts/check-portal-no-naked-fetch.mjs` (partner-
// portal, Task #953). Brukes som del av `bash scripts/run-tests.sh` og
// kan også kjøres frittstående:
//   `node scripts/check-min-side-no-naked-fetch.mjs`

import { readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

// Filer som UTGJØR Min side i de to storefront-artifaktene. Hold listen
// kort og eksplisitt — det er bedre å oppdatere denne når en ny Min
// side-fil legges til, enn å skanne hele storefront-en og treffe sider
// som med rette bruker direkte fetch (f.eks. survey-flyt).
const FILES = [
  "artifacts/storefront-royal-tan/src/pages/MinSide.tsx",
  // Task #1686 — Bestill-siden gjør også `/api/customer-portal/*`-kall
  // (login-sjekk + lojalitets-preview), og må derfor være underlagt
  // samme guard slik at en ny utvikler ikke glemmer `credentials` eller
  // tenant-headeren og bryter cross-subdomene-sesjonen i checkout.
  "artifacts/storefront-royal-tan/src/pages/Bestill.tsx",
  "artifacts/storefront-template/src/pages/Portal.tsx",
  "artifacts/storefront-template/src/pages/min-side/ordre/Tidslinje.tsx",
];

const FETCH_RE = /(^|[^a-zA-Z0-9_$.])fetch\s*\(/;

const violations = [];
for (const rel of FILES) {
  const full = join(ROOT, rel);
  try { statSync(full); } catch {
    console.error(`Mangler fil: ${rel} — oppdater FILES-listen i ${relative(ROOT, new URL(import.meta.url).pathname)}.`);
    process.exit(2);
  }
  const lines = readFileSync(full, "utf8").split("\n");
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    if (FETCH_RE.test(line)) {
      violations.push(`  ${rel}:${idx + 1}: ${trimmed}`);
    }
  });
}

if (violations.length > 0) {
  console.error(
    "Naken fetch() funnet i Min side-filer. Bruk `portalFetch`/`portalFetchRaw` " +
      "fra `lib/portalFetch.ts` i stedet, slik at `credentials: \"include\"` og " +
      "tenant-headeren `x-front-slug` settes konsekvent (Task #1560):",
  );
  for (const v of violations) console.error(v);
  process.exit(1);
}

console.log(
  "OK — ingen nakne fetch()-kall i Min side-filene (Royal Tan + storefront-template).",
);
