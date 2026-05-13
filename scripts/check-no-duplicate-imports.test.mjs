#!/usr/bin/env node
// Task #2187 — Tester for check-no-duplicate-imports.mjs.
// Kjøres via: `node --test scripts/check-no-duplicate-imports.test.mjs`
//
// Lager en isolert temp-katalog med syntetiske `client/src`-filer, kopierer
// guard-scriptet inn under <tmp>/scripts/ slik at scriptets ROOT-resolver
// (`new URL("..", import.meta.url)`) peker på <tmp>, og kjører guarden som
// subprocess for å verifisere exit-koder + stderr-meldinger.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";

const SCRIPT = new URL("./check-no-duplicate-imports.mjs", import.meta.url).pathname;
const SCRIPT_SRC = readFileSync(SCRIPT, "utf8");

function runFixture(files) {
  const root = mkdtempSync(join(tmpdir(), "dup-imports-"));
  try {
    mkdirSync(join(root, "scripts"), { recursive: true });
    mkdirSync(join(root, "client", "src"), { recursive: true });
    writeFileSync(join(root, "scripts", "check-no-duplicate-imports.mjs"), SCRIPT_SRC);
    for (const [rel, content] of Object.entries(files)) {
      const full = join(root, "client", "src", rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    const result = spawnSync(
      process.execPath,
      [join(root, "scripts", "check-no-duplicate-imports.mjs")],
      { encoding: "utf8" },
    );
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("ren fil uten duplikater passerer", () => {
  const r = runFixture({
    "ok.tsx": `import { useState } from "react";\nimport { useTranslation } from "react-i18next";\nexport const X = 1;\n`,
  });
  assert.equal(r.code, 0, r.stderr || r.stdout);
});

test("to verdi-imports fra samme modul fanges", () => {
  const r = runFixture({
    "dup.tsx": `import { useState } from "react";\nimport { useEffect } from "react";\nexport const X = 1;\n`,
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /dup\.tsx/);
  assert.match(r.stderr, /"react"/);
});

test("multiline import-blokk teller som én og fanger duplikat etterpå", () => {
  const r = runFixture({
    "multi.tsx": `import {\n  useState,\n  useEffect,\n} from "react";\nimport { useMemo } from "react";\nexport const X = 1;\n`,
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /multi\.tsx/);
});

test("import type + verdi-import fra samme modul er lov", () => {
  const r = runFixture({
    "typeval.tsx": `import type { FC } from "react";\nimport { useState } from "react";\nexport const X: any = 1;\n`,
  });
  assert.equal(r.code, 0, r.stderr);
});

test("to import type fra samme modul fanges", () => {
  const r = runFixture({
    "typedup.tsx": `import type { FC } from "react";\nimport type { ReactNode } from "react";\nexport const X: any = 1;\n`,
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /import type/);
});

test("side-effekt-imports (uten from) ignoreres", () => {
  const r = runFixture({
    "sideeffect.tsx": `import "./a.css";\nimport "./a.css";\nimport { x } from "./mod";\nexport const X = 1;\n`,
  });
  assert.equal(r.code, 0, r.stderr);
});

test("trailing-comment etter import-linje håndteres", () => {
  const r = runFixture({
    "comment.tsx": `import { a } from "./x"; // first\nimport { b } from "./x"; // second\nexport const X = 1;\n`,
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /comment\.tsx/);
});
