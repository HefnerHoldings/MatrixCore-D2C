// Task #2241 — Tester for getAccountingStatus().
// Verifiserer at status uten aktiv konnektor returnerer connected:false,
// og at lastSync hentes fra nyeste vellykkede payment-pull/connector-push
// med en aktiv konnektor.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";

import { db } from "../../db";
import {
  accountingConnectors,
  accountingExports,
  connectorPaymentPulls,
} from "@shared/schema/accounting";
import { getAccountingStatus } from "./status";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

describe("getAccountingStatus", { skip: SKIP }, () => {
  let connectorId = "";
  // Bevarer eksisterende aktive konnektorer slik at vi kan slå dem av
  // midlertidig under testen og slå dem på igjen i after().
  let toggledIds: string[] = [];

  before(async () => {
    const existingActive = await db
      .select({ id: accountingConnectors.id })
      .from(accountingConnectors)
      .where(eq(accountingConnectors.isActive, true));
    toggledIds = existingActive.map((r) => r.id);
    if (toggledIds.length > 0) {
      await db
        .update(accountingConnectors)
        .set({ isActive: false, updatedAt: new Date() })
        .where(inArray(accountingConnectors.id, toggledIds));
    }
  });

  after(async () => {
    if (connectorId) {
      await db
        .delete(connectorPaymentPulls)
        .where(eq(connectorPaymentPulls.connectorRowId, connectorId));
      await db
        .delete(accountingExports)
        .where(eq(accountingExports.connectorRowId, connectorId));
      await db
        .delete(accountingConnectors)
        .where(eq(accountingConnectors.id, connectorId));
    }
    for (const id of toggledIds) {
      await db
        .update(accountingConnectors)
        .set({ isActive: true, updatedAt: new Date() })
        .where(eq(accountingConnectors.id, id));
    }
  });

  it("returnerer connected:false når ingen aktiv konnektor finnes", async () => {
    const status = await getAccountingStatus();
    assert.equal(status.connected, false);
    assert.equal(status.connector, null);
    assert.equal(status.lastSync, null);
    assert.equal(status.lastSyncKind, null);
    assert.equal(status.lastError, null);
  });

  it("returnerer reell connector + lastSync fra nyeste vellykkede sync", async () => {
    const [created] = await db
      .insert(accountingConnectors)
      .values({
        connectorId: "csv",
        displayName: "Status-test CSV",
        isActive: true,
        isDefault: false,
        config: {},
      })
      .returning();
    connectorId = created.id;

    const olderPullCompletedAt = new Date(Date.now() - 60 * 60 * 1000);
    const newerPushCreatedAt = new Date(Date.now() - 5 * 60 * 1000);

    await db.insert(connectorPaymentPulls).values({
      connectorRowId: connectorId,
      since: "2026-01-01",
      until: "2026-01-31",
      fetchedCount: 3,
      matchedCount: 3,
      status: "success",
      completedAt: olderPullCompletedAt,
    });

    await db.insert(accountingExports).values({
      kind: "connector-push",
      format: "api",
      connectorId: "csv",
      connectorRowId: connectorId,
      voucherCount: 5,
      status: "success",
      createdAt: newerPushCreatedAt,
    });

    // Også en feilet push lenger tilbake — skal vises som lastError.
    const failedAt = new Date(Date.now() - 30 * 60 * 1000);
    await db.insert(accountingExports).values({
      kind: "connector-push",
      format: "api",
      connectorId: "csv",
      connectorRowId: connectorId,
      voucherCount: 0,
      status: "failed",
      errorMessage: "HTTP 500 fra remote",
      createdAt: failedAt,
    });

    const status = await getAccountingStatus();
    assert.equal(status.connected, true);
    assert.ok(status.connector);
    assert.equal(status.connector?.id, connectorId);
    assert.equal(status.connector?.connectorId, "csv");
    assert.equal(status.connector?.displayName, "Status-test CSV");
    assert.equal(status.lastSyncKind, "connector-push");
    assert.equal(
      status.lastSync,
      newerPushCreatedAt.toISOString(),
      "skal velge nyeste vellykkede sync (push > pull)",
    );
    assert.ok(status.lastError);
    assert.equal(status.lastError?.kind, "connector-push");
    assert.match(status.lastError?.message ?? "", /HTTP 500/);
  });
});
