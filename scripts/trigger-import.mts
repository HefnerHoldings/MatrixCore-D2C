#!/usr/bin/env tsx
import "dotenv/config";
import { eq, and } from "drizzle-orm";
import { db } from "../server/db.js";
import { storeImportPreviewCache } from "@shared/schema";
import { ensureStoreImportColumns } from "../server/services/store-import/ensure-columns.js";
import { getActiveWooCredentials } from "../server/services/woocommerce/credentials.js";
import { startImport, processPendingImportJobs } from "../server/services/store-import/index.js";
import { credentialsRefForPreview, persistCredentials } from "../server/services/store-import/types.js";

const FRONT_ID = "2ce7da57-63a4-4bd0-be2b-0fae8ed360cc";
const PREVIEW_TTL_MS = 30 * 60 * 1000;

async function main() {
  console.log("1) Sikrer importkolonner...");
  await ensureStoreImportColumns();
  console.log("   ✅ OK");

  console.log("2) Henter legitimasjon...");
  const creds = await getActiveWooCredentials();
  if (!creds) { console.error("❌ Ingen legitimasjon"); process.exit(1); }
  console.log(`   ✅ ${creds.baseUrl}`);

  console.log("3) Sletter gammel preview-cache...");
  await db.delete(storeImportPreviewCache).where(
    and(eq(storeImportPreviewCache.frontId, FRONT_ID), eq(storeImportPreviewCache.platform, "woocommerce"))
  );

  console.log("4) Oppretter preview-cache-rad...");
  const [row] = await db.insert(storeImportPreviewCache).values({
    frontId: FRONT_ID,
    platform: "woocommerce",
    sourceUrl: creds.baseUrl,
    preview: { products: 2, customers: 0, orders: 10688, categories: 1 },
    credentialsRef: "pending",
    expiresAt: new Date(Date.now() + PREVIEW_TTL_MS),
  }).returning();

  const ref = credentialsRefForPreview(row.id);
  await persistCredentials(ref, {
    platform: "woocommerce",
    creds: { baseUrl: creds.baseUrl, consumerKey: creds.consumerKey, consumerSecret: creds.consumerSecret },
  });
  await db.update(storeImportPreviewCache).set({ credentialsRef: ref }).where(eq(storeImportPreviewCache.id, row.id));
  console.log(`   ✅ Cache: ${row.id}`);

  console.log("5) Starter import (kun ordrer)...");
  const job = await startImport({
    frontId: FRONT_ID,
    platform: "woocommerce",
    cacheId: row.id,
    scope: { products: false, customers: false, orders: true, categories: false },
    createdBy: null,
  });
  console.log(`   ✅ Jobb: ${job.id} (${job.status})`);

  console.log("6) Kjører importrunden (kan ta mange minutter pga. 10k+ ordrer)...");
  await processPendingImportJobs();
  console.log("   ✅ Runde ferdig.");
}

main().catch((err) => { console.error("❌ Feil:", err); process.exit(1); });
