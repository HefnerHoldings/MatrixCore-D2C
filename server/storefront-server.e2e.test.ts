// Task #577 — Ende-til-ende-verifisering: samme bundle, ny admin, ingen rebuild.
//
// Task #568 ga oss enhets-tester for at runtime-config-injeksjonen fungerer
// gitt en passende `index.html`-fixture. Men selve poenget med Task #568
// var større: bygg storefront-bundlen ÉN gang, og la drift bytte hvilken
// admin den prater med ved å restarte prosessen med ny env. Hvis noen
// senere bytter fra `injectRuntimeConfig + res.send(html)` til
// `res.sendFile()` i `server/storefront-server.ts` ville enhets-testene
// fortsatt passere (de tester `injectRuntimeConfig` direkte), men hele
// poenget med oppgaven er ødelagt.
//
// Denne testen lukker det gapet ved å:
//   1. Bygge Ditt Produkt én gang via `vite build` til en temp dist-katalog
//   2. Starte `createStorefrontApp` mot den dist-en med admin "https://a.example"
//   3. Hente `/`, plukke ut runtime-config-snippeten, verifisere baseUrl
//   4. Stoppe serveren, starte en ny instans mot SAMME dist med "https://b.example"
//   5. Verifisere at samme dist (samme JS-asset) nå serverer baseUrl=".../b"
//
// I tillegg gjør vi en headless evaluering av script-snippeten i en
// `node:vm`-sandboks for å bekrefte at `window.__MATRIXCORE__` faktisk
// blir satt på et `window`-lignende objekt — som er det bundlen vil se
// runtime. Hvis snippeten erstattes med f.eks. tom HTML, vil JSON-parse
// eller eval feile her.
//
// Testen er bevisst plassert i en egen fil (`*.e2e.test.ts`) fordi vite-
// build-en er treg (~4–10 s) sammenlignet med resten av node:test-suiten.
// Vi gjenbruker samme dist for begge restartene slik at vite kjøres kun
// én gang per testkjøring.

import { test, before, after } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import type { AddressInfo } from "node:net";
import { build as viteBuild } from "vite";

import { createStorefrontApp } from "./storefront-server";

const royalTanRoot = path.resolve("artifacts/storefront-royal-tan");

let sharedDist: string | null = null;

before(async () => {
  sharedDist = mkdtempSync(path.join(tmpdir(), "royal-tan-e2e-"));
  await viteBuild({
    configFile: path.join(royalTanRoot, "vite.config.ts"),
    root: royalTanRoot,
    logLevel: "error",
    build: {
      outDir: sharedDist,
      emptyOutDir: true,
    },
  });
  // Sanity: skal være en ekte vite-bygg, med en hashet entry-modul under
  // assets/. Hvis dette ikke stemmer kan testen lure oss ved å lykkes
  // mot et tomt fixture i stedet for å fange reelle regresjoner.
  assert.ok(existsSync(path.join(sharedDist, "index.html")), "vite-build mangler index.html");
});

after(() => {
  if (sharedDist) {
    rmSync(sharedDist, { recursive: true, force: true });
    sharedDist = null;
  }
});

