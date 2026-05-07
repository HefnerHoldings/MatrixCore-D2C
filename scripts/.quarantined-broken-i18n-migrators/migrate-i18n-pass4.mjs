#!/usr/bin/env node
/**
 * Pass 4 i18n migration — Task #1732
 * More targeted fixes for patterns missed by passes 1-3:
 * 1. Multi-token JSX text (appearing on its own line, but part of JSX block)
 * 2. Remaining JSX text lines within component returns
 * 3. Text + JSX mixed (e.g. "Text {expr} more text")
 * 4. Short button labels that are on their own line  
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
  "Utfør": "Execute", "Avbryt": "Cancel", "Slett": "Delete", "Lagre": "Save",
  "Oppdater": "Update", "Neste": "Next", "Tilbake": "Back", "Lukk": "Close",
  "Åpne": "Open", "Vis": "View", "Fjern": "Remove", "Kopier": "Copy",
  "Forhåndsvis": "Preview", "Publiser": "Publish", "Kjør": "Run",
  "Send": "Send", "Velg": "Select", "Søk": "Search", "Bekreft": "Confirm",
  "Oppdater nå": "Update now", "Sjekk nå": "Check now", "Brødtekst": "Body text",
  "Innstillinger": "Settings", "Oversikt": "Overview", "Detaljer": "Details",
  "Historikk": "History", "Aktivitet": "Activity",
  "Tving fornying nå": "Force renewal now",
  "Ja, kjør fornying": "Yes, run renewal",
  "Åpne resultat": "Open result",
  "Åpne i designer →": "Open in designer →",
  "Sjekk live-status på nytt": "Re-check live status",
  "Bekreft restart utført": "Confirm restart completed",
  "← Tilbake": "← Back",
  "Utfør": "Execute",
  "ENDRE FØR UTFØRING": "EDIT BEFORE EXECUTING",
  "+ Legg til nivå": "+ Add level",
  "Lagre og lukk": "Save and close",
  "Avbryt og lukk": "Cancel and close",
  "Tøm filter": "Clear filter",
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
function addTranslation(ns, key, norText) {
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
  if (!enJson[ns][finalKey]) enJson[ns][finalKey] = translateToEn(norText);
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
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.tsx$/.test(name) && !name.includes(".test.")) out.push(full);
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
 * Find JSX blocks: look for lines that are multi-line JSX text content.
 * These are lines that:
 * - Start with Norwegian text (no opening tag)
 * - Are inside a JSX parent (we check by context)
 * - Don't have JSX-specific chars
 * Strategy: scan file, track when we're inside a JSX return, and transform
 * standalone Norwegian text lines that appear as JSX children.
 */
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

  // Track JSX context - needed to safely transform bare text lines
  // Simple heuristic: if prev non-empty line ends with > or {" "} and next starts with <
  // then current line might be a JSX text child
  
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
    if (line.includes("`") && line.includes("${")) { out.push(line); continue; }
    if (!hasNorwegian(line)) { out.push(line); continue; }

    let transformed = line;

    // ── Pattern A: Norwegian string literals ─────────────────────────────────
    {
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
          const key = addTranslation(ns, makeKey(r.text), r.text);
          temp = temp.slice(0, r.index) + `t("${ns}:${key}")` + temp.slice(r.index + r.full.length);
          changed++;
        }
        transformed = temp;
      }
    }

    // ── Pattern B: Standalone JSX text line (no tags, no JSX markers) ────────
    // These are lines that appear as text content inside JSX elements
    // Pattern: trimmed starts with text and no { or < 
    if (!/[<{=]/.test(trimmed) && hasNorwegian(trimmed) && !trimmed.startsWith('"') && !trimmed.startsWith("'")) {
      // Check surrounding context to confirm this is JSX text
      const prev = lines.slice(Math.max(0, i-3), i).map(l => l.trim());
      const next = lines.slice(i+1, Math.min(lines.length, i+3)).map(l => l.trim());
      const prevHasJsx = prev.some(l => l.endsWith('>') || l.endsWith('{" "}') || l === '');
      const nextHasJsx = next.some(l => l.startsWith('<') || l.startsWith('{') || l === '');
      
      if (prevHasJsx || nextHasJsx) {
        // This is a multi-line JSX text node - wrap it
        const txt = trimmed;
        if (txt.trim().length > 1 && !txt.includes("//") && !txt.includes("/*")) {
          const key = addTranslation(ns, makeKey(txt), txt);
          const indent = line.match(/^(\s*)/)[1];
          transformed = `${indent}{t("${ns}:${key}")}`;
          changed++;
        }
      }
    }

    // ── Pattern C: JSX text with Norwegian words (expanded word list) ────────
    {
      // Handle simple cases like >Åpne resultat< or >Oppdater nå<
      const re = />([ \t]*)((?:[^<{}\n])*(?:[æøåÆØÅ]|[Hh]istorikk|[Oo]versikt|[Ii]nnstillinger|[Bb]ekreft|[Ss]lett|[Aa]vbryt|[Ll]agre|[Tt]ilbake)(?:[^<{}\n])*)([ \t]*)<\//g;
      let m, temp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const txt = m[2].trim();
        if (!txt || txt.includes("${") || txt.includes("{") || txt.length < 2) continue;
        // Skip if already has t()
        if (txt.startsWith('t("')) continue;
        const key = addTranslation(ns, makeKey(txt), txt);
        const full = `>${m[1]}${m[2]}${m[3]}</`;
        temp = temp.replace(full, `>${m[1]}{t("${ns}:${key}")}${m[3]}</`);
        any = true; changed++;
      }
      if (any) transformed = temp;
    }

    // ── Pattern D: Label attributes with Norwegian words ─────────────────────
    {
      const attrs = ["placeholder", "label", "title", "sub", "subtitle", "pageSubtitle", "pageTitle", "defaultValue", "text"];
      for (const attr of attrs) {
        if (transformed.includes(`${attr}={t(`)) continue;
        const re = new RegExp(`\\b${attr}="([^"]*)"`, "g");
        let m;
        while ((m = re.exec(line)) !== null) {
          const val = m[1];
          if (!hasNorwegian(val) || val.includes("${") || val.includes("{") || val.trim().length < 2) continue;
          const key = addTranslation(ns, makeKey(val), val);
          const old = `${attr}="${val}"`;
          const replacement = `${attr}={t("${ns}:${key}")}`;
          if (transformed.includes(old)) {
            transformed = transformed.replace(old, replacement);
            changed++;
          }
        }
      }
    }

    out.push(transformed);
  }

  if (changed === 0) return 0;

  let newContent = out.join("\n");
  if (newContent.includes('t("') && needsImport(newContent)) {
    newContent = addImport(newContent);
  }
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
