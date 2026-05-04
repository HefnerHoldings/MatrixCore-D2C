// Task #595 — regresjonstester for CSV-eksporten i samtykke-historikken.
//
// Disse testene treffer kun de rene helperne (`buildConsentCsv`,
// `neutralizeCsvCell`, `sanitizeFilenamePart`, `buildConsentCsvFilename`)
// slik at vi ikke trenger DB eller en kjørende Express-stack. De dekker
// både filter-uavhengig oppførsel (kategori-kolonner, BOM, header) og
// sikkerhetshåndtering (CSV-formel-injection + filnavn-sanering) som
// code-review pekte på som blokker for merge.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  buildConsentCsv,
  buildConsentCsvFilename,
  neutralizeCsvCell,
  sanitizeFilenamePart,
  type ConsentCsvRow,
} from "./cookie-banner";

describe("neutralizeCsvCell — CSV/Excel-formel-injection", () => {
  it("prefikser celler som starter med =, +, -, @ med tab", () => {
    for (const lead of ["=", "+", "-", "@"]) {
      const out = neutralizeCsvCell(`${lead}HYPERLINK("evil","x")`);
      assert.equal(out.startsWith("\t"), true, `forventet tab-prefiks for "${lead}"`);
    }
  });

  it("prefikser celler som starter med whitespace-formel-triggere (tab/CR/LF)", () => {
    for (const lead of ["\t", "\r", "\n"]) {
      const out = neutralizeCsvCell(`${lead}=cmd|'/c calc'!A1`);
      assert.equal(out.startsWith("\t"), true);
    }
  });

  it("lar normale strenger være urørt", () => {
    assert.equal(neutralizeCsvCell("marketing"), "marketing");
    assert.equal(neutralizeCsvCell("customer:abc-123"), "customer:abc-123");
    assert.equal(neutralizeCsvCell("2026-05-04T10:00:00Z"), "2026-05-04T10:00:00Z");
  });

  it("returnerer tom streng for null/undefined", () => {
    assert.equal(neutralizeCsvCell(null), "");
    assert.equal(neutralizeCsvCell(undefined), "");
  });
});

describe("sanitizeFilenamePart — Content-Disposition-trygghet", () => {
  it("erstatter rare tegn med _", () => {
    assert.equal(sanitizeFilenamePart("front/abc"), "front_abc");
    assert.equal(sanitizeFilenamePart('front"bad'), "front_bad");
    assert.equal(sanitizeFilenamePart("front\r\nattack"), "front__attack");
    assert.equal(sanitizeFilenamePart("front; rm -rf"), "front__rm_-rf");
  });

  it("beholder alfanumerisk + . _ -", () => {
    assert.equal(sanitizeFilenamePart("Front-1.test_x"), "Front-1.test_x");
  });

  it("kapper til 64 tegn", () => {
    const long = "a".repeat(200);
    assert.equal(sanitizeFilenamePart(long).length, 64);
  });
});

describe("buildConsentCsvFilename", () => {
  const fixedDate = new Date("2026-05-04T12:34:56Z");

  it("inkluderer dato + filter-state for currentOnly + alle fronter", () => {
    assert.equal(
      buildConsentCsvFilename({ currentOnly: true, frontId: null, date: fixedDate }),
      "samtykker-alle-fronter-gjeldende-2026-05-04.csv",
    );
  });

  it("merker hele audit-historikken når currentOnly=false", () => {
    assert.equal(
      buildConsentCsvFilename({ currentOnly: false, frontId: null, date: fixedDate }),
      "samtykker-alle-fronter-all-historikk-2026-05-04.csv",
    );
  });

  it("inkluderer en sanitized prefiks av frontId", () => {
    const name = buildConsentCsvFilename({
      currentOnly: true,
      frontId: "abc12345-bad/chars",
      date: fixedDate,
    });
    // Forventer at "/" i frontId blir "_" og at vi ikke får lenger
    // prefiks enn 8 tegn av sanitized form.
    assert.match(name, /^samtykker-front-[A-Za-z0-9._-]{1,8}-gjeldende-2026-05-04\.csv$/);
    assert.equal(name.includes("/"), false);
  });
});

