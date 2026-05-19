// Task #2792 — Tester for sandbox-runtime.
// Verifiserer:
//  1) tokens utstedes/verifiseres + utløp respekteres
//  2) rate-limiter blokkerer etter N kall i vinduet
//  3) invokeSandbox lykkes for et trivielt skript og logger audit
//  4) timeout fører til auto-suspendering + suspended-audit-rad
//  5) scope-denied returneres når host-API kalles uten scope-grant
//  6) ren script-feil suspenderer IKKE installasjonen
//
// Krever DATABASE_URL.

import { describe, it, before, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../../db";
import { and, desc, eq } from "drizzle-orm";
import {
  adminNotifications,
  auditLogs,
  marketplaceApps,
  marketplaceAppVersions,
  marketplaceAppInstallations,
  marketplaceAppScopeGrants,
} from "@shared/schema";
import { ensureAppMarketplaceTables } from "./ensure-tables";
import { issueScopeToken, verifyScopeToken } from "./scope-tokens";
import { checkAndRecordCall, resetRateLimit } from "./rate-limit";
import {
  invokeSandbox,
  resetSuspendNotifyThrottle,
  SANDBOX_RATE_LIMIT_PER_MIN,
} from "./sandbox-runner";

const SKIP = !process.env.DATABASE_URL;

const TENANT_ID = "test-tenant-sandbox";
const SLUG_PREFIX = "sandbox-test-";

async function seedInstallation(scopes: string[]): Promise<string> {
  const slug = SLUG_PREFIX + Math.random().toString(36).slice(2, 10);
  const [app] = await db
    .insert(marketplaceApps)
    .values({
      developerSlug: "test-dev",
      developerName: "Test Dev",
      developerEmail: "dev@example.test",
      slug,
      name: "Sandbox Test " + slug,
      status: "approved",
    })
    .returning();
  const [version] = await db
    .insert(marketplaceAppVersions)
    .values({ appId: app.id, version: "0.1.0", isCurrent: true })
    .returning();
  const [inst] = await db
    .insert(marketplaceAppInstallations)
    .values({
      tenantId: TENANT_ID,
      appId: app.id,
      versionId: version.id,
      status: "active",
    })
    .returning();
  if (scopes.length > 0) {
    await db.insert(marketplaceAppScopeGrants).values(
      scopes.map((scope) => ({ installationId: inst.id, tenantId: TENANT_ID, scope })),
    );
  }
  return inst.id;
}

async function latestAuditAction(installationId: string): Promise<string | null> {
  const rows = await db
    .select({ action: auditLogs.action })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entityType, "marketplace_app_installation"),
        eq(auditLogs.entityId, installationId),
      ),
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(1);
  return rows[0]?.action ?? null;
}

describe("app-marketplace/scope-tokens", () => {
  it("utsteder og verifiserer token", () => {
    const { token, expiresAt } = issueScopeToken({
      installationId: "i1",
      tenantId: "t1",
      scopes: ["catalog.read"],
    });
    const payload = verifyScopeToken(token);
    assert.equal(payload?.installationId, "i1");
    assert.deepEqual(payload?.scopes, ["catalog.read"]);
    assert.ok(expiresAt > Date.now());
  });

  it("avviser utløpt token", () => {
    const { token } = issueScopeToken({
      installationId: "i2",
      tenantId: "t1",
      scopes: [],
      ttlMs: -1,
    });
    assert.equal(verifyScopeToken(token), null);
  });

  it("avviser manipulert token", () => {
    const { token } = issueScopeToken({ installationId: "i3", tenantId: "t1", scopes: [] });
    const [body] = token.split(".");
    assert.equal(verifyScopeToken(`${body}.AAAA`), null);
  });
});

