// Task #515 — Tester for SSL-issuance-worker.
//
// Kjøres mot ekte DB (DATABASE_URL kreves) — vi bruker en test-front-rad
// som vi rydder etter oss. ACME-laget mockes via `__setIssuerForTesting`
// så testene aldri rører nettet.

import { test, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const skip = !HAS_DB;
const reason = "DATABASE_URL ikke satt — hopper over";

if (HAS_DB) {
  const { db } = await import("../db");
  const { fronts, systemSettings } = await import("@shared/schema");
  const { setSystemSetting } = await import("../storage/fronts");
  const { enqueueSslIssuance, getSslIssuanceQueue, SSL_QUEUE_KEY } = await import("./front-provisioning");
  const {
    processSslIssuanceQueue,
    __setIssuerForTesting,
    __resetWorkerStateForTesting,
    getSavedCertificates,
  } = await import("./ssl-issuance-worker");
  type CertificateIssuer = import("./ssl-issuance-worker").CertificateIssuer;
  type IssuedCertificate = import("./ssl-issuance-worker").IssuedCertificate;

  // ---------------------------------------------------------------------
  // Test-front: en rad vi gjenbruker på tvers av testene. Slettes i `after`.
  // ---------------------------------------------------------------------
  let testFrontId: string;

  before(async () => {
    const [row] = await db
      .insert(fronts)
      .values({
        slug: `ssl-test-${Date.now()}`,
        name: "SSL test front",
        domain: null,
      })
      .returning();
    testFrontId = row.id;
  });

  after(async () => {
    if (testFrontId) {
      await db.delete(fronts).where(eq(fronts.id, testFrontId));
    }
    await db.delete(systemSettings).where(eq(systemSettings.key, SSL_QUEUE_KEY));
    await db.delete(systemSettings).where(eq(systemSettings.key, "ssl_certificates"));
  });

  beforeEach(async () => {
    __resetWorkerStateForTesting();
    await setSystemSetting(SSL_QUEUE_KEY, []);
    await setSystemSetting("ssl_certificates", {});
  });

  afterEach(() => {
    __setIssuerForTesting(null);
  });

  // ------------------------- helpers ----------------------------------
  function makeIssuer(behaviour: (domain: string) => Promise<IssuedCertificate>): CertificateIssuer {
    return {
      async issueCertificate(domain: string) {
        return behaviour(domain);
      },
    };
  }

  function fakeCert(daysFromNow = 90): IssuedCertificate {
    const expiresAt = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
    return {
      certificate: "-----BEGIN CERTIFICATE-----\nFAKE\n-----END CERTIFICATE-----",
      privateKey: "-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----",
      expiresAt,
    };
  }

  // ------------------------- tester ----------------------------------

  test(
    "tom kø: scanned=0, ingen feilmelding",
    { skip, todo: skip ? reason : false },
    async () => {
      const r = await processSslIssuanceQueue();
      assert.equal(r.scanned, 0);
      assert.equal(r.succeeded, 0);
      assert.equal(r.failed, 0);
    },
  );

  test(
    "suksess: cert lagres, sslStatus=active, jobben fjernes fra køen",
    { skip, todo: skip ? reason : false },
    async () => {
      __setIssuerForTesting(makeIssuer(async (d) => {
        assert.equal(d, "kunde.example.no");
        return fakeCert(90);
      }));

      await enqueueSslIssuance({
        frontId: testFrontId,
        domain: "kunde.example.no",
        kind: "front",
        enqueuedAt: new Date().toISOString(),
      });

      const r = await processSslIssuanceQueue();
      assert.equal(r.scanned, 1);
      assert.equal(r.succeeded, 1);
      assert.equal(r.failed, 0);

      const queueAfter = await getSslIssuanceQueue();
      assert.equal(queueAfter.length, 0, "vellykket entry skal fjernes fra køen");

      const certs = await getSavedCertificates();
      assert.ok(certs["kunde.example.no"], "cert skal være lagret");
      assert.equal(certs["kunde.example.no"].frontId, testFrontId);
      assert.equal(certs["kunde.example.no"].kind, "front");

      const [front] = await db.select().from(fronts).where(eq(fronts.id, testFrontId));
      assert.equal(front.sslStatus, "active");
      assert.ok(front.sslCertExpiresAt, "sslCertExpiresAt skal være satt");
    },
  );

  test(
    "feil under maks-attempts: entry blir liggende med attempts++ og lastError",
    { skip, todo: skip ? reason : false },
    async () => {
      __setIssuerForTesting(makeIssuer(async () => {
        throw new Error("DNS-validering feilet");
      }));

      await enqueueSslIssuance({
        frontId: testFrontId,
        domain: "kunde2.example.no",
        kind: "front",
        enqueuedAt: new Date().toISOString(),
      });

      const r = await processSslIssuanceQueue({ maxAttempts: 3 });
      assert.equal(r.scanned, 1);
      assert.equal(r.failed, 1);
      assert.equal(r.retried, 1);
      assert.equal(r.abandoned, 0);

      const queueAfter = await getSslIssuanceQueue();
      assert.equal(queueAfter.length, 1, "entry skal ligge igjen for retry");
      assert.equal(queueAfter[0].attempts, 1);
      assert.equal(queueAfter[0].status, "failed");
      assert.match(queueAfter[0].lastError ?? "", /DNS-validering/);

      const [front] = await db.select().from(fronts).where(eq(fronts.id, testFrontId));
      assert.equal(front.sslStatus, "verifying", "fronten skal beholde verifying til vi gir opp");
    },
  );

  test(
    "feil etter MAX_ATTEMPTS: entry forkastes, sslStatus=failed",
    { skip, todo: skip ? reason : false },
    async () => {
      __setIssuerForTesting(makeIssuer(async () => {
        throw new Error("403 forbidden");
      }));

      await enqueueSslIssuance({
        frontId: testFrontId,
        domain: "kunde3.example.no",
        kind: "front",
        enqueuedAt: new Date().toISOString(),
      });

      // Med maxAttempts=1 skal første feil føre direkte til abandon.
      const r = await processSslIssuanceQueue({ maxAttempts: 1 });
      assert.equal(r.scanned, 1);
      assert.equal(r.abandoned, 1);
      assert.equal(r.retried, 0);

      const queueAfter = await getSslIssuanceQueue();
      assert.equal(queueAfter.length, 0, "forkastet entry skal være borte");

      const [front] = await db.select().from(fronts).where(eq(fronts.id, testFrontId));
      assert.equal(front.sslStatus, "failed");
    },
  );

  // task-1122: Re-aktivert etter at køtilgangen ble gjort deterministisk
  // via advisory-lock + transaksjon i `claimSslIssuanceJobs`. Vi
  // filtrerer på testFrontId så testen er robust mot at en annen
  // worker/scheduler som deler samme DB plukker entries i parallell —
  // poenget er at vår batch er deterministisk innenfor sitt domene.
  test(
    "batchSize styrer hvor mange jobber som plukkes per kjøring",
    { skip, todo: skip ? reason : false },
    async () => {
      __setIssuerForTesting(makeIssuer(async () => fakeCert(90)));

      // Legg inn 3 entries for samme front, ulike domener.
      const ourDomains = ["a.example.no", "b.example.no", "c.example.no"];
      for (const d of ourDomains) {
        await enqueueSslIssuance({
          frontId: testFrontId,
          domain: d,
          kind: "front",
          enqueuedAt: new Date().toISOString(),
        });
      }

      const queueBefore = (await getSslIssuanceQueue()).filter((q) => q.frontId === testFrontId);
      assert.equal(queueBefore.length, 3);

      const r = await processSslIssuanceQueue({ batchSize: 2 });
      // batchSize=2 og minst 2 jobber tilgjengelig for oss → nøyaktig 2.
      assert.equal(r.scanned, 2, `forventet 2 scannet, fikk ${r.scanned}`);

      const ourQueueAfter = (await getSslIssuanceQueue()).filter((q) => q.frontId === testFrontId);
      assert.equal(
        ourQueueAfter.length,
        1,
        `én av våre entries skal være igjen til neste kjøring (fikk ${ourQueueAfter.length})`,
      );
    },
  );

  // task-1122: To workers som kjører samtidig skal aldri plukke samme
  // jobb. Vi legger inn 4 entries, kjører to processSslIssuanceQueue-kall
  // parallelt med batchSize=2 hver, og sjekker at hver entry er
  // prosessert nøyaktig én gang.
  test(
    "to parallelle workers deler jobbene uten overlapp",
    { skip, todo: skip ? reason : false },
    async () => {
      const seen: string[] = [];
      const ours = new Set(["p1.example.no", "p2.example.no", "p3.example.no", "p4.example.no"]);
      __setIssuerForTesting(
        makeIssuer(async (d) => {
          if (ours.has(d)) seen.push(d);
          // Liten async-yield så de to workerne faktisk overlapper i tid.
          await new Promise((r) => setTimeout(r, 5));
          return fakeCert(90);
        }),
      );

      for (const d of ours) {
        await enqueueSslIssuance({
          frontId: testFrontId,
          domain: d,
          kind: "front",
          enqueuedAt: new Date().toISOString(),
        });
      }

      await Promise.all([
        processSslIssuanceQueue({ batchSize: 4 }),
        processSslIssuanceQueue({ batchSize: 4 }),
      ]);

      // Ingen av våre domener skal være sett to ganger på tvers av de to
      // workerne (ingen dobbel-utstedelse).
      const unique = new Set(seen);
      assert.equal(
        unique.size,
        seen.length,
        `ingen overlapp mellom workers — så ${seen.join(",")}`,
      );
      assert.equal(unique.size, 4, "alle 4 av våre entries skal være prosessert nøyaktig én gang");

      const ourQueueAfter = (await getSslIssuanceQueue()).filter((q) => q.frontId === testFrontId);
      assert.equal(ourQueueAfter.length, 0, "alle våre entries skal være borte fra køen");
    },
  );

  // task-1122: Enqueue og worker som krasjer mot hverandre skal ikke
  // miste oppdateringer. Vi kjører en worker og samtidig enqueuer flere
  // entries — alle våre entries skal være representert (enten plukket
  // og fjernet, eller fortsatt i kø) når støvet legger seg.
  test(
    "enqueue og worker konflikter ikke om kø-tilstanden",
    { skip, todo: skip ? reason : false },
    async () => {
      __setIssuerForTesting(
        makeIssuer(async () => {
          await new Promise((r) => setTimeout(r, 5));
          return fakeCert(90);
        }),
      );

      // Først én entry så workeren har noe å jobbe med fra start.
      await enqueueSslIssuance({
        frontId: testFrontId,
        domain: "race0.example.no",
        kind: "front",
        enqueuedAt: new Date().toISOString(),
      });

      const ourDomains = ["race0.example.no", "race1.example.no", "race2.example.no", "race3.example.no", "race4.example.no"];

      // Kjør workeren parallelt med 4 nye enqueue-kall.
      const work = processSslIssuanceQueue({ batchSize: 5 });
      const enqueues = ["race1.example.no", "race2.example.no", "race3.example.no", "race4.example.no"].map((d) =>
        enqueueSslIssuance({
          frontId: testFrontId,
          domain: d,
          kind: "front",
          enqueuedAt: new Date().toISOString(),
        }),
      );
      await Promise.all([work, ...enqueues]);

      // Kjør én ekstra runde for å plukke opp de som ble enqueuet etter
      // første claim. Til sammen skal alle 5 av våre entries enten være
      // utstedt (= fjernet fra køen) eller fortsatt ligge der — ingen
      // skal være tapt.
      await processSslIssuanceQueue({ batchSize: 5 });

      const ourQueueAfter = (await getSslIssuanceQueue()).filter((q) => q.frontId === testFrontId);
      const certs = await getSavedCertificates();
      const issuedDomains = ourDomains.filter((d) => certs[d]);
      const remainingDomains = ourQueueAfter.map((q) => q.domain);
      const accountedFor = new Set([...issuedDomains, ...remainingDomains]);
      for (const d of ourDomains) {
        assert.ok(accountedFor.has(d), `domene ${d} skal være enten utstedt eller fortsatt i kø`);
      }
    },
  );

  test(
    "enqueue de-duperer (frontId, domain, kind) og nullstiller bookkeeping",
    { skip, todo: skip ? reason : false },
    async () => {
      // Første enqueue.
      await enqueueSslIssuance({
        frontId: testFrontId,
        domain: "dupe.example.no",
        kind: "front",
        enqueuedAt: new Date().toISOString(),
      });

      // Mark første entry som "failed" med attempts=2.
      const queue = await getSslIssuanceQueue();
      queue[0].attempts = 2;
      queue[0].status = "failed";
      queue[0].lastError = "old error";
      const { setSslIssuanceQueue } = await import("./front-provisioning");
      await setSslIssuanceQueue(queue);

      // Re-enqueue samme — forventer at attempts/status nullstilles.
      await enqueueSslIssuance({
        frontId: testFrontId,
        domain: "dupe.example.no",
        kind: "front",
        enqueuedAt: new Date().toISOString(),
      });

      const after = await getSslIssuanceQueue();
      assert.equal(after.length, 1);
      assert.equal(after[0].attempts, 0);
      assert.equal(after[0].status, "queued");
      assert.equal(after[0].lastError, undefined);
    },
  );
} else {
  test("ssl-issuance-worker: ingen DATABASE_URL — hopper over", { skip: true });
}
