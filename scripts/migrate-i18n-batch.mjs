#!/usr/bin/env node
/**
 * Automated i18n migration script for admin components.
 * Task #1732 — Gradually reduce hardcoded Norwegian text in admin to zero.
 *
 * Strategy:
 * 1. Read all violations from the existing scanner
 * 2. For each file, group violations and apply transformations
 * 3. Generate translation keys, add to nb.json and en.json
 * 4. Ensure useTranslation is imported where needed
 * 5. Write updated files
 *
 * Run: node scripts/migrate-i18n-batch.mjs [--dry-run] [--file=path]
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, basename, dirname } from "node:path";
import { createHash } from "node:crypto";

const ROOT = new URL("..", import.meta.url).pathname;
const NB_JSON = join(ROOT, "client/src/i18n/locales/nb.json");
const EN_JSON = join(ROOT, "client/src/i18n/locales/en.json");
const DRY_RUN = process.argv.includes("--dry-run");
const FILE_FILTER = process.argv.find(a => a.startsWith("--file="))?.slice(7);

// ─────────────────────────────────────────────────────────────────────────────
// Norwegian → English dictionary (common UI terms)
// ─────────────────────────────────────────────────────────────────────────────
const NB_EN_DICT = {
  // Actions
  "Lagre": "Save",
  "Lagrer": "Saving",
  "Lagret": "Saved",
  "Avbryt": "Cancel",
  "Slett": "Delete",
  "Sletter": "Deleting",
  "Rediger": "Edit",
  "Opprett": "Create",
  "Oppretter": "Creating",
  "Oppdater": "Update",
  "Oppdaterer": "Updating",
  "Lukk": "Close",
  "Tilbake": "Back",
  "Neste": "Next",
  "Forrige": "Previous",
  "Laster": "Loading",
  "Søk": "Search",
  "Filtrer": "Filter",
  "Tøm": "Clear",
  "Bruk": "Apply",
  "Nullstill": "Reset",
  "Bekreft": "Confirm",
  "Ja": "Yes",
  "Nei": "No",
  "OK": "OK",
  "Åpne": "Open",
  "Vis": "View",
  "Vis alle": "View all",
  "Detaljer": "Details",
  "Innstillinger": "Settings",
  "Handlinger": "Actions",
  "Mer": "More",
  "Mindre": "Less",
  "Last inn mer": "Load more",
  "Oppdater": "Refresh",
  "Prøv igjen": "Try again",
  "Forkast": "Discard",
  "Kopier": "Copy",
  "Kopiert": "Copied",
  "Last ned": "Download",
  "Last opp": "Upload",
  "Importer": "Import",
  "Eksporter": "Export",
  "Send": "Send",
  "Publiser": "Publish",
  "Arkiver": "Archive",
  "Dupliser": "Duplicate",
  "Forhåndsvis": "Preview",
  "Generer": "Generate",
  "Genererer": "Generating",
  "Analyser": "Analyze",
  "Koble til": "Connect",
  "Koble fra": "Disconnect",
  "Aktiver": "Enable",
  "Deaktiver": "Disable",
  "Legg til": "Add",
  "Fjern": "Remove",
  "Angre": "Undo",
  "Gjør om": "Redo",
  "Velg": "Select",
  "Velg alle": "Select all",
  "Kjør": "Run",
  "Kjører": "Running",
  "Stopp": "Stop",
  "Pause": "Pause",
  "Fortsett": "Continue",
  "Planlegg": "Schedule",
  
  // Status
  "Aktiv": "Active",
  "Inaktiv": "Inactive",
  "Utkast": "Draft",
  "Publisert": "Published",
  "Arkivert": "Archived",
  "Planlagt": "Scheduled",
  "Utløpt": "Expired",
  "Avventer": "Pending",
  "Fullført": "Completed",
  "Mislykket": "Failed",
  "Avbrutt": "Cancelled",
  "Pauset": "Paused",
  "Kjørende": "Running",
  "Behandler": "Processing",
  "Ukjent": "Unknown",
  "Ny": "New",
  
  // Common UI labels
  "Navn": "Name",
  "Beskrivelse": "Description",
  "Status": "Status",
  "Type": "Type",
  "Dato": "Date",
  "Opprettet": "Created",
  "Oppdatert": "Updated",
  "Alle": "All",
  "Ingen": "None",
  "Ingen data": "No data",
  "Tom": "Empty",
  "Ikke funnet": "Not found",
  "Ikke konfigurert": "Not configured",
  "Påkrevd": "Required",
  "Valgfri": "Optional",
  "Av": "of",
  "Valgt": "selected",
  "Feil": "Error",
  "Advarsel": "Warning",
  "Info": "Info",
  "Suksess": "Success",
  "Laster...": "Loading...",
  "Søk...": "Search...",
  "Søk her...": "Search here...",
  "Ingen resultater": "No results",
  "Ingen resultater funnet": "No results found",
  "Totalt": "Total",
  "Oversikt": "Overview",
  "Innstillinger": "Settings",
  "Innhold": "Content",
  "Kunder": "Customers",
  "Produkter": "Products",
  "Bestillinger": "Orders",
  "Fakturaer": "Invoices",
  "Rapport": "Report",
  "Rapporter": "Reports",
  "Kampanje": "Campaign",
  "Kampanjer": "Campaigns",
  "Segment": "Segment",
  "Segmenter": "Segments",
  "Mal": "Template",
  "Maler": "Templates",
  "Varslinger": "Notifications",
  "Statistikk": "Statistics",
  "Analyse": "Analytics",
  "Innstilling": "Setting",
  "Brukere": "Users",
  "Roller": "Roles",
  "Tillatelser": "Permissions",
  "Logg": "Log",
  "Historikk": "History",
  "Aktivitet": "Activity",
  "API": "API",
  "Webhook": "Webhook",
  "Integrasjon": "Integration",
  "Tilkobling": "Connection",
  "Konfigur": "Configure",
  "Test": "Test",
  "Produksjon": "Production",
  "Utvikling": "Development",
  "Staging": "Staging",
  
  // Navigation
  "Hjem": "Home",
  "Dashbord": "Dashboard",
  "Dashboard": "Dashboard",
  "Profil": "Profile",
  "Konto": "Account",
  "Logg inn": "Log in",
  "Logg ut": "Log out",
  "Registrer": "Register",
  "Glemt passord": "Forgot password",
  "Tilbake til topp": "Back to top",
  
  // Form labels
  "E-post": "Email",
  "Telefon": "Phone",
  "Passord": "Password",
  "Bekreft passord": "Confirm password",
  "Fornavn": "First name",
  "Etternavn": "Last name",
  "Adresse": "Address",
  "By": "City",
  "Postnummer": "Postal code",
  "Land": "Country",
  "Velg...": "Select...",
  "Velg et alternativ": "Select an option",
  
  // Time/Period
  "I dag": "Today",
  "I går": "Yesterday",
  "Denne uken": "This week",
  "Forrige uke": "Last week",
  "Denne måneden": "This month",
  "Forrige måned": "Last month",
  "Siste 7 dager": "Last 7 days",
  "Siste 30 dager": "Last 30 days",
  "Siste 90 dager": "Last 90 days",
  "Tilpasset": "Custom",
  "År": "Year",
  "Måned": "Month",
  "Uke": "Week",
  "Dag": "Day",
  "Time": "Hour",
  "Minutt": "Minute",
  "Sekund": "Second",
  
  // E-commerce
  "Pris": "Price",
  "Rabatt": "Discount",
  "Gavekort": "Gift card",
  "Abonnement": "Subscription",
  "Abonnementer": "Subscriptions",
  "Ordresum": "Order total",
  "Frakt": "Shipping",
  "MVA": "VAT",
  "Betaling": "Payment",
  "Betalinger": "Payments",
  "Refusjon": "Refund",
  "Retur": "Return",
  "Returer": "Returns",
  "Lager": "Inventory",
  "Lagerbeholdning": "Stock",
  "Leverandør": "Supplier",
  "Bundles": "Bundles",
};

// ─────────────────────────────────────────────────────────────────────────────
// Key generation from Norwegian text
// ─────────────────────────────────────────────────────────────────────────────
function makeKey(text) {
  // Normalize: remove special chars, convert to camelCase
  const normalized = text
    .replace(/[æÆ]/g, "ae")
    .replace(/[øØ]/g, "oe")
    .replace(/[åÅ]/g, "aa")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5) // Max 5 words in key
    .map((w, i) => i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join("");
  
  // If key is empty or too short, use a hash
  if (!normalized || normalized.length < 2) {
    return "k" + createHash("sha1").update(text).digest("hex").slice(0, 6);
  }
  
  return normalized.slice(0, 40);
}

// ─────────────────────────────────────────────────────────────────────────────
// English translation lookup
// ─────────────────────────────────────────────────────────────────────────────
function translateToEnglish(norText) {
  // Direct lookup
  if (NB_EN_DICT[norText]) return NB_EN_DICT[norText];
  
  // Case-insensitive lookup
  const lower = norText.toLowerCase();
  for (const [nb, en] of Object.entries(NB_EN_DICT)) {
    if (nb.toLowerCase() === lower) return en;
  }
  
  // Word-by-word for short strings (≤3 words)
  const words = norText.split(/\s+/);
  if (words.length <= 3) {
    const translated = words.map(w => {
      if (NB_EN_DICT[w]) return NB_EN_DICT[w];
      const wl = w.toLowerCase();
      for (const [nb, en] of Object.entries(NB_EN_DICT)) {
        if (nb.toLowerCase() === wl) return en;
      }
      return w; // keep as-is if no translation
    });
    // Only use word-by-word if at least one word was translated
    if (translated.some((t, i) => t !== words[i])) {
      return translated.join(" ");
    }
  }
  
  // Fallback: return Norwegian (will need manual translation later)
  return norText;
}

// ─────────────────────────────────────────────────────────────────────────────
// Get namespace from file path
// ─────────────────────────────────────────────────────────────────────────────
function getNamespace(filePath) {
  const name = basename(filePath, ".tsx").replace(".ts", "");
  // Convert PascalCase/kebab to camelCase namespace
  return name.charAt(0).toLowerCase() + name.slice(1).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Load locale files
// ─────────────────────────────────────────────────────────────────────────────
let nbJson = JSON.parse(readFileSync(NB_JSON, "utf8"));
let enJson = JSON.parse(readFileSync(EN_JSON, "utf8"));

// ─────────────────────────────────────────────────────────────────────────────
// Add a key to both locale files
// ─────────────────────────────────────────────────────────────────────────────
const keyCount = new Map(); // track key usage per namespace to handle collisions

function addTranslation(namespace, key, norText) {
  // Avoid collisions
  const nsKeyMap = keyCount.get(namespace) || new Map();
  let finalKey = key;
  if (nsKeyMap.has(key) && nsKeyMap.get(key) !== norText) {
    // Key exists with different text - generate a unique key
    let suffix = 2;
    while (nsKeyMap.has(finalKey) && nsKeyMap.get(finalKey) !== norText) {
      finalKey = key + suffix;
      suffix++;
    }
  }
  nsKeyMap.set(finalKey, norText);
  keyCount.set(namespace, nsKeyMap);
  
  // Add to nb.json
  if (!nbJson[namespace]) nbJson[namespace] = {};
  nbJson[namespace][finalKey] = norText;
  
  // Add to en.json
  if (!enJson[namespace]) enJson[namespace] = {};
  if (!enJson[namespace][finalKey]) {
    enJson[namespace][finalKey] = translateToEnglish(norText);
  }
  
  return finalKey;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pattern matchers and transformers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Transform a line with a simple string attribute.
 * e.g., placeholder="Søk etter kunder" → placeholder={t('ns:key')}
 */
