// Task #936 — Tester for in-memory cachen rundt `listLatestRates()`.
//
// Vi bruker `_setRatesFetcherForTests` for å bytte ut DB-fetcheren med
// en spy slik at vi kan telle hvor mange ganger den kalles, uten å gå
// via Postgres.
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import type { CurrencyRate } from "@shared/schema";
import {
  getCachedRatesTable,
  getCachedRateRows,
  invalidateRatesCache,
  _setRatesFetcherForTests,
} from "./rates-cache";

const SAMPLE_ROWS: Pick<CurrencyRate, "baseCurrency" | "quoteCurrency" | "rate">[] = [
  { baseCurrency: "NOK", quoteCurrency: "EUR", rate: "0.085" },
  { baseCurrency: "EUR", quoteCurrency: "USD", rate: "1.08" },
];

interface SpyFetcher {
  calls: number;
  fn: () => Promise<CurrencyRate[]>;
}

function spy(impl?: () => Promise<CurrencyRate[]>): SpyFetcher {
  const s: SpyFetcher = {
    calls: 0,
    fn: async () => {
      s.calls++;
      return (impl ? await impl() : (SAMPLE_ROWS as CurrencyRate[]));
    },
  };
  return s;
}

describe("rates-cache", () => {
  beforeEach(() => {
    _setRatesFetcherForTests(null);
  });

  afterEach(() => {
    _setRatesFetcherForTests(null);
  });

  it("treffer DB én gang for flere kall innenfor TTL", async () => {
    const s = spy();
    _setRatesFetcherForTests(s.fn);

    const a = await getCachedRatesTable();
    const b = await getCachedRatesTable();
    const c = await getCachedRatesTable();

    assert.equal(s.calls, 1);
    assert.equal(a, b);
    assert.equal(b, c);
    assert.ok(Object.keys(a).length > 0, "tabellen skal ha minst én kvote");
  });

  it("samtidige kall med kald cache deler én DB-fetch", async () => {
    let resolve!: (rows: CurrencyRate[]) => void;
    const pending = new Promise<CurrencyRate[]>((r) => { resolve = r; });
    const s = spy(() => pending);
    _setRatesFetcherForTests(s.fn);

    const p1 = getCachedRatesTable();
    const p2 = getCachedRatesTable();
    const p3 = getCachedRatesTable();

    resolve(SAMPLE_ROWS as CurrencyRate[]);
    await Promise.all([p1, p2, p3]);
    assert.equal(s.calls, 1, "alle tre kall skal dele samme DB-fetch");
  });

  it("invalidateRatesCache tvinger ny DB-fetch", async () => {
    const s = spy();
    _setRatesFetcherForTests(s.fn);

    await getCachedRatesTable();
    await getCachedRatesTable();
    assert.equal(s.calls, 1);

    invalidateRatesCache();
    await getCachedRatesTable();
    assert.equal(s.calls, 2);
  });

  it("invalidering under pågående fetch hindrer at utdatert resultat caches", async () => {
    let resolve!: (rows: CurrencyRate[]) => void;
    const pending = new Promise<CurrencyRate[]>((r) => { resolve = r; });
    const s = spy(() => pending);
    _setRatesFetcherForTests(s.fn);

    // Start fetch #1 (vil få "utdaterte" rader).
    const p1 = getCachedRatesTable();
    // ECB-sync lander mens p1 fortsatt henter.
    invalidateRatesCache();
    // p1 fullfører — resultatet skal IKKE havne i cachen.
    resolve([{ baseCurrency: "NOK", quoteCurrency: "EUR", rate: "0.080" } as CurrencyRate]);
    await p1;

    // Neste kall skal trigge en ny fetch (ingen cached entry å treffe).
    await getCachedRatesTable();
    assert.equal(s.calls, 2, "post-invalidering kall skal hente på nytt, ikke gjenbruke utdatert in-flight-resultat");
  });

  it("getCachedRateRows deler cache med getCachedRatesTable", async () => {
    const s = spy();
    _setRatesFetcherForTests(s.fn);

    const table = await getCachedRatesTable();
    const rows = await getCachedRateRows();

    assert.equal(s.calls, 1, "rows og table skal dele én DB-fetch");
    assert.equal(rows.length, SAMPLE_ROWS.length);
    assert.equal(rows[0].baseCurrency, "NOK");
    assert.ok(Object.keys(table).length > 0);

    invalidateRatesCache();
    await getCachedRateRows();
    assert.equal(s.calls, 2, "invalidering tvinger ny fetch også for rows");
  });

  it("DB-feil returnerer tom tabell og caches IKKE (neste kall prøver igjen)", async () => {
    let throwOnce = true;
    const s = spy(async () => {
      if (throwOnce) {
        throwOnce = false;
        throw new Error("db down");
      }
      return SAMPLE_ROWS as CurrencyRate[];
    });
    _setRatesFetcherForTests(s.fn);

    const origErr = console.error;
    console.error = () => {};
    try {
      const empty = await getCachedRatesTable();
      assert.deepEqual(empty, {});
      assert.equal(s.calls, 1);

      const recovered = await getCachedRatesTable();
      assert.equal(s.calls, 2, "feilet kall skal IKKE caches");
      assert.ok(Object.keys(recovered).length > 0);
    } finally {
      console.error = origErr;
    }
  });
});
