// Task #786 — unit-tester for pattern-detektoren. Rene funksjoner,
// ingen DB. Vi konstruerer ordre-rader manuelt og verifiserer at vi
// detekterer / forkaster mønstre etter spec.

import { test } from "node:test";
import assert from "node:assert/strict";
import { detectReorderPatterns, type OrderRow } from "./reorder-pattern-detector";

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
