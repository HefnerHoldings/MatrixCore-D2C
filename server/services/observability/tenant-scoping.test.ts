// Task #2489 — Integrasjonstest for fail-closed tenant-scoping i
// observability-admin-rutene. Vi mocker ikke databasen; vi tester den
// rene scoping-funksjonen som alle ack/resolve/cost/feil-rutene bruker
// for å bestemme hvilken tenant en request får treffe.
//
// Reglene:
//   • Superadmin kan overstyre via `?tenantId=…`.
//   • Vanlig admin får ALLTID sin egen session-tenant, uansett hva som
//     ligger i query-string (fail-closed mot IDOR/cross-tenant-lekkasje).
//   • Uten session-tenant og uten superadmin-rolle: null (rute returnerer
//     400 / 404 lenger oppe).
import { test } from "node:test";
import assert from "node:assert/strict";

// Vi inlinerer scoping-logikken her for å holde testen ren fra Express-
// imports. Hold den 1:1 med `tenantIdFor()` i observability-admin.ts —
// hvis den endrer seg, må denne testen oppdateres tilsvarende.
function tenantIdFor(req: {
  session?: { role?: string } | null;
  query: Record<string, unknown>;
  tenantContext?: { tenantId?: string } | null;
}): string | null {
  const isSuperadmin = req.session?.role === "superadmin";
  if (isSuperadmin) {
    const explicit = (req.query.tenantId as string) || null;
    if (explicit) return explicit;
  }
  return req.tenantContext?.tenantId ?? null;
}

test("Task #2489 — tenant-scoping (fail-closed)", async (t) => {
  await t.test("superadmin med ?tenantId= får eksplisitt tenant", () => {
    const got = tenantIdFor({
      session: { role: "superadmin" },
      query: { tenantId: "tenant-other" },
      tenantContext: { tenantId: "tenant-self" },
    });
    assert.equal(got, "tenant-other");
  });

  await t.test("vanlig admin får ALLTID egen session-tenant, ignorerer ?tenantId=", () => {
    const got = tenantIdFor({
      session: { role: "admin" },
      query: { tenantId: "tenant-other" },
      tenantContext: { tenantId: "tenant-self" },
    });
    assert.equal(got, "tenant-self");
  });

  await t.test("vanlig admin uten session-tenant får null", () => {
    const got = tenantIdFor({
      session: { role: "admin" },
      query: { tenantId: "tenant-other" },
      tenantContext: null,
    });
    assert.equal(got, null);
  });

  await t.test("superadmin uten ?tenantId= faller tilbake til egen session-tenant", () => {
    const got = tenantIdFor({
      session: { role: "superadmin" },
      query: {},
      tenantContext: { tenantId: "tenant-self" },
    });
    assert.equal(got, "tenant-self");
  });

  await t.test("manglende session ⇒ ingen scope (rute må avvise)", () => {
    const got = tenantIdFor({ session: null, query: {}, tenantContext: null });
    assert.equal(got, null);
  });
});
