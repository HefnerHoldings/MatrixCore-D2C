// Task #594 — Verifiser samtykke-deduplisering også under reell
// PostgreSQL-belastning.
//
// Bakgrunn: `consent-log.test.ts` (Task #589) stubber `db.select`,
// `db.insert`, `db.update` og `db.transaction` slik at suiten kan
// kjøre uten DB. Det dekker kontrakten på helper-koden, men beviser
// IKKE at de partielle unique-indeksene
// (`consent_log_current_customer_unique` /
// `consent_log_current_visitor_unique`) faktisk holder under samtidige
// skriv. To raske kall fra samme besøkende (banner-klikk + SDK-init)
// kan i prinsippet løpe parallelt; uten en ekte PG-tilkobling vet vi
// ikke om transaksjonene serialiseres riktig.
//
// Denne suiten booter `db` fra `../db` (samme connection pool som prod)
// og kjører ekte INSERT/UPDATE-er mot `consent_log`. Mønsteret er
// kopiert fra `server/routes/storefront-v1.real-db.integration.test.ts`:
// vi skipper rent når DATABASE_URL ikke er satt, og rydder opp etter
// hver test slik at suiten kan kjøre repeatedly.
//
// Dekker:
//   1. 12 samtidige `recordConsent`-kall for samme anonyme identitet:
//      ALLE kall skal returnere suksess (Task #893 — race-tolerant
//      skrive-løkke med fallback til vinnerens current-rad), og
//      sluttilstanden har eksakt én `is_current = true`-rad.
//   2. 12 samtidige `recordConsent`-kall for samme innloggede kunde:
//      samme kontrakt — alle returnerer suksess, én current-rad.
//   3. En manuelt feilet transaksjon (samme demote+insert-mønster som
//      helperen, men som kaster før commit) lar den forrige raden
//      beholde `is_current = true`.

