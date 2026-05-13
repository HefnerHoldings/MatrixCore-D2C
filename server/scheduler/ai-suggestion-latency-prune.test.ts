// Task #2211 — Verifiserer at prune-jobben sletter samples eldre enn
// retention-vinduet og beholder nyere samples. Hopper over hvis
// `DATABASE_URL` ikke er satt (samme mønster som de andre prune-testene).

import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";

const HAS_DB = !!process.env.DATABASE_URL;

if (!HAS_DB) {
  test("ai-suggestion-latency-prune skipped (no DATABASE_URL)", () => {
    assert.ok(true);
  });
} else {
  let svc: typeof import("./ai-suggestion-latency-prune");
  let latency: typeof import("../services/ai-suggestion-latency");
  let db: typeof import("../db").db;
  let schema: typeof import("@shared/schema");
  let drizzle: typeof import("drizzle-orm");

  before(async () => {
    latency = await import("../services/ai-suggestion-latency");
    await latency.ensureLatencyTable();
    schema = await import("@shared/schema");
    drizzle = await import("drizzle-orm");
    db = (await import("../db")).db;
    svc = await import("./ai-suggestion-latency-prune");
  });

  beforeEach(async () => {
    await latency._resetLatencyForTests();
    await latency.ensureLatencyTable();
  });

  test("sletter samples eldre enn retention og beholder nyere", async () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const oldOccurred = new Date(now.getTime() - 45 * 86400_000); // 45 dager
    const recentOccurred = new Date(now.getTime() - 5 * 86400_000); // 5 dager

    await db.insert(schema.aiSuggestionLatencySamples).values([
      { field: "title", totalMs: 800, occurredAt: oldOccurred },
      { field: "title", totalMs: 900, occurredAt: oldOccurred },
      { field: "meta", totalMs: 700, occurredAt: recentOccurred },
    ]);

    const result = await svc.processAiSuggestionLatencyPrune({ now });
    assert.equal(result.status, "completed");
    assert.equal(result.retentionDays, 30);
    assert.equal(result.deleted, 2);

    const remaining = await db
      .select({ field: schema.aiSuggestionLatencySamples.field })
      .from(schema.aiSuggestionLatencySamples)
      .where(drizzle.gte(
        schema.aiSuggestionLatencySamples.occurredAt,
        new Date(now.getTime() - 30 * 86400_000),
      ));
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].field, "meta");
  });
}
