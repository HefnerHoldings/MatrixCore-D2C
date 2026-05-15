// Task #2439 — Worker som plukker queued asset_tag_jobs og kjører dem
// gjennom valgt tagger-adapter. Persistere tags + alt-text på `assets`,
// embedding på `asset_embeddings`, og markerer jobben done/error.
//
// Kjørbar fra scheduler (`runDamTagJobs(limit)`) eller adhoc (admin-knapp).
// Idempotent: jobber låses ved å oppdatere status='running' atomisk.
import { eq, and, sql, lt } from "drizzle-orm";
import { db } from "../../db";
import { assets, assetTagJobs, assetEmbeddings } from "@shared/schema";
import { getTaggerAdapter } from "./dam-tagger-adapter";
import { logger } from "../../logger";

const TAG = "DAM/TagWorker";
const MAX_ATTEMPTS = 3;

export async function enqueueAssetTagJob(args: {
  assetId: string;
  tenantId: string;
  brandId?: string | null;
  force?: boolean;
}): Promise<string | null> {
  const idempotencyKey = `${args.assetId}:${args.force ? Date.now() : "auto"}`;
  try {
    const [row] = await db.insert(assetTagJobs).values({
      assetId: args.assetId,
      tenantId: args.tenantId,
      brandId: args.brandId ?? null,
      idempotencyKey,
      status: "queued",
    }).returning();
    return row?.id ?? null;
  } catch (err) {
    // Unique-conflict på idempotencyKey betyr at en jobb for dette
    // assetet allerede ligger i køen — det er greit, ikke en feil.
    if (String(err).includes("unique")) return null;
    logger.warn(TAG, "Kunne ikke kø tag-job", { assetId: args.assetId, err: String(err).slice(0, 200) });
    return null;
  }
}

async function claimNext(): Promise<typeof assetTagJobs.$inferSelect | null> {
  // Atomisk: oppdater første queued-rad til running og returner den.
  const result = await db.execute<{ id: string }>(sql`
    UPDATE asset_tag_jobs SET status = 'running', started_at = now(), attempts = attempts + 1
    WHERE id = (
      SELECT id FROM asset_tag_jobs
      WHERE status = 'queued' AND attempts < ${MAX_ATTEMPTS}
      ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    RETURNING id
  `);
  const claimed = (result as { rows?: Array<{ id: string }> }).rows?.[0];
  if (!claimed) return null;
  const [row] = await db.select().from(assetTagJobs).where(eq(assetTagJobs.id, claimed.id)).limit(1);
  return row ?? null;
}

async function processJob(job: typeof assetTagJobs.$inferSelect): Promise<void> {
  const [asset] = await db.select().from(assets).where(eq(assets.id, job.assetId)).limit(1);
  if (!asset) {
    await db.update(assetTagJobs).set({ status: "error", lastError: "asset not found", finishedAt: new Date() }).where(eq(assetTagJobs.id, job.id));
    return;
  }
  const adapter = getTaggerAdapter();
  try {
    const out = await adapter.tag({ imageUrl: asset.originalUrl, locale: "nb" });

    // Persistere tags + alt-text på assets.
    const altMap = (asset.altTextTranslations ?? {}) as Record<string, string>;
    if (out.altText) altMap.nb = out.altText;
    await db.update(assets).set({
      aiTags: out.tags,
      altTextTranslations: altMap,
      aiTaggedAt: new Date(),
      updatedAt: new Date(),
    } as Partial<typeof assets.$inferInsert>).where(eq(assets.id, asset.id));

    // Persistere embedding (upsert per assetId).
    if (out.embedding.length > 0) {
      await db.execute(sql`
        INSERT INTO asset_embeddings (asset_id, tenant_id, brand_id, model, embedding, dim)
        VALUES (${asset.id}, ${asset.tenantId}, ${asset.brandId ?? null}, ${out.embeddingModel}, ${JSON.stringify(out.embedding)}::jsonb, ${out.embedding.length})
        ON CONFLICT (asset_id) DO UPDATE SET
          model = EXCLUDED.model,
          embedding = EXCLUDED.embedding,
          dim = EXCLUDED.dim,
          created_at = now()
      `);
    }

    await db.update(assetTagJobs).set({
      status: "done", adapter: out.adapter, finishedAt: new Date(),
    }).where(eq(assetTagJobs.id, job.id));
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err).slice(0, 500);
    const finalStatus = job.attempts >= MAX_ATTEMPTS ? "error" : "queued"; // re-queue til neste pass
    await db.update(assetTagJobs).set({
      status: finalStatus, lastError: msg, finishedAt: finalStatus === "error" ? new Date() : null,
    }).where(eq(assetTagJobs.id, job.id));
    logger.warn(TAG, "Tag-job feilet", { jobId: job.id, attempt: job.attempts, err: msg });
  }
}

export async function runAssetTagJobs(limit = 10): Promise<{ processed: number }> {
  let processed = 0;
  for (let i = 0; i < limit; i++) {
    const job = await claimNext();
    if (!job) break;
    await processJob(job);
    processed++;
  }
  return { processed };
}

/** Rydd opp gamle done-jobber (>7 dager) — kalles fra daglige tasks. */
export async function pruneOldTagJobs(): Promise<number> {
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const res = await db.delete(assetTagJobs).where(and(eq(assetTagJobs.status, "done"), lt(assetTagJobs.finishedAt, cutoff))).returning();
  return res.length;
}
