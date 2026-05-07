#!/usr/bin/env node
// Task #953 — Lint-guard: hindrer at nye nakne `fetch(...)`-kall sniker
// seg inn i partner-portalen. Alle kall til `/api/partner/*` MÅ gå
// gjennom `portalFetch`/`apiRequest` i `lib/queryClient.ts`, slik at
// `credentials: "include"` og tenant-headeren settes konsekvent.
// Ellers bryter cross-subdomene-innloggingen stille.
//
// Eneste tillatte direkte `fetch(...)`-kall i `artifacts/portal/src/`
// er:
//   - `lib/queryClient.ts` — definerer wrapperen
//   - `lib/theme.ts` — uautentisert tenant-theme-oppslag
//
// Brukes som del av `bash scripts/run-tests.sh` og kan også kjøres
// frittstående: `node scripts/check-portal-no-naked-fetch.mjs`.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const PORTAL_SRC = join(ROOT, "artifacts", "portal", "src");

const ALLOWED = new Set(
  ["lib/queryClient.ts", "lib/theme.ts"].map((p) => p.split("/").join(sep)),
);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const FETCH_RE = /(^|[^a-zA-Z0-9_$.])fetch\s*\(/;

const violations = [];
for (const file of walk(PORTAL_SRC)) {
  const rel = relative(PORTAL_SRC, file);
  if (ALLOWED.has(rel)) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, idx) => {
    // Hopp over kommentarer/strenger som bare nevner fetch.
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    if (FETCH_RE.test(line)) {
      violations.push(
        `  ${relative(ROOT, file)}:${idx + 1}: ${trimmed}`,
      );
    }
  });
}

if (violations.length > 0) {
  console.error(
    "Naken fetch() funnet i artifacts/portal/src/. Bruk `portalFetch`/`apiRequest` fra `lib/queryClient.ts` i stedet, slik at `credentials: \"include\"` og tenant-headeren settes konsekvent (Task #953):",
  );
  for (const v of violations) console.error(v);
  process.exit(1);
}

console.log(
  "OK — ingen nakne fetch()-kall i artifacts/portal/src/ utenfor lib/queryClient.ts og lib/theme.ts.",
);
