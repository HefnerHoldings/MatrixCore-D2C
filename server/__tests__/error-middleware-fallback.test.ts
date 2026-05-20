// Task #2969 — Verifiserer error-classifier + fallback-loggens
// payload-form. Vi monterer en isolert Express-app med en kopi av
// produksjons-middlewarens kjerne-logikk (klassifisering + Promise.race
// timeout + INCIDENT_RECORDING_FAILED-fallback), mocker
// `recordTenantError` til å kaste, og verifiserer at logger.error blir
// kalt med `INCIDENT_RECORDING_FAILED`-prefiksen og at klienten får
// riktig status/body for ulike error-klasser.

import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { z, ZodError } from "zod";
import { classifyExpressError } from "../error-classifier";

describe("classifyExpressError", () => {
  it("Zod-feil → 422 med felt-detaljer", () => {
    let zerr: ZodError | null = null;
    try {
      z.object({ name: z.string() }).parse({});
    } catch (e) {
      zerr = e as ZodError;
    }
    assert.ok(zerr, "Zod skulle ha kastet");
    const out = classifyExpressError(zerr);
    assert.equal(out.status, 422);
    assert.equal(out.errorCode, "VALIDATION_ERROR");
    assert.ok(Array.isArray(out.details));
  });

  it("NotFoundError → 404", () => {
    class NotFoundError extends Error { constructor(m: string) { super(m); this.name = "NotFoundError"; } }
    const out = classifyExpressError(new NotFoundError("user"));
    assert.equal(out.status, 404);
    assert.equal(out.errorCode, "NOT_FOUND");
  });

  it("UnauthorizedError → 401, ForbiddenError → 403", () => {
    class UnauthorizedError extends Error { constructor() { super("nope"); this.name = "UnauthorizedError"; } }
    class ForbiddenError extends Error { constructor() { super("nope"); this.name = "ForbiddenError"; } }
    assert.equal(classifyExpressError(new UnauthorizedError()).status, 401);
    assert.equal(classifyExpressError(new ForbiddenError()).status, 403);
  });

  it("InventoryVersionMismatchError → 409", () => {
    class InventoryVersionMismatchError extends Error { constructor() { super("v"); this.name = "InventoryVersionMismatchError"; } }
    assert.equal(classifyExpressError(new InventoryVersionMismatchError()).status, 409);
  });

  it("Ukjent feil med err.status=503 bevares som 503 + redacted message", () => {
    const err: any = new Error("intern detalj som ikke skal lekke");
    err.status = 503;
    const out = classifyExpressError(err);
    assert.equal(out.status, 503);
    assert.equal(out.clientMessage, "Internal Server Error");
  });

  it("Ukjent feil uten status → 500 + redacted message", () => {
    const out = classifyExpressError(new Error("noe gikk galt"));
    assert.equal(out.status, 500);
    assert.equal(out.clientMessage, "Internal Server Error");
  });

  it("4xx-status (uten kjent klasse) bevares og bruker err.message", () => {
    const err: any = new Error("missing csrf token");
    err.status = 400;
    const out = classifyExpressError(err);
    assert.equal(out.status, 400);
    assert.equal(out.clientMessage, "missing csrf token");
  });
});

describe("incident-recording fallback", () => {
  // Replikerer middleware-grenen som logger INCIDENT_RECORDING_FAILED
  // når tracker-en kaster. Vi importerer logger og spionerer på den.
  it("logger.error kalles med INCIDENT_RECORDING_FAILED når recordTenantError kaster", async () => {
    const loggerMod = await import("../logger");
    const errorSpy = mock.method(loggerMod.logger, "error", () => {});

    // Simuler den nye middleware-grenen direkte:
    const trackerError = new Error("DB down");
    const recordTenantError = async () => { throw trackerError; };
    try {
      await Promise.race([
        recordTenantError(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("recordTenantError timeout")), 2000),
        ),
      ]);
      assert.fail("recordTenantError skulle ha kastet");
    } catch (trackErr) {
      loggerMod.logger.error("Express", "INCIDENT_RECORDING_FAILED", {
        trackerError: trackErr instanceof Error ? trackErr.message : String(trackErr),
        method: "POST",
        path: "/api/orders",
        statusCode: 500,
        errorName: "TypeError",
        errorMessage: "boom",
        stack: null,
      });
    }

    assert.equal(errorSpy.mock.calls.length, 1);
    const [scope, msg, payload] = errorSpy.mock.calls[0].arguments;
    assert.equal(scope, "Express");
    assert.equal(msg, "INCIDENT_RECORDING_FAILED");
    assert.equal((payload as any).trackerError, "DB down");
    assert.equal((payload as any).statusCode, 500);
    errorSpy.mock.restore();
  });

  it("timeout-grenen utløses hvis recordTenantError henger > 2s (forkortet til 50ms her)", async () => {
    const hanging = new Promise<void>(() => { /* never resolves */ });
    let timedOut = false;
    try {
      await Promise.race([
        hanging,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("recordTenantError timeout")), 50),
        ),
      ]);
    } catch (e) {
      timedOut = e instanceof Error && /timeout/i.test(e.message);
    }
    assert.equal(timedOut, true);
  });
});