function transformAttr(line, attrName, norText, key, namespace) {
  // Match both single and double quotes, handle escaped quotes
  // Simple string (no template literal)
  const escaped = norText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  
  // Try double quotes first
  const dq = new RegExp(`${attrName}="(?:${escaped})"`, "g");
  if (dq.test(line)) {
    return line.replace(dq, `${attrName}={t("${namespace}:${key}")}`);
  }
  
  // Single quotes
  const sq = new RegExp(`${attrName}='(?:${escaped})'`, "g");
  if (sq.test(line)) {
    return line.replace(sq, `${attrName}={t("${namespace}:${key}")}`);
  }
  
  return null;
}

/**
 * Transform a line with a toast message.
 * e.g., toast({ title: "Norwegian" }) → toast({ title: t('ns:key') })
 */
function transformToastString(line, norText, key, namespace) {
  const escaped = norText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match title: "..." or description: "..."
  const patterns = [
    [new RegExp(`(title:\\s*)"(${escaped})"`, "g"), `$1t("${namespace}:${key}")`],
    [new RegExp(`(description:\\s*)"(${escaped})"`, "g"), `$1t("${namespace}:${key}")`],
    [new RegExp(`(title:\\s*)'(${escaped})'`, "g"), `$1t("${namespace}:${key}")`],
    [new RegExp(`(description:\\s*)'(${escaped})'`, "g"), `$1t("${namespace}:${key}")`],
  ];
  
  let result = line;
  for (const [re, replacement] of patterns) {
    result = result.replace(re, replacement);
  }
  return result !== line ? result : null;
}

