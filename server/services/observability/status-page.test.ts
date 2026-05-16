// Task #2489 — Status-page-cache. Verifiserer at TTL-konstanten er sann
// (60 s), og at `clearStatusPageCache` faktisk tømmer cache-en.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  STATUS_PAGE_CACHE_TTL_MS,
  clearStatusPageCache,
  _peekCacheSizeForTests,
} from "./status-page";

describe("Task #2489 — status-page cache", () => {
  it("TTL er 60 sekunder (matcher Cache-Control-headeren)", () => {
    assert.equal(STATUS_PAGE_CACHE_TTL_MS, 60_000);
  });
  it("clearStatusPageCache() tømmer hele cache-en", () => {
    clearStatusPageCache();
    assert.equal(_peekCacheSizeForTests(), 0);
  });
});
