#!/usr/bin/env node
// Task #1883 / #1901 / #1907 — Lint: hver enkelt katalog-MUTASJON
// (products / product_images / product_inventory / product_economics /
// bundles, samt raw SQL mot product_inventory / product_images /
// products / product_economics / bundles / stock_per_warehouse) MÅ
// ligge i en funksjons-scope som kaller `withCacheInvalidation()`,
// `invalidateStorefrontProductsCache()` eller `invalidateScopes()`.
//
// Bakgrunn: Storefront-list-cachen (60s TTL, SharedCache) blir stale
// hvis en mutasjon glemmer å invalidere — gotcha "Cache Invalidation"
// i `replit.md`. Tidligere fanget lint-en bare per FIL: hvis filen
// importerte/brukte en av helperne ÉN gang, regnes hele filen som ren,
// selv om en av flere mutasjoner i samme fil ikke var pakket inn.
// Konkret eksempel funnet under task #1901: `POST /api/admin/bundles`
// i `server/routes/inventory-v2.ts` gjorde `db.insert(bundles)` uten
// invalidering, men filen som helhet var "OK" fordi andre handlere
// kalte `withCacheInvalidation`.
//
// Task #1907 — lint kjører nå per mutasjon: for hver mutasjon finner
// vi nærmeste omsluttende funksjons-kropp (arrow / `function` / metode)
// og krever at minst én ancestor-funksjons-kropp inneholder en
// invalidator-call (med søsken-funksjons-kropper maskert ut, slik at
// en wrappet sibling-handler IKKE kvalifiserer en uwrappet handler).
// Kontroll-blokker (if/for/while/try/switch) er ikke funksjons-scope
// og bobler opp til sin omsluttende funksjon — det matcher hvordan
// `invalidateStorefrontProductsCache()` typisk kalles inne i en
// `if (applied > 0) { ... }` etter en for-loop med mutasjoner.

import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Drizzle-symboler vi sjekker (matcher `db.update(<sym>)` / `tx.update(<sym>)`).
const TABLES = [
  "products",
  "productImages",
  "productInventory",
  "productEconomics",
  "bundles",
];

// Raw SQL-tabeller vi også overvåker (matcher `UPDATE <tbl>` i `sql\`…\``-blokker).
const RAW_TABLES = [
  "product_inventory",
  "product_images",
  "products",
  "product_economics",
  "bundles",
  "stock_per_warehouse",
];

// Allowlist — filer som er teknisk safe pga kontekst.
//
// Regler for å legge til en fil her:
//   1) Filen er HELPER-en/cachen selv (ingen mutasjon å invalidere).
//   2) Filen kjører kun ved boot/sync som idempotent ALTER/UPDATE for
//      kolonne-bootstrap; storefront-cachen er tom på dette tidspunktet
//      og kan ikke bli stale.
//   3) Filen er en test-fil (`*.test.ts` / `__tests__/`) — egen exclude
//      under, men kan eksplisitt listes her hvis nødvendig.
//
// IKKE legg til en fil her bare for å gjøre lint grønn — fix-en er
// nesten alltid å legge til `invalidateStorefrontProductsCache()`
// eller `withCacheInvalidation(scope, fn)` på riktig sted.
const ALLOWLIST = new Set([
  // Selve helperen + cachen er trivielt safe — de eksporterer kontrakten.
  "server/services/cache-invalidation.ts",
  "server/storage/storefront.ts",
  // Schema-/sync-bootstrap som ikke endrer storefront-relevante kolonner.
  "server/services/inventory-ext-ensure.ts",
  // Idempotent kolonne-bootstrap (ALTER + ett `UPDATE products SET
  // currency='NOK' WHERE currency IS NULL` som fyller NULL ved boot).
  // Storefront-cachen er tom på dette tidspunktet, så stale-risiko = 0.
  "server/services/store-import/ensure-columns.ts",
]);

const tableAlt = TABLES.join("|");
const rawAlt = RAW_TABLES.join("|");
// Alias-listen: alle vanlige tx-/db-aliaser brukt i kodebasen.
// `ctx`/`trx`/`txn` brukes typisk når en helper tar inn en valgfri
// transaction-context (jf. `seedRoyalTanProfile(txCtx?: DbContext)` i
// `server/engines/product-engine.ts` som faller tilbake til `db`).
// Hvis vi finner enda en alias i fremtiden: legg den til her, IKKE i
// allowlist.
const ALIASES = ["db", "tx", "trx", "txn", "ctx", "executor"];
const aliasAlt = ALIASES.join("|");
const grepCmd = `rg -l "(${aliasAlt})\\.(update|insert|delete)\\((${tableAlt})\\)|(UPDATE|INSERT\\s+INTO|DELETE\\s+FROM)\\s+(${rawAlt})\\b" server --type ts || true`;

