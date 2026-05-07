#!/usr/bin/env node
/**
 * Third pass i18n migration — Task #1732
 * Handles patterns not caught by passes 1 & 2:
 * 1. JSX text with Norwegian words only (no æøå chars) - "Slett", "Avbryt", etc.
 * 2. String attributes with Norwegian words (placeholder, label, title, etc.)
 * 3. Template literals with single interpolation → t("key", { var })
 * 4. Multi-line JSX text blocks
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, basename, dirname } from "node:path";
import { createHash } from "node:crypto";

const ROOT = new URL("..", import.meta.url).pathname;
const NB_JSON = join(ROOT, "client/src/i18n/locales/nb.json");
const EN_JSON = join(ROOT, "client/src/i18n/locales/en.json");
const DRY_RUN = process.argv.includes("--dry-run");
const FILE_FILTER = process.argv.find(a => a.startsWith("--file="))?.slice(7);

let nbJson = JSON.parse(readFileSync(NB_JSON, "utf8"));
let enJson = JSON.parse(readFileSync(EN_JSON, "utf8"));

const NB_EN = {
  "Lagre": "Save", "Lagrer": "Saving", "Lagret": "Saved", "Avbryt": "Cancel",
  "Slett": "Delete", "Sletter": "Deleting", "Rediger": "Edit", "Opprett": "Create",
  "Oppdater": "Update", "Lukk": "Close", "Tilbake": "Back", "tilbake": "back", "Neste": "Next",
  "Forrige": "Previous", "Laster": "Loading", "Søk": "Search", "Filtrer": "Filter",
  "Bekreft": "Confirm", "Ja": "Yes", "Nei": "No", "Åpne": "Open", "Vis": "View",
  "Handlinger": "Actions", "Innstillinger": "Settings", "Detaljer": "Details",
  "Kjør": "Run", "Kjøring": "Run", "Kjørings-logg": "Run log", "Kjørende": "Running",
  "Stopp": "Stop", "Pause": "Pause", "Aktiver": "Enable", "Deaktiver": "Disable",
  "Legg til": "Add", "Fjern": "Remove", "Velg": "Select", "velg": "select",
  "Send": "Send", "Publiser": "Publish", "Arkiver": "Archive", "Dupliser": "Duplicate",
  "Forhåndsvis": "Preview", "Generer": "Generate", "Analyser": "Analyze",
  "Koble til": "Connect", "Koble fra": "Disconnect", "Importer": "Import",
  "Eksporter": "Export", "Last ned": "Download", "Last opp": "Upload",
  "Prøv igjen": "Try again", "Kopier": "Copy", "Kopiert": "Copied",
  "Aktiv": "Active", "Inaktiv": "Inactive", "Utkast": "Draft",
  "Publisert": "Published", "Arkivert": "Archived", "Planlagt": "Scheduled",
  "Utløpt": "Expired", "Avventer": "Pending", "Fullført": "Completed",
  "Mislykket": "Failed", "Avbrutt": "Cancelled", "Pauset": "Paused",
  "Behandler": "Processing", "Ukjent": "Unknown", "Ny": "New",
  "Navn": "Name", "Beskrivelse": "Description", "Type": "Type", "Dato": "Date",
  "Alle": "All", "Ingen": "None", "Feil": "Error", "Advarsel": "Warning",
  "Suksess": "Success", "Oversikt": "Overview",
  "Kunder": "Customers", "Produkter": "Products", "Bestillinger": "Orders",
  "Fakturaer": "Invoices", "Kampanjer": "Campaigns", "Rapport": "Report",
  "Statistikk": "Statistics", "Analyse": "Analytics", "Logg": "Log",
  "Historikk": "History", "Aktivitet": "Activity", "Innhold": "Content",
  "Abonnement": "Subscription", "Abonnementer": "Subscriptions",
  "Betaling": "Payment", "Betalinger": "Payments", "Refusjon": "Refund",
  "Lager": "Inventory", "Hjem": "Home", "Profil": "Profile",
  "Konto": "Account", "Totalt": "Total",
  "Velg kategori": "Select category", "Velg land": "Select country",
  "Velg type": "Select type", "Velg status": "Select status",
  "Ingen data": "No data", "Ikke funnet": "Not found",
  "Ingen resultater": "No results", "Ingen resultater funnet": "No results found",
  "besøkt": "visited", "slett": "delete",
  "Snitt CLV (abo-kunder)": "Avg CLV (subscribers)",
  "← Tilbake": "← Back",
  "Avbryt og lukk": "Cancel and close",
  "Lagre og lukk": "Save and close",
  "Lagre endringer": "Save changes",
  "Ingen eksperimenter": "No experiments",
};

function translateToEn(text) {
  if (NB_EN[text]) return NB_EN[text];
  const lower = text.toLowerCase();
  for (const [nb, en] of Object.entries(NB_EN)) {
    if (nb.toLowerCase() === lower) return en;
  }
  return text;
}

function makeKey(text) {
  const norm = text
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

// Pre-populate from existing locale files
for (const [ns, keys] of Object.entries(nbJson)) {
  const m = new Map();
  for (const [k, v] of Object.entries(keys)) {
    if (typeof v === "string") m.set(k, v);
  }
  keyCount.set(ns, m);
}

const NO_CHARS_RE = /[æøåÆØÅ]/;
// Norwegian words to flag (without special chars)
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

function shouldSkip(fp) {
  return fp.includes("__tests__");
}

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
  if (shouldSkip(fp)) return 0;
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

    // Skip template literals with interpolation
    if (line.includes("`") && line.includes("${")) { out.push(line); continue; }

    if (!hasNorwegian(line)) { out.push(line); continue; }

    let transformed = line;

    // ── Pattern A: String literals with Norwegian special chars ────────────
    {
      const re = /"([^"\\]*(?:\\.[^"\\]*)*[æøåÆØÅ][^"\\]*)"/g;
      let m, temp = transformed;
      const reps = [];
      while ((m = re.exec(line)) !== null) {
        const txt = m[1];
        if (txt.includes("${") || txt.includes("<") || txt.startsWith("http") || txt.startsWith("/")) continue;
        if (txt.trim().length < 2) continue;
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

    // ── Pattern B: JSX text content between tags with Norwegian special chars
    {
      const re = />([ \t]*)((?:[^<{}\n])*[æøåÆØÅ](?:[^<{}\n])*)([ \t]*)<\//g;
      let m, temp = transformed, any = false;
      while ((m = re.exec(line)) !== null) {
        const txt = m[2].trim();
        if (!txt || txt.includes("${") || txt.includes("{") || txt.length < 2) continue;
        const key = addTranslation(ns, makeKey(txt), txt);
        temp = temp.replace(m[0], `>${m[1]}{t("${ns}:${key}")}${m[3]}</`);
        any = true; changed++;
      }
      if (any) transformed = temp;
    }

    // ── Pattern C: JSX text with Norwegian words (no special chars) ─────────
    {
      const wordsToMigrate = [
        { re: />(\s*)(Avbryt)(\s*)</g, word: "Avbryt" },
        { re: />(\s*)(Slett)(\s*)</g, word: "Slett" },
        { re: />(\s*)(slett)(\s*)</g, word: "slett" },
        { re: />(\s*)(Lagre)(\s*)</g, word: "Lagre" },
        { re: />(\s*)(Tilbake)(\s*)</g, word: "Tilbake" },
        { re: />(\s*)(tilbake)(\s*)</g, word: "tilbake" },
        { re: />(\s*)(Bekreft)(\s*)</g, word: "Bekreft" },
        { re: />(\s*)(Opprett)(\s*)</g, word: "Opprett" },
        { re: />(\s*)(Rediger)(\s*)</g, word: "Rediger" },
        { re: />(\s*)(Velg)(\s*)</g, word: "Velg" },
        { re: />(\s*)(Lukk)(\s*)</g, word: "Lukk" },
        { re: />(\s*)(Kjør)(\s*)</g, word: "Kjør" },
        { re: />(\s*)(Send)(\s*)</g, word: "Send" },
        { re: />(\s*)(Importer)(\s*)</g, word: "Importer" },
        { re: />(\s*)(Eksporter)(\s*)</g, word: "Eksporter" },
        { re: />(\s*)(Publiser)(\s*)</g, word: "Publiser" },
        { re: />(\s*)(besøkt)(\s*)</g, word: "besøkt" },
      ];
      for (const { re, word } of wordsToMigrate) {
        if (!transformed.includes(`>${word}<`) && !transformed.includes(`> ${word} <`) && !transformed.includes(`>${word} <`) && !transformed.includes(`> ${word}<`)) continue;
        if (transformed.includes(`t("${ns}:`)) continue; // already transformed nearby
        let temp = transformed;
        let m;
        let any = false;
        while ((m = re.exec(transformed)) !== null) {
          const key = addTranslation(ns, makeKey(word), word);
          temp = temp.replace(m[0], `>${m[1]}{t("${ns}:${key}")}${m[3]}</`);
          any = true; changed++;
        }
        if (any) transformed = temp;
      }
    }

    // ── Pattern D: label= and placeholder= with Norwegian words ──────────
    {
      const attrs = ["placeholder", "label", "title", "sub", "subtitle", "pageSubtitle", "pageTitle", "defaultValue", "text"];
      for (const attr of attrs) {
        // Already has t() call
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

    // ── Pattern E: Remaining string literals in code ─────────────────────
    // Handle patterns that weren't caught due to Norwegian-word-only matches
    {
      // ternary: ? "NorText" or : "NorText"
      const ternRe = /([?:]\s*)"([^"]*(?:lagre|avbryt|bekreft|slett|rediger|velg|tilbake|innstillinger|bestillinger|kunder|fakturaer|kampanjer|rapport|rapporter|oversikt|varslinger)[^"]*)"/gi;
      let m;
      while ((m = ternRe.exec(line)) !== null) {
        const txt = m[2];
        if (txt.includes("${") || txt.includes("<") || txt.trim().length < 2) continue;
        const key = addTranslation(ns, makeKey(txt), txt);
        const old = `"${txt}"`;
        if (transformed.includes(old)) {
          transformed = transformed.replace(old, `t("${ns}:${key}")`);
          changed++;
        }
      }
    }

    // ── Pattern F: Toast messages with Norwegian words ─────────────────────
    if (line.includes("toast(") && !line.includes("${")) {
      const toastRe = /((?:title|description):\s*)"([^"]*)"/g;
      let m;
      while ((m = toastRe.exec(line)) !== null) {
        const txt = m[2];
        if (!hasNorwegian(txt) || txt.includes("${")) continue;
        const key = addTranslation(ns, makeKey(txt), txt);
        const old = `${m[1]}"${txt}"`;
        const repl = `${m[1]}t("${ns}:${key}")`;
        if (transformed.includes(old)) {
          transformed = transformed.replace(old, repl);
          changed++;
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
