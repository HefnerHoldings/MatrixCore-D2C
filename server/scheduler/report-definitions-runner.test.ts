// Task #642 — Regresjons-test for utvidet RapportBygger-runner.
//
// Verifiserer at:
//   1. Hver støttet `dataSource` i UI-builderen (orders, products,
//      customers, campaigns, articles) finnes i runneren sitt registry
//      og har en CSV-genererende kode-sti.
//   2. `resolveColumns` plukker opp `filters.columns` når de er gyldige
//      for valgt dataSource, og faller tilbake til default ellers.
//   3. `rowsToCsv` produserer korrekt header + rader for alle støttede
//      datakilder gitt et mock-rad-sett.
//   4. Ukjent dataSource blir avvist med tydelig feilmelding (slik at
//      `automation_runs.errorMessage` får en lesbar verdi).
//
// Vi treffer ikke databasen — `generateReportRows` får sine rad-data
// indirekte via `rowsToCsv` med mock-input. Dette dekker punktet i
// task-beskrivelsen ("CSV for hver støttet dataSource") uten å kreve at
// test-DB-en har sample-data for hver tabell.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  __testApi,
  REPORT_DATA_SOURCES,
  isKnownDataSource,
  resolveColumns,
  rowsToCsv,
  getReportColumnsManifest,
  type ReportDataSource,
} from "./report-definitions-runner";

test("REPORT_DATA_SOURCES inneholder alle dataSource-verdier UI-builderen tilbyr", () => {
  // Speiler <select data-testid="select-report-datasource"> i
  // client/src/pages/admin/_shell/RapportBygger.tsx — hvis du legger
  // til/fjerner et alternativ der må denne også oppdateres samtidig.
  // Task #654 utvidet listen med "seo" og "ai_pulse".
  const uiOptions = ["orders", "products", "customers", "campaigns", "articles", "seo", "ai_pulse"];
  for (const opt of uiOptions) {
    assert.ok(
      (REPORT_DATA_SOURCES as readonly string[]).includes(opt),
      `dataSource "${opt}" må støttes av runneren (UI lar admin velge den)`,
    );
  }
});

test("isKnownDataSource avviser ukjente verdier (oppdager validerings-feil tidlig)", () => {
  assert.equal(isKnownDataSource("orders"), true);
  // Task #654 — "seo" og "ai_pulse" er nå gyldige; bruk varianter
  // som fortsatt er ugyldige for å verifisere whitelist-filteret.
  assert.equal(isKnownDataSource("seo"), true);
  assert.equal(isKnownDataSource("ai_pulse"), true);
  assert.equal(isKnownDataSource(""), false);
  assert.equal(isKnownDataSource("ai-pulse"), false); // dash-variant — ikke i whitelist
  assert.equal(isKnownDataSource("totally_made_up"), false);
});

test("resolveColumns: bruker default-kolonner når filters er tomt", () => {
  for (const ds of REPORT_DATA_SOURCES) {
    const cols = resolveColumns(ds, {});
    assert.ok(cols.length > 0, `${ds} må ha minst én default-kolonne`);
  }
});

test("resolveColumns: respekterer admin-valgte filters.columns når de er gyldige", () => {
  const cols = resolveColumns("orders", { columns: ["id", "wooStatus"] });
  assert.deepEqual(cols, ["id", "wooStatus"]);
});

test("resolveColumns: ignorerer ukjente kolonne-navn og faller tilbake til default", () => {
  // Ingen gyldige kolonner → default skal brukes.
  const cols = resolveColumns("orders", { columns: ["totally_made_up", "another_fake"] });
  assert.ok(cols.includes("id"), "default-kolonner skal kicke inn når filters bare har søppel");
});

test("resolveColumns: filtrerer bort ukjente og beholder de gyldige", () => {
  const cols = resolveColumns("articles", { columns: ["title", "fake_col", "publishedAt"] });
  assert.deepEqual(cols, ["title", "publishedAt"]);
});

