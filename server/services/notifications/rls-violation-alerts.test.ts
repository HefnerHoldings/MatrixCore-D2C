// Task #3099 — Unit-tester for isRlsViolationError pattern-matchen.
//
// Vi tester KUN regex-detektoren her — `reportRlsViolation` har en
// integrasjons-sti gjennom `dispatchAdHocAlert` som verifiseres
// indirekte av `driftsko-alerts.integration.test.ts` når den kjøres
// mot en ekte DB.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import {
  isRlsViolationError,
  reportRlsViolation,
  __setDispatcherForTesting,
} from "./rls-violation-alerts";

describe("isRlsViolationError (Task #3099)", () => {
  it("matcher 'new row violates row-level security policy'", () => {
    const err = new Error(
      'new row violates row-level security policy for table "customers"',
    );
    assert.equal(isRlsViolationError(err), true);
  });

  it("matcher 'permission denied for row'", () => {
    assert.equal(isRlsViolationError(new Error("permission denied for row")), true);
  });

  it("matcher 'row-level security' generelt", () => {
    assert.equal(
      isRlsViolationError(new Error("query failed due to row-level security")),
      true,
    );
  });

  it("matcher streng-input (ikke bare Error-instans)", () => {
    assert.equal(
      isRlsViolationError("new row violates row-level security policy"),
      true,
    );
  });

  it("matcher ikke generelle Postgres-feil", () => {
    assert.equal(isRlsViolationError(new Error('relation "orders" does not exist')), false);
    assert.equal(isRlsViolationError(new Error("duplicate key value")), false);
  });

  it("returnerer false for null/undefined/tom melding", () => {
    assert.equal(isRlsViolationError(null), false);
    assert.equal(isRlsViolationError(undefined), false);
    assert.equal(isRlsViolationError(new Error("")), false);
  });
});

describe("reportRlsViolation dispatch-bro (Task #3099)", () => {
  // Stubber dispatcheren slik at vi ikke trenger ekte DB / Resend. Restore
  // i `after` så andre testfiler ikke arver stubben.
  const calls: Array<Record<string, unknown>> = [];
  const stub = async (args: Record<string, unknown>) => {
    calls.push(args);
    return { status: "sent" as const, channels: ["email"], errors: [] };
  };
  const original = __setDispatcherForTesting(stub as never);
  after(() => {
    __setDispatcherForTesting(original);
  });

  it("dispatcher rls_policy_violation når en glemt rute treffer policy", async () => {
    calls.length = 0;
    const err = new Error(
      'new row violates row-level security policy for table "orders"',
    );
    await reportRlsViolation(err, {
      route: "POST /api/admin/orders",
      tenantId: "tenant-acme",
    });
    assert.equal(calls.length, 1, "skal ha dispatchet ett varsel");
    assert.equal(calls[0].kind, "rls_policy_violation");
    assert.equal(calls[0].entityKey, "POST /api/admin/orders|tenant-acme");
    assert.match(String(calls[0].title), /RLS-brudd i POST \/api\/admin\/orders/);
    assert.match(String(calls[0].message), /tenant-acme/);
    assert.match(String(calls[0].message), /orders/);
  });

  it("dispatcher IKKE når feilen er noe annet enn RLS-brudd", async () => {
    calls.length = 0;
    await reportRlsViolation(new Error("duplicate key value violates unique"), {
      route: "POST /api/admin/orders",
      tenantId: "tenant-acme",
    });
    assert.equal(calls.length, 0);
  });

  it("faller tilbake til 'ukjent-rute' og 'ukjent-tenant' når context mangler", async () => {
    calls.length = 0;
    await reportRlsViolation(new Error("row-level security violation"));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].entityKey, "ukjent-rute|ukjent-tenant");
  });
});
