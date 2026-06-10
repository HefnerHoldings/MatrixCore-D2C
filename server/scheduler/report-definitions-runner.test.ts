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
  resolveConditions,
  resolveEnumFilter,
  resolveNumericFilter,
  resolveFilterFields,
  rowsToCsv,
  getReportColumnsManifest,
  type ReportDataSource,
} from "./report-definitions-runner";
import { AI_PULSE_SEVERITIES, AI_PULSE_STATUSES } from "@shared/schema";
import { PgDialect } from "drizzle-orm/pg-core";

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

// Task #675 — admin kan sortere kolonne-rekkefølgen i drawer-en. Den
// rekkefølgen MÅ bevares ende-til-ende: `resolveColumns` skal ikke
// sortere alfabetisk eller normalisere mot registry-rekkefølgen, og
// CSV-headeren må speile det admin valgte.
test("resolveColumns: bevarer admin-sortert rekkefølge (ikke registry-rekkefølge)", () => {
  // Registry-rekkefølge for orders starter med ["id", ...]; vi snur den.
  const reversed = resolveColumns("orders", {
    columns: ["wooStatus", "orderValue", "id"],
  });
  assert.deepEqual(reversed, ["wooStatus", "orderValue", "id"]);

  // Filtrering av ugyldige skal ikke endre rekkefølgen på de gyldige.
  const mixed = resolveColumns("articles", {
    columns: ["publishedAt", "fake_col", "title"],
  });
  assert.deepEqual(mixed, ["publishedAt", "title"]);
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
    // Task #673 — `enumFilters` er alltid satt (enten en konkret liste
    // eller en tom array). Manifest-utgangen er kontrakten UI-en stoler
    // på og må aldri være `undefined`.
    assert.ok(Array.isArray(row!.enumFilters), `enumFilters må være en array for "${ds}"`);
    // Task #672 — `numericFilters` er alltid satt på samme måte.
    assert.ok(Array.isArray(row!.numericFilters), `numericFilters må være en array for "${ds}"`);
  }
});

// Task #672 — Manifest-en eksponerer SEO sine score-terskler. Hvis en
// av nøklene fjernes må også UI-en miste velgeren — derfor speiler
// testen den eksakte forventede listen.
test("getReportColumnsManifest: seo eksponerer numerisk-filtre for score-feltene", () => {
  const manifest = getReportColumnsManifest();
  const seo = manifest.find((m) => m.dataSource === "seo");
  assert.ok(seo, "seo må finnes i manifestet");
  const keys = seo!.numericFilters.map((n) => n.key).sort();
  assert.deepEqual(keys, ["llmScore", "readabilityScore", "seoScore"]);
  for (const nf of seo!.numericFilters) {
    assert.equal(nf.min, 0, `${nf.key} skal foreslå min=0`);
    assert.equal(nf.max, 100, `${nf.key} skal foreslå max=100`);
    assert.ok(nf.label.length > 0, `${nf.key} skal ha label`);
  }
});

test("getReportColumnsManifest: ikke-seo datakilder har tom numericFilters-liste", () => {
  const manifest = getReportColumnsManifest();
  for (const m of manifest) {
    if (m.dataSource === "seo") continue;
    assert.deepEqual(m.numericFilters, [], `${m.dataSource} skal ikke eksponere numerisk-filtre`);
  }
});

// Task #672 — `resolveNumericFilter`-pakkbarhet (kjørt uten DB).
test("resolveNumericFilter: respekterer admin-valgt min og max", () => {
  const r = resolveNumericFilter("seo", "seoScore", { seoScore: { min: 70, max: 90 } });
  assert.deepEqual(r, { min: 70, max: 90 });
});

