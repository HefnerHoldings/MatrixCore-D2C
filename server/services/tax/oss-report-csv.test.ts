// Task #2872 — CSV-eksport unit-tests. Verifiserer header-rad, semikolon-
// separator, locale-formattering og NOK→EUR-konvertering med eksplisitt
// override-kurs (så vi ikke avhenger av ECB-cachen).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { renderOssReportCsv } from "./oss-report-csv";
import type { TaxOssReport } from "@shared/schema/tax";

function makeReport(): TaxOssReport {
  return {
    id: "test-id",
    tenantId: "tenant-1",
    year: 2026,
    quarter: 2,
    scheme: "eu_oss",
    lineCount: 3,
    totalTaxOre: 23_000,
    perCountry: {
      DE: {
        rates: [
          { rateBasisPoints: 1900, taxableAmountOre: 100_000, taxAmountOre: 19_000, lineCount: 2 },
        ],
        totalTaxableOre: 100_000,
        totalTaxOre: 19_000,
      },
      SE: {
        rates: [
          { rateBasisPoints: 2500, taxableAmountOre: 16_000, taxAmountOre: 4_000, lineCount: 1 },
        ],
        totalTaxableOre: 16_000,
        totalTaxOre: 4_000,
      },
    },
    xmlPath: null,
    xmlSha256: null,
    nokPerEurX10000: 115_000,
    status: "generated",
    generatedBy: "test",
    createdAt: new Date(),
  };
}

test("renderOssReportCsv produserer header + én rad pr (land, sats)", async () => {
  const csv = await renderOssReportCsv(makeReport(), { nokPerEurOverride: 11.5 });
  // Strip BOM før parsing.
  const text = csv.replace(/^\uFEFF/, "");
  const rows = text.trim().split("\r\n");
  assert.equal(rows.length, 3, "header + 2 datarader");
  assert.ok(rows[0].startsWith("Periode;Medlemsland;Satstype;MVA-sats;"));
});

test("renderOssReportCsv sorterer land alfabetisk og konverterer ØRE→EUR", async () => {
  const csv = await renderOssReportCsv(makeReport(), { nokPerEurOverride: 11.5, numberLocale: "en-US" });
  const text = csv.replace(/^\uFEFF/, "");
  const rows = text.trim().split("\r\n");
  // DE skal komme før SE (alfabetisk).
  assert.ok(rows[1].includes(";DE;"));
  assert.ok(rows[2].includes(";SE;"));
  // DE: 100_000 ØRE = 1000 NOK → 1000/11.5 = 86.96 EUR
  assert.ok(rows[1].includes(";86.96;"), `forventet 86.96 EUR taxable, fikk: ${rows[1]}`);
  // DE: 19_000 ØRE = 190 NOK → 190/11.5 = 16.52 EUR
  assert.ok(rows[1].includes(";16.52;"), `forventet 16.52 EUR vat, fikk: ${rows[1]}`);
});

test("renderOssReportCsv klassifiserer satstype som STANDARD/REDUCED/ZERO", async () => {
  const report = makeReport();
  (report.perCountry as Record<string, { rates: Array<{ rateBasisPoints: number; taxableAmountOre: number; taxAmountOre: number; lineCount: number }> }>).FR = {
    rates: [
      { rateBasisPoints: 0, taxableAmountOre: 10_000, taxAmountOre: 0, lineCount: 1 },
      { rateBasisPoints: 550, taxableAmountOre: 10_000, taxAmountOre: 550, lineCount: 1 },
      { rateBasisPoints: 2000, taxableAmountOre: 10_000, taxAmountOre: 2_000, lineCount: 1 },
    ],
  };
  const csv = await renderOssReportCsv(report, { nokPerEurOverride: 11.5, numberLocale: "en-US" });
  const text = csv.replace(/^\uFEFF/, "");
  assert.ok(text.includes(";FR;STANDARD;20.00;"));
  assert.ok(text.includes(";FR;REDUCED;5.50;"));
  assert.ok(text.includes(";FR;ZERO;0.00;"));
});

test("renderOssReportCsv bruker norsk komma-format som default", async () => {
  const csv = await renderOssReportCsv(makeReport(), { nokPerEurOverride: 11.5 });
  const text = csv.replace(/^\uFEFF/, "");
  // 19_000 ØRE / 11.5 = 16.52 EUR → norsk: "16,52"
  assert.ok(text.includes(";16,52;"), `forventet norsk format, fikk: ${text}`);
});

test("renderOssReportCsv har BOM og CRLF for Excel-kompatibilitet", async () => {
  const csv = await renderOssReportCsv(makeReport(), { nokPerEurOverride: 11.5 });
  assert.equal(csv.charCodeAt(0), 0xFEFF, "skal starte med BOM");
  assert.ok(csv.includes("\r\n"), "skal bruke CRLF");
});

// Task #2872 — Determinisme: gitt samme rapport-fixture og samme override
// skal CSV-output være byte-identisk. Verifiserer at xmlSha256-kontrakten
// holder for re-render fra persistert nokPerEur-kurs.
test("renderOssReportCsv er deterministisk for samme input", async () => {
  const a = await renderOssReportCsv(makeReport(), { nokPerEurOverride: 11.5 });
  const b = await renderOssReportCsv(makeReport(), { nokPerEurOverride: 11.5 });
  assert.equal(a, b);
});
