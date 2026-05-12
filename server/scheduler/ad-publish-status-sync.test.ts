// Task #2132 — Tester for ad-publish-status-sync.
//
// Vi verifiserer at scheduleren KUN oppretter et admin-varsel når en
// kreativ overgår TIL "rejected", ikke ved hver tikk så lenge statusen
// forblir "rejected". Dette beskytter drift mot å bli spammet med
// varsler hver 20. minutt for samme avviste annonse.
//
// Vi mocker DB via stubbing av db.select / db.update, og publisher +
// notifications + audit via `__setAdSyncTestHooks` (ES-module-eksporter
// er read-only og kan ikke monkey-patches).

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../db";
import {
  processAdPublishStatusSync,
  __setAdSyncTestHooks,
  __resetAdSyncTestHooks,
} from "./ad-publish-status-sync";

interface CreativeRow {
  id: string;
  externalPlatform: string;
  externalAdId: string;
  publishStatus: string | null;
  publishError: string | null;
  name: string;
}

const originalSelect = db.select;
const originalUpdate = db.update;

let updateCalls: Array<{ values: Record<string, unknown> }> = [];

function stubDbRows(rows: CreativeRow[]): void {
  const where = (_w: unknown) => Promise.resolve(rows);
  const from = (_t: unknown) => ({ where });
  (db as unknown as { select: (cols?: unknown) => { from: typeof from } }).select = () => ({ from });

  // db.update(...).set(...).where(...) — vi trenger kun å fange opp set-verdiene.
  (db as unknown as { update: typeof originalUpdate }).update = ((_table: unknown) => ({
    set: (values: Record<string, unknown>) => ({
      where: (_w: unknown) => {
        updateCalls.push({ values });
        return Promise.resolve();
      },
    }),
  })) as unknown as typeof originalUpdate;
}

let notificationCalls: Array<{ type: string; title: string; message: string }> = [];
let auditCalls: Array<{ action: string; entityId: string }> = [];
let fetchAdStatusImpl: (id: string) => Promise<{ status: string; rawStatus?: string | null; reviewMessage?: string | null }>;

beforeEach(() => {
  updateCalls = [];
  notificationCalls = [];
  auditCalls = [];
  __setAdSyncTestHooks({
    resetTickGuard: true,
    getAdPublisher: (_platform: string) => ({
      fetchAdStatus: (id: string) => fetchAdStatusImpl(id),
    }),
    createAdminNotification: async (type, title, message) => {
      notificationCalls.push({ type, title, message });
      return { id: "n1" };
    },
    logAuditSystem: async (args) => {
      auditCalls.push({ action: args.action, entityId: args.entityId });
    },
  });
});

afterEach(() => {
  (db as unknown as { select: typeof originalSelect }).select = originalSelect;
  (db as unknown as { update: typeof originalUpdate }).update = originalUpdate;
  __resetAdSyncTestHooks();
});

function row(overrides: Partial<CreativeRow> = {}): CreativeRow {
  return {
    id: "creative-1",
    externalPlatform: "meta",
    externalAdId: "ad-100",
    publishStatus: "published",
    publishError: null,
    name: "Sommerkampanje",
    ...overrides,
  };
}

describe("processAdPublishStatusSync — varsel kun ved overgang til rejected", () => {
  it("oppretter varsel når status går fra 'published' til 'rejected'", async () => {
    stubDbRows([row({ publishStatus: "published" })]);
    fetchAdStatusImpl = async () => ({
      status: "rejected",
      rawStatus: "DISAPPROVED",
      reviewMessage: "Brudd på helsepåstander",
    });

    const result = await processAdPublishStatusSync(true);
    assert.equal(result.checked, 1);
    assert.equal(result.updated, 1);
    assert.equal(result.rejected, 1);
    assert.equal(notificationCalls.length, 1);
    assert.equal(notificationCalls[0].type, "ad_publish_rejected");
    assert.match(notificationCalls[0].message, /Brudd på helsepåstander/);
    assert.equal(updateCalls.length, 1);
    assert.equal(updateCalls[0].values.publishStatus, "rejected");
    assert.equal(updateCalls[0].values.publishError, "Brudd på helsepåstander");
  });

  it("oppretter IKKE nytt varsel når status forblir 'rejected'", async () => {
    stubDbRows([row({ publishStatus: "rejected", publishError: "Gammel årsak" })]);
    fetchAdStatusImpl = async () => ({
      status: "rejected",
      rawStatus: "DISAPPROVED",
      reviewMessage: "Fortsatt avvist",
    });

    const result = await processAdPublishStatusSync(true);
    // Status uendret — ingen DB-skrivning, ingen varsel, ingen audit.
    assert.equal(result.checked, 1);
    assert.equal(result.updated, 0);
    assert.equal(result.rejected, 0);
    assert.equal(notificationCalls.length, 0);
    assert.equal(updateCalls.length, 0);
    assert.equal(auditCalls.length, 0);
  });

  it("nullstiller publishError når annonsen går fra 'rejected' til 'active'", async () => {
    stubDbRows([row({ publishStatus: "rejected", publishError: "Avvist forrige gang" })]);
    fetchAdStatusImpl = async () => ({ status: "active", rawStatus: "ACTIVE" });

    const result = await processAdPublishStatusSync(true);
    assert.equal(result.updated, 1);
    assert.equal(result.rejected, 0);
    assert.equal(notificationCalls.length, 0);
    assert.equal(updateCalls[0].values.publishStatus, "active");
    assert.equal(updateCalls[0].values.publishError, null);
    // Audit-spor skal alltid logges ved overgang.
    assert.equal(auditCalls.length, 1);
    assert.equal(auditCalls[0].action, "ad_creative.review_active");
  });

  it("logger audit-spor men ingen varsel ved overgang til 'paused'", async () => {
    stubDbRows([row({ publishStatus: "active" })]);
    fetchAdStatusImpl = async () => ({ status: "paused", rawStatus: "PAUSED" });

    await processAdPublishStatusSync(true);
    assert.equal(notificationCalls.length, 0);
    assert.equal(auditCalls.length, 1);
    assert.equal(auditCalls[0].action, "ad_creative.review_paused");
  });

  it("håndterer flere rader uavhengig — kun rejection-overgangen varsler", async () => {
    stubDbRows([
      row({ id: "c-active", externalAdId: "ad-A", publishStatus: "published" }),
      row({ id: "c-rej-stable", externalAdId: "ad-B", publishStatus: "rejected" }),
      row({ id: "c-rej-new", externalAdId: "ad-C", publishStatus: "pending_review" }),
    ]);
    const statusByAdId = new Map<string, string>([
      ["ad-A", "active"],
      ["ad-B", "rejected"],
      ["ad-C", "rejected"],
    ]);
    fetchAdStatusImpl = async (id) => ({
      status: statusByAdId.get(id)!,
      rawStatus: null,
      reviewMessage: null,
    });

    const result = await processAdPublishStatusSync(true);
    assert.equal(result.checked, 3);
    assert.equal(result.updated, 2);  // c-active + c-rej-new
    assert.equal(result.rejected, 1); // kun c-rej-new
    assert.equal(notificationCalls.length, 1);
  });

  it("teller errors og fortsetter når en publisher kaster", async () => {
    stubDbRows([row()]);
    fetchAdStatusImpl = async () => {
      throw new Error("nettverksfeil");
    };
    const result = await processAdPublishStatusSync(true);
    assert.equal(result.checked, 1);
    assert.equal(result.errors, 1);
    assert.equal(result.updated, 0);
    assert.equal(notificationCalls.length, 0);
  });
});