// Regex som finner ENKELT-mutasjoner (med posisjon). Samme mønster som
// fil-grep'et over, men kjøres lokalt mot hver fil for å få indeks.
const MUTATION_RE = new RegExp(
  `(${aliasAlt})\\.(update|insert|delete)\\((${tableAlt})\\)|(UPDATE|INSERT\\s+INTO|DELETE\\s+FROM)\\s+(${rawAlt})\\b`,
  "g",
);

const INVALIDATOR_RE =
  /(withCacheInvalidation|invalidateStorefrontProductsCache|invalidateScopes)\s*\(/;

// Eksplisitt opt-out-markør for low-level helpere som ALLTID kalles fra
// en wrappet kontekst (typisk: `applyStockMovement` kjøres inne i en
// `withCacheInvalidation("inventory", () => db.transaction(...))`-blokk
// hos kaller). Markøren MÅ ligge i samme funksjons-kropp som mutasjonen
// og skal forklare hvorfor invalidering skjer hos kaller — IKKE bruk
// den for å gjøre en ekte glipp grønn.
const CALLER_WRAPS_MARKER = "cache-invalidation-lint: caller-wraps";

/** Maskér ut kommentarer og enkelt-/dobbelt-strenger så `{`/`}` i dem
 *  ikke teller som blokk-grenser. Returnerer en streng med samme lengde
 *  som `src` (indeksene matcher 1:1) der maskerte tegn er erstattet
 *  med mellomrom. Template-literals (backticks) lar vi stå — SQL-en vi
 *  leter etter ligger ofte inni `sql\`…\``. */
function preprocess(src) {
  const N = src.length;
  const out = src.split("");
  let i = 0;
  while (i < N) {
    const c = src[i];
    const n = i + 1 < N ? src[i + 1] : "";
    if (c === "/" && n === "/") {
      while (i < N && src[i] !== "\n") { out[i] = " "; i++; }
      continue;
    }
    if (c === "/" && n === "*") {
      out[i] = " "; out[i + 1] = " "; i += 2;
      while (i < N - 1 && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < N - 1) { out[i] = " "; out[i + 1] = " "; i += 2; }
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c;
      out[i] = " "; i++;
      while (i < N && src[i] !== q) {
        if (src[i] === "\\" && i + 1 < N) {
          out[i] = " "; out[i + 1] = " "; i += 2;
          continue;
        }
        if (src[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < N) { out[i] = " "; i++; }
      continue;
    }
    i++;
  }
  return out.join("");
}

/** Finn alle balanserte `{...}`-blokker i den maskerte kilden. */
function findBlocks(clean) {
  const blocks = [];
  const stack = [];
  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === "{") stack.push(i);
    else if (clean[i] === "}") {
      const start = stack.pop();
      if (start !== undefined) blocks.push({ start, end: i });
    }
  }
  return blocks;
}

/** Skip backwards past a TS return-type annotation token-stream until
 *  we either reach `)` (parameter list end) or hit a token we don't
 *  recognize as part of a type. Recognised tokens: identifiers/dots,
 *  balanced `<...>`, balanced `[...]`, balanced `{...}` (type literals),
 *  and the operators `:`, `|`, `&`, `,`, `?`, `=` (default-types in
 *  conditional/mapped types). Whitespace is skipped between tokens.
 *
 *  Returnerer den nye indeksen (peker på siste ikke-konsumerte tegn)
 *  eller -1 hvis vi løp av kilden. */
function skipTypeAnnotation(clean, i) {
  while (i >= 0) {
    while (i >= 0 && /\s/.test(clean[i])) i--;
    if (i < 0) return -1;
    const c = clean[i];
    if (c === ")") return i;
    if (c === ">") {
      let depth = 1;
      i--;
      while (i >= 0 && depth > 0) {
        if (clean[i] === ">") depth++;
        else if (clean[i] === "<") depth--;
        i--;
      }
      continue;
    }
    if (c === "]") {
      let depth = 1;
      i--;
      while (i >= 0 && depth > 0) {
        if (clean[i] === "]") depth++;
        else if (clean[i] === "[") depth--;
        i--;
      }
      continue;
    }
    if (c === "}") {
      let depth = 1;
      i--;
      while (i >= 0 && depth > 0) {
        if (clean[i] === "}") depth++;
        else if (clean[i] === "{") depth--;
        i--;
      }
      continue;
    }
    if (/[\w$.]/.test(c)) {
      while (i >= 0 && /[\w$.]/.test(clean[i])) i--;
      continue;
    }
    if (c === ":" || c === "|" || c === "&" || c === "," || c === "?" || c === "=") {
      i--;
      continue;
    }
    return i;
  }
  return -1;
}

/** Avgjør om en blokk er en FUNKSJONS-kropp (arrow/`function`/metode)
 *  eller en KONTROLL-blokk (if/for/while/try/switch/…). Funksjons-kropp
 *  isolerer scope; kontroll-blokk bobler opp til omsluttende funksjon. */
function isFunctionBody(clean, blockStart) {
  // Hopp over whitespace bakover fra `{`.
  let i = blockStart - 1;
  while (i >= 0 && /\s/.test(clean[i])) i--;
  if (i < 0) return false;

  // Pil-funksjon: `=> {`
  if (i >= 1 && clean[i] === ">" && clean[i - 1] === "=") return true;

  // TypeScript return-type-annotasjon: `function foo(...): Promise<{...}> {`,
  // arrow med retur-type `(): Promise<X> => {` (allerede fanget av
  // `=>`-checken før vi kommer hit), intersection/union-typer
  // `): Foo & Bar { … }`, type-literals `(): { a: number } { … }`,
  // overload-impl med komplekse typer osv. Vi konsumerer alle slike
  // type-tokens bakover til vi treffer `)` for parameter-listen.
  i = skipTypeAnnotation(clean, i);
  if (i < 0) return false;

  // Hvis vi har en `)` rett før (etter eventuell retur-type), hopp over
  // balansert paren-gruppe og sjekk om det vi finner videre bakover er
  // enten `function` (vanlig funksjon) eller en identifier som ser ut
  // som en metode/funksjons-erklæring. Ellers (if/for/while/switch/
  // catch) er det kontroll.
  if (clean[i] === ")") {
    let depth = 1;
    i--;
    while (i >= 0 && depth > 0) {
      if (clean[i] === ")") depth++;
      else if (clean[i] === "(") depth--;
      i--;
    }
    while (i >= 0 && /\s/.test(clean[i])) i--;
    // Generic type-parameters: `function foo<T>(...) {}` eller
    // `method<T extends X>(...) {}`. Hopp over balansert `<...>` slik
    // at vi finner ident `foo` / `method` rett bak.
    if (i >= 0 && clean[i] === ">") {
      let d = 1;
      i--;
      while (i >= 0 && d > 0) {
        if (clean[i] === ">") d++;
        else if (clean[i] === "<") d--;
        i--;
      }
      while (i >= 0 && /\s/.test(clean[i])) i--;
    }
    // Identifier (metode-/funksjons-navn) — kan også være tomt for
    // anonyme `function () {}`.
    const idEnd = i;
    while (i >= 0 && /[\w$]/.test(clean[i])) i--;
    const idStart = i + 1;
    const ident = idEnd >= idStart ? clean.slice(idStart, idEnd + 1) : "";
    // Kontroll-keywords skal IKKE telles som funksjons-kropp.
    if (
      ident === "if" || ident === "for" || ident === "while" ||
      ident === "switch" || ident === "catch" || ident === "return" ||
      ident === "yield" || ident === "await" || ident === "typeof" ||
      ident === "in" || ident === "of"
    ) {
      return false;
    }
    while (i >= 0 && /\s/.test(clean[i])) i--;
    // `function name(...)` eller `async function name(...)`
    if (
      i >= 7 &&
      clean.slice(i - 7, i + 1) === "function" &&
      (i - 8 < 0 || !/[\w$]/.test(clean[i - 8]))
    ) {
      return true;
    }
    if (
      ident.length === 0 &&
      i >= 7 &&
      clean.slice(i - 7, i + 1) === "function" &&
      (i - 8 < 0 || !/[\w$]/.test(clean[i - 8]))
    ) {
      return true;
    }
    // Identifier(args) { ... } — metode-shorthand eller fun.expr
    // assignment. Behandles som funksjons-kropp så søsken-metoder
    // isoleres fra hverandre.
    if (ident.length > 0) return true;
    return false;
  }

  // `else { ... }`, `try { ... }`, `do { ... }`, `finally { ... }` —
  // alt sammen kontroll-blokker.
  // `function () { ... }` (anonym, ingen identifier mellom keyword og
  // paren) ble håndtert over.
  return false;
}

// Eksporter hjelperne så `scripts/check-cache-invalidation.test.mjs`
// kan reach-teste `isFunctionBody` direkte uten å re-implementere
// preprocess/findBlocks.
export { preprocess, findBlocks, isFunctionBody, skipTypeAnnotation };

/** Returner teksten i blokken `B` med direkte funksjons-kropp-barn
 *  maskert ut (erstattet med mellomrom). Kontroll-barn beholdes som
 *  de er, slik at f.eks. `if (...) { invalidateStorefrontProductsCache(); }`
 *  rett etter en for-loop med mutasjoner fortsatt er synlig. */
function fnDirectText(B, fnBlocks, src) {
  const childFns = fnBlocks.filter(
    (b) => b !== B && b.start > B.start && b.end < B.end,
  );
  // Kun direkte fn-barn (ikke nestet i en annen fn-barn).
  const direct = childFns.filter(
    (b) =>
      !childFns.some(
        (p) => p !== b && p.start < b.start && p.end > b.end,
      ),
  );
  const arr = src.slice(B.start + 1, B.end).split("");
  for (const ch of direct) {
    const lo = ch.start - B.start - 1;
    const hi = ch.end - B.start - 1;
    for (let i = lo; i <= hi; i++) {
      if (i >= 0 && i < arr.length) arr[i] = " ";
    }
  }
  return arr.join("");
}

function lineOf(src, idx) {
  let line = 1;
  for (let i = 0; i < idx && i < src.length; i++) {
    if (src[i] === "\n") line++;
  }
  return line;
}

function runLint() {
const out = execSync(grepCmd, { encoding: "utf-8" });
const files = out.split("\n").map((s) => s.trim()).filter(Boolean);
const failures = [];
for (const file of files) {
  if (ALLOWLIST.has(file)) continue;
  if (file.endsWith(".test.ts") || file.includes("/__tests__/")) continue;
  if (file.endsWith("-ensure.ts")) continue;

  const src = readFileSync(file, "utf-8");
  const clean = preprocess(src);
  const blocks = findBlocks(clean);
  const fnBlocks = blocks.filter((b) => isFunctionBody(clean, b.start));

  // Topp-nivå "scope" = filen som helhet med alle topp-fn-blokker
  // maskert ut. Brukes som siste fallback for mutasjoner uten noen
  // omsluttende funksjons-kropp (sjeldent — ville være toppnivå-
  // execute-kall som vi normalt ikke har).
  const topFns = fnBlocks.filter(
    (b) =>
      !fnBlocks.some(
        (p) => p !== b && p.start < b.start && p.end > b.end,
      ),
  );
  const topMaskedArr = src.split("");
  for (const ch of topFns) {
    for (let i = ch.start; i <= ch.end; i++) topMaskedArr[i] = " ";
  }
  const topMasked = topMaskedArr.join("");

  // Reset regex state per fil.
  MUTATION_RE.lastIndex = 0;
  let m;
  while ((m = MUTATION_RE.exec(clean)) !== null) {
    const idx = m.index;
    // Klatre opp omsluttende funksjons-kropper, innerst først.
    const ancestors = fnBlocks
      .filter((b) => b.start < idx && b.end > idx)
      .sort((a, b) => a.end - a.start - (b.end - b.start));
    let ok = false;
    for (const B of ancestors) {
      const txt = fnDirectText(B, fnBlocks, src);
      if (INVALIDATOR_RE.test(txt)) { ok = true; break; }
      // `src.slice(...)` her (ikke `txt`) fordi markør-kommentaren
      // ligger i den umaskerte kilden — `preprocess()` har strippet
      // strenger, men beholdt kommentar-substring i ureguleret form
      // er enklere å sjekke direkte mot original-src.
      if (src.slice(B.start, B.end + 1).includes(CALLER_WRAPS_MARKER)) {
        ok = true;
        break;
      }
    }
    if (!ok && INVALIDATOR_RE.test(topMasked)) ok = true;
    if (!ok) {
      failures.push({ file, line: lineOf(src, idx), snippet: m[0] });
    }
  }
}

if (failures.length > 0) {
  console.error(
    "::: cache-invalidation lint FAILED — disse mutasjonene ligger ikke i en funksjons-scope",
  );
  console.error(
    "::: som kaller invalidateStorefrontProductsCache() / withCacheInvalidation() / invalidateScopes():",
  );
  for (const f of failures) {
    console.error(`:::   - ${f.file}:${f.line}  (${f.snippet})`);
  }
  console.error(":::");
  console.error(
    "::: Løsning: pakk hver mutasjon i withCacheInvalidation(scope, () => ...)",
  );
  console.error(
    "::: fra server/services/cache-invalidation.ts, eller kall",
  );
  console.error(
    "::: invalidateStorefrontProductsCache() i samme funksjons-kropp etter mutasjonen.",
  );
  process.exit(1);
}

console.log(
  `cache-invalidation lint OK — sjekket ${files.length} fil(er) per mutasjon`,
);
}

// Kjør lint kun når fila er hovedmodul (ikke ved import fra tester).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runLint();
}
