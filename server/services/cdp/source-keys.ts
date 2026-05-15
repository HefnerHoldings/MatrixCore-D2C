// Task #2440 — CDP source-keys.
//
// Server-til-server-klienter (mobile apper, headless integrasjoner) som
// ikke kan stemples via front-resolver (Host/X-Front-Slug) bruker en
// API-nøkkel istedenfor. Nøkkelen verifiseres via SHA-256-hash mot
// `cdp_source_keys`. Lekkede nøkler kan revokes uten kode-endring.
//
// Storefront-SDK trenger fortsatt INGEN nøkkel — den løses via fronten.
import { sql } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../../db";
import { cdpSourceKeys, type CdpSourceKey } from "@shared/schema";

const KEY_PREFIX = "sk_cdp_";
const KEY_BYTES = 24;

export interface GeneratedSourceKey {
  row: CdpSourceKey;
  /** Plaintext nøkkel — vises EN gang ved opprettelse. */
  plaintext: string;
}

function hashKey(plaintext: string): string {
  return crypto.createHash("sha256").update(plaintext, "utf8").digest("hex");
}

export async function createSourceKey(opts: {
  tenantId: string | null;
  frontId: string | null;
  name: string;
  createdByUserId: string | null;
}): Promise<GeneratedSourceKey> {
  const random = crypto.randomBytes(KEY_BYTES).toString("base64url");
  const plaintext = `${KEY_PREFIX}${random}`;
  const keyHash = hashKey(plaintext);
  const prefix = plaintext.slice(0, 14);
  const inserted = await db.insert(cdpSourceKeys).values({
    tenantId: opts.tenantId,
    frontId: opts.frontId,
    name: opts.name,
    keyHash,
    prefix,
    status: "active",
    createdByUserId: opts.createdByUserId,
  }).returning();
  return { row: inserted[0]!, plaintext };
}

export interface ResolvedSourceKey {
  id: string;
  tenantId: string | null;
  frontId: string | null;
}

export async function verifySourceKey(plaintext: string): Promise<ResolvedSourceKey | null> {
  if (!plaintext || !plaintext.startsWith(KEY_PREFIX)) return null;
  const keyHash = hashKey(plaintext);
  const rows = await db
    .select({
      id: cdpSourceKeys.id,
      tenantId: cdpSourceKeys.tenantId,
      frontId: cdpSourceKeys.frontId,
      status: cdpSourceKeys.status,
    })
    .from(cdpSourceKeys)
    .where(sql`${cdpSourceKeys.keyHash} = ${keyHash}`)
    .limit(1);
  const row = rows[0];
  if (!row || row.status !== "active") return null;
  // Fire-and-forget last_used_at-bump.
  void db.execute(sql`UPDATE cdp_source_keys SET last_used_at = now() WHERE id = ${row.id}`).catch(() => {});
  return { id: row.id, tenantId: row.tenantId, frontId: row.frontId };
}

export async function revokeSourceKey(id: string): Promise<void> {
  await db.execute(sql`
    UPDATE cdp_source_keys
    SET status = 'revoked', revoked_at = now()
    WHERE id = ${id}
  `);
}

export async function listSourceKeys(tenantId: string | null): Promise<CdpSourceKey[]> {
  if (tenantId === null) {
    return db.select().from(cdpSourceKeys).orderBy(sql`${cdpSourceKeys.createdAt} desc`);
  }
  return db
    .select()
    .from(cdpSourceKeys)
    .where(sql`${cdpSourceKeys.tenantId} = ${tenantId}`)
    .orderBy(sql`${cdpSourceKeys.createdAt} desc`);
}

/** Prune idempotency-rader > 7 dager. Kjøres nattlig av scheduler. */
export async function pruneIngestIdempotency(maxAgeDays = 7): Promise<number> {
  const result = await db.execute<{ count: string }>(sql`
    WITH deleted AS (
      DELETE FROM cdp_ingest_idempotency
      WHERE received_at < now() - (${maxAgeDays} * INTERVAL '1 day')
      RETURNING 1
    )
    SELECT count(*)::text AS count FROM deleted
  `);
  const rows = (result as unknown as { rows: Array<{ count: string }> }).rows ?? [];
  return Number(rows[0]?.count ?? 0);
}
