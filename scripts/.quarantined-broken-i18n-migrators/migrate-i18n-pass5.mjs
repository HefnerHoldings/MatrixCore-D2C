#!/usr/bin/env node
/**
 * Pass 5 — template literal migration and remaining code string patterns
 * Handles:
 * 1. aria-label={`Norwegian text ${var}`} → aria-label={t("ns:key", { var })}
 * 2. title={`Norwegian text ${var}`} → title={t("ns:key", { var })}
 * 3. Simple toast with template literal description
 * 4. Remaining JSX mixed content lines (text + JSX elements on same line)
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, basename } from "node:path";
import { createHash } from "node:crypto";

const ROOT = new URL("..", import.meta.url).pathname;
const NB_JSON = join(ROOT, "client/src/i18n/locales/nb.json");
const EN_JSON = join(ROOT, "client/src/i18n/locales/en.json");
const DRY_RUN = process.argv.includes("--dry-run");
const FILE_FILTER = process.argv.find(a => a.startsWith("--file="))?.slice(7);

let nbJson = JSON.parse(readFileSync(NB_JSON, "utf8"));
let enJson = JSON.parse(readFileSync(EN_JSON, "utf8"));

const NB_EN = {
  "Åpne detaljer for": "Open details for",
  "Åpne handlinger for": "Open actions for",
  "Åpne risiko-detaljer for": "Open risk details for",
  "Åpne anmeldelse fra": "Open review from",
  "Bytt side eller butikk — nå:": "Switch site or store — current:",
  "Bytt miljø — nå:": "Switch environment — current:",
};

function translateToEn(text) {
  return NB_EN[text] || NB_EN[text.trim()] || text;
}

function makeKey(text) {
  const norm = text.trim()
    .replace(/[æÆ]/g, "ae").replace(/[øØ]/g, "oe").replace(/[åÅ]/g, "aa")
    .replace(/[«»—–←→]/g, " ").replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim().split(/\s+/).filter(Boolean).slice(0, 5)
    .map((w, i) => i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join("");
  return (norm.slice(0, 40) || ("k" + createHash("sha1").update(text).digest("hex").slice(0, 6)));
}

const keyCount = new Map();
function addTranslation(ns, key, norText, enText) {
  const nsMap = keyCount.get(ns) || new Map();
  let finalKey = key;
  let sfx = 2;
  while (nsMap.has(finalKey) && nsMap.get(finalKey) !== norText) {
    finalKey = key + sfx++;
  }
  nsMap.set(finalKey, norText);
  keyCount.set(ns, nsMap);
  if (!nbJson[ns]) nbJson[ns] = {};
  nbJson[ns][finalKey] = norText;
  if (!enJson[ns]) enJson[ns] = {};
  if (!enJson[ns][finalKey]) enJson[ns][finalKey] = enText || translateToEn(norText);
  return finalKey;
}

for (const [ns, keys] of Object.entries(nbJson)) {
  const m = new Map();
  for (const [k, v] of Object.entries(keys)) {
    if (typeof v === "string") m.set(k, v);
  }
  keyCount.set(ns, m);
}

const NO_CHARS_RE = /[æøåÆØÅ]/;
const NOR_WORDS_RE = /\b(lagre|avbryt|bekreft|rediger|slett|tilbake|velg|bestilling|bestillinger|kunder|brukere|faktura|fakturaer|kampanje|kampanjer|produkter|oversikt|varslinger|rapport|rapporter|opprette|opprett|administrer|innstillinger)\b/i;
function hasNorwegian(text) {
  return NO_CHARS_RE.test(text) || NOR_WORDS_RE.test(text);
}

import { readdirSync, statSync } from "node:fs";
function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "__tests__") continue;
      out.push(...walk(full));
    } else if (/\.tsx$/.test(name) && !name.endsWith(".test.tsx")) {
      out.push(full);
    }
  }
  return out;
}

const SCAN_DIRS = [
  join(ROOT, "client/src/pages/admin"),
  join(ROOT, "client/src/components/admin"),
];

function getNamespace(fp) {
  const name = basename(fp, ".tsx");
  return name[0].toLowerCase() + name.slice(1).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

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

/**
 * Handle aria-label={\`Norwegian prefix ${var} suffix\`} patterns
 * Converts to: aria-label={t("ns:key", { var })}
 * where nb.json gets: "norKey": "Norwegian prefix {{var}} suffix"
 */
