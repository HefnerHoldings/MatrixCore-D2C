// Enhetstester for try-on-tjenesten. Dekker validering (størrelse,
// MIME-magic, dimensjoner), IP-hashing, GDPR-consent-gating, persistens,
// rate-limit, og expiry-håndtering. DB-gated tester hopper hvis
// DATABASE_URL ikke er satt.

import { describe, it, before } from "node:test";
import assert from "node:assert/strict";

import {
  TryOnError,
  __test,
  createTryOnSession,
  getTryOnSessionView,
  cleanupExpiredTryOnSessions,
  TRY_ON_RATE_LIMIT_PER_HOUR,
} from "./try-on-service";

// Bygg en gyldig 128×128 PNG-header (magic + IHDR med dimensjoner).
// Tjenesten leser kun magic + IHDR-bredde/høyde — CRC valideres ikke,
// så fyll-bytene trenger ikke være korrekte.
function makePng(width: number, height: number, pad = 16): Buffer {
  const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8; ihdr[17] = 6;
  return Buffer.concat([head, ihdr, Buffer.alloc(pad)]);
}

const PNG_VALID = makePng(128, 128);
const PNG_TINY = makePng(8, 8);
// Minimal JPEG: SOI + APP0 + SOF0 (med 256×256-dimensjoner) + EOI.
const JPEG_VALID = Buffer.from([
  0xff, 0xd8,
  0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x00, 0x01, 0x00, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  0xff, 0xd9,
]);

const PNG_B64 = PNG_VALID.toString("base64");

const FRONT_ID = "11111111-1111-1111-1111-111111111111";
const PRODUCT_ID = "22222222-2222-2222-2222-222222222222";

const hasDb = !!process.env.DATABASE_URL;

describe("try-on-service — pure logic", () => {
  it("validateImage aksepterer PNG ≥ 64×64", () => {
    assert.doesNotThrow(() => __test.validateImage(PNG_VALID, "image/png"));
  });

  it("validateImage aksepterer JPEG med SOF0", () => {
    assert.doesNotThrow(() => __test.validateImage(JPEG_VALID, "image/jpeg"));
  });

  it("validateImage avviser bilder over 5 MB", () => {
    const big = Buffer.concat([PNG_VALID, Buffer.alloc(5 * 1024 * 1024)]);
    assert.throws(
      () => __test.validateImage(big, "image/png"),
      (err: unknown) => err instanceof TryOnError && err.code === "image_too_large",
    );
  });

  it("validateImage avviser PNG-bytes deklarert som JPEG (MIME-bytte-forsøk)", () => {
    assert.throws(
      () => __test.validateImage(PNG_VALID, "image/jpeg"),
      (err: unknown) => err instanceof TryOnError && err.code === "image_invalid",
    );
  });

  it("validateImage avviser bilder under minste-dimensjon (face/portrait fallback)", () => {
    assert.throws(
      () => __test.validateImage(PNG_TINY, "image/png"),
      (err: unknown) => err instanceof TryOnError && err.code === "image_invalid",
    );
  });

  it("hashIp returnerer null for null/empty og deterministisk hash ellers", () => {
    assert.equal(__test.hashIp(null), null);
    assert.equal(__test.hashIp(""), null);
    const a = __test.hashIp("10.0.0.1");
    const b = __test.hashIp("10.0.0.1");
    const c = __test.hashIp("10.0.0.2");
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.equal((a as string).length, 32);
  });

  it("createTryOnSession kaster consent_required uten samtykke", async () => {
    await assert.rejects(
      () => createTryOnSession({
        frontId: FRONT_ID,
        customerId: null,
        productId: PRODUCT_ID,
        colorHex: "#C68A5B",
        imageBase64: PNG_B64,
        imageMime: "image/png",
        ip: "10.0.0.1",
        consent: false,
      }),
      (err: unknown) => err instanceof TryOnError && err.code === "consent_required",
    );
  });
});