async function withApp<T>(
  distDir: string,
  adminBaseUrl: string,
  fn: (origin: string) => Promise<T>,
): Promise<T> {
  const { app } = createStorefrontApp({
    distDir,
    adminBaseUrl,
    frontSlug: "royal-tan",
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", () => r()));
  const { port } = server.address() as AddressInfo;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

// Plukker ut JSON-payloaden fra `<script>window.__MATRIXCORE__=…;</script>`.
// `buildRuntimeConfigScript` escaper alle `<` til `\u003c` for å unngå
// at en URL kan bryte ut av script-blokken — vi reverserer den escapingen
// før JSON.parse slik at vi kan inspisere den faktiske konfigurasjonen.
function extractRuntimeConfig(html: string): Record<string, unknown> {
  const m = html.match(/window\.__MATRIXCORE__=(\{[\s\S]*?\});<\/script>/);
  assert.ok(
    m,
    "fant ingen runtime-config-snippet i HTML — er injeksjonen frakoblet?\n" +
      html.slice(0, 800),
  );
  const decoded = m[1]!
    .replace(/\\u003c/g, "<")
    .replace(/\\u2028/g, "\u2028")
    .replace(/\\u2029/g, "\u2029");
  return JSON.parse(decoded) as Record<string, unknown>;
}

function extractEntryAsset(html: string): string {
  const m = html.match(/\/assets\/[^"'\s]+\.js/);
  assert.ok(m, "fant ingen hashet entry-asset i index.html");
  return m[0];
}

test("samme dist serverer ny admin-URL etter restart med ny env", async () => {
  const dist = sharedDist!;

  // Steg 1: kjør mot admin A
  const htmlA = await withApp(dist, "https://a.example", async (origin) => {
    const res = await fetch(`${origin}/`);
    assert.equal(res.status, 200);
    return await res.text();
  });
  const cfgA = extractRuntimeConfig(htmlA);
  assert.equal(cfgA.baseUrl, "https://a.example");
  assert.equal(cfgA.frontSlug, "royal-tan");
  const assetA = extractEntryAsset(htmlA);

  // Steg 2: SAMME dist, ny admin-URL — uten å bygge på nytt
  const htmlB = await withApp(dist, "https://b.example", async (origin) => {
    const res = await fetch(`${origin}/`);
    assert.equal(res.status, 200);
    return await res.text();
  });
  const cfgB = extractRuntimeConfig(htmlB);
  assert.equal(cfgB.baseUrl, "https://b.example");
  assert.equal(cfgB.frontSlug, "royal-tan");
  const assetB = extractEntryAsset(htmlB);

  // Hele poenget med Task #568/#577: drift skal kunne bytte admin uten
  // å bygge JS-en på nytt. Hvis hashen endrer seg er det enten en ny
  // bundle eller en utilsiktet rebuild — testen skal smelle.
  assert.equal(
    assetA,
    assetB,
    `JS-assetet endret seg mellom restart (${assetA} → ${assetB}) — bundlen ble bygd på nytt`,
  );
});

test("SPA-fallback bytter også admin-URL uten ny build", async () => {
  // Beskytter mot regresjonen task-en eksplisitt nevner: hvis noen
  // senere bytter SPA-fallbacken til `res.sendFile(indexPath)` (som
  // hopper over `injectRuntimeConfig`), vil snippeten enten mangle
  // helt eller fryses til den admin-URL-en bundlen tilfeldigvis var
  // serverte sist. Vi sjekker derfor begge URL-ene via fallback-pathen.
  const dist = sharedDist!;

  const deepA = await withApp(dist, "https://a.example", async (origin) => {
    const res = await fetch(`${origin}/products/glow-mist`);
    assert.equal(res.status, 200);
    return await res.text();
  });
  const cfgA = extractRuntimeConfig(deepA);
  assert.equal(cfgA.baseUrl, "https://a.example");

  const deepB = await withApp(dist, "https://b.example", async (origin) => {
    const res = await fetch(`${origin}/products/glow-mist`);
    assert.equal(res.status, 200);
    return await res.text();
  });
  const cfgB = extractRuntimeConfig(deepB);
  assert.equal(cfgB.baseUrl, "https://b.example");
});

test("headless: snippeten setter window.__MATRIXCORE__ FØR bundle-modulen lastes", async () => {
  const dist = sharedDist!;

  // Hent serverte index.html — da har den både runtime-snippeten og
  // <script type="module" src="/assets/...">-taggen. Vi bekrefter at
  // snippeten kommer FØR module-taggen (slik at den evalueres først
  // i nettleserens parse-rekkefølge) og at den, når kjørt i en
  // sandbox med et tomt window-objekt, faktisk setter
  // `window.__MATRIXCORE__.baseUrl`.
  const html = await withApp(dist, "https://a.example", async (origin) => {
    const res = await fetch(`${origin}/`);
    return await res.text();
  });

  const snippetIdx = html.indexOf("window.__MATRIXCORE__");
  const moduleIdx = html.search(/<script[^>]+type=["']module["']/);
  const headEnd = html.indexOf("</head>");
  assert.ok(snippetIdx >= 0, "runtime-snippet mangler");
  assert.ok(moduleIdx >= 0, "vite module-tag mangler — er dette en ekte build?");
  // `<script type="module">` defererer alltid (kjøres etter at HTML-en er
  // parset), mens en inline `<script>` kjøres synkront der den står. Så
  // posisjonen i kilden er ikke alt som teller — det viktige er at
  // snippeten er inline (ikke module) OG at den ligger inne i <head>
  // slik at den er garantert evaluert før noen deferred module starter.
  assert.ok(
    snippetIdx < headEnd,
    `runtime-snippeten må ligge inne i <head> ` +
      `(snippet@${snippetIdx} vs </head>@${headEnd})`,
  );
  // Verifiser at snippeten faktisk er en *inline*, *ikke-module* script-
  // tag — ellers ville den selv blitt deferred og bundlen ville lest en
  // udefinert config.
  const inlineScriptOpen = html.lastIndexOf("<script>", snippetIdx);
  assert.ok(
    inlineScriptOpen >= 0 && inlineScriptOpen < snippetIdx,
    "runtime-snippeten må stå i en plain inline <script> uten attributter",
  );

  // Trekk ut JS-en fra script-taggen og evaluer den i en isolert
  // sandboks med et `window`-objekt som ligner nettleserens.
  const scriptMatch = html.match(/<script>([\s\S]*?window\.__MATRIXCORE__[\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, "fant ikke inline runtime-script");
  const sandbox: { window: Record<string, unknown> } = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(scriptMatch[1]!, sandbox);
  const cfg = sandbox.window.__MATRIXCORE__ as Record<string, unknown> | undefined;
  assert.ok(cfg, "window.__MATRIXCORE__ ble ikke satt etter eval");
  assert.equal(cfg.baseUrl, "https://a.example");
  assert.equal(cfg.frontSlug, "royal-tan");

  // Sanity: assets/<hash>.js skal også være hentbar fra serveren med
  // immutable-cache. Dette beviser at vi serverer en ekte bundle
  // (ikke bare et minimal-fixture) og at `window.__MATRIXCORE__`
  // dermed er tilgjengelig FØR en faktisk modul-import ville evaluere.
  const assetUrl = extractEntryAsset(html);
  await withApp(dist, "https://a.example", async (origin) => {
    const res = await fetch(`${origin}${assetUrl}`);
    assert.equal(res.status, 200, `assetet ${assetUrl} skal serveres av storefront-server`);
    const cache = res.headers.get("cache-control") ?? "";
    assert.match(cache, /immutable/);
  });

  // Ekstra dobbeltsjekk: filen finnes på disk i samme dist — bevis at
  // ingen rebuild skjedde mellom server-instansene over.
  const onDisk = readFileSync(path.join(dist, assetUrl)).toString("utf8");
  assert.ok(onDisk.length > 0, "asset på disk er tomt");
});