// Task #653 — manifest-funksjonen mater RapportBygger-drawer-ens kolonne-
// velger. Den må dekke alle støttede dataSource og kun inneholde kolonner
// som faktisk er kjente i runneren (ellers slipper vi ugyldige valg
// gjennom UI-en og ender opp med default-fallback uansett).
test("getReportColumnsManifest: dekker alle dataSources og er konsistent med resolveColumns", () => {
  const manifest = getReportColumnsManifest();
  assert.equal(manifest.length, REPORT_DATA_SOURCES.length, "manifest må ha én rad pr. dataSource");

  for (const ds of REPORT_DATA_SOURCES) {
    const row = manifest.find((m) => m.dataSource === ds);
    assert.ok(row, `manifest mangler dataSource "${ds}"`);
    assert.ok(row!.columns.length > 0, `manifest for "${ds}" har ingen kolonner`);
    assert.ok(row!.defaultColumns.length > 0, `manifest for "${ds}" har ingen default-kolonner`);
    // Default-kolonnene skal være en delmengde av tilgjengelige kolonner.
    for (const def of row!.defaultColumns) {
      assert.ok(row!.columns.includes(def), `default-kolonne "${def}" må finnes i columns for "${ds}"`);
    }
    // Hver kolonne i manifestet skal være akseptabel av resolveColumns
    // (dvs. når admin sender bare den ene, får vi den tilbake).
    const sample = row!.columns[0];
    const resolved = resolveColumns(ds, { columns: [sample] });
    assert.deepEqual(resolved, [sample], `resolveColumns må respektere manifest-kolonnen "${sample}" for "${ds}"`);
  }
});

// Mock-rader per dataSource — svarer til kolonnene `__testApi` registrerer
// for hver kilde. Vi bruker dette til å sjekke at `rowsToCsv` produserer
// gyldig CSV (header + minst én rad) for hver støttet dataSource.
const MOCK_ROWS: Record<ReportDataSource, Array<Record<string, unknown>>> = {
  orders: [
    {
      id: "ord_1",
      wooOrderId: "1001",
      firstName: "Silje",
      orderValue: 49900,
      wooStatus: "completed",
      createdAt: "2026-04-01T10:00:00.000Z",
    },
  ],
  articles: [
    {
      id: "art_1",
      title: "Slik bruker du Royal Tan",
      status: "published",
      publishedAt: "2026-04-15T08:00:00.000Z",
    },
  ],
  customers: [
    {
      id: "cus_1",
      firstName: "Marius",
      lastName: "Olsen",
      email: "marius@example.no",
      phone: "+4799887766",
      totalOrders: 4,
      totalRevenue: 199600,
      rfmSegment: "champions",
      createdAt: "2026-03-10T08:00:00.000Z",
    },
  ],
  products: [
    {
      id: "prd_1",
      name: "Beta-karoten 30 kapsler",
      slug: "beta-karoten-30",
      status: "active",
      createdAt: "2025-09-20T08:00:00.000Z",
    },
  ],
  campaigns: [
    {
      id: "cmp_1",
      name: "Vår-kampanje 2026",
      platform: "meta",
      status: "active",
      totalSpend: 250000,
      totalConversions: 312,
      totalRevenue: 894500,
      createdAt: "2026-04-01T08:00:00.000Z",
    },
  ],
  // Task #654 — SEO-rapport bygger på `articles` med fokus på score-felter.
  seo: [
    {
      id: "art_seo_1",
      title: "Slik øker du Google-rangeringen",
      slug: "google-rangering",
      seoScore: 87,
      readabilityScore: 72,
      llmScore: 91,
      lastScoredAt: "2026-04-20T09:00:00.000Z",
    },
  ],
  // Task #654 — AI-pulse fra `ai_pulse_insights`.
  ai_pulse: [
    {
      dateKey: "2026-04-25",
      signalType: "revenue_spike",
      severity: "high",
      title: "Omsetning opp 32% i går",
      message: "Kanal Meta drev veksten — vurder økt budsjett.",
      status: "pending",
    },
  ],
};

for (const ds of REPORT_DATA_SOURCES) {
  test(`rowsToCsv: bygger gyldig CSV for dataSource="${ds}"`, () => {
    const cols = resolveColumns(ds, {});
    const csv = rowsToCsv({ columns: cols, rows: MOCK_ROWS[ds], summary: "test" });
    const lines = csv.split("\n");
    assert.equal(lines.length, 2, `CSV skal ha header + 1 rad for ${ds}`);
    // Header speiler kolonnerekkefølgen.
    assert.equal(lines[0], cols.join(","), `CSV-header skal matche resolveColumns for ${ds}`);
    // Minst én verdi fra mock-raden må forekomme i body-linjen.
    const firstValue = MOCK_ROWS[ds][0][cols[0]];
    assert.ok(
      lines[1].includes(String(firstValue)),
      `CSV body for ${ds} skal inneholde ${cols[0]}=${firstValue}, fikk: ${lines[1]}`,
    );
  });

  test(`rowsToCsv: respekterer admin-valgte kolonner for dataSource="${ds}"`, () => {
    // Bruk de to første default-kolonnene som "admin-valg" og verifiser
    // at CSV-en bare inneholder de — ikke hele default-listen.
    const allDefault = resolveColumns(ds, {});
    const picked = allDefault.slice(0, Math.min(2, allDefault.length));
    const cols = resolveColumns(ds, { columns: picked });
    assert.deepEqual(cols, picked);
    const csv = rowsToCsv({ columns: cols, rows: MOCK_ROWS[ds], summary: "test" });
    assert.equal(csv.split("\n")[0], picked.join(","));
  });
}