describe("app-marketplace/rate-limit", () => {
  beforeEach(() => resetRateLimit());

  it("blokkerer etter limit", () => {
    for (let i = 0; i < SANDBOX_RATE_LIMIT_PER_MIN; i++) {
      const r = checkAndRecordCall("inst-A");
      assert.equal(r.ok, true, `kall ${i} skal være ok`);
    }
    const blocked = checkAndRecordCall("inst-A");
    assert.equal(blocked.ok, false);
    assert.ok(blocked.retryAfterMs >= 0);
  });

  it("ruller vinduet", () => {
    const now = 1_000_000;
    for (let i = 0; i < SANDBOX_RATE_LIMIT_PER_MIN; i++) {
      checkAndRecordCall("inst-B", now);
    }
    assert.equal(checkAndRecordCall("inst-B", now).ok, false);
    assert.equal(checkAndRecordCall("inst-B", now + 60_001).ok, true);
  });
});

describe("app-marketplace/sandbox-runner", { skip: SKIP }, () => {
  before(async () => {
    await ensureAppMarketplaceTables();
  });

  beforeEach(() => {
    resetRateLimit();
    resetSuspendNotifyThrottle();
  });

  it("kjører trivielt skript og audit-logger ok-status", async () => {
    const id = await seedInstallation([]);
    const result = await invokeSandbox({
      installationId: id,
      code: "1 + __input.n",
      input: { n: 41 },
    });
    assert.equal(result.ok, true);
    assert.equal(result.result, 42);
    assert.equal(await latestAuditAction(id), "app_installation.invoke_ok");
  });

  it("timeout auto-suspenderer installasjonen", async () => {
    const id = await seedInstallation([]);
    const result = await invokeSandbox({
      installationId: id,
      code: "while (true) {}",
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "timeout");
    assert.equal(result.suspended, true);
    const [inst] = await db
      .select({ status: marketplaceAppInstallations.status })
      .from(marketplaceAppInstallations)
      .where(eq(marketplaceAppInstallations.id, id));
    assert.equal(inst.status, "suspended");
  });

  // Task #2815 — Verifiser at auto-suspendering faktisk lager in-app-varsel
  // og at gjentatte suspenderinger throttles (én notify pr time pr install).
  it("auto-suspendering lager in-app-varsel og throttler gjentakelser", async () => {
    const id = await seedInstallation([]);
    await invokeSandbox({ installationId: id, code: "while (true) {}" });
    const notifs = await db
      .select({ id: adminNotifications.id, type: adminNotifications.type })
      .from(adminNotifications)
      .where(eq(adminNotifications.type, "app_installation_suspended"))
      .orderBy(desc(adminNotifications.createdAt))
      .limit(5);
    assert.ok(
      notifs.length >= 1,
      "skal ha minst ett app_installation_suspended-varsel",
    );

    // Re-aktiver og kjør timeout igjen — varsel skal throttles, audit skal
    // få notify_throttled-rad.
    await db
      .update(marketplaceAppInstallations)
      .set({ status: "active" })
      .where(eq(marketplaceAppInstallations.id, id));
    resetRateLimit();
    await invokeSandbox({ installationId: id, code: "while (true) {}" });
    const throttledRows = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "marketplace_app_installation"),
          eq(auditLogs.entityId, id),
          eq(auditLogs.action, "marketplace_app.notify_throttled"),
        ),
      );
    assert.equal(throttledRows.length, 1);
  });

  it("scope-denied når koden kaller host-API uten scope", async () => {
    const id = await seedInstallation([]);
    const result = await invokeSandbox({
      installationId: id,
      code: "matrixcore.catalog.listProducts()",
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "scope_denied");
    // Scope-denied skal IKKE auto-suspendere installasjonen.
    assert.notEqual(result.suspended, true);
  });

  it("script-feil rapporteres uten suspendering", async () => {
    const id = await seedInstallation([]);
    const result = await invokeSandbox({
      installationId: id,
      code: "throw new Error('boom')",
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "script_error");
    assert.notEqual(result.suspended, true);
    const [inst] = await db
      .select({ status: marketplaceAppInstallations.status })
      .from(marketplaceAppInstallations)
      .where(eq(marketplaceAppInstallations.id, id));
    assert.equal(inst.status, "active");
  });

  it("blokkerer suspenderte installasjoner", async () => {
    const id = await seedInstallation([]);
    await db
      .update(marketplaceAppInstallations)
      .set({ status: "suspended" })
      .where(eq(marketplaceAppInstallations.id, id));
    const result = await invokeSandbox({ installationId: id, code: "1" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "installation_inactive");
  });
});
