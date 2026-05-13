// Task #2221 — Tester for server-side bilde-validatoren.
//
// Vi tester to lag:
//  1. `detectImageMime` (ren funksjon) — dekker magic bytes for
//     JPEG/PNG/WebP og at .exe/PDF/garbage avvises.
//  2. `validatePersistedImage` (ende-til-ende) — mocker
//     ObjectStorageService slik at vi kan verifisere både
//     happy-path (gyldig JPEG, riktig mime returnert), maks-størrelse
//     (objektet skal slettes), og ugyldig magic bytes (objektet skal
//     slettes og ImageValidationError returneres).

import { describe, it, mock } from "node:test";
import { strict as assert } from "node:assert";
import { Readable } from "node:stream";
import sharp from "sharp";

import {
  detectImageMime,
  validatePersistedImage,
  IMAGE_UPLOAD_MAX_BYTES,
  type ImageValidatorStorage,
} from "./image-upload-validator";

describe("detectImageMime", () => {
  it("kjenner JPEG (FF D8 FF)", () => {
    const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    assert.equal(detectImageMime(head), "image/jpeg");
  });

  it("kjenner PNG-signaturen", () => {
    const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    assert.equal(detectImageMime(head), "image/png");
  });

  it("kjenner WebP (RIFF....WEBP)", () => {
    const head = Buffer.concat([
      Buffer.from("RIFF", "ascii"),
      Buffer.from([0x10, 0x00, 0x00, 0x00]),
      Buffer.from("WEBP", "ascii"),
    ]);
    assert.equal(detectImageMime(head), "image/webp");
  });

  it("avviser .exe (MZ-header)", () => {
    const head = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    assert.equal(detectImageMime(head), null);
  });

  it("avviser PDF (%PDF)", () => {
    const head = Buffer.from("%PDF-1.4\n", "ascii");
    assert.equal(detectImageMime(head), null);
  });

  it("avviser GIF (ikke støttet — JPEG/PNG/WebP only)", () => {
    const head = Buffer.from("GIF89a", "ascii");
    assert.equal(detectImageMime(head), null);
  });

  it("avviser tom buffer", () => {
    assert.equal(detectImageMime(Buffer.alloc(0)), null);
  });
});

// Hjelper for å bygge et fake objekt-storage `File`-objekt med
// kontrollerbare bytes / metadata / delete-spy.
function makeFakeStorage(opts: { bytes: Buffer; metadataSize?: number }) {
  const deleteSpy = mock.fn(async () => undefined);
  const file = {
    getMetadata: async () => [{ size: opts.metadataSize ?? opts.bytes.length }] as const,
    createReadStream: () => Readable.from([opts.bytes]),
    delete: deleteSpy,
  };
  const storage: ImageValidatorStorage = {
    getObjectEntityFile: async () => file as never,
  };
  return { storage, deleteSpy };
}

describe("validatePersistedImage", () => {

  it("avviser path som ikke starter med /objects/", async () => {
    const { storage } = makeFakeStorage({ bytes: Buffer.alloc(0) });
    const result = await validatePersistedImage("uploads/foo.jpg", storage);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, "not_found");
  });

  it("godtar gyldig JPEG og returnerer riktig mime", async () => {
    const jpeg = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 200, g: 50, b: 50 } },
    }).jpeg().toBuffer();
    const { storage, deleteSpy } = makeFakeStorage({ bytes: jpeg });
    

    const result = await validatePersistedImage("/objects/uploads/test-1", storage);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.mime, "image/jpeg");
      assert.equal(result.bytes, jpeg.length);
    }
    assert.equal(deleteSpy.mock.callCount(), 0);
  });

  it("godtar gyldig PNG", async () => {
    const png = await sharp({
      create: { width: 16, height: 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } },
    }).png().toBuffer();
    const { storage, deleteSpy } = makeFakeStorage({ bytes: png });
    

    const result = await validatePersistedImage("/objects/uploads/test-png", storage);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.mime, "image/png");
    assert.equal(deleteSpy.mock.callCount(), 0);
  });

  it("avviser fil med ugyldig magic bytes (.exe) og sletter objektet", async () => {
    const exe = Buffer.concat([
      Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]),
      Buffer.alloc(256, 0xaa),
    ]);
    const { storage, deleteSpy } = makeFakeStorage({ bytes: exe });
    

    const result = await validatePersistedImage("/objects/uploads/evil", storage);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, "invalid_magic");
    assert.equal(deleteSpy.mock.callCount(), 1);
  });

  it("avviser for stor fil (metadata.size over grensa) og sletter objektet", async () => {
    const tooBig = IMAGE_UPLOAD_MAX_BYTES + 1024;
    // Selve bytene trenger ikke faktisk være så store — vi forfalsker
    // metadata.size så den første sjekken slår inn uten å laste ned.
    const { storage, deleteSpy } = makeFakeStorage({
      bytes: Buffer.from([0xff, 0xd8, 0xff]),
      metadataSize: tooBig,
    });
    

    const result = await validatePersistedImage("/objects/uploads/big", storage);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, "too_large");
    assert.equal(deleteSpy.mock.callCount(), 1);
  });

  it("avviser fil hvor Sharp ikke kan dekode (gyldig JPEG-header men søppel-data)", async () => {
    // JPEG magic + tilfeldig data (Sharp skal feile på dekoding).
    const fake = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(512, 0x00),
    ]);
    const { storage, deleteSpy } = makeFakeStorage({ bytes: fake });
    

    const result = await validatePersistedImage("/objects/uploads/corrupt", storage);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, "decode_failed");
    assert.equal(deleteSpy.mock.callCount(), 1);
  });
});
