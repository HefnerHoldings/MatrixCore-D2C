#!/usr/bin/env node
/**
 * Pass 9 — Hardest remaining patterns:
 * 1. Ternary template literal continuations: ? `${var} norwegian` or : `${var} norwegian`
 * 2. Multi-part JSX inline: `>Norwegian ({expr})</btn>` → `>{t("ns:k", {n: expr})}</btn>`
 * 3. Lone string JSX text lines (continuation): `Norwegian text` (no other JSX on line)
 * 4. Double-quoted strings in KpiCard label= / text= / value= that are Norwegian
 * 5. label: "Norwegian" in object array literals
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
    .replace(/[«»—–←→↓↑!?.,:;…·()\[\]{}'"\`|]/g, " ").replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!s.length) return "k" + createHash("sha1").update(text).digest("hex").slice(0, 6);
  return s.map((w, i) => i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase()).join("").slice(0, 50);
}

function addT(ns, norText) {
  const clean = norText.trim();
  if (!clean) return null;
  const nsMap = KEY_COUNT.get(ns) || new Map();
  for (const [k, v] of nsMap) { if (v === clean) return k; }
  let key = slugify(clean);
  if (!key) key = "k" + createHash("sha1").update(clean).digest("hex").slice(0, 6);
  let sfx = 2;
  while (nsMap.has(key) && nsMap.get(key) !== clean) key = slugify(clean) + sfx++;
  nsMap.set(key, clean);
  KEY_COUNT.set(ns, nsMap);
  if (!nbJson[ns]) nbJson[ns] = {};
  nbJson[ns][key] = clean;
  if (!enJson[ns]) enJson[ns] = {};
  if (!enJson[ns][key]) enJson[ns][key] = clean;
  return key;
}

const HAS_NOR = /[æøåÆØÅ]/;
const NOR_WORDS = /\b(lagre|avbryt|bekreft|slett|tilbake|velg|oversikt|innstillinger|bestilling|kunder|brukere|faktura|kampanje|produkter|varslinger|rapport|rapporter|opprette|opprett|administrer|kjøring|feil|aktive|nøkler|sortert|henter|laster|ingen|alle|ny|nye|sett|vis|sendt|sendes|feilet)\b/i;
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

const SCAN_DIRS = [join(ROOT, "client/src/pages/admin"), join(ROOT, "client/src/components/admin")];

function needsImport(content) {
  return !content.includes("useTranslation") && !content.includes("from 'react-i18next'") && !content.includes('from "react-i18next"');
}
function addImport(content) {
  const matches = [...content.matchAll(/^import\s+.+from\s+['"][^'"]+['"]\s*;?\s*$/gm)];
  if (!matches.length) return `import { useTranslation } from "react-i18next";\n` + content;
  const last = matches[matches.length - 1];
  return content.slice(0, last.index + last[0].length) + `\nimport { useTranslation } from "react-i18next";` + content.slice(last.index + last[0].length);
}

function extractVars(str) {
  return [...str.matchAll(/\$\{([^}]+)\}/g)].map(m => ({
    full: m[0], expr: m[1],
    name: m[1].replace(/[?:]/g, "_").replace(/[^a-zA-Z0-9_]/g, "").replace(/^[^a-zA-Z]/, "v").slice(0, 20) || "value"
  }));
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
    if (
      /\/\[.*[æøåÆØÅ].*\]\//.test(line) ||
      /\.replace\(\/[æøåÆØÅ]\/g/.test(line) ||
      line.includes("/æ/g") || line.includes("/ø/g") || line.includes("/å/g") ||
      line.includes("[A-ZÆØÅ]") ||
      /\/[^/]*[æøåÆØÅ][^/]*\/[gimu]*\.test\(/.test(line) ||
      /(?:const|let|var)\s+\w*[æøåÆØÅ]\w*\s*[=:]/.test(line)
    ) { out.push(line); continue; }

    let transformed = line;

    // ── Pattern A: ternary template literal: [?:] `Norwegian ${var1} text ...` ────────
    // The full template literal is on this line
    {
      const re = /([?:,({[\s])\s*`([^`\n]+)`\s*(?=[,;)\]}\n]|$)/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const tmplStr = m[2];
        if (!hasNor(tmplStr.replace(/\$\{[^}]+\}/g, ""))) continue;
        const vars = extractVars(tmplStr);
        if (vars.length <= 4) {
          const norText = tmplStr.replace(/\$\{[^}]+\}/g, (full) => {
            const v = vars.find(x => x.full === full);
            return v ? `{{${v.name}}}` : full;
          });
          const key = addT(ns, norText);
          if (!key) continue;
          const params = vars.length ? `, { ${vars.map(v => `${v.name}: ${v.expr}`).join(", ")} }` : "";
          const replacement = `${m[1]} t("${ns}:${key}"${params})`;
          if (tmp.includes(m[0])) { tmp = tmp.replace(m[0], replacement); any = true; changed++; }
        }
      }
      if (any) transformed = tmp;
    }

    // ── Pattern B: "Norwegian" standalone string in JSX button/span text ──────────────
    // E.g., `"Slett"` or `"Ny belønning"` in `>Slett</button>` context
    if (!line.includes("${")) {
      const re = /"([^"\\<>{}]{2,}[æøåÆØÅ][^"\\<>{}]{0,})"/g;
      let m, tmp = transformed;
      const reps = [];
      while ((m = re.exec(line)) !== null) {
        const txt = m[1];
        if (txt.startsWith("http") || txt.startsWith("/") || txt.startsWith(".") || txt.startsWith("#") || txt.length < 2) continue;
        reps.push({ full: m[0], text: txt, index: m.index });
      }
      for (const r of reps.reverse()) {
        const key = addT(ns, r.text.trim());
        if (!key) continue;
        tmp = tmp.slice(0, r.index) + `t("${ns}:${key}")` + tmp.slice(r.index + r.full.length);
        changed++;
      }
      transformed = tmp;
    }

    // ── Pattern C: KpiCard/Card inline text attr: label="NORSK" text= sub= ────────────
    if (!line.includes("${")) {
      const re = /\b(label|sub|text|sub|kpiTitle|pageTitle)\s*=\s*"([^"]+)"/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const attr = m[1];
        const txt = m[2];
        if (!hasNor(txt) || txt.length < 2) continue;
        const key = addT(ns, txt);
        if (!key) continue;
        tmp = tmp.replace(m[0], `${attr}={t("${ns}:${key}")}`);
        any = true; changed++;
      }
      if (any) transformed = tmp;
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