describe("buildConsentCsv — struktur og kategori-kolonner", () => {
  const baseRow: ConsentCsvRow = {
    createdAt: new Date("2026-05-04T08:00:00Z"),
    customerId: null,
    visitorHash: "abc123",
    frontId: "front-1",
    source: "banner",
    bannerVersion: 3,
    isCurrent: true,
    purposes: { necessary: true, marketing: false, analytics: true },
  };

  it("starter med BOM så Excel åpner æøå riktig", () => {
    const csv = buildConsentCsv([baseRow]);
    assert.equal(csv.charCodeAt(0), 0xfeff);
  });

  it("har header med faste kolonner + sortert kategori-rekkefølge", () => {
    const csv = buildConsentCsv([baseRow]);
    const firstLine = csv.replace(/^\uFEFF/, "").split("\r\n")[0];
    assert.equal(
      firstLine,
      "tidspunkt,kunde_eller_visitor,kilde,banner_versjon,front_id,is_current,analytics,marketing,necessary",
    );
  });

  it("union-er kategori-nøkler på tvers av rader", () => {
    const csv = buildConsentCsv([
      { ...baseRow, purposes: { necessary: true } },
      { ...baseRow, purposes: { marketing: true, functional: false } },
    ]);
    const header = csv.replace(/^\uFEFF/, "").split("\r\n")[0];
    // Alfabetisk: functional, marketing, necessary.
    assert.equal(header.endsWith("functional,marketing,necessary"), true);
  });

  it("emitterer 'true'/'false'/'' per kategori-celle", () => {
    const csv = buildConsentCsv([
      { ...baseRow, purposes: { a: true, b: false } },
      { ...baseRow, purposes: { a: true } },
    ]);
    const lines = csv.replace(/^\uFEFF/, "").split("\r\n").filter(Boolean);
    // Header + 2 rader.
    assert.equal(lines.length, 3);
    // Siste to kolonner = a, b.
    assert.equal(lines[1].endsWith(",true,false"), true);
    assert.equal(lines[2].endsWith(",true,"), true);
  });

  it("formaterer kunde-feltet som customer:<id> eller anon:<hash>", () => {
    const csv = buildConsentCsv([
      { ...baseRow, customerId: "cust-1", visitorHash: null },
      { ...baseRow, customerId: null, visitorHash: "v-1" },
    ]);
    const lines = csv.replace(/^\uFEFF/, "").split("\r\n").filter(Boolean);
    assert.equal(lines[1].split(",")[1], "customer:cust-1");
    assert.equal(lines[2].split(",")[1], "anon:v-1");
  });
});

describe("buildConsentCsv — formel-injection og escape", () => {
  it("nullifiserer formel-trigger i kategori-nøkler (header)", () => {
    // En ondsinnet kunde kunne i prinsippet poste vilkårlige nøkler i
    // POST /api/consent — kategori-nøkkelen havner som header-celle.
    const csv = buildConsentCsv([
      {
        createdAt: new Date("2026-05-04T08:00:00Z"),
        customerId: "c1",
        visitorHash: null,
        frontId: "f1",
        source: "banner",
        bannerVersion: 1,
        isCurrent: true,
        purposes: { '=cmd|"/c calc"!A1': true, normal: true },
      },
    ]);
    const header = csv.replace(/^\uFEFF/, "").split("\r\n")[0];
    // Den farlige nøkkelen skal være tab-prefikset OG quote-escaped fordi
    // den inneholder kommaer/anførselstegn — Excel/Sheets vil dermed ikke
    // tolke cellen som formel.
    assert.equal(/(^|,)=cmd/.test(header), false, "ingen celle skal starte med =cmd");
    assert.match(header, /"\t=cmd/);
  });

  it("nullifiserer formel-trigger i source-feltet (defensivt)", () => {
    const csv = buildConsentCsv([
      {
        createdAt: new Date("2026-05-04T08:00:00Z"),
        customerId: "c1",
        visitorHash: null,
        frontId: "f1",
        source: "=HYPERLINK(\"http://evil\",\"klikk\")",
        bannerVersion: 1,
        isCurrent: true,
        purposes: { necessary: true },
      },
    ]);
    const dataLine = csv.replace(/^\uFEFF/, "").split("\r\n")[1];
    // Siden cellen inneholder "(" og "\"" blir den quote-escaped, men
    // det viktige er at den ikke begynner med "=" når Excel parser den.
    assert.equal(/(^|,)=HYPERLINK/.test(dataLine), false);
    assert.match(dataLine, /"\t=HYPERLINK/);
  });

  it("escaper kommaer og anførselstegn i øvrige felter", () => {
    const csv = buildConsentCsv([
      {
        createdAt: new Date("2026-05-04T08:00:00Z"),
        customerId: 'cust,with"quote',
        visitorHash: null,
        frontId: "f1",
        source: "banner",
        bannerVersion: 1,
        isCurrent: true,
        purposes: { necessary: true },
      },
    ]);
    const dataLine = csv.replace(/^\uFEFF/, "").split("\r\n")[1];
    // Doble anførselstegn i innholdet skal være escapet til "" og hele
    // cellen skal være innelukket i ".
    assert.match(dataLine, /"customer:cust,with""quote"/);
  });
});
