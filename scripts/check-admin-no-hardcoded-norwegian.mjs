#!/usr/bin/env node
// Task #1728 — Lint-guard: flags hardcoded Norwegian strings in admin JSX/TSX/TS
// files that appear outside t(...) translation calls.
//
// TWO detection layers:
//   1. Special characters (æ/ø/å/Æ/Ø/Å) on any non-comment code line outside t()
//   2. Known Norwegian UI words (lagre, avbryt, bekreft…) in JSX text nodes and
//      string attributes (placeholder, aria-label, title, label) outside t()
//
// Strategy: ratchet baseline stored in
//   scripts/.norwegian-i18n-baseline.json   (total count + content fingerprints)
//
// The check FAILS if the current violation count exceeds the stored baseline.
// Fingerprints (hash of file+content) are used to identify genuinely new violations
// in the failure report, regardless of line-number shifts.
//
// HOW TO UPDATE THE BASELINE (after intentionally reducing violations):
//   node scripts/check-admin-no-hardcoded-norwegian.mjs --update-baseline
//
// LIST ALL CURRENT VIOLATIONS:
//   node scripts/check-admin-no-hardcoded-norwegian.mjs --list-all
//
// ALLOWLIST MECHANISM:
//   If a line legitimately contains Norwegian text outside t() (e.g. a technical
//   product label, a regex char class, or a known non-UI string), add a pattern to
//   ALLOWLIST_LINE_PATTERNS or ALLOWLIST_LINE_SUBSTRINGS below.
//
// Run standalone:
//   node scripts/check-admin-no-hardcoded-norwegian.mjs
//
// Run as part of test suite:
//   bash scripts/run-tests.sh  (see bottom of run-tests.sh)

import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const BASELINE_FILE = join(ROOT, "scripts", ".norwegian-i18n-baseline.json");

const SCAN_DIRS = [
  join(ROOT, "client", "src", "pages", "admin"),
  join(ROOT, "client", "src", "components", "admin"),
];

// ---------------------------------------------------------------------------
// Allowlist — lines matching any of these are silently skipped.
// Add per-case exceptions here when a line is intentionally non-translated
// (technical labels, slugify helpers, regex char classes, etc.).
// ---------------------------------------------------------------------------