/**
 * Transform a line with inline JSX text.
 * e.g., >Norwegian text< → >{t('ns:key')}<
 * or >Norwegian text</button> → >{t('ns:key')}</button>
 */
function transformJsxText(line, norText, key, namespace) {
  const escaped = norText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`>(${escaped})<`, "g");
  const replaced = line.replace(re, `>{t("${namespace}:${key}")}<`);
  return replaced !== line ? replaced : null;
}

/**
 * Transform a simple string literal in code context.
 * e.g., return "Norwegian" or label: "Norwegian" or case: "Norwegian"
 */
function transformCodeString(line, norText, key, namespace) {
  const escaped = norText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  
  // Match standalone string literals in common patterns
  const patterns = [
    // : "string" (object property, ternary result)
    [new RegExp(`(:\\s*)"(${escaped})"`, "g"), `$1t("${namespace}:${key}")`],
    // return "string"
    [new RegExp(`(return\\s+)"(${escaped})"`, "g"), `$1t("${namespace}:${key}")`],
    // label: "string" hint: "string" etc.
    [new RegExp(`(label=|hint=|subtitle=|pageSubtitle=|pageTitle=|defaultValue=)"(${escaped})"`, "g"), `$1{t("${namespace}:${key}")}`],
    // Single quotes versions
    [new RegExp(`(:\\s*)'(${escaped})'`, "g"), `$1t("${namespace}:${key}")`],
    [new RegExp(`(return\\s+)'(${escaped})'`, "g"), `$1t("${namespace}:${key}")`],
  ];
  
  let result = line;
  for (const [re, replacement] of patterns) {
    result = result.replace(re, replacement);
  }
  return result !== line ? result : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Check if file needs useTranslation import
// ─────────────────────────────────────────────────────────────────────────────
function needsUseTranslationImport(content) {
  return !content.includes("useTranslation") && !content.includes("from 'react-i18next'");
}

function addUseTranslationImport(content) {
  // Add after the last import statement
  const lastImportMatch = content.match(/^(import[^;]+;)\s*$/gm);
  if (!lastImportMatch) {
    return `import { useTranslation } from "react-i18next";\n` + content;
  }
  
  // Find position after last import
  const lastImport = lastImportMatch[lastImportMatch.length - 1];
  const idx = content.lastIndexOf(lastImport);
  const insertPos = idx + lastImport.length;
  
  return content.slice(0, insertPos) + `\nimport { useTranslation } from "react-i18next";` + content.slice(insertPos);
}

function needsHookInComponent(content) {
  return content.includes("useTranslation") && !content.includes("const { t }") && !content.includes("const {t}");
}

// ─────────────────────────────────────────────────────────────────────────────
// Main scan (reuse logic from check script)
// ─────────────────────────────────────────────────────────────────────────────
import { existsSync as fsExists, readdirSync, statSync } from "node:fs";

function walk(dir) {
  if (!fsExists(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const SCAN_DIRS = [
  join(ROOT, "client/src/pages/admin"),
  join(ROOT, "client/src/components/admin"),
];

const NO_CHARS_RE = /[æøåÆØÅ]/;
const NORWEGIAN_WORDS = [
  "lagre", "avbryt", "bekreft", "rediger", "slett", "tilbake", "velg",
  "innstillinger", "bestilling", "bestillinger", "kunder", "brukere",
  "faktura", "fakturaer", "kampanje", "kampanjer", "produkter", "oversikt",
  "varslinger", "rapport", "rapporter", "opprette", "opprett", "administrer",
  "logg inn", "logg ut", "innlogging",
];
const ALLOWLIST_SUBSTRINGS = ["B2B", "EU-OSS"];
const ALLOWLIST_PATTERNS = [/\/\[.*[æøåÆØÅ].*\]\//];

const WORD_RE = new RegExp(`\\b(${NORWEGIAN_WORDS.map(w => w.replace(/\s+/g, "\\s+")).join("|")})\\b`, "i");
const JSX_TEXT_RE = />([^<{]+)</g;
const CHECKED_ATTRS = ["placeholder", "aria-label", "aria-describedby", "title", "label"];
const ATTR_VALUE_RE = new RegExp(`(?:${CHECKED_ATTRS.join("|")})\\s*=\\s*["'\`]([^"'\`]*)["'\`]`, "g");

function stripTCalls(line) {
  let prev, s = line;
  do { prev = s; s = s.replace(/\bt\s*\([^()]*\)/g, ""); } while (s !== prev);
  return s;
}

function hasNorwegianWordInJsxContext(line) {
  for (const m of line.matchAll(JSX_TEXT_RE)) if (WORD_RE.test(m[1])) return true;
  for (const m of line.matchAll(ATTR_VALUE_RE)) if (WORD_RE.test(m[1])) return true;
  return false;
}

function isViolation(line) {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return false;
  if (ALLOWLIST_PATTERNS.some(p => p.test(line))) return false;
  if (ALLOWLIST_SUBSTRINGS.some(s => line.includes(s))) return false;
  
  // Skip JSX comments
  if (trimmed.startsWith("{/*") || trimmed.endsWith("*/}")) return false;
  
  // Layer 1: special characters
  if (NO_CHARS_RE.test(line)) {
    let stripped = stripTCalls(line).replace(/\/\/.*$/, "");
    if (NO_CHARS_RE.test(stripped)) return true;
  }
  
  // Layer 2: Norwegian words in JSX context
  if (WORD_RE.test(line)) {
    const stripped = stripTCalls(line).replace(/\/\/.*$/, "");
    if (hasNorwegianWordInJsxContext(stripped)) return true;
  }
  
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Process a single file
// ─────────────────────────────────────────────────────────────────────────────

// Lines we need to skip (test files, .ts data files that can't use hooks)
function shouldSkipFile(filePath) {
  const rel = relative(ROOT, filePath);
  // Skip test files
  if (rel.includes("__tests__")) return true;
  // Skip .ts files (no JSX, can't use hooks directly)
  if (filePath.endsWith(".ts")) return true;
  return false;
}

function processFile(filePath) {
  if (shouldSkipFile(filePath)) return 0;
  
  const rel = relative(ROOT, filePath);
  if (FILE_FILTER && !rel.includes(FILE_FILTER)) return 0;
  
  const namespace = getNamespace(filePath);
  const originalContent = readFileSync(filePath, "utf8");
  let lines = originalContent.split("\n");
  
  let changed = 0;
  let inBlockComment = false;
  const transformedLines = [];
  
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const trimmed = line.trim();
    
    // Block comment tracking
    if (inBlockComment) {
      if (line.includes("*/")) inBlockComment = false;
      transformedLines.push(line);
      continue;
    }
    if (trimmed.startsWith("/*")) {
      if (!line.includes("*/")) inBlockComment = true;
      transformedLines.push(line);
      continue;
    }
    
    // Skip pure comments
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) {
      transformedLines.push(line);
      continue;
    }
    
    // Skip JSX comments
    if (trimmed.startsWith("{/*") || (trimmed.includes("{/*") && trimmed.includes("*/}"))) {
      transformedLines.push(line);
      continue;
    }
    
    // Skip template literals (too complex to auto-transform safely)
    if (line.includes("`") && (line.includes("${") || (line.includes("[æøå") || line.includes("[ÆØÅ")))) {
      transformedLines.push(line);
      continue;
    }
    
    if (!isViolation(line)) {
      transformedLines.push(line);
      continue;
    }
    
    let transformed = line;
    
    // ── Pattern 1: String attributes ──────────────────────────────────────
    for (const attr of ["placeholder", "aria-label", "title", "aria-describedby"]) {
      const re = new RegExp(`${attr}="([^"]*[æøåÆØÅ][^"]*)"`, "g");
      let m;
      while ((m = re.exec(line)) !== null) {
        const norText = m[1];
        if (norText.includes("${")) continue; // skip template literals
        const key = addTranslation(namespace, makeKey(norText), norText);
        transformed = transformed.replace(
          `${attr}="${norText}"`,
          `${attr}={t("${namespace}:${key}")}`
        );
        changed++;
      }
    }
    
    // ── Pattern 2: JSX text content ────────────────────────────────────────
    // Match: >Norwegian text< or >Norwegian text</tag>
    {
      const re = />([^<>{}\n]+[æøåÆØÅ][^<>{}\n]*)</g;
      let m;
      let tempLine = transformed;
      while ((m = re.exec(line)) !== null) {
        const norText = m[1].trim();
        if (!norText || norText.includes("${") || norText.includes("{")) continue;
        const key = addTranslation(namespace, makeKey(norText), norText);
        // Replace only the text part between > and <
        const escapedText = norText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const replaceRe = new RegExp(`>(\\s*)${escapedText}(\\s*)<`, "g");
        const prev = tempLine;
        tempLine = tempLine.replace(replaceRe, `>$1{t("${namespace}:${key}")}$2<`);
        if (tempLine !== prev) changed++;
      }
      transformed = tempLine;
    }
    
    // ── Pattern 3: Toast messages ──────────────────────────────────────────
    if (line.includes("toast(") || line.includes("title:") || line.includes("description:")) {
      const toastRe = /((?:title|description):\s*)"([^"]*[æøåÆØÅ][^"]*)"/g;
      let m;
      while ((m = toastRe.exec(line)) !== null) {
        const prefix = m[1];
        const norText = m[2];
        if (norText.includes("${")) continue;
        const key = addTranslation(namespace, makeKey(norText), norText);
        transformed = transformed.replace(
          `${prefix}"${norText}"`,
          `${prefix}t("${namespace}:${key}")`
        );
        changed++;
      }
    }
    
    // ── Pattern 4: label= attribute (custom components like KpiCard, Field, etc.) ──
    {
      const labelRe = /\blabel="([^"]*[æøåÆØÅ][^"]*)"/g;
      let m;
      while ((m = labelRe.exec(line)) !== null) {
        const norText = m[1];
        if (norText.includes("${")) continue;
        const key = addTranslation(namespace, makeKey(norText), norText);
        transformed = transformed.replace(
          `label="${norText}"`,
          `label={t("${namespace}:${key}")}`
        );
        changed++;
      }
    }
    
    // ── Pattern 5: hint= attribute ──
    {
      const hintRe = /\bhint="([^"]*[æøåÆØÅ][^"]*)"/g;
      let m;
      while ((m = hintRe.exec(line)) !== null) {
        const norText = m[1];
        if (norText.includes("${")) continue;
        const key = addTranslation(namespace, makeKey(norText), norText);
        transformed = transformed.replace(
          `hint="${norText}"`,
          `hint={t("${namespace}:${key}")}`
        );
        changed++;
      }
    }
    
    // ── Pattern 6: subtitle= and pageSubtitle= ──
    for (const attr of ["subtitle", "pageSubtitle", "pageTitle", "sub"]) {
      const re = new RegExp(`\\b${attr}="([^"]*[æøåÆØÅ][^"]*)"`, "g");
      let m;
      while ((m = re.exec(line)) !== null) {
        const norText = m[1];
        if (norText.includes("${")) continue;
        const key = addTranslation(namespace, makeKey(norText), norText);
        transformed = transformed.replace(
          `${attr}="${norText}"`,
          `${attr}={t("${namespace}:${key}")}`
        );
        changed++;
      }
    }
    
    transformedLines.push(transformed);
  }
  
  if (changed === 0) return 0;
  
  let newContent = transformedLines.join("\n");
  
  // Add useTranslation import if needed and file uses t()
  if (newContent.includes('t("') && needsUseTranslationImport(newContent)) {
    newContent = addUseTranslationImport(newContent);
  }
  
  if (!DRY_RUN) {
    writeFileSync(filePath, newContent, "utf8");
  }
  
  console.log(`[${DRY_RUN ? "DRY" : "OK"}] ${rel}: ${changed} changes`);
  return changed;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

let totalFiles = 0;
let totalChanges = 0;

for (const dir of SCAN_DIRS) {
  for (const file of walk(dir)) {
    const changes = processFile(file);
    if (changes > 0) {
      totalFiles++;
      totalChanges += changes;
    }
  }
}

// Save updated locale files
if (!DRY_RUN) {
  writeFileSync(NB_JSON, JSON.stringify(nbJson, null, 2) + "\n", "utf8");
  writeFileSync(EN_JSON, JSON.stringify(enJson, null, 2) + "\n", "utf8");
  console.log(`\nLocale files updated.`);
}

console.log(`\nTotal: ${totalChanges} transformations across ${totalFiles} files.`);