test("resolveNumericFilter: bare min eller bare max gir null på den andre siden", () => {
  assert.deepEqual(
    resolveNumericFilter("seo", "llmScore", { llmScore: { min: 90 } }),
    { min: 90, max: null },
  );
  assert.deepEqual(
    resolveNumericFilter("seo", "seoScore", { seoScore: { max: 70 } }),
    { min: null, max: 70 },
  );
});

test("resolveNumericFilter: parser numeriske strenger (UI sender ofte string fra <input>)", () => {
  const r = resolveNumericFilter("seo", "seoScore", { seoScore: { min: "70", max: "90" } });
  assert.deepEqual(r, { min: 70, max: 90 });
});

test("resolveNumericFilter: ignorerer ugyldige verdier (NaN, tom streng, objekt, array)", () => {
  assert.deepEqual(
    resolveNumericFilter("seo", "seoScore", { seoScore: { min: "abc", max: "" } }),
    { min: null, max: null },
  );
  assert.deepEqual(
    resolveNumericFilter("seo", "seoScore", { seoScore: { min: NaN, max: Infinity } }),
    { min: null, max: null },
  );
  assert.deepEqual(
    resolveNumericFilter("seo", "seoScore", { seoScore: [70, 90] }),
    { min: null, max: null },
  );
});

test("resolveNumericFilter: tom/missing/feil type gir { min: null, max: null }", () => {
  assert.deepEqual(resolveNumericFilter("seo", "seoScore", {}), { min: null, max: null });
  assert.deepEqual(resolveNumericFilter("seo", "seoScore", null), { min: null, max: null });
  assert.deepEqual(resolveNumericFilter("seo", "seoScore", "not-an-object"), { min: null, max: null });
  assert.deepEqual(resolveNumericFilter("seo", "seoScore", { seoScore: null }), { min: null, max: null });
});

test("resolveNumericFilter: ukjent key / dataSource uten numerisk-filtre → tomt", () => {
  assert.deepEqual(
    resolveNumericFilter("seo", "fooBar", { fooBar: { min: 1, max: 2 } }),
    { min: null, max: null },
  );
  assert.deepEqual(
    resolveNumericFilter("orders", "seoScore", { seoScore: { min: 1, max: 2 } }),
    { min: null, max: null },
  );
});

// Task #673 — Manifest-en eksponerer ai_pulse sine severity- og status-
// filtre, og whitelist-listen matcher schema-konstantene. Hvis schema-
// listene endres må de også dukke opp i manifestet (ellers blir UI-en
// out-of-sync med runneren og admin kan velge verdier som ignoreres).
test("getReportColumnsManifest: ai_pulse eksponerer severity- og status-enum-filtre fra schema", () => {
  const manifest = getReportColumnsManifest();
  const aiPulse = manifest.find((m) => m.dataSource === "ai_pulse");
  assert.ok(aiPulse, "ai_pulse må finnes i manifestet");
  const keys = aiPulse!.enumFilters.map((e) => e.key).sort();
  assert.deepEqual(keys, ["severity", "status"], "ai_pulse må ha severity og status enum-filtre");

  const sev = aiPulse!.enumFilters.find((e) => e.key === "severity")!;
  const sta = aiPulse!.enumFilters.find((e) => e.key === "status")!;
  assert.deepEqual(sev.allowed, [...AI_PULSE_SEVERITIES], "severity-whitelist må komme fra AI_PULSE_SEVERITIES");
  assert.deepEqual(sta.allowed, [...AI_PULSE_STATUSES], "status-whitelist må komme fra AI_PULSE_STATUSES");
  assert.ok(sev.label.length > 0 && sta.label.length > 0, "labels må være satt");
});

// Task #673 — Andre datakilder (orders, articles, …) har ingen enum-
// filtre i denne iterasjonen — de skal eksplisitt levere en tom array
// så UI-en ikke prøver å rendre filtervelgere for dem.
test("getReportColumnsManifest: ikke-ai_pulse datakilder har tom enumFilters-liste", () => {
  const manifest = getReportColumnsManifest();
  for (const m of manifest) {
    if (m.dataSource === "ai_pulse") continue;
    assert.deepEqual(m.enumFilters, [], `${m.dataSource} skal ikke eksponere enum-filtre`);
  }
});