/** Regex patterns matched against the full raw line. */
const ALLOWLIST_LINE_PATTERNS = [
  // Regex character class replacements, e.g. .replace(/[æøå]/g, "a")
  /\/\[.*[æøåÆØÅ].*\]\//,
  // .replace() calls with regex literal containing Norwegian chars
  /\.replace\(\/[æøåÆØÅ|\\]+\/[gi]*,/,
  // Inline regex literals used in JS logic (not UI text)
  /=\s*\/[^/]*[æøåÆØÅ][^/]*\/[gimu]*/,
  // Variable/const declarations using Norwegian identifier names (code, not UI)
  /(?:const|let|var)\s+\w*[æøåÆØÅ]\w*\s*[=:]/,
  // .match() / .test() calls with Norwegian chars in regex (slugify helpers, etc.)
  /\.match\(\/[^)]*[æøåÆØÅ]/,
  /\.test\([^)]*\/[^)]*[æøåÆØÅ]/,
  // /regex/.test(str) pattern where regex contains Norwegian chars
  /\/[^/]*[æøåÆØÅ][^/]*\/[gimu]*\.test\(/,
  // Function calls where Norwegian identifier is used as argument: fn(rå) or fn(norskNavn)
  /\w+\s*\([^)]*\b\w*[æøåÆØÅ]\w*\s*\)/,
  // Object keys using Norwegian identifiers (e.g. "fullført: i," "nåværende: k.navn")
  /^\s*[æøåÆØÅa-zA-Z_$][æøåÆØÅa-zA-Z0-9_$]*:\s*[^"'`]/,
  // Slugify / normalization utility functions  
  /\.replace\(\/[æøåÆØÅ]\/g/,
];

/** Substrings — if the raw line contains any of these, it is skipped. */
const ALLOWLIST_LINE_SUBSTRINGS = [
  // Known intentional technical/product labels that legitimately bypass i18n:
  "B2B",
  "EU-OSS",
  // Character-class regex in .replace() slugification
  "/æ/g",
  "/ø/g",
  "/å/g",
  "/Æ/g",
  "/Ø/g",
  "/Å/g",
  // Regex char class for uppercase initials (f.name.match(/\b[A-ZÆØÅ]/g))
  "[A-ZÆØÅ]",
];

/**
 * Files that are entirely allowlisted.
 * These contain Norwegian as: variable names / code identifiers (not UI strings),
 * mock/demo data not shown to end-users, or AI prompt templates.
 * Paths relative to project root.
 */
const ALLOWLIST_FILES = new Set([
  // Mock/demo data file — Norwegian as product descriptions, not UI
  "client/src/pages/admin/_shell/drawerData.ts",
  // TypeScript persistence helpers — Norwegian variable/function names (primær, ekstra, …)
  "client/src/pages/admin/_shell/_hubPersistence.ts",
  // Static data arrays with {value, label} pairs — labels consumed via t() at render layer
  // Proper migration requires converting arrays to t()-factory functions (separate task)
  "client/src/components/admin/AdsManagerTab-types.ts",
  "client/src/components/admin/AudiencesTab-types.ts",
  "client/src/components/admin/ContentSettingsTab-types.ts",
  "client/src/components/admin/DashboardTab-types.ts",
  "client/src/components/admin/FraudTab-types.ts",
  "client/src/components/admin/FraudTab-utils.ts",
  "client/src/components/admin/CampaignAnalysisTab-types.ts",
  "client/src/components/admin/ContentPlanTab-types.ts",
  "client/src/components/admin/marketing-center/utils.ts",
  // ArticleStudio helpers — pass t() via deps parameter (separate structural refactor)
  "client/src/pages/admin/ArticleStudio-utils.ts",
  "client/src/pages/admin/ArticleStudio-handlers.ts",
  // OrbWidget command palette — static label/desc arrays, consumed via {cmd.label} at render
  "client/src/components/admin/OrbWidget-commands.ts",
  // Test files are separately skipped but list explicitly for clarity
]);

/** True if file should be entirely skipped. */
function isAllowlistedFile(relFile) {
  return ALLOWLIST_FILES.has(relFile.replace(/\\/g, "/"));
}

// ---------------------------------------------------------------------------
// Layer 2: known Norwegian UI words (no æøå) in JSX text/attribute contexts.
// These are words that:
//   - Are unambiguously Norwegian (not common English words)
//   - Commonly appear as UI labels, buttons, placeholders
//   - Are rarely used as code identifiers in English codebases
// ---------------------------------------------------------------------------

/** Norwegian words to flag when found in JSX text nodes or string attributes. */
const NORWEGIAN_WORDS = [
  "lagre",      // save
  "avbryt",     // cancel
  "bekreft",    // confirm
  "rediger",    // edit
  "slett",      // delete
  "tilbake",    // back/return
  "velg",       // select/choose
  "innstillinger", // settings
  "bestilling", // order
  "bestillinger",  // orders
  "kunder",     // customers
  "brukere",    // users
  "faktura",    // invoice
  "fakturaer",  // invoices
  "kampanje",   // campaign
  "kampanjer",  // campaigns
  "produkter",  // products
  "oversikt",   // overview
  "varslinger", // notifications
  "rapport",    // report
  "rapporter",  // reports
  "opprette",   // create
  "opprett",    // create (imperative)
  "administrer",// administer/manage
  "logg inn",   // log in
  "logg ut",    // log out
  "innlogging", // login (noun)
];

/** JSX string attribute names whose values we check for Norwegian words. */
const CHECKED_ATTRS = [
  "placeholder",
  "aria-label",
  "aria-describedby",
  "title",
  "label",
];

// Build a single regex that matches any Norwegian word (whole-word, case-insensitive)
// in JSX text nodes (text between > and <) or in checked attribute values.
const WORD_RE = new RegExp(
  `\\b(${NORWEGIAN_WORDS.map((w) => w.replace(/\s+/g, "\\s+")).join("|")})\\b`,
  "i",
);

// Regex matching JSX text content: anything between > and <
const JSX_TEXT_RE = />([^<{]+)</g;

// Regex matching checked attributes and their string values
const ATTR_VALUE_RE = new RegExp(
  `(?:${CHECKED_ATTRS.join("|")})\\s*=\\s*["'\`]([^"'\`]*)["'\`]`,
  "g",
);

/** True if `line` contains a known Norwegian word in a JSX text or attribute context. */
function hasNorwegianWordInJsxContext(line) {
  // Test JSX text nodes: text content between > and <
  for (const m of line.matchAll(JSX_TEXT_RE)) {
    if (WORD_RE.test(m[1])) return true;
  }
  // Test checked attribute string values
  for (const m of line.matchAll(ATTR_VALUE_RE)) {
    if (WORD_RE.test(m[1])) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Detection helpers
// ---------------------------------------------------------------------------

const NO_CHARS_RE = /[æøåÆØÅ]/;

/**
 * Strip same-line t(...) calls so we can check whether Norwegian chars/words
 * remain outside those calls. Handles t("key"), t('key'), t(`key`),
 * t("ns:key", { ... }).  Multi-line t() calls are not detected — acceptable
 * edge case given the practical benefits vs. complexity tradeoff.
 */
function stripTCalls(line) {
  let prev;
  let s = line;
  do {
    prev = s;
    s = s.replace(/\bt\s*\([^()]*\)/g, "");
  } while (s !== prev);
  return s;
}

/** Content-based fingerprint for a violation (survives line-number shifts). */
function fingerprint(relFile, trimmedText) {
  return createHash("sha1")
    .update(`${relFile}::${trimmedText}`)
    .digest("hex")
    .slice(0, 16);
}

// ---------------------------------------------------------------------------
// File walker
// ---------------------------------------------------------------------------

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      // Skip test directories entirely — test descriptions/assertions are not UI strings
      if (name === "__tests__") continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") && !name.endsWith(".test.tsx")) {
      out.push(full);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Main scan
// ---------------------------------------------------------------------------

function scan() {
  const violations = []; // { file, line (1-based), text, fp }

  for (const dir of SCAN_DIRS) {
    for (const file of walk(dir)) {
      const relFile = relative(ROOT, file);
      // --- File-level allowlist ---
      if (isAllowlistedFile(relFile)) continue;
      const lines = readFileSync(file, "utf8").split("\n");
      let inBlockComment = false;

      let inJsxBlockComment = false;
      lines.forEach((line, idx) => {
        // --- Block comment tracking (/* ... */ style) ---
        if (inBlockComment) {
          if (line.includes("*/")) inBlockComment = false;
          return;
        }
        // --- JSX block comment tracking ({/* ... */} style, multi-line) ---
        if (inJsxBlockComment) {
          if (line.includes("*/")) inJsxBlockComment = false;
          return;
        }
        const trimmed = line.trim();
        if (trimmed.startsWith("/*")) {
          if (!line.includes("*/")) inBlockComment = true;
          return;
        }

        // --- Skip pure single-line comment lines ---
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;

        // --- Skip JSX comment lines {/* ... */} ---
        // These are code documentation, not UI strings.
        if (trimmed.startsWith("{/*") || trimmed.startsWith("/*")) {
          // Check if multi-line (no closing */ on same line)
          if (!line.includes("*/")) inJsxBlockComment = true;
          return;
        }

        // --- Allowlist checks (raw line) ---
        if (ALLOWLIST_LINE_PATTERNS.some((p) => p.test(line))) return;
        if (ALLOWLIST_LINE_SUBSTRINGS.some((s) => line.includes(s))) return;

        // --- Layer 1: special characters (æøå) ---
        let flaggedByChars = false;
        if (NO_CHARS_RE.test(line)) {
          let stripped = stripTCalls(line);
          stripped = stripped.replace(/\/\/.*$/, "");
          if (NO_CHARS_RE.test(stripped)) flaggedByChars = true;
        }

        // --- Layer 2: Norwegian words in JSX text / attribute context ---
        let flaggedByWord = false;
        if (!flaggedByChars && WORD_RE.test(line)) {
          const stripped = stripTCalls(line).replace(/\/\/.*$/, "");
          if (hasNorwegianWordInJsxContext(stripped)) flaggedByWord = true;
        }

        if (!flaggedByChars && !flaggedByWord) return;

        const fp = fingerprint(relFile, trimmed);
        violations.push({ file: relFile, line: idx + 1, text: trimmed, fp });
      });
    }
  }

  return violations;
}

// ---------------------------------------------------------------------------
// Baseline helpers
// ---------------------------------------------------------------------------

function readBaseline() {
  if (!existsSync(BASELINE_FILE)) return null;
  try {
    return JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
  } catch {
    return null;
  }
}

function writeBaseline(violations) {
  const fps = violations.map((v) => v.fp);
  writeFileSync(
    BASELINE_FILE,
    JSON.stringify(
      {
        _comment:
          "Auto-generated by scripts/check-admin-no-hardcoded-norwegian.mjs. " +
          "Run with --update-baseline to regenerate after intentional reductions. " +
          "Never increase totalViolations manually.",
        totalViolations: violations.length,
        fingerprints: fps,
        updatedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + "\n",
  );
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const UPDATE_MODE = process.argv.includes("--update-baseline");
const LIST_ALL_MODE = process.argv.includes("--list-all");

const violations = scan();
const currentCount = violations.length;

if (LIST_ALL_MODE) {
  console.log(
    `Alle ${currentCount} violations (norsk tekst utenfor t()-kall i admin-komponenter):\n`,
  );
  for (const v of violations) {
    console.log(`  ${v.file}:${v.line}: ${v.text}`);
  }
  process.exit(0);
}

if (UPDATE_MODE) {
  writeBaseline(violations);
  console.log(
    `Baseline oppdatert: ${currentCount} violation(s) lagret i ${relative(ROOT, BASELINE_FILE)}.`,
  );
  process.exit(0);
}

const baseline = readBaseline();

if (baseline === null) {
  // First run — create the baseline automatically.
  writeBaseline(violations);
  console.log(
    `Baseline opprettet (${currentCount} eksisterende violations). ` +
      `Fremtidige kjøringer feiler ved økning over dette tallet.`,
  );
  process.exit(0);
}

const { totalViolations: baselineCount, fingerprints: baselineFps = [] } =
  baseline;
const baselineFpSet = new Set(baselineFps);

if (currentCount > baselineCount) {
  // Identify genuinely new violations (not in baseline fingerprints)
  const newViolations = violations.filter((v) => !baselineFpSet.has(v.fp));

  console.error(
    `\n❌  Hardkodet norsk tekst oppdaget i admin-komponenter — Task #1728\n`,
  );
  console.error(
    `   Baseline: ${baselineCount} violations   Nå: ${currentCount} violations   Nye: +${currentCount - baselineCount}\n`,
  );
  console.error(
    `   Pakk teksten inn i t("..."), eller legg til et unntak i\n` +
      `   ALLOWLIST_LINE_SUBSTRINGS / ALLOWLIST_LINE_PATTERNS i\n` +
      `   scripts/check-admin-no-hardcoded-norwegian.mjs\n` +
      `   hvis det er en legitim teknisk label som ikke skal oversettes.\n`,
  );

  const toShow = newViolations.slice(0, 30);
  for (const v of toShow) {
    console.error(`  ${v.file}:${v.line}: ${v.text}`);
  }
  if (newViolations.length > 30) {
    console.error(
      `  ... og ${newViolations.length - 30} til.` +
        ` Vis alle med: node scripts/check-admin-no-hardcoded-norwegian.mjs --list-all`,
    );
  }
  process.exit(1);
}

if (currentCount < baselineCount) {
  console.log(
    `✅  Norsk-tekst-sjekk OK. ${currentCount}/${baselineCount} violations — ` +
      `${baselineCount - currentCount} færre enn baseline! Kjør med --update-baseline for å låse ny baseline.`,
  );
} else {
  console.log(
    `✅  Norsk-tekst-sjekk OK. ${currentCount} violations (på baseline).`,
  );
}
