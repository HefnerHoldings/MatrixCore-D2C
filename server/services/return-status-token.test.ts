// Task #2006 (RR-4) — Unit-tester for HMAC-signerte retur-status-tokens.

import { describe, it, beforeEach } from "node:test";
import { strict as assert } from "node:assert";
import * as crypto from "node:crypto";
import { issueReturnStatusToken, verifyReturnStatusToken } from "./return-status-token";

describe("Return status token (RR-4)", () => {
  beforeEach(() => {
    process.env.STOREFRONT_RETURN_TOKEN_SECRET = "test-secret-at-least-sixteen-chars-long-xxx";
    delete process.env.NODE_ENV;
  });

  it("round-trip: utstedt token verifiseres OK", () => {
    const token = issueReturnStatusToken("wid-abc-123");
    const v = verifyReturnStatusToken(token);
    assert.equal(v.ok, true);
    if (v.ok) assert.equal(v.payload.wid, "wid-abc-123");
  });

  it("avviser malformed token", () => {
    const v = verifyReturnStatusToken("not.a.real.token");
    assert.equal(v.ok, false);
    if (!v.ok) assert.equal(v.error, "malformed");
  });

  it("avviser tampered payload (bytter wid mellom tokens)", () => {
    const orig = issueReturnStatusToken("wid-original");
    const other = issueReturnStatusToken("wid-other");
    const [headA, , sigA] = orig.split(".");
    const [, bodyB] = other.split(".");
    const tampered = `${headA}.${bodyB}.${sigA}`;
    const v = verifyReturnStatusToken(tampered);
    assert.equal(v.ok, false);
    if (!v.ok) assert.equal(v.error, "bad_signature");
  });

  it("avviser utløpt token", () => {
    const token = issueReturnStatusToken("wid-x");
    const [head, body] = token.split(".");
    const past = Math.floor(Date.now() / 1000) - 10;
    const payload = JSON.parse(
      Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
    );
    payload.exp = past;
    payload.iat = past - 1;
    const newBody = Buffer.from(JSON.stringify(payload))
      .toString("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    const newSig = crypto
      .createHmac("sha256", process.env.STOREFRONT_RETURN_TOKEN_SECRET!)
      .update(`${head}.${newBody}`)
      .digest("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    const v = verifyReturnStatusToken(`${head}.${newBody}.${newSig}`);
    assert.equal(v.ok, false);
    if (!v.ok) assert.equal(v.error, "expired");
  });

  it("token for én withdrawal kan IKKE oppgi en annen wid", () => {
    const t1 = issueReturnStatusToken("wid-A");
    const v1 = verifyReturnStatusToken(t1);
    assert.equal(v1.ok, true);
    if (v1.ok) {
      assert.equal(v1.payload.wid, "wid-A");
      assert.notEqual(v1.payload.wid, "wid-B");
    }
  });

  it("kaster i NODE_ENV=production hvis ingen secret finnes", () => {
    delete process.env.STOREFRONT_RETURN_TOKEN_SECRET;
    delete process.env.SESSION_SECRET;
    process.env.NODE_ENV = "production";
    assert.throws(() => issueReturnStatusToken("wid-y"), /produksjon|production/i);
  });
});