function handleAriaLabelTemplate(line, ns) {
  const re = /aria-label=\{`([^`$]*[æøåÆØÅ][^`$]*)\$\{([^}]+)\}([^`]*)`\}/g;
  let m;
  const replacements = [];
  while ((m = re.exec(line)) !== null) {
    const prefix = m[1];  // Norwegian prefix
    const varExpr = m[2]; // JS expression
    const suffix = m[3];  // optional suffix
    
    // Create a key with {{varName}} placeholder
    // Use a simplified var name for the key
    const varName = varExpr.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 15) || "value";
    const norText = `${prefix}{{${varName}}}${suffix}`;
    const enText = `${translateToEn(prefix.trim())} {{${varName}}}${suffix}`;
    const key = addTranslation(ns, makeKey(prefix.trim()), norText, enText);
    
    replacements.push({
      full: m[0],
      replacement: `aria-label={t("${ns}:${key}", { ${varName}: ${varExpr} })}`
    });
  }
  
  let result = line;
  for (const r of replacements.reverse()) {
    result = result.replace(r.full, r.replacement);
  }
  return { line: result, count: replacements.length };
}

/**
 * Handle title={\`Norwegian prefix ${var}\`} patterns
 */
function handleTitleTemplate(line, ns) {
  const re = /\btitle=\{`([^`$]*[æøåÆØÅ][^`$]*)\$\{([^}]+)\}([^`]*)`\}/g;
  let m;
  const replacements = [];
  while ((m = re.exec(line)) !== null) {
    const prefix = m[1];
    const varExpr = m[2];
    const suffix = m[3];
    const varName = varExpr.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 15) || "value";
    const norText = `${prefix}{{${varName}}}${suffix}`;
    const enText = `${translateToEn(prefix.trim())} {{${varName}}}${suffix}`;
    const key = addTranslation(ns, makeKey(prefix.trim()), norText, enText);
    replacements.push({
      full: m[0],
      replacement: `title={t("${ns}:${key}", { ${varName}: ${varExpr} })}`
    });
  }
  let result = line;
  for (const r of replacements.reverse()) result = result.replace(r.full, r.replacement);
  return { line: result, count: replacements.length };
}

function processFile(fp) {
  if (fp.includes("__tests__")) return 0;
  const rel = relative(ROOT, fp);
  if (FILE_FILTER && !rel.includes(FILE_FILTER)) return 0;

  const ns = getNamespace(fp);
  const orig = readFileSync(fp, "utf8");
  let lines = orig.split("\n");
  let changed = 0;
  let inBlockComment = false, inJsxBlock = false;
  const out = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const trimmed = line.trim();

    if (inBlockComment) { if (line.includes("*/")) inBlockComment = false; out.push(line); continue; }
    if (inJsxBlock) { if (line.includes("*/")) inJsxBlock = false; out.push(line); continue; }
    if (trimmed.startsWith("/*")) { if (!line.includes("*/")) inBlockComment = true; out.push(line); continue; }
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) { out.push(line); continue; }
    if (trimmed.startsWith("{/*") || trimmed.startsWith("/*")) {
      if (!line.includes("*/")) inJsxBlock = true;
      out.push(line); continue;
    }
    if (!hasNorwegian(line)) { out.push(line); continue; }

    let transformed = line;

    // ── Pattern A: aria-label with template literal ─────────────────────────
    if (line.includes("aria-label={`") && line.includes("${")) {
      const res = handleAriaLabelTemplate(transformed, ns);
      if (res.count > 0) { transformed = res.line; changed += res.count; }
    }

    // ── Pattern B: title with template literal ──────────────────────────────
    if (line.includes("title={`") && line.includes("${")) {
      const res = handleTitleTemplate(transformed, ns);
      if (res.count > 0) { transformed = res.line; changed += res.count; }
    }

    // ── Pattern C: Plain string literals ────────────────────────────────────
    if (!line.includes("${")) {
      const re = /"([^"\\]*(?:\\.[^"\\]*)*[æøåÆØÅ][^"\\]*)"/g;
      let m, temp = transformed;
      const reps = [];
      while ((m = re.exec(line)) !== null) {
        const txt = m[1];
        if (txt.includes("${") || txt.includes("<") || txt.startsWith("http") || txt.startsWith("/") || txt.trim().length < 2) continue;
        reps.push({ full: m[0], text: txt, index: m.index });
      }
      if (reps.length) {
        for (const r of reps.reverse()) {
          const key = addTranslation(ns, makeKey(r.text), r.text, undefined);
          temp = temp.slice(0, r.index) + `t("${ns}:${key}")` + temp.slice(r.index + r.full.length);
          changed++;
        }
        transformed = temp;
      }

      // JSX text
      const jsxRe = />([ \t]*)((?:[^<{}\n])*[æøåÆØÅ](?:[^<{}\n])*)([ \t]*)<\//g;
      let m2, temp2 = transformed, any = false;
      while ((m2 = jsxRe.exec(line)) !== null) {
        const txt = m2[2].trim();
        if (!txt || txt.includes("${") || txt.includes("{") || txt.length < 2 || txt.startsWith('t("')) continue;
        const key = addTranslation(ns, makeKey(txt), txt, undefined);
        temp2 = temp2.replace(m2[0], `>${m2[1]}{t("${ns}:${key}")}${m2[3]}</`);
        any = true; changed++;
      }
      if (any) transformed = temp2;

      // label/placeholder attrs
      const attrs = ["placeholder", "label", "title", "sub", "subtitle", "pageSubtitle", "pageTitle", "defaultValue", "text"];
      for (const attr of attrs) {
        if (transformed.includes(`${attr}={t(`)) continue;
        const attrRe = new RegExp(`\\b${attr}="([^"]*)"`, "g");
        let m3;
        while ((m3 = attrRe.exec(line)) !== null) {
          const val = m3[1];
          if (!hasNorwegian(val) || val.includes("${") || val.includes("{") || val.trim().length < 2) continue;
          const key = addTranslation(ns, makeKey(val), val, undefined);
          const old = `${attr}="${val}"`;
          const repl = `${attr}={t("${ns}:${key}")}`;
          if (transformed.includes(old)) { transformed = transformed.replace(old, repl); changed++; }
        }
      }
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
