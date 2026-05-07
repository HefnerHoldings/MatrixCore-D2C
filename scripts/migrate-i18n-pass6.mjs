#!/usr/bin/env node
/**
 * Pass 6 — Comprehensive JSX text + template literal migration
 * Handles patterns that pass 1-5 missed:
 * 1. <option value="x">Norwegian text</option>
 * 2. <span>Norwegian text</span> and similar simple JSX wrappers
 * 3. Plain JSX text on its own line (continuation of multi-line JSX)
 * 4. template literals where the whole string is Norwegian: `Norwegian ${var} text`
 * 5. JSX attributes: subtitle={`Norwegian ${var}`} → subtitle={t("ns:k", {var})}
 * 6. Mixed text: {cnt} norsk tekst → handled by manually wrapping the text part
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, basename } from "node:path";
import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const NB_JSON = join(ROOT, "client/src/i18n/locales/nb.json");
const EN_JSON = join(ROOT, "client/src/i18n/locales/en.json");
const DRY_RUN = process.argv.includes("--dry-run");
const FILE_FILTER = process.argv.find(a => a.startsWith("--file="))?.slice(7);

let nbJson = JSON.parse(readFileSync(NB_JSON, "utf8"));
let enJson = JSON.parse(readFileSync(EN_JSON, "utf8"));

const KEY_COUNT = new Map();
// Pre-populate KEY_COUNT from existing nbJson
for (const [ns, keys] of Object.entries(nbJson)) {
  const m = new Map();
  for (const [k, v] of Object.entries(keys)) {
    if (typeof v === "string") m.set(k, v);
  }
  KEY_COUNT.set(ns, m);
}

function slugify(text) {
  return text.trim()
    .replace(/[æÆ]/g, "ae").replace(/[øØ]/g, "oe").replace(/[åÅ]/g, "aa")
    .replace(/[«»—–←→↓↑→!?.,:;…]/g, " ").replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim().split(/\s+/).filter(Boolean).slice(0, 5)
    .map((w, i) => i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join("") || ("k" + createHash("sha1").update(text).digest("hex").slice(0, 6));
}

function addTranslation(ns, norText) {
  const nsMap = KEY_COUNT.get(ns) || new Map();
  // Check for existing key with same value
  for (const [k, v] of nsMap) {
    if (v === norText) return k;
  }
  let key = slugify(norText).slice(0, 50);
  let sfx = 2;
  while (nsMap.has(key) && nsMap.get(key) !== norText) key = slugify(norText).slice(0, 48) + sfx++;
  nsMap.set(key, norText);
  KEY_COUNT.set(ns, nsMap);
  if (!nbJson[ns]) nbJson[ns] = {};
  nbJson[ns][key] = norText;
  if (!enJson[ns]) enJson[ns] = {};
  if (!enJson[ns][key]) enJson[ns][key] = norText; // fallback same text until manual translation
  return key;
}

const NO_CHARS_RE = /[æøåÆØÅ]/;
const NOR_WORDS_RE = /\b(lagre|avbryt|bekreft|slett|tilbake|velg|oversikt|innstillinger|bestilling|bestillinger|kunder|brukere|faktura|fakturaer|kampanje|kampanjer|produkter|varslinger|rapport|rapporter|opprette|opprett|administrer)\b/i;

function hasNorwegian(text) {
  return NO_CHARS_RE.test(text) || NOR_WORDS_RE.test(text);
}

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

function processFile(fp) {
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
    if (trimmed.startsWith("/*") || trimmed.startsWith("//") || trimmed.startsWith("*")) { out.push(line); continue; }
    if (trimmed.startsWith("{/*") || trimmed.startsWith("/*")) {
      if (!line.includes("*/")) inJsxBlock = true;
      out.push(line); continue;
    }
    // Skip allowlisted patterns
    if (
      /\/\[.*[æøåÆØÅ].*\]\//.test(line) ||
      /\.replace\(\/[æøåÆØÅ]\/g/.test(line) ||
      /\[A-Z[ÆØÅ]/.test(line) ||
      /\(const|let|var\)\s+\w*[æøåÆØÅ]/.test(line) ||
      line.includes("/æ/g") || line.includes("/ø/g") || line.includes("/å/g") ||
      line.includes("[A-ZÆØÅ]")
    ) { out.push(line); continue; }

    if (!hasNorwegian(line)) { out.push(line); continue; }

    let transformed = line;

    // ── Pattern A: <option value="x">Norwegian text</option> ──────────────────
    {
      const re = /<option([^>]*)>((?:[^<])+)<\/option>/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const txt = m[2].trim();
        if (!hasNorwegian(txt) || txt.startsWith("t(")) continue;
        const key = addTranslation(ns, txt);
        tmp = tmp.replace(`>${m[2]}<\/option>`, `>{t("${ns}:${key}")}<\/option>`);
        any = true; changed++;
      }
      if (any) transformed = tmp;
    }

    // ── Pattern B: <th ...>Norwegian text</th>, <td>, <strong>, <em> etc ──────
    {
      const tags = ["th", "td", "strong", "em", "small", "p", "h1", "h2", "h3", "h4", "span", "div", "label", "li", "button"];
      for (const tag of tags) {
        const re = new RegExp(`<${tag}([^>]*)>([^<{\\$]+)<\\/${tag}>`, "g");
        let m, tmp = transformed, any = false;
        while ((m = re.exec(line)) !== null) {
          const txt = m[2].trim();
          if (!hasNorwegian(txt) || txt.startsWith("t(") || txt.length < 2) continue;
          const key = addTranslation(ns, txt);
          const replacement = `<${tag}${m[1]}>{t("${ns}:${key}")}<\/${tag}>`;
          if (tmp.includes(m[0])) { tmp = tmp.replace(m[0], replacement); any = true; changed++; }
        }
        if (any) transformed = tmp;
      }
    }

    // ── Pattern C: Plain string literals (double-quoted) ─────────────────────
    if (!line.includes("${")) {
      const re = /"([^"\\]{2,}[æøåÆØÅ][^"\\]{0,})"/g;
      let m, tmp = transformed, any = false, lastIdx = 0;
      const reps = [];
      while ((m = re.exec(line)) !== null) {
        const txt = m[1];
        if (txt.includes("${") || txt.includes("<") || txt.startsWith("http") || txt.startsWith("/") || txt.startsWith(".") || txt.startsWith("#")) continue;
        if (txt.trim().length < 2) continue;
        reps.push({ full: m[0], text: txt, index: m.index });
      }
      if (reps.length) {
        for (const r of reps.reverse()) {
          const key = addTranslation(ns, r.text);
          tmp = tmp.slice(0, r.index) + `t("${ns}:${key}")` + tmp.slice(r.index + r.full.length);
          changed++;
        }
        transformed = tmp;
      }
    }

    // ── Pattern D: JSX text content >"Norwegian text"< or plain text lines ────
    if (!line.includes("${")) {
      // Multi-match: >{text}</tag> patterns
      const re = />([ \t]*)([^<{}\n$]{3,}[æøåÆØÅ][^<{}\n$]*)([ \t]*)</g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const txt = m[2].trim();
        if (!txt || txt.startsWith("t(") || txt.startsWith("{") || txt.length < 2) continue;
        if (txt.includes("${") || txt.includes('"') || txt.includes("'")) continue;
        const key = addTranslation(ns, txt);
        const replacement = `>${m[1]}{t("${ns}:${key}")}${m[3]}<`;
        if (tmp.includes(m[0])) { tmp = tmp.replace(m[0], replacement); any = true; changed++; }
      }
      if (any) transformed = tmp;
    }

    // ── Pattern E: subtitle/sub/text= with template literal ${var} ──────────────
    {
      const attrRe = /\b(subtitle|sub|text)\s*=\s*\{`([^`]*[æøåÆØÅ][^`]*)`\}/g;
      let m, tmp = transformed, any = false;
      while ((m = attrRe.exec(line)) !== null) {
        const attr = m[1];
        const tmplStr = m[2];
        // Extract interpolations
        const vars = [...tmplStr.matchAll(/\$\{([^}]+)\}/g)];
        if (vars.length === 0) {
          // No interpolation - simple string
          const key = addTranslation(ns, tmplStr);
          tmp = tmp.replace(m[0], `${attr}={t("${ns}:${key}")}`);
          any = true; changed++;
        } else if (vars.length === 1) {
          const varExpr = vars[0][1];
          const varName = varExpr.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 20) || "value";
          const norText = tmplStr.replace(/\$\{[^}]+\}/g, `{{${varName}}}`);
          const key = addTranslation(ns, norText);
          tmp = tmp.replace(m[0], `${attr}={t("${ns}:${key}", { ${varName}: ${varExpr} })}`);
          any = true; changed++;
        }
        // Multi-var cases too complex for automated migration
      }
      if (any) transformed = tmp;
    }

    // ── Pattern F: ternary string assignments `"norsk"` or `"norsk"` ──────────
    if (!line.includes("${")) {
      // Single-quoted strings
      const re = /'([^'\\]{2,}[æøåÆØÅ][^'\\]{0,})'/g;
      let m, tmp = transformed, any = false;
      const reps = [];
      while ((m = re.exec(line)) !== null) {
        const txt = m[1];
        if (txt.includes("<") || txt.startsWith("http") || txt.startsWith("/") || txt.includes("${")) continue;
        if (txt.trim().length < 2) continue;
        reps.push({ full: m[0], text: txt, index: m.index });
      }
      if (reps.length) {
        for (const r of reps.reverse()) {
          const key = addTranslation(ns, r.text);
          tmp = tmp.slice(0, r.index) + `t("${ns}:${key}")` + tmp.slice(r.index + r.full.length);
          changed++;
        }
        if (tmp !== transformed) { transformed = tmp; any = true; }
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