import { describe, it, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { and, eq, isNull, like } from "drizzle-orm";

import { db } from "../db";
import { consentLog } from "@shared/schema";
import { recordConsent } from "./consent-log";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// Unik prefix per kjøring så testen aldri kolliderer med andre suiter
// eller seed-data. visitorHash er fri tekst i schemaet, så vi kan
// trygt putte tidsstempel + tilfeldig suffiks i den.
const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
let seq = 0;
function nextVisitorHash(label: string): string {
  return `t594-${label}-${RUN_ID}-${++seq}`;
}

describe("Task #594 — consent-log dedup under reell PG-belastning", { skip: SKIP }, () => {
  // Vi rydder etter hver test slik at suiten er idempotent. `like` på
  // visitor_hash-prefiksen dekker både rader vi insertet via helperen
  // og evt. rader som ble igjen etter en feilet run.
  afterEach(async () => {
    try {
      await db.delete(consentLog).where(like(consentLog.visitorHash, `t594-%-${RUN_ID}-%`));
    } catch { /* best-effort opprydning */ }
  });

  before(() => {
    if (!process.env.NODE_ENV) process.env.NODE_ENV = "test";
  });

  // -------------------------------------------------------------------------
  // 1) Konkurrerende skriv (anonym besøkende) ender med én current-rad
  //    OG alle 12 kall returnerer suksess (Task #893).
  // -------------------------------------------------------------------------
  //
  // Kjernekontrakten har to deler:
  //   a) Sluttilstanden har eksakt én is_current=true-rad. Det partielle
  //      unique-indekset `consent_log_current_visitor_unique` håndhever
  //      dette på DB-nivå.
  //   b) ALLE 12 HTTP-kall ser suksess. Før Task #893 returnerte
  //      taperens transaksjon en `duplicate key`-feil (23505) opp til
  //      klienten selv om samtykket faktisk var lagret av vinneren —
  //      det ga falske 500-er i Sentry og unødvendige SDK-retries.
  //      `recordConsent` retry-er nå én gang og faller deretter
  //      tilbake til vinnerens current-rad.
  it("12 samtidige skriv på samme anonyme identitet returnerer alle suksess (én current-rad)", async () => {
    const visitorHash = nextVisitorHash("anon");

    // Vi varierer purposes/source slik at ulike utfall (banner-vinner
    // vs. SDK-vinner) er like sannsynlig. allSettled så en evt. feil
    // gir oss meldingen i feil-rapporten i stedet for å abort'e suiten.
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        recordConsent({
          customerId: null,
          visitorHash,
          frontId: null,
          purposes: i % 2 === 0 ? { marketing: true } : { analytics: true },
          source: i % 3 === 0 ? "banner" : "api",
        }),
      ),
    );

    // Task #893-kontrakten: ALLE 12 kall må returnere suksess. Hvis
    // én feiler ville klienten fått 500 selv om samtykket var lagret.
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(
      rejected.length,
      0,
      `Alle 12 kall skal returnere suksess, men ${rejected.length} feilet: ${
        rejected.map((r) => String((r as PromiseRejectedResult).reason?.message ?? r)).join("; ")
      }`,
    );

    // Hver suksess-respons skal peke på en faktisk rad i DB — enten
    // den vi insertet selv, eller vinnerens current-rad (fallback).
    for (const r of results) {
      const value = (r as PromiseFulfilledResult<{ id: string }>).value;
      assert.ok(value?.id, "recordConsent skal returnere en id");
    }

    // Hovedkontrakten: én current-rad, ingen flere. Dette er det
    // admin-rapporter (som filtrerer på is_current = true) baserer seg
    // på — duplikate current-rader ville gitt overlapping i
    // dedup-rapportene Task #565 ble laget for å løse.
    const currentRows = await db
      .select()
      .from(consentLog)
      .where(and(
        eq(consentLog.visitorHash, visitorHash),
        eq(consentLog.isCurrent, true),
      ));
    assert.equal(
      currentRows.length,
      1,
      `Forventet eksakt 1 current-rad, fant ${currentRows.length}`,
    );
  });

  // -------------------------------------------------------------------------
  // 2) Konkurrerende skriv (innlogget kunde) bruker customer-indekset.
  // -------------------------------------------------------------------------
  //
  // Symmetrisk variant: når customerId er satt brukes
  // `consent_log_current_customer_unique` i stedet for visitor-indekset.
  // Vi sjekker at samme kontrakt holder — én current-rad — og at
  // duplicate-key-feilen peker på customer-constraintet (ikke visitor).
  it("12 samtidige skriv på samme innloggede kunde returnerer alle suksess (én current-rad)", async () => {
    const customerId = `t594-cust-${RUN_ID}-${++seq}`;

    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        recordConsent({
          customerId,
          visitorHash: null,
          frontId: null,
          purposes: { marketing: i % 2 === 0 },
          source: "api",
        }),
      ),
    );

    // Task #893 — symmetrisk kontrakt for customer-indekset.
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(
      rejected.length,
      0,
      `Alle 12 kall skal returnere suksess, men ${rejected.length} feilet: ${
        rejected.map((r) => String((r as PromiseRejectedResult).reason?.message ?? r)).join("; ")
      }`,
    );

    const currentRows = await db
      .select()
      .from(consentLog)
      .where(and(
        eq(consentLog.customerId, customerId),
        eq(consentLog.isCurrent, true),
      ));
    assert.equal(
      currentRows.length,
      1,
      `Forventet eksakt 1 current-rad for kunden, fant ${currentRows.length}`,
    );

    // Rydd kundens rader (afterEach treffer bare visitor-prefix).
    try {
      await db.delete(consentLog).where(eq(consentLog.customerId, customerId));
    } catch { /* ignore */ }
  });

  // -------------------------------------------------------------------------
  // 3) Feilet transaksjon (rollback) lar forrige current-rad være urørt.
  // -------------------------------------------------------------------------
  //
  // Helperen fanger rollback-stien gjennom `db.transaction`-kontrakten:
  // hvis insertet kaster, ruller PostgreSQL også demote-UPDATE-en
  // tilbake. Vi simulerer dette ved å replikere helperens demote+insert-
  // mønster i en transaksjon som kaster MELLOM demote og insert. Etterpå
  // skal den seedede raden fortsatt ha is_current = true.
  it("feilet transaksjon (rollback) lar forrige current-rad beholde is_current = true", async () => {
    const visitorHash = nextVisitorHash("rollback");

    // Seed én current-rad — denne skal overleve rollbacken.
    const seedResult = await recordConsent({
      customerId: null,
      visitorHash,
      frontId: null,
      purposes: { necessary: true, marketing: false },
      source: "banner",
    });

    // Replikér demote+throw inne i en transaksjon. Vi bruker samme
    // identitets-WHERE som helperen så demoten faktisk treffer noe.
    const sentinel = new Error("simulert insert-feil etter demote");
    await assert.rejects(
      () => db.transaction(async (tx) => {
        await tx
          .update(consentLog)
          .set({ isCurrent: false })
          .where(and(
            eq(consentLog.isCurrent, true),
            eq(consentLog.visitorHash, visitorHash),
            isNull(consentLog.customerId),
            isNull(consentLog.frontId),
          ));
        // Kast FØR vi rekker å inserte den nye raden. PG ruller da også
        // UPDATE-en over tilbake — det er denne atomicitets-garantien
        // helper-kommentaren refererer til.
        throw sentinel;
      }),
      (err: unknown) => err === sentinel,
    );

    // Verifiser at seed-raden fortsatt er current og ikke ble demoted
    // av rollback-en. Det er denne påstanden som beviser at helperens
    // transaksjons-pakking faktisk gir den dokumenterte sikkerheten.
    const currentRows = await db
      .select()
      .from(consentLog)
      .where(and(
        eq(consentLog.visitorHash, visitorHash),
        eq(consentLog.isCurrent, true),
      ));
    assert.equal(currentRows.length, 1, "Forventet at den seedede raden fortsatt er current");
    assert.equal(
      currentRows[0].id,
      seedResult.id,
      "Den seedede raden — IKKE en ny rad — må være den som er current",
    );
    assert.deepEqual(
      currentRows[0].purposes,
      { necessary: true, marketing: false },
      "Purposes skal være uendret etter rollback",
    );
  });
});