// Task #655 — `generateReportPreview` skal kaste tydelig feil før den
// treffer DB-en når dataSource er ukjent eller mangler. Selve den
// happy-path-rendringen (CSV/HTML/PDF) krever DB-tilgang og dekkes av
// integration-suiten under (`*.integration.test.ts`).
// Task #654 — "seo" og "ai_pulse" er nå gyldige; bruk en verdi som
// garantert ikke matcher noen registry-oppføring (samme mønster som
// `generateReportRows`-testen lenger ned).
test("__testApi.generateReportPreview kaster på ukjent dataSource", async () => {
  const unknownSource = "totally_made_up";
  await assert.rejects(
    () => __testApi.generateReportPreview({ dataSource: unknownSource, format: "csv" }),
    (err: Error) => {
      assert.match(err.message, /Ukjent datakilde/);
      assert.match(err.message, new RegExp(unknownSource));
      for (const supported of REPORT_DATA_SOURCES) {
        assert.match(err.message, new RegExp(supported));
      }
      return true;
    },
  );
});

test("__testApi.generateReportPreview kaster på tom/missing dataSource", async () => {
  await assert.rejects(
    // Kast som ukjent — `generateReportPreview` har en streng dataSource.
    () => __testApi.generateReportPreview({ dataSource: "" as never, format: "csv" }),
    /Ukjent datakilde/,
  );
});

test("__testApi.rowsToHtmlTable bygger trygg HTML-tabell (escaping)", () => {
  // Verifiserer at HTML-rendringen vi gjenbruker i preview ikke lekker
  // brukerstyrt content som rå markup. Bruker en injection-streng som
  // ville brutt ut hvis verdier ikke ble escaped.
  const html = __testApi.rowsToHtmlTable({
    columns: ["name", "note"],
    rows: [{ name: "Hei <script>", note: "a & b \"c\"" }],
    summary: "test",
  });
  assert.ok(html.includes("&lt;script&gt;"), "HTML må escape `<script>`");
  assert.ok(html.includes("&amp;"), "HTML må escape `&`");
  assert.ok(html.includes("&quot;"), "HTML må escape `\"`");
  assert.ok(!/[<]script[>]/.test(html), "ueskapet <script>-tag skal ikke forekomme");
});

test("__testApi.generateReportRows kaster på ukjent dataSource (med UI-vennlig melding)", async () => {
  // Vi sender inn et minimalt ReportDefinition-objekt med `dataSource`
  // som ikke er i whitelisten. Funksjonen skal kaste før den treffer
  // databasen (vi sjekker dataSource først), og melding skal liste
  // gyldige verdier.
  // Task #654 — siden "seo" og "ai_pulse" nå er gyldige bruker vi en
  // verdi som garantert ikke matcher noen registry-oppføring.
  const fakeDef = {
    id: "test_def",
    frontId: null,
    name: "Test",
    dataSource: "totally_made_up", // ikke i whitelist
    visualization: "table",
    filters: {},
    schedule: "weekly",
    recipients: [],
    format: "csv",
    isActive: true,
    nextRunAt: null,
    lastSentAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as Parameters<typeof __testApi.generateReportRows>[0];

  await assert.rejects(
    () => __testApi.generateReportRows(fakeDef),
    (err: Error) => {
      assert.match(err.message, /Ukjent datakilde/, "feilmelding må starte med 'Ukjent datakilde'");
      assert.match(err.message, /totally_made_up/, "feilmelding må inkludere selve den ukjente verdien");
      // Skal liste alle støttede.
      for (const supported of REPORT_DATA_SOURCES) {
        assert.match(
          err.message,
          new RegExp(supported),
          `feilmelding må liste støttet kilde "${supported}"`,
        );
      }
      return true;
    },
  );
});