// Task #673 — `resolveEnumFilter`-pakkbarhet (kjørt uten DB).
test("resolveEnumFilter: respekterer admin-valgte verdier som finnes i whitelisten", () => {
  const sev = resolveEnumFilter("ai_pulse", "severity", { severity: ["alert", "warn"] });
  assert.deepEqual(sev.sort(), ["alert", "warn"]);
  const sta = resolveEnumFilter("ai_pulse", "status", { status: ["pending"] });
  assert.deepEqual(sta, ["pending"]);
});

test("resolveEnumFilter: ignorerer ukjente verdier, blandet input gir bare gyldige tilbake", () => {
  // En blanding av gyldige og ugyldige verdier — kun de gyldige skal
  // sendes videre til SQL slik at vi aldri pushes en `IN (...)` med
  // brukerstyrt fritekst.
  const sev = resolveEnumFilter("ai_pulse", "severity", {
    severity: ["alert", "TOTALLY_FAKE", "warn", 123, null],
  });
  assert.deepEqual(sev.sort(), ["alert", "warn"]);
});

test("resolveEnumFilter: tom/missing/feil type gir tom liste (ingen WHERE-betingelse)", () => {
  assert.deepEqual(resolveEnumFilter("ai_pulse", "severity", {}), []);
  assert.deepEqual(resolveEnumFilter("ai_pulse", "severity", { severity: [] }), []);
  assert.deepEqual(resolveEnumFilter("ai_pulse", "severity", { severity: "alert" }), []);
  assert.deepEqual(resolveEnumFilter("ai_pulse", "severity", null), []);
  assert.deepEqual(resolveEnumFilter("ai_pulse", "severity", "not-an-object"), []);
});

