#!/usr/bin/env node
/**
 * Pass 8 — Multi-var template literals + remaining patterns
 * 1. title={`Norwegian ${var1} text ${var2}`} with up to 3 vars
 * 2. subtitle=, sub= with template literal (multi-var)
 * 3. Lines with > Norwegian text {expr} continuation
 * 4. Lines that are pure template literal strings in arrays/objects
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
    .replace(/[«»—–←→↓↑!?.,:;…·()\[\]{}'"\`]/g, " ").replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!s.length) return "k" + createHash("sha1").update(text).digest("hex").slice(0, 6);
  return s.map((w, i) => i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase()).join("").slice(0, 50);
}

function addT(ns, norText) {
  const clean = norText.trim();
  const nsMap = KEY_COUNT.get(ns) || new Map();
  for (const [k, v] of nsMap) { if (v === clean) return k; }
  let key = slugify(clean);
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
const NOR_WORDS = /\b(lagre|avbryt|bekreft|slett|tilbake|velg|oversikt|innstillinger|bestilling|kunder|brukere|faktura|kampanje|produkter|varslinger|rapport|rapporter|opprette|opprett|administrer|kjøring|feil|aktive|nøkler|sortert|henter|laster|ingen|ingen|alle|ny|nye|sett|vis)\b/i;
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

/** Extract ${} vars from template literal string */
function extractVars(str) {
  const vars = [...str.matchAll(/\$\{([^}]+)\}/g)];
  return vars.map(m => ({ full: m[0], expr: m[1], name: m[1].replace(/[^a-zA-Z0-9_]/g, "").slice(0, 20) || "value" }));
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

    // Skip allowlisted
    if (
      /\/\[.*[æøåÆØÅ].*\]\//.test(line) ||
      /\.replace\(\/[æøåÆØÅ]\/g/.test(line) ||
      line.includes("/æ/g") || line.includes("/ø/g") || line.includes("/å/g") ||
      line.includes("[A-ZÆØÅ]") ||
      /\/[^/]*[æøåÆØÅ][^/]*\/[gimu]*\.test\(/.test(line) ||
      /(?:const|let|var)\s+\w*[æøåÆØÅ]\w*\s*[=:]/.test(line)
    ) { out.push(line); continue; }

    let transformed = line;

    // ── Pattern A: title={`Norwegian ${var1} text ${var2} suffix`} with 1-3 vars ──────
    {
      const attrRe = /\b(title|subtitle|sub|pageTitle|pageSubtitle|hint|description)\s*=\s*\{`([^`\n]+)`\}/g;
      let m, tmp = transformed, any = false;
      while ((m = attrRe.exec(line)) !== null) {
        const attr = m[1];
        const tmplStr = m[2];
        if (!hasNor(tmplStr.replace(/\$\{[^}]+\}/g, ""))) continue;
        const vars = extractVars(tmplStr);
        if (vars.length === 0) {
          const key = addT(ns, tmplStr);
          tmp = tmp.replace(m[0], `${attr}={t("${ns}:${key}")}`);
          any = true; changed++;
        } else if (vars.length <= 3) {
          const norText = tmplStr.replace(/\$\{[^}]+\}/g, (full) => {
            const v = vars.find(x => x.full === full);
            return v ? `{{${v.name}}}` : full;
          });
          const key = addT(ns, norText);
          const params = vars.map(v => `${v.name}: ${v.expr}`).join(", ");
          tmp = tmp.replace(m[0], `${attr}={t("${ns}:${key}", { ${params} })}`);
          any = true; changed++;
        }
      }
      if (any) transformed = tmp;
    }

    // ── Pattern B: window.confirm(`Norwegian ${var}`) → window.confirm(t("ns:key", {var})) ──
    {
      const re = /window\.confirm\(`([^`\n]+)`\)/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const tmplStr = m[1];
        if (!hasNor(tmplStr)) continue;
        const vars = extractVars(tmplStr);
        if (vars.length <= 3) {
          const norText = tmplStr.replace(/\$\{[^}]+\}/g, (full) => {
            const v = vars.find(x => x.full === full);
            return v ? `{{${v.name}}}` : full;
          });
          const key = addT(ns, norText);
          const params = vars.length ? `, { ${vars.map(v => `${v.name}: ${v.expr}`).join(", ")} }` : "";
          tmp = tmp.replace(m[0], `window.confirm(t("${ns}:${key}"${params}))`);
          any = true; changed++;
        }
      }
      if (any) transformed = tmp;
    }

    // ── Pattern C: alert(`Norwegian ${var}`) ────────────────────────────────────────────
    {
      const re = /\balert\(`([^`\n]+)`\)/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const tmplStr = m[1];
        if (!hasNor(tmplStr)) continue;
        const vars = extractVars(tmplStr);
        if (vars.length <= 3) {
          const norText = tmplStr.replace(/\$\{[^}]+\}/g, (full) => {
            const v = vars.find(x => x.full === full);
            return v ? `{{${v.name}}}` : full;
          });
          const key = addT(ns, norText);
          const params = vars.length ? `, { ${vars.map(v => `${v.name}: ${v.expr}`).join(", ")} }` : "";
          tmp = tmp.replace(m[0], `alert(t("${ns}:${key}"${params}))`);
          any = true; changed++;
        }
      }
      if (any) transformed = tmp;
    }

    // ── Pattern D: toast({title: "Nor", description: `Nor ${var}`}) ─────────────────────
    // description: `Norwegian ${var}` or title: `Norwegian ${var}` in obj literal
    {
      const re = /\b(title|description|message|msg)\s*:\s*`([^`\n]+)`/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const attr = m[1];
        const tmplStr = m[2];
        if (!hasNor(tmplStr)) continue;
        const vars = extractVars(tmplStr);
        if (vars.length <= 3) {
          const norText = tmplStr.replace(/\$\{[^}]+\}/g, (full) => {
            const v = vars.find(x => x.full === full);
            return v ? `{{${v.name}}}` : full;
          });
          const key = addT(ns, norText);
          const params = vars.length ? `, { ${vars.map(v => `${v.name}: ${v.expr}`).join(", ")} }` : "";
          tmp = tmp.replace(m[0], `${attr}: t("${ns}:${key}"${params})`);
          any = true; changed++;
        }
      }
      if (any) transformed = tmp;
    }

    // ── Pattern E: label/text: "Norwegian" in object ───────────────────────────────────
    if (!line.includes("${")) {
      const re = /\b(label|text|tone|hint)\s*:\s*"([^"]+)"/g;
      let m, tmp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const attr = m[1];
        const txt = m[2];
        if (!hasNor(txt) || txt.startsWith("http") || txt.startsWith("/") || txt.trim().length < 2) continue;
        const key = addT(ns, txt);
        tmp = tmp.replace(m[0], `${attr}: t("${ns}:${key}")`);
        any = true; changed++;
      }
      if (any) transformed = tmp;
    }

    // ── Pattern F: remaining double-quoted strings with Norwegian chars ────────────────
    if (!line.includes("${")) {
      const re = /"([^"\\]{2,}[æøåÆØÅ][^"\\]{0,})"/g;
      let m, tmp = transformed;
      const reps = [];
      while ((m = re.exec(line)) !== null) {
        const txt = m[1];
        if (txt.startsWith("http") || txt.startsWith("/") || txt.startsWith(".") || txt.startsWith("#") || txt.trim().length < 2) continue;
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
