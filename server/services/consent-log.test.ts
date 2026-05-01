// Task #589 — Enhetstester for `recordConsent`-helperen.
//
// Bakgrunn: Task #565 introduserte felles skrivelogikk slik at både
// banneret (`POST /api/consent`) og storefront-SDK
// (`POST /api/storefront/v1/consent`) ender opp med ett gjeldende
// (`is_current = true`) consent-rad per (customerId|visitorHash, frontId)-
// par. Den eksisterende integrasjonstesten i
// `routes/storefront-v1.integration.test.ts` dekker bare ett enkelt
// SDK-kall mot et tomt sett — den verifiserer ikke selve sammenslåingen
// eller at banner+SDK i sekvens ender med ett current-row.
//
// Disse testene dekker:
//   1. Ny besøkende → første rad insertes uten demote.
//   2. SDK { kind: granted } over banner-rad → eksisterende purposes
//      bevares, ny nøkkel flettes inn.
//   3. Banner-skriv over en SDK-rad → banner-purposes overstyrer.
//   4. Forrige rad får `is_current = false` (eksplisitt SET-verdi
//      verifiseres via stub).
//   5. Identitets-matching: customerId vinner over visitorHash når
//      begge er satt; anonyme oppslag krever customer_id IS NULL.
//   6. frontId NULL og frontId satt holdes adskilt i WHERE.
//
// Stub-mønsteret følger `routes/storefront-v1.integration.test.ts`:
// vi mutere singleton-`db`-objektet og restorer i `after`.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../db";
import { recordConsent } from "./consent-log";

// ---------------------------------------------------------------------------
// Stub-tilstand
// ---------------------------------------------------------------------------
//
// `latestRow` er det stub-en returnerer fra `select().from(consentLog)…`.
// Tester kan sette den til null (ny besøkende) eller en eksisterende rad
// (merge-scenarier). `insertedValues`, `updateCalls` og `selectWhereCalls`
// er audit-spies som lar oss inspisere hva helperen sendte til DB.

let latestRow: Record<string, unknown> | null = null;
let insertedValues: Array<Record<string, unknown>> = [];
let updateCalls: Array<{ where: unknown; setValues: Record<string, unknown> }> = [];
let selectWhereCalls: unknown[] = [];

interface SavedDb {
  select?: typeof db.select;
  insert?: typeof db.insert;
  update?: typeof db.update;
  transaction?: typeof db.transaction;
}
const savedDb: SavedDb = {};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyChain = any;

function stubDb(): void {
  savedDb.select = db.select;
  savedDb.insert = db.insert;
  savedDb.update = db.update;
  savedDb.transaction = db.transaction;

  // `recordConsent` pakker hele demote+insert i en transaksjon. Uten en
  // ekte PG-pool må vi delegere transaksjonen tilbake til samme stubbede
  // `db`-objekt slik at `tx.select`/`tx.insert`/`tx.update` peker på
  // våre stubs.
  (db as unknown as { transaction: unknown }).transaction = (async (
    fn: (tx: typeof db) => Promise<unknown>,
  ) => fn(db)) as unknown as typeof db.transaction;

  (db as unknown as { select: unknown }).select = ((_cols?: unknown) => ({
    from: (_table: unknown) => {
      const chain: AnyChain = {};
      const result = () => Promise.resolve(latestRow ? [latestRow] : []);
      // Alle kjede-leddene returnerer seg selv slik at .where().orderBy().limit()
      // fungerer i hvilken som helst rekkefølge.
      const passThrough = ["orderBy", "limit", "offset"];
      for (const k of passThrough) chain[k] = () => chain;
      chain.where = (w: unknown) => { selectWhereCalls.push(w); return chain; };
      chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        result().then(resolve, reject);
      chain.catch = (reject: (e: unknown) => unknown) => result().catch(reject);
      chain.finally = (cb: () => void) => result().finally(cb);
      chain.execute = () => result();
      return chain;
    },
  })) as unknown as typeof db.select;

  (db as unknown as { insert: unknown }).insert = ((_table: unknown) => ({
    values(vals: Record<string, unknown>) {
      insertedValues.push(vals);
      const row = {
        id: `inserted-${insertedValues.length}`,
        createdAt: new Date("2026-05-01T12:00:00Z"),
        ...vals,
      };
      const builder: AnyChain = {
        returning: (_cols?: unknown) => Promise.resolve([row]),
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          Promise.resolve([row]).then(resolve, reject),
      };
      return builder;
    },
  })) as unknown as typeof db.insert;

  (db as unknown as { update: unknown }).update = ((_table: unknown) => ({
    set: (vals: Record<string, unknown>) => ({
      where: (w: unknown) => {
        updateCalls.push({ where: w, setValues: vals });
        return Promise.resolve();
      },
    }),
  })) as unknown as typeof db.update;
}

