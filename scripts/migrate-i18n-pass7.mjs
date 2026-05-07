#!/usr/bin/env node
/**
 * Pass 7 — Template literal single-string migration
 * Handles:
 *   1. Lines that are pure template literal strings (continuation of ternaries)
 *      ? `Norsk tekst` or : `Norsk tekst` — convert to t("ns:key")
 *   2. Template literals with single ${var} interpolation: `Norsk ${var} tekst`
 *   3. Template literals where entire string is Norwegian (no interpolation)
 *   4. subtitle/sub/card title attributes with Norwegian string values
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, basename } from "node:path";
import { createHash } from "node:crypto";

const ROOT = new URL("..", import.meta.url).pathname;
const NB_JSON = join(ROOT, "client/src/i18n/locales/nb.json");
const EN_JSON = join(ROOT, "client/src/i18n/locales/en.json");
const DRY_RUN = process.argv.includes("--dry-run");
const FILE_FILTER = process.argv.find(a => a.startsWith("--file="))?.slice(7);

let nbJson = JSON.parse(readFileSync(NB_JSON, "utf8"));
let enJson = JSON.parse(readFileSync(EN_JSON, "utf8"));

const KEY_COUNT = new Map();
for (const [ns, keys] of Object.entries(nbJson)) {
  const m = new Map();
  for (const [k, v] of Object.entries(keys)) { if (typeof v === "string") m.set(k, v); }
  KEY_COUNT.set(ns, m);
}

function slugify(text) {
  const s = text.trim()
    .replace(/[æÆ]/g, "ae").replace(/[øØ]/g, "oe").replace(/[åÅ]/g, "aa")
    .replace(/[«»—–←→↓↑!?.,:;…·()\[\]]/g, " ").replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!s.length) return "k" + createHash("sha1").update(text).digest("hex").slice(0, 6);
  return s.map((w, i) => i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase()).join("").slice(0, 50);
}

function addT(ns, norText) {
  const nsMap = KEY_COUNT.get(ns) || new Map();
  for (const [k, v] of nsMap) { if (v === norText) return k; }
  let key = slugify(norText);
  let sfx = 2;
  while (nsMap.has(key) && nsMap.get(key) !== norText) key = slugify(norText) + sfx++;
  nsMap.set(key, norText);
  KEY_COUNT.set(ns, nsMap);
  if (!nbJson[ns]) nbJson[ns] = {};
  nbJson[ns][key] = norText;
  if (!enJson[ns]) enJson[ns] = {};
  if (!enJson[ns][key]) enJson[ns][key] = norText;
  return key;
}

const HAS_NOR = /[æøåÆØÅ]/;
const NOR_WORDS = /\b(lagre|avbryt|bekreft|slett|tilbake|velg|oversikt|innstillinger|bestilling|kunder|brukere|faktura|kampanje|produkter|varslinger|rapport|rapporter|opprette|opprett|administrer|kjøring|feil|aktive|nøkler|sortert)\b/i;
function hasNor(t) { return HAS_NOR.test(t) || NOR_WORDS.test(t); }

function getNamespace(fp) {
  const name = basename(fp, ".tsx");
  return name[0].toLowerCase() + name.slice(1).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { if (name === "__tests__") continue; out.push(...walk(full)); }
    else if (/\.tsx$/.test(name) && !name.endsWith(".test.tsx")) out.push(full);
  }
  return out;
}

const SCAN_DIRS = [
  join(ROOT, "client/src/pages/admin"),
  join(ROOT, "client/src/components/admin"),
];

function needsImport(content) {
  return !content.includes("useTranslation") && !content.includes("from 'react-i18next'") && !content.includes('from "react-i18next"');
}
function addImport(content) {
  const matches = [...content.matchAll(/^import\s+.+from\s+['"][^'"]+['"]\s*;?\s*$/gm)];
  if (!matches.length) return `import { useTranslation } from "react-i18next";\n` + content;
  const last = matches[matches.length - 1];
  const pos = last.index + last[0].length;
  return content.slice(0, pos) + `\nimport { useTranslation } from "react-i18next";` + content.slice(pos);
}

function processFile(fp) {
  const rel = relative(ROOT, fp);
  if (FILE_FILTER && !rel.includes(FILE_FILTER)) return 0;
  const ns = getNamespace(fp);
  const orig = readFileSync(fp, "utf8");
  const lines = orig.split("\n");
  let changed = 0;
  let inBlockComment = false, inJsxBlock = false;
  const out = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const trimmed = line.trim();

    if (inBlockComment) { if (line.includes("*/")) inBlockComment = false; out.push(line); continue; }
    if (inJsxBlock) { if (line.includes("*/")) inJsxBlock = false; out.push(line); continue; }
    if (trimmed.startsWith("/*") && !line.includes("*/")) { inBlockComment = true; out.push(line); continue; }
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) { out.push(line); continue; }
    if ((trimmed.startsWith("{/*") || trimmed.startsWith("/*")) && !line.includes("*/")) { inJsxBlock = true; out.push(line); continue; }

    if (!hasNor(line)) { out.push(line); continue; }

    // Skip allowlisted patterns
    if (
      /\/\[.*[æøåÆØÅ].*\]\//.test(line) ||
      /\.replace\(\/[æøåÆØÅ]\/g/.test(line) ||
      line.includes("/æ/g") || line.includes("/ø/g") || line.includes("/å/g") ||
      line.includes("[A-ZÆØÅ]") ||
      /\/[^/]*[æøåÆØÅ][^/]*\/[gimu]*\.test\(/.test(line) ||
      /(?:const|let|var)\s+\w*[æøåÆØÅ]\w*\s*[=:]/.test(line)
    ) { out.push(line); continue; }

    let transformed = line;

    // ── Pattern A: template literal with ZERO interpolation — pure Norwegian string ─────
    // Patterns: `Norwegian text`, or `Norwegian text${...}` handled separately
    {
      // Pure template literal (no interpolation) assigned or used in ternary
      const re = /([?:,\s({=])\s*`([^`$\n]+[æøåÆØÅ][^`$\n]*)`/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const txt = m[2];
        if (txt.includes("${") || txt.trim().length < 2) continue;
        const key = addT(ns, txt.trim());
        const full = m[0];
        const replacement = `${m[1]} t("${ns}:${key}")`;
        if (tmp.includes(full)) { tmp = tmp.replace(full, replacement); any = true; changed++; }
      }
      if (any) transformed = tmp;
    }

    // ── Pattern B: template literal with single interpolation ─────────────────────────
    // `Norwegian ${var} text` or `${var} Norwegian text`
    {
      const re = /([?:,\s({=])\s*`([^`\n]*[æøåÆØÅ][^`\n]*)\${([^}]+)}([^`\n]*)`/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const prefix = m[2];  // text before ${
        const varExpr = m[3]; // expression inside ${}
        const suffix = m[4];  // text after }
        const fullTmpl = m[0];
        // Validate: total Norwegian chars in text parts
        if (!hasNor(prefix + suffix)) continue;
        const varName = varExpr.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 20) || "value";
        const norText = `${prefix}{{${varName}}}${suffix}`;
        const key = addT(ns, norText.trim());
        const replacement = `${m[1]} t("${ns}:${key}", { ${varName}: ${varExpr} })`;
        if (tmp.includes(fullTmpl)) { tmp = tmp.replace(fullTmpl, replacement); any = true; changed++; }
      }
      if (any) transformed = tmp;
    }

    // ── Pattern C: Card/KpiCard subtitle/sub/pageTitle with Norwegian string in ternary ─
    // subtitle={condition ? "Norsk tekst" : other} → handled by previous passes
    // Remaining: subtitle={`${var} norsk`} → subtitle={t("ns:k", {var})}
    // Already handled in pass 5+6. Skip here.

    // ── Pattern D: pure "Norwegian string" remaining in JSX ──────────────────────────
    if (!line.includes("${")) {
      const re = /"([^"\\]{2,}[æøåÆØÅ][^"\\]{0,})"/g;
      let m, tmp = transformed;
      const reps = [];
      while ((m = re.exec(line)) !== null) {
        const txt = m[1];
        if (txt.includes("${") || txt.includes("<") || txt.startsWith("http") || txt.startsWith("/") || txt.trim().length < 2) continue;
        reps.push({ full: m[0], text: txt, index: m.index });
      }
      for (const r of reps.reverse()) {
        const key = addT(ns, r.text.trim());
        tmp = tmp.slice(0, r.index) + `t("${ns}:${key}")` + tmp.slice(r.index + r.full.length);
        changed++;
      }
      transformed = tmp;
    }

    out.push(transformed);
  }

  if (changed === 0) return 0;
  let newContent = out.join("\n");
  if (newContent.includes('t("') && needsImport(newContent)) newContent = addImport(newContent);
  if (!DRY_RUN) writeFileSync(fp, newContent, "utf8");
  console.log(`[${DRY_RUN ? "DRY" : "OK"}] ${rel}: ${changed} changes`);
  return changed;
}

let totalFiles = 0, totalChanges = 0;
for (const dir of SCAN_DIRS) {
  for (const file of walk(dir)) {
    const c = processFile(file);
    if (c > 0) { totalFiles++; totalChanges += c; }
  }
}
if (!DRY_RUN) {
  writeFileSync(NB_JSON, JSON.stringify(nbJson, null, 2) + "\n", "utf8");
  writeFileSync(EN_JSON, JSON.stringify(enJson, null, 2) + "\n", "utf8");
}
console.log(`\nTotal: ${totalChanges} transformations across ${totalFiles} files.`);
