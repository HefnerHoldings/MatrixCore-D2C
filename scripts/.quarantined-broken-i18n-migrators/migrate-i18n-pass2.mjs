#!/usr/bin/env node
/**
 * Second pass i18n migration — Task #1732
 * Handles patterns not caught by first pass:
 * 1. Remaining JSX text between tags
 * 2. Simple ternary string results
 * 3. Switch/return strings
 * 4. Sub/subtitle/pageSubtitle with Norwegian words (no special chars)
 * 5. Simple button label JSX text
 * 6. label/sub/text prop values with Norwegian words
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

// Norwegian → English dictionary (expanded)
const NB_EN = {
  "Lagre": "Save", "Lagrer": "Saving", "Lagret": "Saved", "Avbryt": "Cancel",
  "Slett": "Delete", "Sletter": "Deleting", "Rediger": "Edit", "Opprett": "Create",
  "Oppdater": "Update", "Lukk": "Close", "Tilbake": "Back", "Neste": "Next",
  "Forrige": "Previous", "Laster": "Loading", "Søk": "Search", "Filtrer": "Filter",
  "Bekreft": "Confirm", "Ja": "Yes", "Nei": "No", "Åpne": "Open", "Vis": "View",
  "Handlinger": "Actions", "Innstillinger": "Settings", "Detaljer": "Details",
  "Kjør": "Run", "Kjører": "Running", "Stopp": "Stop", "Pause": "Pause",
  "Aktiver": "Enable", "Deaktiver": "Disable", "Legg til": "Add", "Fjern": "Remove",
  "Angre": "Undo", "Gjør om": "Redo", "Velg": "Select", "Send": "Send",
  "Publiser": "Publish", "Arkiver": "Archive", "Dupliser": "Duplicate",
  "Forhåndsvis": "Preview", "Generer": "Generate", "Analyser": "Analyze",
  "Koble til": "Connect", "Koble fra": "Disconnect", "Importer": "Import",
  "Eksporter": "Export", "Last ned": "Download", "Last opp": "Upload",
  "Prøv igjen": "Try again", "Kopier": "Copy", "Kopiert": "Copied",
  "Aktiv": "Active", "Inaktiv": "Inactive", "Utkast": "Draft",
  "Publisert": "Published", "Arkivert": "Archived", "Planlagt": "Scheduled",
  "Utløpt": "Expired", "Avventer": "Pending", "Fullført": "Completed",
  "Mislykket": "Failed", "Avbrutt": "Cancelled", "Pauset": "Paused",
  "Behandler": "Processing", "Ukjent": "Unknown", "Ny": "New",
  "Navn": "Name", "Beskrivelse": "Description", "Status": "Status",
  "Type": "Type", "Dato": "Date", "Opprettet": "Created", "Oppdatert": "Updated",
  "Alle": "All", "Ingen": "None", "Feil": "Error", "Advarsel": "Warning",
  "Info": "Info", "Suksess": "Success", "Oversikt": "Overview",
  "Kunder": "Customers", "Produkter": "Products", "Bestillinger": "Orders",
  "Fakturaer": "Invoices", "Kampanjer": "Campaigns", "Rapport": "Report",
  "Statistikk": "Statistics", "Analyse": "Analytics", "Logg": "Log",
  "Historikk": "History", "Aktivitet": "Activity", "Innhold": "Content",
  "Abonnement": "Subscription", "Abonnementer": "Subscriptions",
  "Betaling": "Payment", "Betalinger": "Payments", "Refusjon": "Refund",
  "Retur": "Return", "Returer": "Returns", "Lager": "Inventory",
  "Tilbake til topp": "Back to top", "Hjem": "Home", "Profil": "Profile",
  "Konto": "Account", "Logg inn": "Log in", "Logg ut": "Log out",
  "Ingen data": "No data", "Ikke funnet": "Not found",
  "Ingen resultater": "No results", "Totalt": "Total",
  "Kjørende": "Running", "Ferdig": "Done", "Venter": "Waiting",
  "Åpnet": "Opened", "Åpne": "Open",
  "Kjøring": "Run", "Kjøringer": "Runs",
  "Mnd": "Mo", "År": "Yr", "Uke": "Wk", "Dag": "Day",
  "Personlig oppfølging": "Personal follow-up",
  "Ingen eksperimenter": "No experiments",
  "Ingen kampanjer": "No campaigns",
  "Ingen resultater funnet": "No results found",
  "Alle fronter": "All fronts", 
  "Ingen forslag": "No suggestions",
  "Ingen vurderinger": "No ratings",
  "Ingen abonnementer": "No subscriptions",
  "Ingen fakturaer": "No invoices",
  "Ingen kunder": "No customers",
  "Ingen produkter": "No products",
  "Ingen ordre": "No orders",
  "Forhåndsvisning": "Preview",
  "Innstilling": "Setting",
  "Varslinger": "Notifications",
  "Rapporter": "Reports",
  "Segment": "Segment",
  "Segmenter": "Segments",
  "Mal": "Template",
  "Maler": "Templates",
  "Brukere": "Users",
  "Roller": "Roles",
  "API": "API",
  "Test": "Test",
  "Produksjon": "Production",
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
    .replace(/[«»—–]/g, " ").replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim().split(/\s+/).filter(Boolean).slice(0, 5)
    .map((w, i) => i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join("");
  return norm.slice(0, 40) || ("k" + createHash("sha1").update(text).digest("hex").slice(0, 6));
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

// Pre-populate from existing locale files to avoid re-registering existing keys
for (const [ns, keys] of Object.entries(nbJson)) {
  const m = new Map();
  for (const [k, v] of Object.entries(keys)) {
    if (typeof v === "string") m.set(k, v);
  }
  keyCount.set(ns, m);
}

const NO_CHARS_RE = /[æøåÆØÅ]/;
const NORWEGIAN_WORDS_RE = /\b(lagre|avbryt|bekreft|rediger|slett|tilbake|velg|innstillinger|bestilling|bestillinger|kunder|brukere|faktura|fakturaer|kampanje|kampanjer|produkter|oversikt|varslinger|rapport|rapporter|opprette|opprett|administrer|logg\s+inn|logg\s+ut|innlogging)\b/i;

function hasNorwegian(text) {
  return NO_CHARS_RE.test(text) || NORWEGIAN_WORDS_RE.test(text);
}

import { readdirSync, statSync } from "node:fs";
function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.tsx$/.test(name)) out.push(full); // tsx only (not ts)
  }
  return out;
}

const SCAN_DIRS = [
  join(ROOT, "client/src/pages/admin"),
  join(ROOT, "client/src/components/admin"),
];

function shouldSkip(filePath) {
  return filePath.includes("__tests__");
}

function getNamespace(filePath) {
  const name = basename(filePath, ".tsx");
  return name[0].toLowerCase() + name.slice(1).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function needsImport(content) {
  return !content.includes("useTranslation") && !content.includes("from 'react-i18next'") && !content.includes('from "react-i18next"');
}

function addImport(content) {
  // Find last import line
  const matches = [...content.matchAll(/^import\s+.+from\s+['"][^'"]+['"]\s*;?\s*$/gm)];
  if (!matches.length) return `import { useTranslation } from "react-i18next";\n` + content;
  const last = matches[matches.length - 1];
  const pos = last.index + last[0].length;
  return content.slice(0, pos) + `\nimport { useTranslation } from "react-i18next";` + content.slice(pos);
}

function processFile(filePath) {
  if (shouldSkip(filePath)) return 0;
  const rel = relative(ROOT, filePath);
  if (FILE_FILTER && !rel.includes(FILE_FILTER)) return 0;
  
  const ns = getNamespace(filePath);
  const orig = readFileSync(filePath, "utf8");
  let lines = orig.split("\n");
  
  let changed = 0;
  let inBlock = false;
  const out = [];
  
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const trimmed = line.trim();
    
    // Block comment tracking
    if (inBlock) {
      if (line.includes("*/")) inBlock = false;
      out.push(line); continue;
    }
    if (trimmed.startsWith("/*")) {
      if (!line.includes("*/")) inBlock = true;
      out.push(line); continue;
    }
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) { out.push(line); continue; }
    if (trimmed.startsWith("{/*")) { out.push(line); continue; }
    
    // Skip template literals with interpolation
    if (line.includes("`") && line.includes("${")) { out.push(line); continue; }
    
    // Skip lines that don't have Norwegian text
    if (!hasNorwegian(line)) { out.push(line); continue; }
    
    let transformed = line;
    
    // ── Pattern A: Simple string literals in ternary/switch/return ─────────
    // Match: "Norwegian text" (not inside attributes that were already handled)
    // Handle: case "x": return "Norwegian" → case "x": return t("ns:key")
    // Handle: ? "Norwegian" : "other" → ? t("ns:key") : "other"
    // Handle: label: "Norwegian" (object property)
    // Handle: text: "Norwegian" (AiInsightRow text prop etc.)
    {
      const stringRe = /"([^"\\]*(?:\\.[^"\\]*)*[æøåÆØÅ][^"\\]*)"/g;
      let m;
      let temp = transformed;
      const replacements = [];
      
      while ((m = stringRe.exec(line)) !== null) {
        const norText = m[1];
        // Skip if it contains JSX or template literal patterns
        if (norText.includes("${") || norText.includes("<") || norText.includes(">")) continue;
        // Skip if already wrapped in t() — the regex would not match inside t() calls but let's be safe
        // Skip URLs and paths
        if (norText.startsWith("http") || norText.startsWith("/")) continue;
        // Skip very short strings that might be IDs
        if (norText.trim().length < 2) continue;
        
        replacements.push({ full: m[0], text: norText, index: m.index });
      }
      
      if (replacements.length > 0) {
        // Apply replacements in reverse order to preserve indices
        for (const r of replacements.reverse()) {
          const key = addTranslation(ns, makeKey(r.text), r.text);
          temp = temp.slice(0, r.index) + `t("${ns}:${key}")` + temp.slice(r.index + r.full.length);
          changed++;
        }
        transformed = temp;
      }
    }
    
    // ── Pattern B: JSX text between tags (remaining simple cases) ──────────
    // Only do this if we haven't already transformed the line above
    {
      const jsxTextRe = />([ \t]*)((?:[^<{}\n])*[æøåÆØÅ](?:[^<{}\n])*)([ \t]*)<\//g;
      let temp = transformed;
      let m;
      let anyReplaced = false;
      
      while ((m = jsxTextRe.exec(line)) !== null) {
        const textContent = m[2].trim();
        if (!textContent || textContent.includes("${") || textContent.includes("{")) continue;
        if (textContent.length < 2) continue;
        
        const key = addTranslation(ns, makeKey(textContent), textContent);
        const repl = `>${m[1]}{t("${ns}:${key}")}${m[3]}</`;
        temp = temp.replace(m[0], repl);
        anyReplaced = true;
        changed++;
      }
      if (anyReplaced) transformed = temp;
    }
    
    // ── Pattern C: Norwegian words in remaining checked attributes ──────────
    // subtitle=, pageSubtitle=, pageTitle=, sub=, text=, defaultValue= with no special chars
    {
      const attrs = ["subtitle", "pageSubtitle", "pageTitle", "defaultValue", "sub", "text", "pageDescription"];
      for (const attr of attrs) {
        const re = new RegExp(`\\b${attr}="([^"]*)"`, "g");
        let m;
        while ((m = re.exec(line)) !== null) {
          const val = m[1];
          if (!hasNorwegian(val) || val.includes("${") || val.includes("{")) continue;
          if (transformed.includes(`${attr}={t(`)) continue; // already transformed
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
    
    // ── Pattern D: Toast messages with Norwegian words (no special chars) ───
    if (line.includes("toast(") && !line.includes("${")) {
      const toastRe = /((?:title|description):\s*)"([^"]*)"(?=[,\s}])/g;
      let m;
      while ((m = toastRe.exec(line)) !== null) {
        const norText = m[2];
        if (!hasNorwegian(norText)) continue;
        if (norText.includes("${")) continue;
        const key = addTranslation(ns, makeKey(norText), norText);
        const old = `${m[1]}"${norText}"`;
        const replacement = `${m[1]}t("${ns}:${key}")`;
        if (transformed.includes(old)) {
          transformed = transformed.replace(old, replacement);
          changed++;
        }
      }
    }
    
    out.push(transformed);
  }
  
  if (changed === 0) return 0;
  
  let newContent = out.join("\n");
  
  // Add import if needed
  if (newContent.includes('t("') && needsImport(newContent)) {
    newContent = addImport(newContent);
  }
  
  if (!DRY_RUN) writeFileSync(filePath, newContent, "utf8");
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
