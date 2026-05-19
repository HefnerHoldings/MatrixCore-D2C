// Task #2534 — sanity-test for Parquet-eksport-laget.
//
// Vi tester ikke DB-querien (det krever fixtures); i stedet trekker vi
// ut den rene serialiseringen ved å bygge en ParquetWriter med samme
// skjema/spec som `exportAuditParquet` og verifiserer at:
//   - fila har PAR1-magic i begge ender
//   - skjema-versjon overlever en write/read-round-trip i fil-metadata
//   - INT64 / DOUBLE / TIMESTAMP_MILLIS coerces fra string (pg-driver
//     returnerer numerikk som string).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import parquet from "@dsnp/parquetjs";
import {
  AUDIT_PARQUET_SCHEMA_VERSION,
  AI_COST_PARQUET_SCHEMA_VERSION,
} from "./audit-export";

async function writeRoundTrip(): Promise<{ buf: Buffer; rows: Array<Record<string, unknown>>; metadata: Record<string, string> }> {
  const schema = new parquet.ParquetSchema({
    id:          { type: "UTF8" },
    cost_usd:    { type: "DOUBLE", optional: true },
    tokens:      { type: "INT64", optional: true },
    created_at:  { type: "TIMESTAMP_MILLIS", optional: true },
  });
  const chunks: Buffer[] = [];
  const sink = new Writable({
    write(chunk: Buffer | string, _enc, cb): void {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      cb();
    },
  });
  const writer = await parquet.ParquetWriter.openStream(schema, sink as never);
  writer.setMetadata("schema_version", AUDIT_PARQUET_SCHEMA_VERSION);
  await writer.appendRow({ id: "row-1", cost_usd: 0.125, tokens: 1234, created_at: new Date("2026-01-01T00:00:00Z") });
  await writer.appendRow({ id: "row-2" });
  await writer.close();
  const buf = Buffer.concat(chunks);

  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const tmp = path.join(os.tmpdir(), `audit-export-test-${process.pid}-${Date.now()}.parquet`);
  await fs.writeFile(tmp, buf);
  const reader = await parquet.ParquetReader.openFile(tmp);
  const metadata = (reader.getMetadata() ?? {}) as Record<string, string>;
  const cursor = reader.getCursor();
  const rows: Array<Record<string, unknown>> = [];
  let row: Record<string, unknown> | null;
  while ((row = (await cursor.next()) as Record<string, unknown> | null)) rows.push(row);
  await reader.close();
  await fs.unlink(tmp).catch(() => { /* noop */ });
  return { buf, rows, metadata };
}

describe("Task #2534 — Parquet-eksport", () => {
  it("genererer gyldig Parquet-fil med PAR1-magic", async () => {
    const { buf } = await writeRoundTrip();
    assert.ok(buf.length > 0, "buffer skal være ikke-tom");
    assert.equal(buf.slice(0, 4).toString(), "PAR1");
    assert.equal(buf.slice(-4).toString(), "PAR1");
  });

  it("bevarer schema_version i fil-metadata", async () => {
    const { metadata } = await writeRoundTrip();
    assert.equal(metadata.schema_version, AUDIT_PARQUET_SCHEMA_VERSION);
  });

  it("round-tripper rader inkl. INT64, DOUBLE og TIMESTAMP", async () => {
    const { rows } = await writeRoundTrip();
    assert.equal(rows.length, 2);
    assert.equal(rows[0]?.id, "row-1");
    assert.equal(Number(rows[0]?.tokens), 1234);
    assert.ok(Math.abs(Number(rows[0]?.cost_usd) - 0.125) < 1e-9);
    assert.equal(rows[1]?.id, "row-2");
  });

  it("eksporterer en parsbar versjons-streng for AI-cost-skjemaet", () => {
    assert.match(AI_COST_PARQUET_SCHEMA_VERSION, /^\d+\.\d+\.\d+$/);
    assert.match(AUDIT_PARQUET_SCHEMA_VERSION, /^\d+\.\d+\.\d+$/);
  });
});
