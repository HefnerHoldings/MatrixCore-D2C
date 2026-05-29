// Task #2977 — Tester for `processVippsExpressHydration` markør-state-machine.
//
// `vipps-webhook-handler` enqueuer en pending markør på
// `orders.metadata.vippsExpressHydration` ved capture. Quick-tick-jobben
// plukker den opp og kjører userInfo + bekreftelses-e-post/SMS. Hvis
// markør-state-machinen regresserer, stille mister vi
// express-bekreftelser. Disse testene injiserer en stub-hydrator
// (parameter på `processVippsExpressHydration`) slik at vi kan asserte:
//
//   1) Suksess-pass: hydrator kalt med riktig args, ordren får
//      oppdaterte felter, markøren går til `completed` med attempts=1,
//      og audit-run blir `completed`.
//   2) Feil-pass: hydrator kaster (502/timeout) — markøren forblir
//      `pending` med økt attempt-teller; etter MAX_ATTEMPTS=5 blir
//      markøren `failed` og audit-run får `errorMessage`.

import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const HAS_DB = !!process.env.DATABASE_URL;

if (!HAS_DB) {
  test("vipps-express-hydration tester skippet (DATABASE_URL mangler)", () => {
    assert.ok(true);
  });
} else {
  let svc: typeof import("./vipps-express-hydration");
  let db: typeof import("../db").db;
  let schema: typeof import("@shared/schema");
  let drizzle: typeof import("drizzle-orm");

  async function seedPendingExpressOrder(reference: string): Promise<string> {
    const wooOrderId = `vipps-express-test-${randomUUID()}`;
    const [row] = await db
      .insert(schema.orders)
      .values({
        wooOrderId,
        firstName: "Express",
        lastName: "Pending",
        email: "express-pending@matrixcore.no",
        phone: `+47-EXPRESS-${randomUUID().slice(0, 8)}`,
        status: "pending_express",
        paymentMethod: "vipps",
        orderValue: 19900,
        metadata: {
          vippsExpressHydration: {
            state: "pending",
            reference,
            frontId: null,
            attempts: 0,
            queuedAt: new Date().toISOString(),
          },
        },
      })
      .returning({ id: schema.orders.id });
    return row.id;
  }

  async function readMarker(orderId: string) {
    const [row] = await db
      .select({ metadata: schema.orders.metadata })
      .from(schema.orders)
      .where(drizzle.eq(schema.orders.id, orderId))
      .limit(1);
    const meta = (row?.metadata ?? {}) as Record<string, unknown>;
    return meta.vippsExpressHydration as
      | {
          state: "pending" | "completed" | "failed";
          reference: string;
          attempts?: number;
          lastError?: string;
          completedAt?: string;
        }
      | undefined;
  }

  before(async () => {
    schema = await import("@shared/schema");
    drizzle = await import("drizzle-orm");
    db = (await import("../db")).db;
    svc = await import("./vipps-express-hydration");
    // `orders.metadata` brukes av `vipps-express-hydration` til å bære
    // markøren, men er ikke deklarert i Drizzle-skjemaet (kolonnen
    // legges på i prod via en eldre ensure-pass og blir ikke pushet av
    // db:push). Sikre at den finnes lokalt før vi seeder testrader.
    await db.execute(
      drizzle.sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb`,
    );
  });

  test("suksess: hydrator kalt, ordren oppdateres, markøren går til completed", async () => {
    const reference = `vipps-ref-ok-${randomUUID()}`;
    const orderId = await seedPendingExpressOrder(reference);

    const calls: Array<{ orderId: string; reference: string; frontId: string | null }> = [];
    const stubHydrator = async (oid: string, ref: string, frontId: string | null) => {
      calls.push({ orderId: oid, reference: ref, frontId });
      // Simuler at den ekte hydratoren har skrevet userInfo-feltene til
      // ordren og hevet status fra pending_express → pending.
      await db
        .update(schema.orders)
        .set({
          firstName: "Ola",
          lastName: "Nordmann",
          email: "ola@example.com",
          phone: "+4799999999",
          address: "Storgata 1",
          zipCode: "0001",
          city: "Oslo",
          status: "pending",
        })
        .where(drizzle.eq(schema.orders.id, oid));
    };

    const r = await svc.processVippsExpressHydration({ hydrator: stubHydrator });

    assert.ok(r.picked >= 1, `forventet picked>=1, fikk ${r.picked}`);
    const ourCall = calls.find((c) => c.orderId === orderId);
    assert.ok(ourCall, "hydrator skal være kalt for vår ordre");
    assert.equal(ourCall!.reference, reference);
    assert.equal(ourCall!.frontId, null);

    const marker = await readMarker(orderId);
    assert.ok(marker, "markør skal fortsatt eksistere");
    assert.equal(marker!.state, "completed", "markør skal være completed");
    assert.equal(marker!.attempts, 1, "attempts=1 etter ett vellykket forsøk");
    assert.equal(marker!.reference, reference);
    assert.ok(marker!.completedAt, "completedAt skal være satt");

    const [order] = await db
      .select()
      .from(schema.orders)
      .where(drizzle.eq(schema.orders.id, orderId))
      .limit(1);
    assert.equal(order.email, "ola@example.com", "e-post skal være oppdatert");
    assert.equal(order.phone, "+4799999999", "telefon skal være oppdatert");
    assert.equal(order.status, "pending", "status skal være hevet fra pending_express");

    // Audit-run skal være completed.
    const runs = await db
      .select()
      .from(schema.automationRuns)
      .where(
        drizzle.and(
          drizzle.eq(schema.automationRuns.referenceId, orderId),
          drizzle.eq(schema.automationRuns.kind, "vipps_express_hydration"),
        )!,
      );
    assert.equal(runs.length, 1, "én audit-run for denne ordren");
    assert.equal(runs[0].status, "completed");
    assert.ok(runs[0].finishedAt, "finishedAt skal være satt på completed-run");
  });

  test("e-post-feil: hydrator kaster Resend-feil — markøren forblir pending og prøves på nytt", async () => {
    const reference = `vipps-ref-email-fail-${randomUUID()}`;
    const orderId = await seedPendingExpressOrder(reference);

    const emailFailHydrator = async () => {
      const err = new Error("Resend: 503 Service Unavailable") as Error & { code?: string };
      err.code = "RESEND_503";
      throw err;
    };

    const r = await svc.processVippsExpressHydration({ hydrator: emailFailHydrator });
    assert.equal(r.picked, 1);
    assert.equal(r.completed, 0);
    assert.equal(r.failed, 0, "e-post-feil er ikke terminal på første forsøk");

    const marker = await readMarker(orderId);
    assert.ok(marker, "markøren skal eksistere");
    assert.equal(marker!.state, "pending", "markøren skal forbli pending ved e-post-feil");
    assert.equal(marker!.attempts, 1);
    assert.match(marker!.lastError ?? "", /Resend/);
  });

  test("SMS-feil: hydrator kaster Twilio-feil — markøren forblir pending og prøves på nytt", async () => {
    const reference = `vipps-ref-sms-fail-${randomUUID()}`;
    const orderId = await seedPendingExpressOrder(reference);

    const smsFailHydrator = async () => {
      const err = new Error("Twilio: 429 Too Many Requests") as Error & { code?: string };
      err.code = "TWILIO_429";
      throw err;
    };

    const r = await svc.processVippsExpressHydration({ hydrator: smsFailHydrator });
    assert.equal(r.picked, 1);
    assert.equal(r.completed, 0);
    assert.equal(r.failed, 0, "SMS-feil er ikke terminal på første forsøk");

    const marker = await readMarker(orderId);
    assert.ok(marker, "markøren skal eksistere");
    assert.equal(marker!.state, "pending", "markøren skal forbli pending ved SMS-feil");
    assert.equal(marker!.attempts, 1);
    assert.match(marker!.lastError ?? "", /Twilio/);
  });

  test("feil: hydrator kaster — markør pending med økt attempts, retry til failed etter MAX_ATTEMPTS", async () => {
    const reference = `vipps-ref-fail-${randomUUID()}`;
    const orderId = await seedPendingExpressOrder(reference);

    let throws = 0;
    const throwingHydrator = async () => {
      throws++;
      const err = new Error("vipps userInfo 502 bad gateway") as Error & { code?: string };
      err.code = "VIPPS_502";
      throw err;
    };

    // Forsøk 1: skal sette attempts=1 og holde state=pending (1 < 5).
    const r1 = await svc.processVippsExpressHydration({ hydrator: throwingHydrator });
    assert.equal(r1.picked, 1);
    assert.equal(r1.completed, 0);
    assert.equal(r1.failed, 0, "ikke-terminal feil teller IKKE som failed");
    let marker = await readMarker(orderId);
    assert.equal(marker!.state, "pending", "skal forbli pending etter forsøk 1");
    assert.equal(marker!.attempts, 1);
    assert.match(marker!.lastError ?? "", /vipps userInfo 502/);

    // Forsøk 2–4: skal forbli pending med voksende attempts.
    for (let i = 2; i <= 4; i++) {
      await svc.processVippsExpressHydration({ hydrator: throwingHydrator });
      marker = await readMarker(orderId);
      assert.equal(marker!.state, "pending", `pending etter forsøk ${i}`);
      assert.equal(marker!.attempts, i);
    }

    // Forsøk 5: attempts==MAX_ATTEMPTS → terminal failed.
    const r5 = await svc.processVippsExpressHydration({ hydrator: throwingHydrator });
    assert.equal(r5.failed, 1, "siste forsøk skal telles som terminal failed");
    marker = await readMarker(orderId);
    assert.equal(marker!.state, "failed", "skal være failed etter 5 mislykkede forsøk");
    assert.equal(marker!.attempts, 5);

    assert.equal(throws, 5, "hydrator kalt nøyaktig 5 ganger");

    // Etter terminal failed skal en ny tick IKKE plukke ordren igjen
    // (state er ikke 'pending' lenger).
    const r6 = await svc.processVippsExpressHydration({ hydrator: throwingHydrator });
    void r6;
    assert.equal(throws, 5, "hydrator skal IKKE kalles på nytt etter terminal failed");

    // Audit-runs: én rad pr forsøk, siste er failed med errorMessage.
    const runs = await db
      .select()
      .from(schema.automationRuns)
      .where(
        drizzle.and(
          drizzle.eq(schema.automationRuns.referenceId, orderId),
          drizzle.eq(schema.automationRuns.kind, "vipps_express_hydration"),
        )!,
      );
    assert.equal(runs.length, 5, "5 audit-runs etter 5 forsøk");
    const terminal = runs.find((r) => r.status === "failed");
    assert.ok(terminal, "én run skal være failed");
    assert.match(terminal!.errorMessage ?? "", /vipps userInfo 502/);
  });
}
