// Task #608 — Pulse-toppen: gjenkjøps-aggregat.
//
// Vi tester den rene helperen `computeRepurchaseRateFromCounts` som
// gjør selve kalkulasjonen. Det dekker kontrakten som UI-en bygger på,
// uten å trenge DB. SQL-spørringen som mater helperen er enkel
// (`GROUP BY customer_id` med statusfilter og NULL-eksklusjon) og er
// dermed ikke verdt å mocke ut — det er kalkulasjonen som har de
// interessante kant-tilfellene.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { computeRepurchaseRateFromCounts, computeDeltaPct } from "./analytics-service";

test("repurchase: tomt input → null rate, 0 i begge tellere", () => {
  const r = computeRepurchaseRateFromCounts([]);
  assert.equal(r.totalCustomers, 0);
  assert.equal(r.repeatCustomers, 0);
  // Viktig: rate skal være null (ikke 0) når vi mangler grunnlag.
  // 0/0 = NaN; vi velger eksplisitt null så UI kan vise "—" i stedet
  // for å feilaktig si "0 %".
  assert.equal(r.repurchaseRate, null);
});

test("repurchase: kun én ordre per kunde → rate=0 (ingen gjenkjøpere)", () => {
  const r = computeRepurchaseRateFromCounts([1, 1, 1, 1]);
  assert.equal(r.totalCustomers, 4);
  assert.equal(r.repeatCustomers, 0);
  assert.equal(r.repurchaseRate, 0);
});

test("repurchase: alle har 2+ ordre → rate=1.0", () => {
  const r = computeRepurchaseRateFromCounts([2, 3, 5]);
  assert.equal(r.totalCustomers, 3);
  assert.equal(r.repeatCustomers, 3);
  assert.equal(r.repurchaseRate, 1);
});

test("repurchase: blandet — 2 av 5 har gjenkjøpt → 0.4", () => {
  const r = computeRepurchaseRateFromCounts([1, 2, 1, 1, 4]);
  assert.equal(r.totalCustomers, 5);
  assert.equal(r.repeatCustomers, 2);
  assert.equal(r.repurchaseRate, 0.4);
});

test("repurchase: terskelen er ≥2, ikke >2 (én kunde med 2 ordre er gjenkjøper)", () => {
  const r = computeRepurchaseRateFromCounts([2]);
  assert.equal(r.repeatCustomers, 1);
  assert.equal(r.repurchaseRate, 1);
});

test("repurchase: 0-tellere filtreres bort defensivt (skal aldri komme fra SQL, men …)", () => {
  // Hvis SQL-en noen gang produserer en 0-rad (f.eks. ved buggy join),
  // skal helperen ikke regne dem inn i nevneren — ellers fortynner det
  // raten kunstig. Filtreringen sikrer at vi ikke mister tillit til
  // KPI-en hvis dataformatet endres.
  const r = computeRepurchaseRateFromCounts([0, 0, 2, 2, 1]);
  assert.equal(r.totalCustomers, 3);
  assert.equal(r.repeatCustomers, 2);
  assert.equal(r.repurchaseRate, 2 / 3);
});

test("repurchase: NaN/Infinity ignoreres (defensiv mot rar Number()-coercion)", () => {
  // SQL `count()` returnerer alltid heltall, men vi går gjennom
  // `Number(r.orderCount)` i kallsiden. Defensiv check her hindrer at
  // en rar verdi (f.eks. fra et tomt aggregate-felt) kan trekke raten
  // ned i NaN-land.
  const r = computeRepurchaseRateFromCounts([NaN, Infinity, 2, 1]);
  assert.equal(r.totalCustomers, 2);
  assert.equal(r.repeatCustomers, 1);
  assert.equal(r.repurchaseRate, 0.5);
});

test("repurchase: vindu og NULL-customer-tall propagerer uendret", () => {
  // Helperen er en ren passthrough for vindu og NULL-customer-tellere
  // — vi vil at API-svaret kan rapportere disse uten ekstra logikk.
  const r = computeRepurchaseRateFromCounts([1, 2], 60, 17);
  assert.equal(r.windowDays, 60);
  assert.equal(r.ordersWithoutCustomerId, 17);
});

test("repurchase: previous og deltaPct er null som standard fra ren helper", () => {
  // Helperen kjenner kun én periode. DB-laget setter previous/deltaPct
  // basert på en ekstra spørring; standardverdiene skal være null slik
  // at UI tolker det som "vis ingen trend".
  const r = computeRepurchaseRateFromCounts([1, 2], 90, 0);
  assert.equal(r.previous, null);
  assert.equal(r.deltaPct, null);
});

// Task #613 — trend-pil mot forrige periode
test("deltaPct: positiv endring rundes til hele prosent", () => {
  // 1 % → 1.5 % er en relativ økning på 50 %
  assert.equal(computeDeltaPct(0.015, 0.01), 50);
});

test("deltaPct: negativ endring rundes til hele prosent", () => {
  // 2 % → 1 % er en relativ nedgang på 50 %
  assert.equal(computeDeltaPct(0.01, 0.02), -50);
});

test("deltaPct: ingen endring → 0 (vises som ↑ +0 %)", () => {
  assert.equal(computeDeltaPct(0.012, 0.012), 0);
});

test("deltaPct: previous=null → null (mangler sammenligningsgrunnlag)", () => {
  assert.equal(computeDeltaPct(0.012, null), null);
});

test("deltaPct: current=null → null (kan ikke regne uten verdi nå)", () => {
  assert.equal(computeDeltaPct(null, 0.012), null);
});

test("deltaPct: previous=0 → null (kan ikke dele på null)", () => {
  // Spesielt viktig for konvertering/gjenkjøp: hvis forrige rate var 0
  // ville en naiv (cur - 0) / 0 gitt Infinity. Vi velger å ikke vise
  // trend i det tilfellet i stedet for å vise "+∞ %".
  assert.equal(computeDeltaPct(0.01, 0), null);
});

test("deltaPct: NaN/Infinity inputs → null (defensiv mot rar tallcoercion)", () => {
  assert.equal(computeDeltaPct(NaN, 0.01), null);
  assert.equal(computeDeltaPct(0.01, Infinity), null);
});