test("resolveEnumFilter: ukjent enum-key på dataSource → tom liste", () => {
  // ai_pulse har severity/status, men ikke "fooBar".
  assert.deepEqual(resolveEnumFilter("ai_pulse", "fooBar", { fooBar: ["alert"] }), []);
  // En dataSource uten enum-filtre i det hele tatt.
  assert.deepEqual(resolveEnumFilter("orders", "severity", { severity: ["alert"] }), []);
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
      title: "Slik bruker du Ditt Produkt",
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

  // Task #675 — admin-sortert rekkefølge skal speiles i CSV-headeren
  // (og dermed også i HTML/PDF, som bygges av samme `columns`-liste).
  test(`rowsToCsv: bevarer admin-sortert kolonne-rekkefølge for dataSource="${ds}"`, () => {
    const allDefault = resolveColumns(ds, {});
    if (allDefault.length < 2) return;
    const reversed = [...allDefault].reverse();
    const cols = resolveColumns(ds, { columns: reversed });
    assert.deepEqual(cols, reversed, `resolveColumns må bevare admin-rekkefølgen for ${ds}`);
    const csv = rowsToCsv({ columns: cols, rows: MOCK_ROWS[ds], summary: "test" });
    assert.equal(
      csv.split("\n")[0],
      reversed.join(","),
      `CSV-header for ${ds} må speile admin-sortert rekkefølge`,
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

// Task #1331 — Visual filter editor end-to-end coverage. Verifiserer at
// `resolveFilterFields` validerer/normaliserer alle typer (string,
// number, date, enum), og at `buildFilterCondition` bygger den
// forventede WHERE-klausulen for hver operator (eq/gte/lte/contains/in).
//
// Vi bruker `PgDialect.sqlToQuery` for å serialisere SQL-uttrykket til
// {sql, params} uten å treffe en faktisk database. På den måten kan vi
// asserte både operatoren (=, >=, <=, ilike, in (...)) og at den
// normaliserte verdien faktisk binder seg som parameter.

const sqlString = (cond: ReturnType<typeof __testApi.buildFilterCondition>) => {
  if (!cond) throw new Error("buildFilterCondition returned null");
  const dialect = new PgDialect();
  return dialect.sqlToQuery(cond);
};

test("resolveFilterFields: tom/missing filters → tom liste (ingen WHERE)", () => {
  assert.deepEqual(resolveFilterFields("orders", null), []);
  assert.deepEqual(resolveFilterFields("orders", "not-an-object"), []);
  assert.deepEqual(resolveFilterFields("orders", {}), []);
  // Tom streng / null / undefined per nøkkel skal også droppes.
  assert.deepEqual(resolveFilterFields("orders", { wooStatus: "" }), []);
  assert.deepEqual(resolveFilterFields("orders", { wooStatus: null }), []);
});

test("resolveFilterFields: ukjente nøkler ignoreres uten å kaste", () => {
  const r = resolveFilterFields("orders", {
    totally_made_up: "x",
    wooStatus: "completed",
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].key, "wooStatus");
});

test("resolveFilterFields: string-felt — trimmer, krever ikke-tom verdi", () => {
  const r = resolveFilterFields("orders", { wooStatus: "  completed  " });
  assert.deepEqual(r, [{ key: "wooStatus", type: "string", op: "eq", value: "completed" }]);
  // Ren whitespace skal droppe raden.
  assert.deepEqual(resolveFilterFields("orders", { wooStatus: "   " }), []);
  // Feil JSON-form (tall i string-felt) → drop.
  assert.deepEqual(resolveFilterFields("orders", { wooStatus: 42 }), []);
});

test("resolveFilterFields: number-felt — godtar tall og numeriske strenger, avviser NaN", () => {
  assert.deepEqual(
    resolveFilterFields("orders", { minOrderValue: 1000 }),
    [{ key: "minOrderValue", type: "number", op: "gte", value: 1000 }],
  );
  assert.deepEqual(
    resolveFilterFields("orders", { minOrderValue: "1500" }),
    [{ key: "minOrderValue", type: "number", op: "gte", value: 1500 }],
  );
  assert.deepEqual(resolveFilterFields("orders", { minOrderValue: "abc" }), []);
  assert.deepEqual(resolveFilterFields("orders", { minOrderValue: NaN }), []);
});

test("resolveFilterFields: date-felt — godtar ISO-strenger og Date, avviser ugyldig", () => {
  const r = resolveFilterFields("orders", { since: "2026-04-01" });
  assert.equal(r.length, 1);
  assert.equal(r[0].type, "date");
  assert.equal(r[0].op, "gte");
  assert.match(String(r[0].value), /^2026-04-01T/);

  const r2 = resolveFilterFields("orders", { since: new Date("2026-05-15T00:00:00Z") });
  assert.equal(r2.length, 1);
  assert.match(String(r2[0].value), /^2026-05-15T/);

  assert.deepEqual(resolveFilterFields("orders", { since: "ikke-en-dato" }), []);
  assert.deepEqual(resolveFilterFields("orders", { since: 12345 }), []);
});

test("resolveFilterFields: enum-felt — bare whitelistede verdier slipper gjennom", () => {
  const r = resolveFilterFields("ai_pulse", {
    severity: ["alert", "TOTALLY_FAKE", "warn"],
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].type, "enum");
  assert.equal(r[0].op, "in");
  assert.deepEqual([...(r[0].value as string[])].sort(), ["alert", "warn"]);
  // Tom enum-array etter filtrering → drop.
  assert.deepEqual(
    resolveFilterFields("ai_pulse", { severity: ["TOTALLY_FAKE"] }),
    [],
  );
});

test("buildFilterCondition: string + op=eq → `=` med verdien som parameter", () => {
  const def = __testApi.DATA_SOURCE_REGISTRY.orders.filterFields!.wooStatus;
  const cond = __testApi.buildFilterCondition(def, {
    key: "wooStatus", type: "string", op: "eq", value: "completed",
  });
  const q = sqlString(cond);
  assert.match(q.sql, /=\s*\$1/);
  assert.deepEqual(q.params, ["completed"]);
});

test("buildFilterCondition: string + op=contains → `ilike '%v%'`", () => {
  const def = __testApi.DATA_SOURCE_REGISTRY.orders.filterFields!.email;
  const cond = __testApi.buildFilterCondition(def, {
    key: "email", type: "string", op: "contains", value: "kunde@",
  });
  const q = sqlString(cond);
  assert.match(q.sql, /ilike/i);
  assert.deepEqual(q.params, ["%kunde@%"]);
});

test("buildFilterCondition: number + op=gte → `>=` med tall-parameter", () => {
  const def = __testApi.DATA_SOURCE_REGISTRY.orders.filterFields!.minOrderValue;
  const cond = __testApi.buildFilterCondition(def, {
    key: "minOrderValue", type: "number", op: "gte", value: 1000,
  });
  const q = sqlString(cond);
  assert.match(q.sql, />=\s*\$1/);
  assert.deepEqual(q.params, [1000]);
});

test("buildFilterCondition: number + op=lte → `<=`", () => {
  const def = __testApi.DATA_SOURCE_REGISTRY.orders.filterFields!.minOrderValue;
  const cond = __testApi.buildFilterCondition(def, {
    key: "minOrderValue", type: "number", op: "lte", value: 5000,
  });
  const q = sqlString(cond);
  assert.match(q.sql, /<=\s*\$1/);
  assert.deepEqual(q.params, [5000]);
});

test("buildFilterCondition: date + op=gte → `>=` med Date-parameter", () => {
  const def = __testApi.DATA_SOURCE_REGISTRY.orders.filterFields!.since;
  const cond = __testApi.buildFilterCondition(def, {
    key: "since", type: "date", op: "gte", value: "2026-04-01T00:00:00.000Z",
  });
  const q = sqlString(cond);
  assert.match(q.sql, />=\s*\$1/);
  assert.equal(q.params.length, 1);
  // Drizzle kan binde dato som Date eller ISO-streng avhengig av kolonne-
  // konfig — vi normaliserer til ISO og asserter på den.
  const p = q.params[0];
  const iso = p instanceof Date ? p.toISOString() : String(p);
  assert.equal(iso, "2026-04-01T00:00:00.000Z");
});

test("buildFilterCondition: enum + op=in → `in (...)` med alle verdiene", () => {
  const def = __testApi.DATA_SOURCE_REGISTRY.ai_pulse.filterFields!.severity;
  const cond = __testApi.buildFilterCondition(def, {
    key: "severity", type: "enum", op: "in", value: ["alert", "warn"],
  });
  const q = sqlString(cond);
  assert.match(q.sql, /in\s*\(/i);
  assert.deepEqual(q.params, ["alert", "warn"]);
});

test("buildFilterCondition: bygger riktig kolonne-referanse (orders.woo_status)", () => {
  const def = __testApi.DATA_SOURCE_REGISTRY.orders.filterFields!.wooStatus;
  const cond = __testApi.buildFilterCondition(def, {
    key: "wooStatus", type: "string", op: "eq", value: "completed",
  });
  // Kolonne-mapping må peke på `orders.woo_status` (ikke camelCase).
  assert.match(sqlString(cond).sql, /"orders"\."woo_status"/);
});

// ---------------------------------------------------------------------
// Task #1522 — Multi-condition filtre via `filters.conditions[]`.
// `resolveConditions` lar admin AND-e flere rader på samme felt-key
// (typisk `price >= 100 AND price <= 500`) uten å skrive JSON. Disse
// testene dekker:
//   - normalisering av flere conditions på samme key (intervall),
//   - whitelisting av op pr. type (ukjent op faller tilbake til default
//     for typen, ikke til feltets `op` hvis det er utenfor whitelisten),
//   - drop av rader med ugyldig type-kombo (string-felt med number-verdi,
//     tallfelt med ikke-finite verdi, enum med ukjent verdi, ukjent key),
//   - bakoverkompatibilitet: når `conditions[]` mangler skal legacy
//     single-key-formen (`filters[key] = value`) fortsatt fungere via
//     `resolveFilterFields`.
// ---------------------------------------------------------------------

test("resolveConditions: multi-condition på samme key (gte AND lte) bevares som to rader", () => {
  // Intervall-eksempelet fra task-beskrivelsen — to rader med samme
  // felt-key og motsatte operatorer skal begge slippe gjennom slik at
  // runneren kan AND-e dem til `>= 100 AND <= 500`.
  const r = resolveConditions("orders", {
    conditions: [
      { key: "minOrderValue", op: "gte", value: 100 },
      { key: "minOrderValue", op: "lte", value: 500 },
    ],
  });
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { key: "minOrderValue", type: "number", op: "gte", value: 100 });
  assert.deepEqual(r[1], { key: "minOrderValue", type: "number", op: "lte", value: 500 });
});

test("resolveConditions: gte+lte på samme key bygger SQL med både `>=` og `<=` mot samme kolonne", () => {
  const conds = resolveConditions("orders", {
    conditions: [
      { key: "minOrderValue", op: "gte", value: 100 },
      { key: "minOrderValue", op: "lte", value: 500 },
    ],
  });
  const fieldDef = __testApi.DATA_SOURCE_REGISTRY.orders.filterFields!.minOrderValue;
  const sqls = conds.map((c) => __testApi.buildFilterCondition(fieldDef, c));
  // Begge SQL-uttrykkene skal bygges (ikke null) og peke på order_value.
  for (const s of sqls) {
    assert.ok(s, "buildFilterCondition skal returnere SQL for hver condition");
  }
  const q1 = sqlString(sqls[0]);
  const q2 = sqlString(sqls[1]);
  assert.match(q1.sql, />=\s*\$1/);
  assert.deepEqual(q1.params, [100]);
  assert.match(q2.sql, /<=\s*\$1/);
  assert.deepEqual(q2.params, [500]);
  assert.match(q1.sql, /"orders"\."order_value"/);
  assert.match(q2.sql, /"orders"\."order_value"/);
});

test("resolveConditions: ukjent op faller tilbake til default-op for typen", () => {
  // "fooBar" er ikke i allowedOpsForType("number") = [eq, gte, lte] →
  // resolveConditions skal ignorere den og bruke default ("gte" for
  // number-felter via `defaultOp`/feltets `op`).
  const r = resolveConditions("orders", {
    conditions: [{ key: "minOrderValue", op: "fooBar", value: 250 }],
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].op, "gte", "ukjent op → default for number-typen");
  assert.equal(r[0].value, 250);
});

test("resolveConditions: enum-felt med ukjent op låses uansett til 'in'", () => {
  // allowedOpsForType("enum") = ["in"] → uavhengig av hva admin sender
  // ender vi alltid på IN-semantikk.
  const r = resolveConditions("ai_pulse", {
    conditions: [{ key: "severity", op: "eq", value: ["alert"] }],
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].op, "in");
  assert.deepEqual(r[0].value, ["alert"]);
});

test("resolveConditions: ugyldig type-kombo droppes (string-felt med tall-verdi)", () => {
  // wooStatus er definert som type "string" — en number-verdi har ingen
  // mening og skal ikke produsere en WHERE-betingelse (ellers ville vi
  // pushe `wooStatus ilike '%42%'` og maskere bugs i UI-en).
  const r = resolveConditions("orders", {
    conditions: [{ key: "wooStatus", op: "eq", value: 42 }],
  });
  assert.deepEqual(r, []);
});

test("resolveConditions: ugyldig type-kombo droppes (number-felt med ikke-finite verdi)", () => {
  const r = resolveConditions("orders", {
    conditions: [
      { key: "minOrderValue", op: "gte", value: "abc" },
      { key: "minOrderValue", op: "lte", value: NaN },
      { key: "minOrderValue", op: "lte", value: Infinity },
    ],
  });
  assert.deepEqual(r, []);
});

test("resolveConditions: ugyldig type-kombo droppes (date-felt med tall-verdi)", () => {
  const r = resolveConditions("orders", {
    conditions: [{ key: "since", op: "gte", value: 12345 }],
  });
  assert.deepEqual(r, []);
});

test("resolveConditions: enum-felt med ukjent verdi filtreres bort, blandet input beholder kun gyldige", () => {
  // Bare ugyldige verdier → drop hele raden (ingen IN ('TOTALLY_FAKE')).
  assert.deepEqual(
    resolveConditions("ai_pulse", {
      conditions: [{ key: "severity", op: "in", value: ["TOTALLY_FAKE"] }],
    }),
    [],
  );
  // Blandet → bare gyldige verdier slipper gjennom.
  const mixed = resolveConditions("ai_pulse", {
    conditions: [{ key: "severity", op: "in", value: ["alert", "TOTALLY_FAKE", "warn"] }],
  });
  assert.equal(mixed.length, 1);
  assert.deepEqual([...(mixed[0].value as string[])].sort(), ["alert", "warn"]);
});

test("resolveConditions: ukjente keys og malformerte rader ignoreres uten å kaste", () => {
  const r = resolveConditions("orders", {
    conditions: [
      null,
      "not-an-object",
      { /* missing key */ op: "gte", value: 100 },
      { key: 123, op: "gte", value: 100 }, // key må være string
      { key: "totally_made_up", op: "gte", value: 100 }, // ukjent key
      { key: "minOrderValue", op: "gte", value: 250 }, // den eneste gyldige
    ],
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].key, "minOrderValue");
  assert.equal(r[0].value, 250);
});

test("resolveConditions: tom/missing/feil type på `conditions` → tom liste (ingen WHERE)", () => {
  assert.deepEqual(resolveConditions("orders", {}), []);
  assert.deepEqual(resolveConditions("orders", { conditions: [] }), []);
  assert.deepEqual(resolveConditions("orders", { conditions: "ikke-array" }), []);
  assert.deepEqual(resolveConditions("orders", null), []);
  assert.deepEqual(resolveConditions("orders", "not-an-object"), []);
});

test("resolveConditions: legacy single-key-filtre bevares — `conditions[]` fraværende → tom (fall-back via resolveFilterFields)", () => {
  // Når admin lagret rapporten _før_ multi-condition-tasken finnes det
  // ingen `conditions`-array — bare `filters[key] = value`. Da skal
  // resolveConditions returnere tom liste, og runneren vil falle tilbake
  // til den eksisterende `resolveFilterFields`-stien som fortsatt leser
  // legacy-formen. Vi verifiserer begge sider av kontrakten her.
  const legacyFilters = { wooStatus: "completed", minOrderValue: 1500 };
  assert.deepEqual(resolveConditions("orders", legacyFilters), [], "ingen conditions-array → ingen multi-condition-rader");

  const legacy = resolveFilterFields("orders", legacyFilters);
  assert.equal(legacy.length, 2, "legacy-stien skal fortsatt plukke opp begge feltene");
  const byKey = Object.fromEntries(legacy.map((r) => [r.key, r]));
  assert.deepEqual(byKey.wooStatus, { key: "wooStatus", type: "string", op: "eq", value: "completed" });
  assert.deepEqual(byKey.minOrderValue, { key: "minOrderValue", type: "number", op: "gte", value: 1500 });
});
