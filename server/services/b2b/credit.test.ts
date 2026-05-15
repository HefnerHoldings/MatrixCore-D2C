// Task #2377 — Tester for credit-tjenesten med pluggbar provider.
// Verifiserer:
//   1) stub-fallback når ingen provider er konfigurert + audit-rad skrives
//   2) cache-treff: gjentatt kall innen TTL returnerer fromCache=true
//   3) forceRefresh hopper over cache og lager ny rad
//   4) tenant_config-override velger eksplisitt provider
//   5) score → riskBand-mapping og recommendedLimitFromScore-helper
//
// Krever DATABASE_URL.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { and, desc, eq } from "drizzle-orm";

import { db } from "../../db";
import {
  auditLogs,
  b2bCreditProviderConfig,
  businessAccounts,
  creditChecks,
} from "@shared/schema";
import { ensureB2BTables } from "../b2b-ensure";
import { runCreditCheck, listCreditChecks } from "./credit";
import { bandFromScore, recommendedLimitFromScore } from "./credit-providers/types";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TENANT = `test-tenant-credit-${Date.now()}`;
let accountId = "";

describe("b2b/credit", { skip: SKIP }, () => {
  before(async () => {
    await ensureB2BTables();
    const [acc] = await db.insert(businessAccounts).values({
      tenantId: TENANT,
      name: "Testbedrift AS",
      orgNumber: "987654321",
      countryCode: "NO",
      creditLimitOre: 100_000_00,
      paymentTermsDays: 30,
      status: "active",
    }).returning();
    accountId = acc.id;
  });

  after(async () => {
    await db.delete(creditChecks).where(eq(creditChecks.businessAccountId, accountId));
    await db.delete(auditLogs).where(eq(auditLogs.entityId, accountId));
    await db.delete(businessAccounts).where(eq(businessAccounts.id, accountId));
    await db.delete(b2bCreditProviderConfig).where(eq(b2bCreditProviderConfig.tenantId, TENANT));
  });

  it("score → risk-band mapping er deterministisk", () => {
    assert.equal(bandFromScore(85), "white");
    assert.equal(bandFromScore(60), "yellow");
    assert.equal(bandFromScore(20), "red");
    assert.equal(bandFromScore(null), "unknown");
    assert.equal(recommendedLimitFromScore(40), 0);
    assert.equal(recommendedLimitFromScore(75), (75 - 49) * 1_000 * 100);
    assert.equal(recommendedLimitFromScore(null), null);
  });

  it("kjører stub-provider når ingen tenant-config + skriver audit", async () => {
    const r = await runCreditCheck({
      businessAccountId: accountId,
      requestedByUserId: "test-user",
    });
    assert.equal(r.fromCache, false);
    assert.equal(r.provider, "stub");
    assert.equal(typeof r.score, "number");
    assert.equal(r.score! >= 40 && r.score! <= 99, true);
    assert.equal(["white", "yellow"].includes(r.riskBand), true);
    assert.notEqual(r.expiresAt, null);

    const [audit] = await db.select().from(auditLogs)
      .where(and(eq(auditLogs.entityId, accountId), eq(auditLogs.action, "b2b_credit_check")))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
    assert.ok(audit, "audit-rad skal være skrevet");
    assert.equal(audit.adminUser, "test-user");
  });

  it("gjentatt kall innen TTL returnerer fromCache=true", async () => {
    const r2 = await runCreditCheck({ businessAccountId: accountId });
    assert.equal(r2.fromCache, true);
    assert.equal(r2.cacheSource, "cache");
  });

  it("forceRefresh hopper over cache og lager ny rad", async () => {
    const before = await listCreditChecks(accountId, TENANT, 50);
    const r3 = await runCreditCheck({ businessAccountId: accountId, forceRefresh: true });
    assert.equal(r3.fromCache, false);
    const after = await listCreditChecks(accountId, TENANT, 50);
    assert.equal(after.length, before.length + 1);
  });

  it("tenant-config kan velge eksplisitt provider (stub som override)", async () => {
    await db.insert(b2bCreditProviderConfig).values({
      tenantId: TENANT,
      provider: "stub",
      isDefault: true,
      cacheTtlSeconds: 60,
    });
    const r = await runCreditCheck({ businessAccountId: accountId, forceRefresh: true });
    assert.equal(r.providerSource, "tenant_config");
    assert.equal(r.provider, "stub");
  });

  it("prod-fallback uten provider-config gir not_configured (ingen fake stub-score)", async () => {
    // Slett tenant-config så vi treffer fallback-grenen, og tving "prod-modus"
    // ved å skru av stub-fallback midlertidig.
    await db.delete(b2bCreditProviderConfig).where(eq(b2bCreditProviderConfig.tenantId, TENANT));
    delete process.env.BISNODE_CLIENT_ID;
    delete process.env.BISNODE_CLIENT_SECRET;
    delete process.env.BISNODE_API_KEY;
    const prevAllow = process.env.B2B_CREDIT_ALLOW_STUB;
    const prevEnv = process.env.NODE_ENV;
    process.env.B2B_CREDIT_ALLOW_STUB = "0";
    process.env.NODE_ENV = "production";
    try {
      const r = await runCreditCheck({ businessAccountId: accountId, forceRefresh: true });
      assert.notEqual(r.provider, "stub", "stub skal aldri brukes i prod-fallback");
      assert.equal(r.status, "not_configured");
      assert.equal(r.score, null);
    } finally {
      if (prevAllow === undefined) delete process.env.B2B_CREDIT_ALLOW_STUB;
      else process.env.B2B_CREDIT_ALLOW_STUB = prevAllow;
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }
  });

  it("Bisnode uten credentials gir status=not_configured", async () => {
    // Sørg for at Bisnode-env ikke er satt — vi tester via forceProvider.
    delete process.env.BISNODE_CLIENT_ID;
    delete process.env.BISNODE_CLIENT_SECRET;
    delete process.env.BISNODE_API_KEY;
    const r = await runCreditCheck({
      businessAccountId: accountId,
      forceProvider: "bisnode",
      forceRefresh: true,
    });
    assert.equal(r.provider, "bisnode");
    assert.equal(r.status, "not_configured");
    assert.equal(r.score, null);
  });
});
