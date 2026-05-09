#!/usr/bin/env node
// Task #1863 — blokkerer NYE import-er av deprekert `formatNok`. Bruk
// `formatCurrency(amountInOre, currency)` i stedet.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");

const SCAN_DIRS = ["client/src", "server"];
// Definisjonen + baseline av filer som ennå ikke er migrert. Fjern
// fil-for-fil etter migrering for å hindre nye import-er.
const ALLOWED = new Set([
  "client/src/hooks/useAdminApi.ts",
  "client/src/components/admin/AbonnementDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/AbonnementsMotoren.tsx",
  "client/src/pages/admin/_shell/AdCreativeStudio.tsx",
  "client/src/pages/admin/_shell/Annonser.tsx",
  "client/src/pages/admin/_shell/Avstemming.tsx",
  "client/src/pages/admin/_shell/BankImportMatching.tsx",
  "client/src/pages/admin/_shell/EcomKommandoSentral.tsx",
  "client/src/pages/admin/_shell/EpostFlows.tsx",
  "client/src/pages/admin/_shell/Fakturaer.tsx",
  "client/src/pages/admin/_shell/InkassoOversikt.tsx",
  "client/src/pages/admin/_shell/KampanjeDetalj.tsx",
  "client/src/pages/admin/_shell/Lojalitetsprogram.tsx",
  "client/src/pages/admin/_shell/NettbutikkRapport.tsx",
  "client/src/pages/admin/_shell/NyOrdreModal.tsx",
  "client/src/pages/admin/_shell/Prislister.tsx",
  "client/src/pages/admin/_shell/Refusjoner.tsx",
  "client/src/pages/admin/_shell/Regnskap.tsx",
  "client/src/pages/admin/_shell/ReviewKo.tsx",
  "client/src/pages/admin/_shell/SegmentBygger.tsx",
  "client/src/pages/admin/_shell/SvindelSenter.tsx",
  "client/src/pages/admin/_shell/Tilbud.tsx",
  "client/src/pages/admin/_shell/Tvister.tsx",
]);

// Matcher: import { ..., formatNok, ... } from "@/hooks/useAdminApi"
//      eller import { formatNok } from "..."
const IMPORT_RE =
  /import\s+(?:type\s+)?\{[^}]*\bformatNok\b[^}]*\}\s+from\s+["'][^"']*useAdminApi["']/;

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry === "node_modules" || entry === "dist" || entry === ".git") continue;
    const full = join(dir, entry);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      walk(full, out);
    } else if (/\.(tsx?|jsx?|mjs|cjs)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const offenders = [];
for (const rel of SCAN_DIRS) {
  const root = join(ROOT, rel);
  for (const file of walk(root)) {
    const relPath = relative(ROOT, file);
    if (ALLOWED.has(relPath)) continue;
    const content = readFileSync(file, "utf8");
    if (IMPORT_RE.test(content)) {
      offenders.push(relPath);
    }
  }
}

if (offenders.length > 0) {
  console.error(
    "\n[check-no-format-nok] Følgende filer importerer den deprekerte `formatNok` " +
      "fra @/hooks/useAdminApi. Bruk `formatCurrency(amountInOre, currency)` " +
      "eller `formatOreAsKr(amountInOre)` i stedet:\n",
  );
  for (const f of offenders) console.error(`  - ${f}`);
  console.error(
    "\nSe Task #1863 og kommentaren over `formatNok` i useAdminApi.ts for kontekst.\n",
  );
  process.exit(1);
}

console.log(`[check-no-format-nok] OK — ingen nye import-er av formatNok funnet.`);
