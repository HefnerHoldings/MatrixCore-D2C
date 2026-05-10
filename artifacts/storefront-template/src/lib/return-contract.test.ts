// Task #2003 (RR-1) — Røyk-test for retur-skjema-kontraktene. Verifiserer
// at de nye Zod-skjemaene aksepterer gyldige payloads og avviser åpenbare
// feil. Holder oss innenfor kontrakt-laget så testen er rask og uavhengig
// av server-DB.

import { describe, it, expect } from "vitest";
import {
  returnLookupRequest,
  returnSubmitRequest,
  returnUploadUrlRequest,
} from "@matrixcore/storefront-sdk";

describe("Retur-kontrakt (RR-1)", () => {
  it("godkjenner gyldig lookup-request", () => {
    const r = returnLookupRequest.safeParse({
      orderRef: "RT-1234",
      email: "kari@example.com",
    });
    expect(r.success).toBe(true);
  });

  it("avviser tom orderRef", () => {
    const r = returnLookupRequest.safeParse({ orderRef: "" });
    expect(r.success).toBe(false);
  });

  it("godkjenner submit-request med en linje", () => {
    const r = returnSubmitRequest.safeParse({
      orderId: "00000000-0000-0000-0000-000000000001",
      email: "kari@example.com",
      requestType: "angrerett",
      reasonCode: "changed_mind",
      lines: [{ orderItemId: "li-1", quantity: 2 }],
      idempotencyKey: "test-key-12345678",
    });
    expect(r.success).toBe(true);
  });

  it("avviser ukjent reasonCode", () => {
    const r = returnSubmitRequest.safeParse({
      orderId: "00000000-0000-0000-0000-000000000001",
      requestType: "angrerett",
      // @ts-expect-error testing runtime guard
      reasonCode: "annen-grunn",
      lines: [{ orderItemId: "li-1", quantity: 1 }],
      idempotencyKey: "test-key-12345678",
    });
    expect(r.success).toBe(false);
  });

  it("avviser submit uten linjer", () => {
    const r = returnSubmitRequest.safeParse({
      orderId: "00000000-0000-0000-0000-000000000001",
      requestType: "angrerett",
      reasonCode: "changed_mind",
      lines: [],
      idempotencyKey: "test-key-12345678",
    });
    expect(r.success).toBe(false);
  });

  it("avviser submit uten idempotencyKey", () => {
    const r = returnSubmitRequest.safeParse({
      orderId: "00000000-0000-0000-0000-000000000001",
      requestType: "angrerett",
      reasonCode: "changed_mind",
      lines: [{ orderItemId: "li-1", quantity: 1 }],
    });
    expect(r.success).toBe(false);
  });

  it("godkjenner upload-url-request", () => {
    const r = returnUploadUrlRequest.safeParse({ contentType: "image/jpeg" });
    expect(r.success).toBe(true);
  });

  it("godkjenner alle kanoniske reason-koder", () => {
    for (const code of ["not_as_described", "damaged", "wrong_item", "changed_mind", "too_late", "quality", "other"]) {
      const r = returnSubmitRequest.safeParse({
        orderId: "00000000-0000-0000-0000-000000000001",
        requestType: "angrerett",
        reasonCode: code,
        lines: [{ orderItemId: "li-1", quantity: 1 }],
        idempotencyKey: "test-key-12345678",
      });
      expect(r.success, `reason ${code} skal være gyldig`).toBe(true);
    }
  });

  it("godkjenner lookup-modus name + zipCode (uten orderRef)", () => {
    const r = returnLookupRequest.safeParse({
      name: "Kari Nordmann",
      zipCode: "0150",
    });
    expect(r.success).toBe(true);
  });

  it("godkjenner lookup-modus email + approxDate (uten orderRef)", () => {
    const r = returnLookupRequest.safeParse({
      email: "kari@example.com",
      approxDate: "2026-04-15",
    });
    expect(r.success).toBe(true);
  });

  it("godkjenner lookup-modus phone + approxDate (uten orderRef)", () => {
    const r = returnLookupRequest.safeParse({
      phone: "+4798765432",
      approxDate: "2026-04-15",
    });
    expect(r.success).toBe(true);
  });

  it("avviser lookup uten gyldig modus-kombinasjon", () => {
    const r = returnLookupRequest.safeParse({
      orderRef: "RT-1234",
    });
    expect(r.success).toBe(false);
  });

  it("avviser lookup med kun e-post (uten ordrenr eller dato)", () => {
    const r = returnLookupRequest.safeParse({
      email: "kari@example.com",
    });
    expect(r.success).toBe(false);
  });
});
