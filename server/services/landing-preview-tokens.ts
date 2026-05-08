// Task #1251 — Delbar utkast-forhåndsvisning av landings-blokker.
//
// Lar admin generere et tidsbegrenset, signert preview-token som peker
// på en snapshot av ulagrede landings-blokker for en kampanje. Tokenet
// brukes av storefront-routen `GET /api/storefront/v1/landing/:slug?preview=<token>`
// til å rendre snapshotet i den ekte storefront-rendereren — uten at
// admin må publisere kampanjen først.
//
// Tokenet er kryptografisk tilfeldig (32 bytes → base64url) og lagres i
// en idempotent tabell `landing_preview_tokens`. Vi lagrer hele blokk-
// snapshotet (kind/props/styling/propsBySegment + kampanje-slug) som
// JSONB slik at storefront-rendereren får eksakt samme form som det
// vanlige `/landing/:slug`-endepunktet leverer.
//
// Utløpstid håndheves både i app-laget (vi sjekker `expiresAt` ved
// oppslag) og opportunistisk: hver `consumePreviewToken()`-runde sletter
// utgåtte rader så tabellen ikke vokser ubegrenset.

import { randomBytes } from "node:crypto";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "LandingPreviewTokens";

let ensurePromise: Promise<void> | null = null;

export async function ensureLandingPreviewTokensTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS landing_preview_tokens (
          token TEXT PRIMARY KEY,
          campaign_id VARCHAR NOT NULL,
          campaign_slug TEXT NOT NULL,
          snapshot JSONB NOT NULL,
          created_by TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          expires_at TIMESTAMP NOT NULL,
          last_viewed_at TIMESTAMP,
          view_count INTEGER NOT NULL DEFAULT 0
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS landing_preview_tokens_campaign_idx
          ON landing_preview_tokens (campaign_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS landing_preview_tokens_expires_idx
          ON landing_preview_tokens (expires_at)
      `);
      logger.info(TAG, "landing_preview_tokens sikret");
    } catch (err) {
      logger.error(TAG, "ensure feilet", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}

export interface PreviewBlockSnapshot {
  kind: string;
  position?: number;
  props?: Record<string, unknown> | null;
  styling?: Record<string, unknown> | null;
  propsBySegment?: {
    returning?: Record<string, unknown> | null;
    subscriber?: Record<string, unknown> | null;
  } | null;
}

export interface PreviewSnapshot {
  blocks: PreviewBlockSnapshot[];
}

export interface CreatePreviewTokenInput {
  campaignId: string;
  campaignSlug: string;
  snapshot: PreviewSnapshot;
  createdBy: string;
  ttlSeconds: number;
}

export interface PreviewTokenRow {
  token: string;
  campaignId: string;
  campaignSlug: string;
  snapshot: PreviewSnapshot;
  createdBy: string;
  createdAt: Date;
  expiresAt: Date;
  lastViewedAt: Date | null;
  viewCount: number;
}

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function createPreviewToken(input: CreatePreviewTokenInput): Promise<PreviewTokenRow> {
  await ensureLandingPreviewTokensTable();
  const token = randomToken();
  const expiresAt = new Date(Date.now() + input.ttlSeconds * 1000);
  await db.execute(sql`
    INSERT INTO landing_preview_tokens (token, campaign_id, campaign_slug, snapshot, created_by, expires_at)
    VALUES (${token}, ${input.campaignId}, ${input.campaignSlug}, ${JSON.stringify(input.snapshot)}::jsonb, ${input.createdBy}, ${expiresAt.toISOString()})
  `);
  return {
    token,
    campaignId: input.campaignId,
    campaignSlug: input.campaignSlug,
    snapshot: input.snapshot,
    createdBy: input.createdBy,
    createdAt: new Date(),
    expiresAt,
    lastViewedAt: null,
    viewCount: 0,
  };
}

/**
 * Slå opp et preview-token og marker det som vist (oppdaterer
 * `last_viewed_at` + `view_count`). Returnerer `null` hvis tokenet ikke
 * finnes eller har utløpt. Sletter samtidig utløpte rader i bakgrunnen.
 */
export async function consumePreviewToken(token: string): Promise<PreviewTokenRow | null> {
  await ensureLandingPreviewTokensTable();
  // Opportunistisk opprydding av utløpte tokens.
  try {
    await db.execute(sql`DELETE FROM landing_preview_tokens WHERE expires_at <= NOW()`);
  } catch (err) {
    logger.warn(TAG, "Opprydding av utløpte preview-tokens feilet", { err: err instanceof Error ? err.message : String(err) });
  }

  const result = await db.execute(sql`
    UPDATE landing_preview_tokens
       SET last_viewed_at = NOW(), view_count = view_count + 1
     WHERE token = ${token} AND expires_at > NOW()
     RETURNING token, campaign_id, campaign_slug, snapshot, created_by, created_at, expires_at, last_viewed_at, view_count
  `);
  const row = (result as unknown as { rows?: Array<Record<string, unknown>> }).rows?.[0];
  if (!row) return null;
  return {
    token: String(row.token),
    campaignId: String(row.campaign_id),
    campaignSlug: String(row.campaign_slug),
    snapshot: row.snapshot as PreviewSnapshot,
    createdBy: String(row.created_by),
    createdAt: new Date(String(row.created_at)),
    expiresAt: new Date(String(row.expires_at)),
    lastViewedAt: row.last_viewed_at ? new Date(String(row.last_viewed_at)) : null,
    viewCount: Number(row.view_count ?? 0),
  };
}