describe("try-on-service — DB-integrasjon", () => {
  before(function () {
    if (!hasDb) {
      this.skip();
    }
  });

  it("createTryOnSession persisterer rad og returnerer pending view", async () => {
    if (!hasDb) return;
    const uploads: Array<{ key: string; size: number }> = [];
    const view = await createTryOnSession(
      {
        frontId: FRONT_ID,
        customerId: null,
        productId: PRODUCT_ID,
        colorHex: "#C68A5B",
        imageBase64: PNG_B64,
        imageMime: "image/png",
        ip: `10.99.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`,
        consent: true,
      },
      {
        uploadInput: async (buf, key) => {
          uploads.push({ key, size: buf.byteLength });
          return key;
        },
        uploadOutput: async (_buf, key) => key,
        // Ikke trigger generation i testen — overstyr så den ikke gjør noe.
        generate: async () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        signUrl: async (k) => `https://signed.example/${k}`,
      },
    );
    assert.equal(view.status, "pending");
    assert.equal(view.colorHex, "#C68A5B");
    assert.equal(view.productId, PRODUCT_ID);
    assert.ok(view.id, "id skal være satt");
    assert.equal(uploads.length, 1, "input-bilde skal lastes opp én gang");
    assert.match(uploads[0].key, /^try-on\/in\//);
  });

  it("createTryOnSession rate-limiter etter 3 kall fra samme IP", async () => {
    if (!hasDb) return;
    const ip = `10.88.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;
    const baseInput = {
      frontId: FRONT_ID,
      customerId: null,
      productId: PRODUCT_ID,
      colorHex: "#A06030",
      imageBase64: PNG_B64,
      imageMime: "image/png" as const,
      ip,
      consent: true,
    };
    const deps = {
      uploadInput: async (_b: Buffer, k: string) => k,
      uploadOutput: async (_b: Buffer, k: string) => k,
      generate: async () => PNG_VALID,
      signUrl: async (k: string) => `https://signed.example/${k}`,
    };
    for (let i = 0; i < TRY_ON_RATE_LIMIT_PER_HOUR; i++) {
      await createTryOnSession(baseInput, deps);
    }
    await assert.rejects(
      () => createTryOnSession(baseInput, deps),
      (err: unknown) => err instanceof TryOnError && err.code === "rate_limited",
    );
  });

  it("getTryOnSessionView returnerer null for utløpte sesjoner", async () => {
    if (!hasDb) return;
    // Lag en sesjon, oppdater expires_at til fortid, og verifiser null.
    const view = await createTryOnSession(
      {
        frontId: FRONT_ID,
        customerId: null,
        productId: PRODUCT_ID,
        colorHex: "#C68A5B",
        imageBase64: PNG_B64,
        imageMime: "image/png",
        ip: `10.77.${Math.floor(Math.random() * 200)}.1`,
        consent: true,
      },
      {
        uploadInput: async (_b, k) => k,
        uploadOutput: async (_b, k) => k,
        generate: async () => PNG_VALID,
        signUrl: async (k) => `https://signed.example/${k}`,
      },
    );
    const fetched = await getTryOnSessionView(view.id, FRONT_ID, {
      now: () => new Date(Date.now() + 48 * 60 * 60 * 1000),
      signUrl: async (k) => `https://signed.example/${k}`,
    });
    assert.equal(fetched, null, "utløpt sesjon skal ikke returneres");
  });

  it("cleanupExpiredTryOnSessions er kallbar og returnerer tellere (smoke)", async () => {
    if (!hasDb) return;
    // Vi kjører bare en "tom" cleanup mot et tidspunkt langt i fortid
    // slik at ingenting matches — slik unngår vi at testen blokkerer på
    // sletting av objekter i privat lager (den kjøres på reell tid i
    // produksjonens cron). At funksjonen returnerer 0/0 her bekrefter
    // at signaturen og DB-spørringen ikke krasjer.
    const result = await cleanupExpiredTryOnSessions({
      now: () => new Date("1970-01-02T00:00:00.000Z"),
    });
    assert.equal(typeof result.scanned, "number");
    assert.equal(typeof result.deleted, "number");
  });
});
