#!/usr/bin/env node
// Task #2187 — Lint-guard: fanger duplikate imports fra samme modul i samme
// fil under client/src. Bakgrunn: Task #2185 fant tre admin-shell-filer der
// auto-i18n hadde lagt til en ekstra `import { useTranslation } from
// "react-i18next"` i tillegg til en eksisterende. Babel/Vite feilet med
// VarRedeclaration og hele admin-siden falt til error-boundary. Denne
// sjekken kjører som del av `npm run check` og fanger problemet før det når
// dev-serveren.
//
// Skiller mellom `import type` og verdi-import fra samme modul (begge er
// lov side-om-side, men to verdi-imports eller to type-imports fra samme
// modul i samme fil er en feil).
//
// Side-effekt-imports (`import "./foo.css"`) ignoreres siden duplikater her
// er harmløse og noen ganger nødvendige for HMR-rekkefølge.
//
// Kjør direkte: `node scripts/check-no-duplicate-imports.mjs`

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const SCAN_DIRS = ["client/src"];
const EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);

// Matcher en hel `import ... from "module";`-linje. Krever `from`-klausul,
// så side-effekt-imports (`import "./foo.css";`) faller utenfor.
const IMPORT_RE =
  /^[ \t]*import\s+(type\s+)?[^"'`;]+?\s+from\s+["']([^"']+)["']\s*;?[ \t]*(?:\/\/.*)?$/gm;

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
    if (st.isDirectory()) walk(full, out);
    else {
      const dot = entry.lastIndexOf(".");
      if (dot >= 0 && EXTS.has(entry.slice(dot))) out.push(full);
    }
  }
  return out;
}

const offenders = [];
for (const dir of SCAN_DIRS) {
  for (const file of walk(join(ROOT, dir))) {
    const src = readFileSync(file, "utf8");
    const seen = new Map(); // key = "module::value|type" -> line numbers
    IMPORT_RE.lastIndex = 0;
    let m;
    while ((m = IMPORT_RE.exec(src))) {
      const isType = Boolean(m[1]);
      const mod = m[2];
      const line = src.slice(0, m.index).split("\n").length;
      const key = `${mod}::${isType ? "type" : "value"}`;
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push(line);
    }
    for (const [key, lines] of seen) {
      if (lines.length > 1) {
        const [mod, kind] = key.split("::");
        offenders.push({
          file: relative(ROOT, file),
          mod,
          kind,
          lines,
        });
      }
    }
  }
}

if (offenders.length === 0) {
  console.log("check-no-duplicate-imports: OK (0 duplikater)");
  process.exit(0);
}

console.error(
  `check-no-duplicate-imports: FANT ${offenders.length} duplikat(er):\n`,
);
for (const o of offenders) {
  console.error(
    `  ${o.file}: ${o.kind === "type" ? "import type" : "import"} fra "${o.mod}" gjentatt på linje ${o.lines.join(", ")}`,
  );
}
console.error(
  "\nSlå sammen til ett enkelt import-statement per (modul, type/verdi).",
);
process.exit(1);