function restoreDb(): void {
  if (savedDb.select) db.select = savedDb.select;
  if (savedDb.insert) db.insert = savedDb.insert;
  if (savedDb.update) db.update = savedDb.update;
  if (savedDb.transaction) db.transaction = savedDb.transaction;
}

// ---------------------------------------------------------------------------
// SQL-introspeksjon — finner kolonne-referanser i en Drizzle-WHERE-condition
// ---------------------------------------------------------------------------
//
// Drizzle bygger WHERE som et SQL-objekt med `queryChunks`. `eq(col, val)`,
// `isNull(col)` og `and(...)` legger Column-instanser inn som chunks.
// Column-instanser har en `name`-streng (DB-kolonnenavn, f.eks.
// "customer_id") og en `table`-referanse. Ved å gå rekursivt gjennom
// chunks kan vi finne ut HVILKE kolonner WHERE filtrerer på — nok til å
// skille "customerId vinner" fra "anonym oppslag".

function extractColumnNames(
  node: unknown,
  out: Set<string> = new Set(),
  seen: WeakSet<object> = new WeakSet(),
): Set<string> {
  if (!node || typeof node !== "object") return out;
  if (seen.has(node as object)) return out;
  seen.add(node as object);
  const obj = node as Record<string, unknown>;
  if (typeof obj.name === "string" && obj.table && typeof obj.table === "object") {
    out.add(obj.name);
  }
  const chunks = obj.queryChunks;
  if (Array.isArray(chunks)) {
    for (const c of chunks) extractColumnNames(c, out, seen);
  }
  if (Array.isArray(node)) {
    for (const item of node) extractColumnNames(item, out, seen);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tester
// ---------------------------------------------------------------------------

describe("recordConsent — banner + SDK skriver én current-rad per identitet", () => {
  before(() => stubDb());
  after(() => restoreDb());

  beforeEach(() => {
    latestRow = null;
    insertedValues = [];
    updateCalls = [];
    selectWhereCalls = [];
  });

  it("ny besøkende: insertes som første rad uten å demotere noe", async () => {
    latestRow = null;

    const res = await recordConsent({
      customerId: null,
      visitorHash: "vh-anon-1",
      frontId: "front-A",
      purposes: { necessary: true, marketing: false },
      source: "banner",
    });

    assert.equal(insertedValues.length, 1, "én insert");
    assert.equal(updateCalls.length, 0, "ingen tidligere rad → ingen demote");
    assert.deepEqual(insertedValues[0].purposes, { necessary: true, marketing: false });
    assert.equal(insertedValues[0].isCurrent, true);
    assert.equal(insertedValues[0].source, "banner");
    assert.equal(insertedValues[0].visitorHash, "vh-anon-1");
    assert.equal(insertedValues[0].frontId, "front-A");
    assert.deepEqual(res.purposes, { necessary: true, marketing: false });
  });

  it("SDK partial { marketing: true } over banner-rad fletter inn uten å miste eksisterende kategorier", async () => {
    latestRow = {
      id: "row-banner-1",
      visitorHash: "vh-1",
      customerId: null,
      frontId: "front-A",
      purposes: { necessary: true, functional: false, analytics: false, marketing: false },
      isCurrent: true,
      createdAt: new Date(),
    };

    const res = await recordConsent({
      customerId: null,
      visitorHash: "vh-1",
      frontId: "front-A",
      purposes: { marketing: true },
      source: "api",
    });

    assert.equal(insertedValues.length, 1, "ny rad insertes (vi beholder full audit-historikk)");
    assert.equal(updateCalls.length, 1, "forrige rad demoteres");
    assert.deepEqual(
      insertedValues[0].purposes,
      { necessary: true, functional: false, analytics: false, marketing: true },
      "marketing oppdatert, øvrige kategorier bevart fra banner-rad",
    );
    assert.equal(insertedValues[0].isCurrent, true);
    assert.equal(insertedValues[0].source, "api");
    assert.deepEqual(res.purposes, {
      necessary: true, functional: false, analytics: false, marketing: true,
    });
  });

  it("banner-skriv over SDK-rad: full purposes-map overstyrer SDK-verdier", async () => {
    // SDK-en kan ha skrevet kun { marketing: true }. Når brukeren så
    // åpner banneret og klikker "Lagre valg" sender banneret et komplett
    // purposes-map. Resultatet skal være banner-mappet — også med
    // marketing satt til false, fordi banneret er den autoritative
    // brukerintensjonen.
    latestRow = {
      id: "row-sdk-1",
      visitorHash: "vh-2",
      customerId: null,
      frontId: "front-A",
      purposes: { marketing: true },
      isCurrent: true,
      createdAt: new Date(),
    };

    await recordConsent({
      customerId: null,
      visitorHash: "vh-2",
      frontId: "front-A",
      purposes: { necessary: true, functional: true, analytics: false, marketing: false },
      source: "banner",
    });

    assert.equal(updateCalls.length, 1);
    assert.deepEqual(
      insertedValues[0].purposes,
      { necessary: true, functional: true, analytics: false, marketing: false },
      "banner-purposes vinner — også marketing=false som overstyrer SDKs marketing=true",
    );
  });

  it("forrige rad markeres med is_current = false FØR ny rad insertes (atomisk i transaksjon)", async () => {
    latestRow = {
      id: "row-old",
      visitorHash: "vh-3",
      customerId: null,
      frontId: null,
      purposes: { marketing: true },
      isCurrent: true,
      createdAt: new Date(),
    };

    await recordConsent({
      customerId: null,
      visitorHash: "vh-3",
      frontId: null,
      purposes: { analytics: true },
      source: "api",
    });

    assert.equal(updateCalls.length, 1, "én demote-update");
    assert.equal(insertedValues.length, 1, "én ny rad");
    // Eksplisitt SET-verdi — kjernekontrakten for is_current-flagget.
    assert.equal(
      updateCalls[0].setValues.isCurrent,
      false,
      "demote-statementet må sette is_current = false",
    );
    // Demote-WHERE må filtrere på is_current = true + samme identitet,
    // ellers kunne den tatt med fremmede rader eller ikke truffet noen.
    const cols = extractColumnNames(updateCalls[0].where);
    assert.ok(cols.has("is_current"), "WHERE må filtrere på is_current");
    assert.ok(cols.has("visitor_hash"), "WHERE må filtrere på visitor_hash");
    assert.ok(cols.has("customer_id"),
      "WHERE må kreve customer_id IS NULL for anonym besøkende");
    assert.ok(cols.has("front_id"),
      "WHERE må filtrere på front_id (NULL eller =) for å unngå å demotere på tvers av fronter");
  });

  it("customerId vinner over visitorHash: WHERE inkluderer customer_id, ikke visitor_hash", async () => {
    // Når en besøkende logger inn etter å ha gitt samtykke som anonym
    // skal helperen lete etter det innloggede samtykket — ikke det
    // anonyme. customerId må derfor være den primære identitets-nøkkelen
    // og visitorHash skal IKKE være en del av WHERE.
    latestRow = null;

    await recordConsent({
      customerId: "cust-9",
      visitorHash: "vh-should-be-ignored",
      frontId: null,
      purposes: { marketing: true },
      source: "api",
    });

    assert.equal(selectWhereCalls.length, 1, "ett oppslag før insert");
    const cols = extractColumnNames(selectWhereCalls[0]);
    assert.ok(cols.has("customer_id"),
      "WHERE må filtrere på customer_id når customerId er satt");
    assert.ok(!cols.has("visitor_hash"),
      `WHERE skal IKKE inkludere visitor_hash når customerId er satt — fant kolonner: ${[...cols].join(", ")}`);
  });

  it("anonym besøkende: WHERE inkluderer både visitor_hash og customer_id (IS NULL)", async () => {
    // Symmetrisk motstykke til testen over: en anonym oppslag må
    // EKSPLISITT kreve customer_id IS NULL, ellers kunne den treffet en
    // innlogget rad som tilfeldigvis delte session-fingeravtrykket.
    latestRow = null;

    await recordConsent({
      customerId: null,
      visitorHash: "vh-anon-9",
      frontId: null,
      purposes: { marketing: true },
      source: "api",
    });

    assert.equal(selectWhereCalls.length, 1);
    const cols = extractColumnNames(selectWhereCalls[0]);
    assert.ok(cols.has("visitor_hash"),
      "WHERE må filtrere på visitor_hash for anonym besøkende");
    assert.ok(cols.has("customer_id"),
      "WHERE må kreve customer_id IS NULL for å ikke treffe innloggede rader");
  });

  it("frontId NULL og frontId satt holdes adskilt i identitets-oppslag", async () => {
    // Samme visitorHash kan ha to gjeldende rader — én global (front_id
    // IS NULL) og én per spesifikk front. Begge oppslagene må filtrere
    // på front_id slik at NULL-front ikke matcher en rad på front-X.
    latestRow = null;

    await recordConsent({
      customerId: null,
      visitorHash: "vh-front-test",
      frontId: null,
      purposes: { marketing: true },
      source: "api",
    });
    await recordConsent({
      customerId: null,
      visitorHash: "vh-front-test",
      frontId: "front-X",
      purposes: { marketing: true },
      source: "api",
    });

    assert.equal(selectWhereCalls.length, 2, "ett oppslag per kall");
    const colsNullFront = extractColumnNames(selectWhereCalls[0]);
    const colsWithFront = extractColumnNames(selectWhereCalls[1]);
    assert.ok(colsNullFront.has("front_id"),
      "NULL-front-oppslag må fortsatt filtrere på front_id (IS NULL)");
    assert.ok(colsWithFront.has("front_id"),
      "front-spesifikt oppslag må filtrere på front_id (=)");
  });

  it("kaster når både customerId og visitorHash mangler — ingen rad insertes", async () => {
    await assert.rejects(
      () => recordConsent({
        customerId: null,
        visitorHash: null,
        frontId: null,
        purposes: { marketing: true },
        source: "api",
      }),
      /customerId eller visitorHash/,
    );
    assert.equal(insertedValues.length, 0, "ingen insert ved valideringsfeil");
    assert.equal(updateCalls.length, 0, "ingen demote ved valideringsfeil");
  });

  it("banner → SDK i sekvens: mock-historikk simulerer at sluttilstand har én current-rad", async () => {
    // End-to-end-likt scenario. Vi kan ikke kjøre to separate kall mot
    // samme stub uten å rotere `latestRow` manuelt — så vi gjør det:
    //   1. Banner skriver { necessary: true, marketing: false } —
    //      ingen tidligere rad.
    //   2. SDK skriver { marketing: true } — bygger på rad 1.
    // Etter steg 2 skal:
    //   - Det være to insert-kall totalt.
    //   - Det være én demote (av rad 1).
    //   - Den siste insertede raden ha sammenslått purposes.

    // Steg 1 — banner.
    latestRow = null;
    await recordConsent({
      customerId: null,
      visitorHash: "vh-seq",
      frontId: "front-A",
      purposes: { necessary: true, marketing: false },
      source: "banner",
    });
    assert.equal(insertedValues.length, 1);
    assert.equal(updateCalls.length, 0);

    // Roter: stub-en må nå returnere det banneret skrev som "siste rad".
    // Kopierer purposes-feltet fra forrige insert slik at sammenslåingen
    // i steg 2 har et realistisk utgangspunkt.
    latestRow = {
      id: "inserted-1",
      visitorHash: "vh-seq",
      customerId: null,
      frontId: "front-A",
      purposes: insertedValues[0].purposes,
      isCurrent: true,
      createdAt: new Date(),
    };

    // Steg 2 — SDK partial-skriv.
    await recordConsent({
      customerId: null,
      visitorHash: "vh-seq",
      frontId: "front-A",
      purposes: { marketing: true },
      source: "api",
    });

    assert.equal(insertedValues.length, 2, "to inserts totalt (audit-historikk bevart)");
    assert.equal(updateCalls.length, 1, "én demote — av banner-raden");
    assert.equal(updateCalls[0].setValues.isCurrent, false,
      "demote må sette is_current = false");
    assert.deepEqual(
      insertedValues[1].purposes,
      { necessary: true, marketing: true },
      "siste current-rad inneholder sammenslått samtykke fra banner og SDK",
    );
    assert.equal(insertedValues[1].isCurrent, true,
      "siste rad er den eneste current — banner-raden er nå demoted");
  });
});
