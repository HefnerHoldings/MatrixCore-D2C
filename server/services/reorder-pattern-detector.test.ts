// Task #786 — unit-tester for pattern-detektoren. Rene funksjoner,
// ingen DB. Vi konstruerer ordre-rader manuelt og verifiserer at vi
// detekterer / forkaster mønstre etter spec.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectReorderPatterns,
  detectProactivePatterns,
  type OrderRow,
} from "./reorder-pattern-detector";

const DAY_MS = 24 * 60 * 60 * 1000;

function row(customerId: string, productId: string, daysAgo: number, now: Date): OrderRow {
  return { customerId, productId, createdAt: new Date(now.getTime() - daysAgo * DAY_MS) };
}

test("detectReorderPatterns: ignorerer kunder med kun 1 ordre", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  const rows = [row("c1", "p1", 30, now)];
  const candidates = detectReorderPatterns(rows, { now });
  assert.equal(candidates.length, 0);
});

test("detectReorderPatterns: detekterer konsistent månedlig kadens", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  // Tre kjøp ca. 30 dager fra hverandre, neste-forventede er rundt nå.
  const rows = [
    row("c1", "p1", 90, now),
    row("c1", "p1", 60, now),
    row("c1", "p1", 30, now),
  ];
  const candidates = detectReorderPatterns(rows, { now });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].customerId, "c1");
  assert.equal(candidates[0].intervalDays, 30);
  assert.equal(candidates[0].orderCount, 3);
});

test("detectReorderPatterns: forkaster intervaller utenfor median ±20 %", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  // 30, så 60 → median = 45, men 30 er 33 % under og 60 er 33 % over → inkonsistent.
  const rows = [
    row("c1", "p1", 90, now),
    row("c1", "p1", 60, now),
    row("c1", "p1", 0, now),
  ];
  const candidates = detectReorderPatterns(rows, { now });
  assert.equal(candidates.length, 0);
});

test("detectReorderPatterns: forkaster når neste-forventede er utenfor due-vindu", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  // Siste kjøp var for 5 dager siden, intervall ~30 → forventes om ~25 dager,
  // langt utenfor default ±3-dagers vindu.
  const rows = [
    row("c1", "p1", 65, now),
    row("c1", "p1", 35, now),
    row("c1", "p1", 5, now),
  ];
  const candidates = detectReorderPatterns(rows, { now });
  assert.equal(candidates.length, 0);
});

test("detectReorderPatterns: forkaster intervaller under min (14d)", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  // 7-dagers intervall — for kort, antakelig promo / dobbeltkjøp.
  const rows = [
    row("c1", "p1", 14, now),
    row("c1", "p1", 7, now),
    row("c1", "p1", 0, now),
  ];
  const candidates = detectReorderPatterns(rows, { now });
  assert.equal(candidates.length, 0);
});

test("detectReorderPatterns: skiller mellom kunder/produkter", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  const rows = [
    // c1 + p1 — gyldig kandidat.
    row("c1", "p1", 60, now),
    row("c1", "p1", 30, now),
    // c2 + p1 — bare 1 ordre, ikke en kandidat.
    row("c2", "p1", 30, now),
    // c1 + p2 — gyldig kandidat.
    row("c1", "p2", 84, now),
    row("c1", "p2", 56, now),
    row("c1", "p2", 28, now),
  ];
  const candidates = detectReorderPatterns(rows, { now });
  assert.equal(candidates.length, 2);
  const keys = candidates.map((c) => `${c.customerId}::${c.productId}`).sort();
  assert.deepEqual(keys, ["c1::p1", "c1::p2"]);
});

test("detectReorderPatterns: ignorerer rader uten customerId/productId", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  const rows: OrderRow[] = [
    { customerId: "", productId: "p1", createdAt: new Date(now.getTime() - 60 * DAY_MS) },
    { customerId: "c1", productId: "", createdAt: new Date(now.getTime() - 30 * DAY_MS) },
  ];
  const candidates = detectReorderPatterns(rows, { now });
  assert.equal(candidates.length, 0);
});

// ----- proaktiv variant -----------------------------------

test("detectProactivePatterns: detekterer kunde 7 dager før forventet tomt", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  // 30-dagers kadens. Siste ordre for 23 dager siden → tomt om ~7 dager.
  const rows = [
    row("c1", "p1", 83, now),
    row("c1", "p1", 53, now),
    row("c1", "p1", 23, now),
  ];
  const candidates = detectProactivePatterns(rows, { now });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].customerId, "c1");
  assert.equal(candidates[0].intervalDays, 30);
  // Tomt-vinduet er 5–10 dager fram i tid.
  assert.ok(candidates[0].daysUntilRunout >= 5 && candidates[0].daysUntilRunout <= 10);
  assert.ok(candidates[0].predictedRunoutAt.getTime() > now.getTime());
});

test("detectProactivePatterns: forkaster kandidater allerede tomt (passert)", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  // 30-dagers kadens, siste ordre for 31 dager siden → forventet tomt for 1 dag siden.
  const rows = [
    row("c1", "p1", 91, now),
    row("c1", "p1", 61, now),
    row("c1", "p1", 31, now),
  ];
  const candidates = detectProactivePatterns(rows, { now });
  assert.equal(candidates.length, 0);
});

test("detectProactivePatterns: forkaster kandidater for langt fram i tid", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  // 30-dagers kadens, siste ordre i går → forventet tomt om ~29 dager.
  const rows = [
    row("c1", "p1", 61, now),
    row("c1", "p1", 31, now),
    row("c1", "p1", 1, now),
  ];
  const candidates = detectProactivePatterns(rows, { now });
  assert.equal(candidates.length, 0);
});

test("detectProactivePatterns: respekterer custom min/maxDaysAhead-vindu", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  // Tomt om ~14 dager — utenfor default 5-10, men innenfor 10-20.
  const rows = [
    row("c1", "p1", 76, now),
    row("c1", "p1", 46, now),
    row("c1", "p1", 16, now),
  ];
  assert.equal(detectProactivePatterns(rows, { now }).length, 0);
  const c = detectProactivePatterns(rows, { now, minDaysAhead: 10, maxDaysAhead: 20 });
  assert.equal(c.length, 1);
  assert.equal(c[0].intervalDays, 30);
});

test("detectProactivePatterns: sorterer tidligst tomt-dato først", () => {
  const now = new Date("2026-05-03T00:00:00Z");
  const rows = [
    // c1 — tomt om ~9 dager
    row("c1", "p1", 81, now), row("c1", "p1", 51, now), row("c1", "p1", 21, now),
    // c2 — tomt om ~6 dager
    row("c2", "p1", 84, now), row("c2", "p1", 54, now), row("c2", "p1", 24, now),
  ];
  const candidates = detectProactivePatterns(rows, { now });
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].customerId, "c2");
  assert.equal(candidates[1].customerId, "c1");
});
