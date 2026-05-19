// Task #2488 — Tester for DSR-workerne (eksport-bygging og scrub).
// Hopper over når `DATABASE_URL` ikke er satt — samme mønster som
// scheduler-testene.

import { test, before } from "node:test";
// Task #2888 — Bruk `{ strict as assert }` for å få strict-mode på
// `equal`/`deepEqual` uten å miste resten av API-et. Node bruker
// `doesNotMatch` (ikke `notMatch`) som motsats til `match`.
import { strict as assert } from "node:assert";

const HAS_DB = !!process.env.DATABASE_URL;

if (!HAS_DB) {
  test("gdpr workers skipped (no DATABASE_URL)", () => {
    assert.ok(true);
  });
} else {
  let db: typeof import("../../db").db;
  let schema: typeof import("@shared/schema");
  let drizzle: typeof import("drizzle-orm");
  let exportWorker: typeof import("./export-worker");
  let deleteWorker: typeof import("./delete-worker");
  let ensureCols: typeof import("./ensure-columns");

  before(async () => {
    db = (await import("../../db")).db;
    schema = await import("@shared/schema");
    drizzle = await import("drizzle-orm");
    exportWorker = await import("./export-worker");
    deleteWorker = await import("./delete-worker");
    ensureCols = await import("./ensure-columns");
    await ensureCols.ensureDsrColumns();
  });

  async function makeCustomer(): Promise<string> {
    const [c] = await db.insert(schema.customers).values({
      email: `dsr-test-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`,
      phone: `+47${Math.floor(10000000 + Math.random() * 89999999)}`,
      firstName: "Ola",
      lastName: "Nordmann",
    }).returning();
    return c.id;
  }

  test("buildPayloadForTest produserer manifest + per-tabell-filer inkl. tracking", async () => {
    const customerId = await makeCustomer();
    // Skriv et referral-tracking-event for kunden så tracking.json ikke
    // er tom — dette dekker GDPR Art. 15 (right of access) for
    // tracking-data.
    await db.insert(schema.referralTrackingEvents).values({
      code: "DSR-TEST",
      eventName: "click",
      channel: "email",
      customerId,
    });

    const files = await exportWorker._buildPayloadForTest(customerId);
    const names = files.map((f) => f.name).sort();
    for (const expected of ["manifest.json", "profile.json", "orders.json", "consents.json", "communications.json", "tracking.json", "dsr-history.json"]) {
      assert.ok(names.includes(expected), `mangler ${expected}`);
    }

    const tracking = files.find((f) => f.name === "tracking.json")!.json as { referral: unknown[] };
    assert.ok(Array.isArray(tracking.referral));
    assert.ok(tracking.referral.length >= 1, "tracking.referral skal inneholde event vi nettopp skrev");

    const manifest = files.find((f) => f.name === "manifest.json")!.json as { files: { name: string; sha256: string }[] };
    assert.ok(Array.isArray(manifest.files));
    assert.ok(manifest.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)));
  });

  test("buildExport bruker stabil object-key per dsrId (re-runs overskriver)", async () => {
    const customerId = await makeCustomer();
    const [dsr] = await db.insert(schema.dsarRequests).values({
      customerId,
      kind: "export",
      status: "in_progress",
      slaDeadline: new Date(Date.now() + 30 * 86400_000),
    }).returning();

    // Task #2888 — Object-storage er ikke autentisert i test-miljø
    // (sidecar-token mangler). Vi unsetter `PRIVATE_OBJECT_DIR` for å
    // tvinge `uploadPrivate` ned i dev/test-fallbacken som returnerer
    // en stabil `/objects/dsr/<dsrId>.zip`-path uten å treffe GCS.
    const prevDir = process.env.PRIVATE_OBJECT_DIR;
    delete process.env.PRIVATE_OBJECT_DIR;
    try {
      const r1 = await exportWorker.buildExport(dsr.id);
      const r2 = await exportWorker.buildExport(dsr.id);
      assert.equal(r1.objectPath, r2.objectPath, "samme dsr-id ⇒ samme object-path");
      assert.match(r1.objectPath, new RegExp(`${dsr.id}\\.zip$`));
    } finally {
      if (prevDir !== undefined) process.env.PRIVATE_OBJECT_DIR = prevDir;
    }
  });

  test("scrubCustomer maskerer PII og er idempotent", async () => {
    const customerId = await makeCustomer();
    const before = await db.select().from(schema.customers).where(drizzle.eq(schema.customers.id, customerId));
    assert.equal(before[0].firstName, "Ola");
    assert.doesNotMatch(before[0].email ?? "", /@deleted\.local$/);

    const r1 = await deleteWorker.scrubCustomer(customerId);
    assert.equal(r1.alreadyAnonymized, false);
    assert.ok(r1.tablesScrubbed.includes("customers"));

    const after = await db.select().from(schema.customers).where(drizzle.eq(schema.customers.id, customerId));
    assert.equal(after[0].firstName, "Slettet kunde");
    assert.equal(after[0].lastName, "");
    assert.match(after[0].email ?? "", /^[0-9a-f]{16}@deleted\.local$/);
    assert.equal(after[0].phone, null);

    // Idempotent: andre kjøring detekterer at kunden allerede er
    // anonymisert og gjør ingenting.
    const r2 = await deleteWorker.scrubCustomer(customerId);
    assert.equal(r2.alreadyAnonymized, true);
    assert.equal(r2.tablesScrubbed.length, 0);
  });

  test("buildPiiSnapshotHash produserer korte hex-hashes uten å lekke PII", async () => {
    const customerId = await makeCustomer();
    const snap = await deleteWorker.buildPiiSnapshotHash(customerId);
    assert.ok(snap.emailHash);
    assert.match(snap.emailHash!, /^[0-9a-f]{16}$/);
    assert.ok(snap.phoneHash);
    assert.match(snap.phoneHash!, /^[0-9a-f]{16}$/);
  });

  test("DSR opprettelse + 72t SLA-helper finner unacked saker", async () => {
    const customerId = await makeCustomer();
    const slaDeadline = new Date(Date.now() + 30 * 86400_000);
    // Sett requestedAt langt tilbake i tid for å trigge SLA-finder.
    const [dsr] = await db.insert(schema.dsarRequests).values({
      customerId,
      kind: "export",
      status: "pending",
      slaDeadline,
      requestedAt: new Date(Date.now() - 80 * 3600_000),
    }).returning();

    const { findUnackedDsrs } = await import("../../routes/dsar-admin");
    const found = await findUnackedDsrs();
    assert.ok(found.some((r) => r.id === dsr.id), "skal finne unacked DSR > 72t");

    // Marker som acked og verifiser at den ikke lenger plukkes opp.
    await db.update(schema.dsarRequests).set({ ackedAt: new Date() }).where(drizzle.eq(schema.dsarRequests.id, dsr.id));
    const found2 = await findUnackedDsrs();
    assert.ok(!found2.some((r) => r.id === dsr.id), "ack fjerner DSR fra køen");
  });
}
