// Task #741 — Orchestrator for import-jobben.
//
// Eksponerer:
//   - testConnection(platform, creds)        — uten å lagre noe
//   - createPreview(frontId, platform, creds) — kjører telling, lagrer creds
//                                                 i secret-store + cache
//   - startImport(...)                        — leser creds fra cache, lager
//                                                 store_import_jobs-rad,
//                                                 returnerer jobben
//   - processPendingImportJobs()              — kjøres av drift-jobben hver
//                                                 minutt; plukker en pending/
//                                                 retrying jobb og kjører den
//   - getJob(id) / listJobs(frontId)          — lese-API for UI

import { db } from "../../db";
import { sql, eq, and, lt, desc, asc, or, ilike, count, gte } from "drizzle-orm";
import { logger } from "../../logger";
import { dispatchAdHocAlert } from "../notifications/driftsko-alerts";
import {
  storeImportJobs,
  storeImportPreviewCache,
  fronts,
  type StoreImportJob,
  type StoreImportPlatform,
  type StoreImportPreview,
  type StoreImportProgress,
  type StoreImportFailedRow,
  type StoreImportScope,
  orderItems,
  mapToOrderStatus,
} from "@shared/schema";
import {
  validateWooConnection,
  previewWooStore,
  streamWooResource,
  normalizeWooBase,
  fetchWooStoreCurrency,
} from "./woo-importer";
import {
  validateShopifyConnection,
  previewShopifyStore,
  streamShopifyResource,
  fetchShopifyStoreCurrency,
} from "./shopify-importer";
import {
  credentialsRefForJob,
  credentialsRefForPreview,
  loadCredentials,
  persistCredentials,
  purgeCredentials,
  type ImportCredentials,
  type WooImportCredentials,
  type ShopifyImportCredentials,
} from "./types";
import { normalizeShopifyShop } from "./url-guard";
// Task #1883 — alle stier som UPDATE products må invalidere
// storefront-list-cachen, ellers viser fronten gamle priser/navn i
// opp til 60s etter en re-import. Vi kaller én gang per `upsertProduct`-
// invokasjon (ikke per felt) for å unngå unødig cache-traffic.
import { invalidateStorefrontProductsCache } from "../../storage/storefront";

const TAG = "StoreImport";
const MAX_FAILED_SAMPLES = 50;
const MAX_AUTOMATIC_RETRIES = 3;
const PREVIEW_TTL_MS = 30 * 60 * 1000; // 30 min

// ---------------------------------------------------------------------------
// Public — test / preview / start
// ---------------------------------------------------------------------------

export async function testConnection(
  payload: ImportCredentials,
): Promise<{ ok: boolean; message?: string; storeName?: string; wcVersion?: string }> {
  if (payload.platform === "woocommerce") {
    return validateWooConnection(payload.creds);
  }
  return validateShopifyConnection(payload.creds);
}

interface PreviewResult {
  preview: StoreImportPreview;
  cacheId: string;
  // Den normaliserte kilde-URL-en serveren faktisk lagret. Klienten skal
  // bruke DENNE eksakte verdien (eller helst `cacheId`) når den senere
  // kaller `/start`, slik at lookup-en ikke kan bomme pga. forskjellig
  // URL-formattering (f.eks. Shopify `min-shop` vs. `https://min-shop.myshopify.com`).
  sourceUrl: string;
  expiresAt: Date;
  storeName?: string;
}

export async function createPreview(
  frontId: string,
  payload: ImportCredentials,
): Promise<PreviewResult> {
  // 1) Verifiser tilkobling først (rask feilmelding til UI).
  const conn = payload.platform === "woocommerce"
    ? await validateWooConnection(payload.creds)
    : await validateShopifyConnection(payload.creds);
  if (!conn.ok) {
    throw new Error(conn.message ?? "Kunne ikke koble til");
  }

  // 2) Hent tellinger.
  const preview: StoreImportPreview = payload.platform === "woocommerce"
    ? await previewWooStore(payload.creds)
    : await previewShopifyStore(payload.creds);

  // 3) Lagre creds i et nytt secret-vault-namespace + cache-rad.
  const sourceUrl = sourceUrlFor(payload);
  const expiresAt = new Date(Date.now() + PREVIEW_TTL_MS);

  // Slett gammel cache for samme (front, platform, sourceUrl) først.
  const old = await db
    .select()
    .from(storeImportPreviewCache)
    .where(
      and(
        eq(storeImportPreviewCache.frontId, frontId),
        eq(storeImportPreviewCache.platform, payload.platform),
        eq(storeImportPreviewCache.sourceUrl, sourceUrl),
      ),
    );
  for (const o of old) {
    try { await purgeCredentials(o.credentialsRef); } catch { /* best effort */ }
    await db.delete(storeImportPreviewCache).where(eq(storeImportPreviewCache.id, o.id));
  }

  const [row] = await db
    .insert(storeImportPreviewCache)
    .values({
      frontId,
      platform: payload.platform,
      sourceUrl,
      preview,
      // Midlertidig ref — oppdateres etter persistCredentials kjenner id-en.
      credentialsRef: "pending",
      expiresAt,
    })
    .returning();
  const ref = credentialsRefForPreview(row.id);
  await persistCredentials(ref, normalizeForPersistence(payload));
  await db
    .update(storeImportPreviewCache)
    .set({ credentialsRef: ref })
    .where(eq(storeImportPreviewCache.id, row.id));

  return { preview, cacheId: row.id, sourceUrl, expiresAt, storeName: conn.storeName };
}

export interface StartImportInput {
  frontId: string;
  platform: StoreImportPlatform;
  // Foretrukket: id-en `createPreview` returnerte (`cacheId`). Stabilt
  // identifikator som ikke avhenger av URL-normalisering. `sourceUrl`
  // beholdes som fallback for bakoverkompatibilitet, men vi anbefaler
  // klienten å sende `cacheId` slik at start-lookup ikke kan miste preview-
  // raden pga. ulik URL-formattering mellom client og server (f.eks.
  // Shopify shop-domene vs. full URL).
  cacheId?: string;
  sourceUrl?: string;
  scope: StoreImportScope;
  createdBy: string | null;
}

export async function startImport(input: StartImportInput): Promise<StoreImportJob> {
  // Foretrukket lookup: cacheId. Fallback: (front, platform, sourceUrl)
  // — beholdes for bakoverkompatibilitet, men er ekstra fragil dersom
  // klient og server normaliserer URL-en ulikt.
  let cache: typeof storeImportPreviewCache.$inferSelect | undefined;
  if (input.cacheId) {
    const [row] = await db
      .select()
      .from(storeImportPreviewCache)
      .where(
        and(
          eq(storeImportPreviewCache.id, input.cacheId),
          eq(storeImportPreviewCache.frontId, input.frontId),
          eq(storeImportPreviewCache.platform, input.platform),
        ),
      )
      .limit(1);
    cache = row;
  } else if (input.sourceUrl) {
    const [row] = await db
      .select()
      .from(storeImportPreviewCache)
      .where(
        and(
          eq(storeImportPreviewCache.frontId, input.frontId),
          eq(storeImportPreviewCache.platform, input.platform),
          eq(storeImportPreviewCache.sourceUrl, input.sourceUrl),
        ),
      )
      .limit(1);
    cache = row;
  }
  if (!cache) {
    throw new Error("Ingen aktiv preview funnet — kjør 'Test og forhåndsvis' på nytt.");
  }
  if (cache.expiresAt.getTime() < Date.now()) {
    await purgeCredentials(cache.credentialsRef);
    await db.delete(storeImportPreviewCache).where(eq(storeImportPreviewCache.id, cache.id));
    throw new Error("Preview er utløpt — kjør 'Test og forhåndsvis' på nytt.");
  }

  // Last creds, opprett jobb-rad, flytt creds over til jobb-spesifikt namespace.
  const creds = await loadCredentials(cache.credentialsRef, input.platform);
  if (!creds) {
    throw new Error("Mistet credentials i mellomtiden — kjør 'Test og forhåndsvis' på nytt.");
  }

  const [job] = await db
    .insert(storeImportJobs)
    .values({
      frontId: input.frontId,
      platform: input.platform,
      sourceUrl: cache.sourceUrl,
      scope: input.scope,
      previewSnapshot: cache.preview,
      createdBy: input.createdBy,
    })
    .returning();
  await persistCredentials(credentialsRefForJob(job.id), creds);

  // Rydd preview-cache (creds-flyttet til jobb-rad).
  try { await purgeCredentials(cache.credentialsRef); } catch { /* best effort */ }
  await db.delete(storeImportPreviewCache).where(eq(storeImportPreviewCache.id, cache.id));

  logger.info(TAG, `Køet import-jobb ${job.id} for front=${input.frontId} platform=${input.platform}`);
  return job;
}

export async function getJob(id: string): Promise<StoreImportJob | undefined> {
  const [row] = await db.select().from(storeImportJobs).where(eq(storeImportJobs.id, id)).limit(1);
  return row;
}

export async function listJobs(frontId: string, limit = 25): Promise<StoreImportJob[]> {
  return db
    .select()
    .from(storeImportJobs)
    .where(eq(storeImportJobs.frontId, frontId))
    .orderBy(desc(storeImportJobs.createdAt))
    .limit(limit);
}

// Task #1090 — admin-side på tvers av fronter. Brukes av drift-konsoll-
// siden /admin/matrixcore/store-imports for å gi superadmin én oversikt
// over alle pågående/feilede importer uten å åpne provisjonerings-
// wizarden per front.
//
// Task #1099 — Utvidet med fritekst-søk (sourceUrl + front-navn),
// sortering på status / framdrift / oppdatert / opprettet / kilde, og
// limit/offset-paginering. Returnerer `{rows, total}` slik at UI kan
// vise totalantall og navigere mellom sider.
export type StoreImportListSort =
  | "updatedAt"
  | "createdAt"
  | "status"
  | "progress"
  | "sourceUrl"
  | "frontName";

export interface ListAllJobsResult {
  rows: StoreImportJob[];
  total: number;
}

// SQL-uttrykk for "framdrift" — summerer importerte rader på tvers av
// entiteter slik at sortering blir meningsfull selv om jobbene har
// forskjellig scope.
const progressSumExpr = sql<number>`(
  COALESCE((${storeImportJobs.progress}->>'productsImported')::int, 0)
  + COALESCE((${storeImportJobs.progress}->>'customersImported')::int, 0)
  + COALESCE((${storeImportJobs.progress}->>'ordersImported')::int, 0)
  + COALESCE((${storeImportJobs.progress}->>'categoriesImported')::int, 0)
)`;

export async function listAllJobs(opts: {
  status?: StoreImportJob["status"];
  frontId?: string;
  search?: string;
  sortBy?: StoreImportListSort;
  sortDir?: "asc" | "desc";
  limit?: number;
  offset?: number;
} = {}): Promise<ListAllJobsResult> {
  const limit = Math.max(1, Math.min(opts.limit ?? 25, 200));
  const offset = Math.max(0, opts.offset ?? 0);
  const sortBy: StoreImportListSort = opts.sortBy ?? "updatedAt";
  const sortDir = opts.sortDir === "asc" ? "asc" : "desc";

  const conds: Array<ReturnType<typeof eq> | ReturnType<typeof or>> = [];
  if (opts.status) conds.push(eq(storeImportJobs.status, opts.status));
  if (opts.frontId) conds.push(eq(storeImportJobs.frontId, opts.frontId));
  const search = (opts.search ?? "").trim();
  if (search.length > 0) {
    const needle = `%${search.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    conds.push(
      or(
        ilike(storeImportJobs.sourceUrl, needle),
        ilike(fronts.name, needle),
        ilike(fronts.slug, needle),
      )!,
    );
  }
  const where = conds.length === 0 ? undefined
    : conds.length === 1 ? conds[0]
    : and(...conds);

  const dir = sortDir === "asc" ? asc : desc;
  const orderExpr =
    sortBy === "status" ? dir(storeImportJobs.status)
    : sortBy === "createdAt" ? dir(storeImportJobs.createdAt)
    : sortBy === "sourceUrl" ? dir(storeImportJobs.sourceUrl)
    : sortBy === "frontName" ? dir(fronts.name)
    : sortBy === "progress" ? dir(progressSumExpr)
    : dir(storeImportJobs.updatedAt);

  const baseRows = db
    .select({ job: storeImportJobs })
    .from(storeImportJobs)
    .leftJoin(fronts, eq(fronts.id, storeImportJobs.frontId));
  const rowsQ = where ? baseRows.where(where) : baseRows;
  const rows = await rowsQ.orderBy(orderExpr).limit(limit).offset(offset);

  const baseCount = db
    .select({ n: count() })
    .from(storeImportJobs)
    .leftJoin(fronts, eq(fronts.id, storeImportJobs.frontId));
  const countQ = where ? baseCount.where(where) : baseCount;
  const [{ n }] = await countQ;

  return { rows: rows.map((r) => r.job), total: Number(n) };
}

// Task #1100 — Antall import-jobber som er i status=failed innenfor de siste
// `hours` timene. Drives av drift-konsoll-badgen på "store-import.process-
// pending"-raden, slik at superadmin ser hvor mange feilede jobber som venter
// på handling uten å åpne /admin/matrixcore/store-imports. Når en jobb
// retries (failed → pending) eller cancelles (failed → cancelled) faller den
// naturlig ut av denne tellingen — det fungerer som "kvittering" på varselet.
export async function countRecentFailedJobs(hours = 24): Promise<number> {
  const since = new Date(Date.now() - Math.max(1, hours) * 60 * 60 * 1000);
  const rows = await db
    .select({ id: storeImportJobs.id })
    .from(storeImportJobs)
    .where(
      and(
        eq(storeImportJobs.status, "failed"),
        gte(storeImportJobs.updatedAt, since),
      ),
    );
  return rows.length;
}

export async function cancelJob(id: string): Promise<StoreImportJob | undefined> {
  const [row] = await db.select().from(storeImportJobs).where(eq(storeImportJobs.id, id)).limit(1);
  if (!row) return undefined;
  if (row.status === "running" || row.status === "succeeded" || row.status === "cancelled") {
    return row;
  }
  const [updated] = await db
    .update(storeImportJobs)
    .set({
      status: "cancelled",
      finishedAt: new Date(),
      summary: "Avbrutt av bruker",
      updatedAt: new Date(),
    })
    .where(eq(storeImportJobs.id, id))
    .returning();
  try { await purgeCredentials(credentialsRefForJob(id)); } catch { /* best effort */ }
  return updated;
}

export async function retryJob(id: string): Promise<StoreImportJob | undefined> {
  const [row] = await db.select().from(storeImportJobs).where(eq(storeImportJobs.id, id)).limit(1);
  if (!row || row.status !== "failed") return row;
  // Krever at credentials fortsatt finnes (de slettes IKKE ved failed).
  const creds = await loadCredentials(credentialsRefForJob(id), row.platform as StoreImportPlatform);
  if (!creds) {
    throw new Error("Credentials er ikke lenger tilgjengelig — kjør importen på nytt fra wizarden.");
  }
  const [updated] = await db
    .update(storeImportJobs)
    .set({
      status: "pending",
      errorMessage: null,
      updatedAt: new Date(),
    })
    .where(eq(storeImportJobs.id, id))
    .returning();
  return updated;
}

// ---------------------------------------------------------------------------
// Worker — plukker neste pending/retrying jobb og kjører den.
// ---------------------------------------------------------------------------

export interface ProcessPendingResult {
  scanned: number;
  startedJobId: string | null;
  status: "ok" | "failed" | "noop";
  errorMessage?: string;
}

export async function processPendingImportJobs(): Promise<ProcessPendingResult> {
  // Plukk ÉN jobb om gangen — importene kan være tunge og vi vil ikke
  // hamre kilde-butikken med flere parallelle pulls.
  const [pending] = await db
    .select()
    .from(storeImportJobs)
    .where(eq(storeImportJobs.status, "pending"))
    .orderBy(storeImportJobs.createdAt)
    .limit(1);
  if (!pending) return { scanned: 0, startedJobId: null, status: "noop" };

  // Marker som running før vi starter (best-effort optimistic lock).
  const claimed = await db
    .update(storeImportJobs)
    .set({
      status: "running",
      startedAt: new Date(),
      attempts: pending.attempts + 1,
      updatedAt: new Date(),
    })
    .where(and(eq(storeImportJobs.id, pending.id), eq(storeImportJobs.status, "pending")))
    .returning();
  if (claimed.length === 0) return { scanned: 1, startedJobId: null, status: "noop" };
  const job = claimed[0];

  try {
    const result = await runJob(job);
    await db
      .update(storeImportJobs)
      .set({
        status: "succeeded",
        finishedAt: new Date(),
        summary: result.summary,
        progress: result.progress,
        failedRowSamples: result.failedSamples,
        updatedAt: new Date(),
      })
      .where(eq(storeImportJobs.id, job.id));
    // Slett creds så snart vi er ferdig — minimerer eksponering.
    try { await purgeCredentials(credentialsRefForJob(job.id)); } catch { /* best effort */ }
    return { scanned: 1, startedJobId: job.id, status: "ok" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const fatal = job.attempts + 1 >= MAX_AUTOMATIC_RETRIES;
    await db
      .update(storeImportJobs)
      .set({
        status: fatal ? "failed" : "pending", // pending → ny retry neste runde
        errorMessage: msg,
        finishedAt: fatal ? new Date() : null,
        summary: fatal ? `Importen feilet etter ${MAX_AUTOMATIC_RETRIES} forsøk: ${msg}` : null,
        updatedAt: new Date(),
      })
      .where(eq(storeImportJobs.id, job.id));
    logger.error(TAG, `Import-jobb ${job.id} feilet (attempt ${job.attempts + 1}): ${msg}`);
    if (fatal) {
      // Behold credentials — brukeren kan trykke "retry" manuelt etter
      // diagnose. Slettes når brukeren cancel-er eller jobben succeeds.
      // Task #1100 — varsle superadmin (Resend e-post + drift-konsoll badge)
      // når en jobb går fra running → failed. EntityKey inkluderer attempts
      // slik at en re-fail etter retry gir et nytt varsel (ikke blokkert av
      // dedup-vinduet).
      try {
        await dispatchAdHocAlert({
          kind: "store_import_failed",
          entityKey: `${job.id}:${job.attempts + 1}`,
          title: `Butikk-import feilet (${job.platform})`,
          message: `Front: ${job.frontId}\nKilde: ${job.sourceUrl}\nForsøk: ${job.attempts + 1}/${MAX_AUTOMATIC_RETRIES}\nFeilmelding: ${msg.slice(0, 500)}`,
          link: "/admin/matrixcore/store-imports",
        });
      } catch (notifyErr) {
        logger.warn(TAG, `Klarte ikke sende failed-varsel for ${job.id}: ${notifyErr instanceof Error ? notifyErr.message : String(notifyErr)}`);
      }
    }
    return { scanned: 1, startedJobId: job.id, status: "failed", errorMessage: msg };
  }
}

// ---------------------------------------------------------------------------
// Internt — sjølva importen
// ---------------------------------------------------------------------------

interface RunResult {
  summary: string;
  progress: StoreImportProgress;
  failedSamples: StoreImportFailedRow[];
}

async function runJob(job: StoreImportJob): Promise<RunResult> {
  const platform = job.platform as StoreImportPlatform;
  const creds = await loadCredentials(credentialsRefForJob(job.id), platform);
  if (!creds) {
    throw new Error("Credentials ikke funnet — jobben må startes på nytt fra wizarden.");
  }
  const scope = job.scope;
  const progress: StoreImportProgress = {
    productsImported: 0, productsFailed: 0,
    customersImported: 0, customersFailed: 0,
    ordersImported: 0, ordersFailed: 0,
    categoriesImported: 0, categoriesFailed: 0,
    retriesAttempted: 0,
    retriesRecovered: 0,
  };
  const failedSamples: StoreImportFailedRow[] = [];

  const recordFail = (row: StoreImportFailedRow) => {
    if (failedSamples.length < MAX_FAILED_SAMPLES) failedSamples.push(row);
  };

  const persistProgress = async (stage: StoreImportProgress["currentStage"], message?: string) => {
    progress.currentStage = stage;
    progress.currentMessage = message;
    await db.update(storeImportJobs)
      .set({ progress, failedRowSamples: failedSamples, updatedAt: new Date() })
      .where(eq(storeImportJobs.id, job.id));
  };

  // Per-row retry: når en rad feiler på første forsøk legges den i en
  // retry-kø; etter at alle sider er strømmet for den entiteten dreneres
  // køen med backoff. Dette dekker transiente feil (rate-limit, DB-lås,
  // nett-blink) uten å re-kjøre hele jobben.
  type Bucket =
    | { entity: "product"; failedKey: "productsFailed"; importedKey: "productsImported" }
    | { entity: "customer"; failedKey: "customersFailed"; importedKey: "customersImported" }
    | { entity: "order"; failedKey: "ordersFailed"; importedKey: "ordersImported" }
    | { entity: "category"; failedKey: "categoriesFailed"; importedKey: "categoriesImported" };
  const RETRY_BACKOFF_MS = [250, 1000];

  const drainRetryQueue = async <T>(
    queue: Array<{ row: T; externalId: string }>,
    upsertFn: (row: T) => Promise<void>,
    bucket: Bucket,
  ): Promise<void> => {
    for (let attempt = 0; attempt < RETRY_BACKOFF_MS.length; attempt++) {
      if (queue.length === 0) return;
      await new Promise<void>((resolve) => setTimeout(resolve, RETRY_BACKOFF_MS[attempt]));
      const remaining: typeof queue = [];
      for (const item of queue) {
        progress.retriesAttempted = (progress.retriesAttempted ?? 0) + 1;
        try {
          await upsertFn(item.row);
          progress[bucket.importedKey]++;
          progress.retriesRecovered = (progress.retriesRecovered ?? 0) + 1;
        } catch (e) {
          if (attempt === RETRY_BACKOFF_MS.length - 1) {
            // Endelig oppgitt — bokfør som feilet og samle eksempel.
            progress[bucket.failedKey]++;
            recordFail({ entity: bucket.entity, externalId: item.externalId, error: errMsg(e) });
          } else {
            remaining.push(item);
          }
        }
      }
      queue.length = 0;
      queue.push(...remaining);
    }
  };

  // Felles per-side-handler som ikke bokfører failed direkte, men putter
  // raden i den oppgitte retry-køen. Endelig fail-bokføring skjer i
  // drainRetryQueue.
  const handlePage = <T>(
    rows: T[],
    upsertFn: (row: T) => Promise<void>,
    bucket: Bucket,
    retryQueue: Array<{ row: T; externalId: string }>,
  ) => async (): Promise<void> => {
    for (const r of rows) {
      try {
        await upsertFn(r);
        progress[bucket.importedKey]++;
      } catch {
        const externalId = String((r as { id?: unknown }).id ?? "");
        retryQueue.push({ row: r, externalId });
      }
    }
  };

  // Per-entitet wrapper: kjør side-handler (med retry-kø) og dren køen
  // etter at strømmen er tom.
  const runEntity = async (
    bucket: Bucket,
    stageMsg: string,
    doneMsg: (n: number) => string,
    upsertFn: (row: Record<string, unknown>) => Promise<void>,
    streamFn: (handler: (rows: Record<string, unknown>[]) => Promise<void>) => Promise<void>,
  ): Promise<void> => {
    const stage = bucket.entity === "product" ? "products"
      : bucket.entity === "customer" ? "customers"
      : bucket.entity === "order" ? "orders"
      : "categories";
    await persistProgress(stage, stageMsg);
    const retryQueue: Array<{ row: Record<string, unknown>; externalId: string }> = [];
    await streamFn(async (rows) => {
      await handlePage(rows, upsertFn, bucket, retryQueue)();
      await persistProgress(stage, doneMsg(progress[bucket.importedKey]));
    });
    await drainRetryQueue(retryQueue, upsertFn, bucket);
  };

  const productBucket: Bucket = { entity: "product", failedKey: "productsFailed", importedKey: "productsImported" };
  const customerBucket: Bucket = { entity: "customer", failedKey: "customersFailed", importedKey: "customersImported" };
  const orderBucket: Bucket = { entity: "order", failedKey: "ordersFailed", importedKey: "ordersImported" };
  const categoryBucket: Bucket = { entity: "category", failedKey: "categoriesFailed", importedKey: "categoriesImported" };

  if (platform === "woocommerce") {
    const c = creds.creds as WooImportCredentials;
    if (scope.categories) {
      await runEntity(
        categoryBucket, "Importerer kategorier …", (n) => `${n} kategorier importert`,
        (r) => upsertCategoryFromWoo(r, job.frontId),
        (h) => streamWooResource<Record<string, unknown>>(c, "products/categories", h),
      );
    }
    if (scope.products) {
      // Task #1102 — Hent butikk-valuta én gang før produktimporten.
      // Brukes som `currency` for alle produktene i jobben.
      const storeCurrency = await fetchWooStoreCurrency(c);
      await runEntity(
        productBucket, "Importerer produkter …", (n) => `${n} produkter importert`,
        (r) => upsertProductFromWoo(r, job.frontId, storeCurrency),
        (h) => streamWooResource<Record<string, unknown>>(c, "products", h),
      );
    }
    if (scope.customers) {
      await runEntity(
        customerBucket, "Importerer kunder …", (n) => `${n} kunder importert`,
        (r) => upsertCustomerFromWoo(r, job.frontId),
        (h) => streamWooResource<Record<string, unknown>>(c, "customers", h),
      );
    }
    if (scope.orders) {
      await runEntity(
        orderBucket, "Importerer ordrer …", (n) => `${n} ordrer importert`,
        (r) => upsertOrderFromWoo(r, job.frontId),
        (h) => streamWooResource<Record<string, unknown>>(c, "orders", h),
      );
    }
  } else {
    const c = creds.creds as ShopifyImportCredentials;
    if (scope.categories) {
      // Først custom_collections, deretter smart_collections — begge mappes
      // til samme product_categories-shim. Vi kjører dem som to "faser" av
      // samme kategori-entitet, hver med sin egen retry-kø.
      for (const path of ["custom_collections.json?limit=250", "smart_collections.json?limit=250"]) {
        const key = path.startsWith("custom") ? "custom_collections" : "smart_collections";
        await runEntity(
          categoryBucket, "Importerer kolleksjoner …", (n) => `${n} kolleksjoner importert`,
          (r) => upsertCategoryFromShopify(r, job.frontId),
          (h) => streamShopifyResource<Record<string, unknown>>(c, path, key, h),
        );
      }
    }
    if (scope.products) {
      // Task #1102 — Hent butikk-valuta én gang før produktimporten.
      const storeCurrency = await fetchShopifyStoreCurrency(c);
      await runEntity(
        productBucket, "Importerer produkter …", (n) => `${n} produkter importert`,
        (r) => upsertProductFromShopify(r, job.frontId, storeCurrency),
        (h) => streamShopifyResource<Record<string, unknown>>(c, "products.json?limit=250", "products", h),
      );
    }
    if (scope.customers) {
      await runEntity(
        customerBucket, "Importerer kunder …", (n) => `${n} kunder importert`,
        (r) => upsertCustomerFromShopify(r, job.frontId),
        (h) => streamShopifyResource<Record<string, unknown>>(c, "customers.json?limit=250", "customers", h),
      );
    }
    if (scope.orders) {
      await runEntity(
        orderBucket, "Importerer ordrer …", (n) => `${n} ordrer importert`,
        (r) => upsertOrderFromShopify(r, job.frontId),
        (h) => streamShopifyResource<Record<string, unknown>>(c, "orders.json?limit=250&status=any", "orders", h),
      );
    }
  }

  await persistProgress("done", "Ferdig");
  const summary = buildSummary(progress);
  return { summary, progress, failedSamples };
}

function buildSummary(p: StoreImportProgress): string {
  const ok = p.productsImported + p.customersImported + p.ordersImported + p.categoriesImported;
  const failed = p.productsFailed + p.customersFailed + p.ordersFailed + p.categoriesFailed;
  const recovered = p.retriesRecovered ?? 0;
  const recoveryNote = recovered > 0
    ? ` ${recovered} rad(er) ble berget på retry (av ${p.retriesAttempted ?? 0} forsøk).`
    : "";
  return `Importerte ${p.productsImported} produkter, ${p.customersImported} kunder, ${p.ordersImported} ordrer, ${p.categoriesImported} kategorier (${ok} ok, ${failed} feilet).${recoveryNote}`;
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function sourceUrlFor(payload: ImportCredentials): string {
  if (payload.platform === "woocommerce") return normalizeWooBase(payload.creds.baseUrl);
  return `https://${normalizeShopifyShop(payload.creds.shopDomain)}`;
}

function normalizeForPersistence(payload: ImportCredentials): ImportCredentials {
  if (payload.platform === "woocommerce") {
    return {
      platform: "woocommerce",
      creds: { ...payload.creds, baseUrl: normalizeWooBase(payload.creds.baseUrl) },
    };
  }
  return {
    platform: "shopify",
    creds: { ...payload.creds, shopDomain: normalizeShopifyShop(payload.creds.shopDomain) },
  };
}

// ---------------------------------------------------------------------------
// Mappere — én rad fra Woo/Shopify → upsert i admin-DB-en.
// Alle mappere bruker en PER-FRONT dedup-nøkkel:
//   products / customers / categories : (source_front_id, source_platform, source_id)
//   orders                            : (front_id,        source_platform, source_id)
// Det vil si at to ulike fronter trygt kan importere fra hver sin Woo- eller
// Shopify-butikk uten at sammenfallende eksterne id-er kolliderer på tvers.
// Re-import for SAMME front oppdaterer eksisterende rad i stedet for å lage
// en duplikat.
// ---------------------------------------------------------------------------

// drizzle-orm/node-postgres returnerer en pg `QueryResult` fra `db.execute()`,
// som har formen `{ rows: T[], rowCount, ... }`. Helper-en gir oss en typesterk
// tilgang til radene uten å spre `(result as any).rows` rundt i koden.
async function execRows<T = Record<string, unknown>>(
  query: ReturnType<typeof sql>,
): Promise<T[]> {
  const result = await db.execute(query);
  const rows = (result as unknown as { rows?: T[] }).rows;
  return rows ?? [];
}

function slugify(s: string, fallback: string): string {
  const base = (s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
  return base || fallback;
}

// Task #1098 — Plukk pris fra Woo-payload (`r.price`, "100.00") og konverter til
// minor units (øre). Returnerer null hvis feltet mangler/er tomt eller ikke
// kan parses som tall — vi vil aldri overskrive en eksisterende pris med 0
// bare fordi kilden glemte å sende den.
function parseMinorPrice(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (s === "") return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

async function upsertProductFromWoo(
  r: Record<string, unknown>,
  frontId: string,
  storeCurrency: string | null,
): Promise<void> {
  const externalId = String(r.id ?? "");
  if (!externalId) throw new Error("produkt mangler id");
  const name = String(r.name ?? "(uten navn)");
  const slug = String(r.slug ?? slugify(name, `woo-${externalId}`));
  const status = r.status === "publish" ? "active" : "inactive";
  const description = typeof r.description === "string" ? r.description : null;
  const weightKg = typeof r.weight === "string" ? Number(r.weight) : null;
  const weightGrams = weightKg && Number.isFinite(weightKg) ? Math.round(weightKg * 1000) : null;
  const dim = (r.dimensions as { length?: string; width?: string; height?: string } | undefined) ?? {};
  const lengthCm = dim.length ? Number(dim.length) || null : null;
  const widthCm = dim.width ? Number(dim.width) || null : null;
  const heightCm = dim.height ? Number(dim.height) || null : null;
  // Task #1098 — Woo eksponerer `price` som streng (decimal i butikkens
  // valuta). Faller tilbake på `regular_price` hvis `price` er tomt (typisk
  // ved variabel-produkter uten effektiv pris).
  const basePrice = parseMinorPrice(r.price) ?? parseMinorPrice(r.regular_price);
  // Task #1102 — `storeCurrency` hentes én gang per jobb fra
  // `/system_status` (settings.currency) og brukes for alle produktene
  // i jobben. Null hvis butikken ikke eksponerer feltet — da bevarer
  // upsert eksisterende verdi via COALESCE.
  const currency: string | null = storeCurrency;
  await upsertProductBySource("woocommerce", externalId, frontId, {
    name, slug, description, status,
    weightGrams, lengthCm, widthCm, heightCm,
    basePrice, currency,
  });
}

async function upsertProductFromShopify(
  r: Record<string, unknown>,
  frontId: string,
  storeCurrency: string | null,
): Promise<void> {
  const externalId = String(r.id ?? "");
  if (!externalId) throw new Error("produkt mangler id");
  const name = String(r.title ?? "(uten navn)");
  const handle = typeof r.handle === "string" && r.handle ? r.handle : slugify(name, `shopify-${externalId}`);
  const status = r.status === "active" ? "active" : "inactive";
  const description = typeof r.body_html === "string" ? r.body_html : null;
  // Task #1098 — Shopify legger pris på første variant (decimal-streng).
  // Vi tar første variant som "base price" — det er hva storefront-en viser
  // som default.
  const variants = Array.isArray(r.variants) ? (r.variants as Array<Record<string, unknown>>) : [];
  const firstVariant = variants[0] ?? {};
  const basePrice = parseMinorPrice(firstVariant.price);
  // Task #1102 — Shopify eksponerer butikk-valuta via /shop.json
  // (shop.currency). `storeCurrency` hentes én gang per jobb og deles
  // mellom alle produktene; null bevarer eksisterende verdi via COALESCE.
  await upsertProductBySource("shopify", externalId, frontId, {
    name, slug: handle, description, status,
    weightGrams: null, lengthCm: null, widthCm: null, heightCm: null,
    basePrice, currency: storeCurrency,
  });
}

async function upsertProductBySource(
  platform: StoreImportPlatform,
  externalId: string,
  frontId: string,
  data: {
    name: string; slug: string; description: string | null; status: string;
    weightGrams: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null;
    basePrice: number | null; currency: string | null;
  },
): Promise<void> {
  // Per-front lookup: to ulike fronter kan ha hver sin rad for samme
  // (source_platform, source_id) — derfor inkluderer dedup-nøkkelen `source_front_id`.
  const existing = await execRows<{ id: string }>(sql`
    SELECT id FROM products
    WHERE source_front_id = ${frontId}
      AND source_platform = ${platform}
      AND source_id = ${externalId}
    LIMIT 1
  `);
  const existingId = existing[0]?.id;

  // Slug må være globalt unik på `products`. Hvis konflikt mot en fremmed rad
  // (annen front, eller en eldre, ikke-importert rad), suffiks med plattform +
  // siste 6 tegn av externalId for å holde slugen lesbar.
  let slug = data.slug;
  const clash = await execRows<{ id: string }>(sql`
    SELECT id FROM products
    WHERE slug = ${slug}
      AND (
        source_front_id IS DISTINCT FROM ${frontId}
        OR source_platform IS DISTINCT FROM ${platform}
        OR source_id IS DISTINCT FROM ${externalId}
      )
    LIMIT 1
  `);
  if (clash.length > 0) {
    slug = `${data.slug}-${platform}-${externalId.slice(-6)}`;
  }

  // Task #1882 — Eksplisitt enhets-logging: `data.basePrice` er allerede
  // i øre (parseMinorPrice gjør Math.round(price*100) på Woo/Shopify-
  // decimalstrenger). Vi logger her at vi skriver til `base_price_ore`-
  // kolonnen, slik at en jobb-feilsøking aldri trenger å gjette på
  // enheten. Logges på info-nivå (ikke trace) for å være synlig i
  // import-event-loggen som task #1882 krever.
  if (data.basePrice !== null) {
    logger.info(TAG, `upsertProductBySource ${platform}:${externalId} base_price_ore=${data.basePrice} currency=${data.currency ?? "(unchanged)"}`);
  }
  if (existingId) {
    // Task #1098 — `base_price_ore`/`currency` oppdateres kun når kilden
    // faktisk sendte en verdi. COALESCE bevarer eksisterende pris dersom
    // kilden plutselig slutter å sende den (f.eks. ved variabel-produkt
    // uten effektiv pris). Re-import med en NY pris skal oppdatere —
    // derfor sender vi inn parametern direkte.
    // Task #1883 — bump cachen ved produkt-mutasjon (gjøres én gang per
    // upsert nedenfor i scope der dette UPDATE-et alltid følges av
    // funksjons-retur).
    invalidateStorefrontProductsCache();
    await db.execute(sql`
      UPDATE products SET
        name = ${data.name},
        slug = ${slug},
        description = ${data.description},
        status = ${data.status},
        base_price_ore = COALESCE(${data.basePrice}, base_price_ore),
        currency = COALESCE(${data.currency}, currency),
        weight_grams = ${data.weightGrams},
        length_cm = ${data.lengthCm},
        width_cm = ${data.widthCm},
        height_cm = ${data.heightCm},
        updated_at = NOW()
      WHERE id = ${existingId}
    `);
  } else {
    await db.execute(sql`
      INSERT INTO products (name, slug, description, status,
                            base_price_ore, currency,
                            weight_grams, length_cm, width_cm, height_cm,
                            source_platform, source_id, source_front_id)
      VALUES (${data.name}, ${slug}, ${data.description}, ${data.status},
              ${data.basePrice}, ${data.currency ?? "NOK"},
              ${data.weightGrams}, ${data.lengthCm}, ${data.widthCm}, ${data.heightCm},
              ${platform}, ${externalId}, ${frontId})
    `);
  }
}

async function upsertCustomerFromWoo(r: Record<string, unknown>, frontId: string): Promise<void> {
  const externalId = String(r.id ?? "");
  if (!externalId) throw new Error("kunde mangler id");
  const billing = (r.billing as Record<string, unknown> | undefined) ?? {};
  const shipping = (r.shipping as Record<string, unknown> | undefined) ?? {};
  const phone = String(billing.phone ?? r.billing_phone ?? "").trim();
  const email = typeof r.email === "string" ? r.email : null;
  const firstName = (r.first_name as string | undefined) ?? (billing.first_name as string | undefined) ?? null;
  const lastName = (r.last_name as string | undefined) ?? (billing.last_name as string | undefined) ?? null;
  await upsertCustomerBySource("woocommerce", externalId, frontId, { phone, email, firstName, lastName });
  // shipping ignoreres bevisst — separate tabell, ikke kritisk for v1.
  void shipping;
}

async function upsertCustomerFromShopify(r: Record<string, unknown>, frontId: string): Promise<void> {
  const externalId = String(r.id ?? "");
  if (!externalId) throw new Error("kunde mangler id");
  const phone = String(r.phone ?? "").trim();
  const email = typeof r.email === "string" ? r.email : null;
  const firstName = (r.first_name as string | undefined) ?? null;
  const lastName = (r.last_name as string | undefined) ?? null;
  await upsertCustomerBySource("shopify", externalId, frontId, { phone, email, firstName, lastName });
}

async function upsertCustomerBySource(
  platform: StoreImportPlatform,
  externalId: string,
  frontId: string,
  data: { phone: string; email: string | null; firstName: string | null; lastName: string | null },
): Promise<void> {
  // customers.phone er UNIQUE NOT NULL i schema. Vi MÅ ha en verdi.
  // Kunder uten telefon (vanlig på Shopify) får et syntetisk placeholder-id
  // `imported:<platform>:<frontId>:<externalId>` som er unikt på tvers av
  // fronter (og tydelig som "ingen ekte telefon"). Brukeren kan rydde
  // i etterkant.
  const phone = data.phone || `imported:${platform}:${frontId}:${externalId}`;

  // Per-front lookup: to ulike fronter kan ha hver sin rad for samme
  // (source_platform, source_id) — derfor inkluderer dedup-nøkkelen
  // `source_front_id`.
  const existingBySource = await execRows<{ id: string }>(sql`
    SELECT id FROM customers
    WHERE source_front_id = ${frontId}
      AND source_platform = ${platform}
      AND source_id = ${externalId}
    LIMIT 1
  `);
  if (existingBySource[0]?.id) {
    await db.execute(sql`
      UPDATE customers SET
        email = COALESCE(${data.email}, email),
        first_name = COALESCE(${data.firstName}, first_name),
        last_name = COALESCE(${data.lastName}, last_name),
        updated_at = NOW()
      WHERE id = ${existingBySource[0].id}
    `);
    return;
  }

  // Hvis ekte telefonnummer som allerede finnes på en EKSISTERENDE rad
  // (f.eks. en manuelt opprettet kunde) → oppdatér og tagg som importert
  // for DENNE fronten. Vi tagger kun hvis raden ikke allerede er tagget
  // til en annen front, ellers ville vi konkurrert om unique-indeksen.
  if (data.phone) {
    const existingByPhone = await execRows<{ id: string; source_front_id: string | null }>(sql`
      SELECT id, source_front_id FROM customers WHERE phone = ${data.phone} LIMIT 1
    `);
    const row = existingByPhone[0];
    if (row?.id) {
      const canTag = row.source_front_id === null || row.source_front_id === frontId;
      if (canTag) {
        await db.execute(sql`
          UPDATE customers SET
            email = COALESCE(${data.email}, email),
            first_name = COALESCE(${data.firstName}, first_name),
            last_name = COALESCE(${data.lastName}, last_name),
            source_platform = ${platform},
            source_id = ${externalId},
            source_front_id = ${frontId},
            updated_at = NOW()
          WHERE id = ${row.id}
        `);
      } else {
        // Annen front eier allerede denne kunden via samme phone — bare
        // oppdatér feltene som ikke krasjer med dedup-nøkkelen.
        await db.execute(sql`
          UPDATE customers SET
            email = COALESCE(${data.email}, email),
            first_name = COALESCE(${data.firstName}, first_name),
            last_name = COALESCE(${data.lastName}, last_name),
            updated_at = NOW()
          WHERE id = ${row.id}
        `);
      }
      return;
    }
  }

  await db.execute(sql`
    INSERT INTO customers (phone, email, first_name, last_name, source_platform, source_id, source_front_id)
    VALUES (${phone}, ${data.email}, ${data.firstName}, ${data.lastName}, ${platform}, ${externalId}, ${frontId})
    ON CONFLICT (phone) DO UPDATE SET
      email = COALESCE(EXCLUDED.email, customers.email),
      first_name = COALESCE(EXCLUDED.first_name, customers.first_name),
      last_name = COALESCE(EXCLUDED.last_name, customers.last_name),
      updated_at = NOW()
  `);
}

async function upsertOrderFromWoo(r: Record<string, unknown>, frontId: string): Promise<void> {
  const externalId = String(r.id ?? "");
  if (!externalId) throw new Error("ordre mangler id");
  const billing = (r.billing as Record<string, unknown> | undefined) ?? {};
  const phone = String(billing.phone ?? "");
  const email = String(billing.email ?? r.billing_email ?? "");
  const firstName = String(billing.first_name ?? "");
  const lastName = String(billing.last_name ?? "");
  const address = String(billing.address_1 ?? "");
  const zip = String(billing.postcode ?? "");
  const city = String(billing.city ?? "");
  const status = String(r.status ?? "pending");
  const totalNum = Number(r.total ?? 0);
  const orderValue = Number.isFinite(totalNum) ? Math.round(totalNum * 100) : null;
  const currency = (r.currency as string | undefined) ?? "NOK";
  const wooOrderId = String(r.id ?? externalId);
  const lineItems = Array.isArray(r.line_items) ? r.line_items as Array<Record<string, unknown>> : [];

  await upsertOrderBySource("woocommerce", externalId, frontId, {
    phone, email, firstName, lastName, address, zip, city,
    orderValue, currency, status, wooOrderId,
    lineItems: lineItems.map((li) => ({
      productName: String(li.name ?? "(produkt)"),
      sku: typeof li.sku === "string" ? li.sku : null,
      quantity: Number(li.quantity ?? 1),
      unitPrice: Math.round((Number(li.price ?? 0)) * 100),
    })),
  });
}

async function upsertOrderFromShopify(r: Record<string, unknown>, frontId: string): Promise<void> {
  const externalId = String(r.id ?? "");
  if (!externalId) throw new Error("ordre mangler id");
  const customer = (r.customer as Record<string, unknown> | undefined) ?? {};
  const ship = (r.shipping_address as Record<string, unknown> | undefined) ?? {};
  const phone = String(ship.phone ?? customer.phone ?? r.phone ?? "");
  const email = String(r.email ?? customer.email ?? "");
  const firstName = String(ship.first_name ?? customer.first_name ?? "");
  const lastName = String(ship.last_name ?? customer.last_name ?? "");
  const address = String(ship.address1 ?? "");
  const zip = String(ship.zip ?? "");
  const city = String(ship.city ?? "");
  const status = String(r.financial_status ?? r.fulfillment_status ?? "pending");
  const totalNum = Number(r.total_price ?? 0);
  const orderValue = Number.isFinite(totalNum) ? Math.round(totalNum * 100) : null;
  const currency = (r.currency as string | undefined) ?? "NOK";
  const lineItems = Array.isArray(r.line_items) ? r.line_items as Array<Record<string, unknown>> : [];

  await upsertOrderBySource("shopify", externalId, frontId, {
    phone, email, firstName, lastName, address, zip, city,
    orderValue, currency, status, wooOrderId: null,
    lineItems: lineItems.map((li) => ({
      productName: String(li.title ?? li.name ?? "(produkt)"),
      sku: typeof li.sku === "string" ? li.sku : null,
      quantity: Number(li.quantity ?? 1),
      unitPrice: Math.round((Number(li.price ?? 0)) * 100),
    })),
  });
}

interface OrderImportData {
  phone: string; email: string; firstName: string; lastName: string;
  address: string; zip: string; city: string;
  orderValue: number | null; currency: string; status: string;
  wooOrderId: string | null;
  lineItems: Array<{ productName: string; sku: string | null; quantity: number; unitPrice: number }>;
}

async function upsertOrderBySource(
  platform: StoreImportPlatform,
  externalId: string,
  frontId: string,
  data: OrderImportData,
): Promise<void> {
  // Logg ukjente statuser så vi kan utvide alias-tabellen proaktivt (Task #2996).
  if (data.status && !mapToOrderStatus(data.status)) {
    console.warn(
      `[OrderStatus] Ukjent ordre-status fra import: raw="${data.status}" platform="${platform}" externalId="${externalId}" frontId="${frontId}"`,
    );
  }

  // Per-front scope: dedup på (front_id, source_platform, source_id) —
  // samme ordre kan importeres uavhengig til ulike fronter (f.eks. test-
  // og prod-front), uten kollisjon.
  const existing = await execRows<{ id: string }>(sql`
    SELECT id FROM orders
    WHERE front_id = ${frontId}
      AND source_platform = ${platform}
      AND source_id = ${externalId}
    LIMIT 1
  `);

  const phone = data.phone || `imported:${platform}:${frontId}:${externalId}`;
  const email = data.email || `imported+${platform}-${frontId}-${externalId}@noreply.local`;
  const firstName = data.firstName || "(ukjent)";
  const lastName = data.lastName || "(ukjent)";

  if (existing[0]?.id) {
    const orderId = existing[0].id;
    await db.execute(sql`
      UPDATE orders SET
        first_name = ${firstName},
        last_name = ${lastName},
        email = ${email},
        phone = ${phone},
        address = ${data.address || null},
        zip_code = ${data.zip || null},
        city = ${data.city || null},
        order_value = ${data.orderValue},
        currency = ${data.currency},
        status = ${data.status}
      WHERE id = ${orderId}
    `);
    // Erstatt order_items (idempotent re-import).
    await db.delete(orderItems).where(eq(orderItems.orderId, orderId));
    for (const li of data.lineItems) {
      await db.insert(orderItems).values({
        orderId,
        productName: li.productName,
        sku: li.sku,
        quantity: li.quantity,
        unitPrice: li.unitPrice,
      });
    }
    return;
  }

  const inserted = await execRows<{ id: string }>(sql`
    INSERT INTO orders (first_name, last_name, email, phone, address, zip_code, city,
                        order_value, currency, status, front_id, source_platform, source_id, woo_order_id)
    VALUES (${firstName}, ${lastName}, ${email}, ${phone}, ${data.address || null},
            ${data.zip || null}, ${data.city || null},
            ${data.orderValue}, ${data.currency}, ${data.status},
            ${frontId}, ${platform}, ${externalId}, ${data.wooOrderId})
    RETURNING id
  `);
  const newId = inserted[0]?.id;
  if (newId && data.lineItems.length > 0) {
    for (const li of data.lineItems) {
      await db.insert(orderItems).values({
        orderId: newId,
        productName: li.productName,
        sku: li.sku,
        quantity: li.quantity,
        unitPrice: li.unitPrice,
      });
    }
  }
}

async function upsertCategoryFromWoo(r: Record<string, unknown>, frontId: string): Promise<void> {
  const externalId = String(r.id ?? "");
  if (!externalId) throw new Error("kategori mangler id");
  const name = String(r.name ?? "(uten navn)");
  const slug = String(r.slug ?? slugify(name, `woo-cat-${externalId}`));
  await upsertCategoryBySource("woocommerce", externalId, frontId, { name, slug });
}

async function upsertCategoryFromShopify(r: Record<string, unknown>, frontId: string): Promise<void> {
  const externalId = String(r.id ?? "");
  if (!externalId) throw new Error("kolleksjon mangler id");
  const name = String(r.title ?? "(uten navn)");
  const handle = typeof r.handle === "string" && r.handle ? r.handle : slugify(name, `shopify-cat-${externalId}`);
  await upsertCategoryBySource("shopify", externalId, frontId, { name, slug: handle });
}

async function upsertCategoryBySource(
  platform: StoreImportPlatform,
  externalId: string,
  frontId: string,
  data: { name: string; slug: string },
): Promise<void> {
  await ensureProductCategoriesTable();
  // Per-front scope: dedup på (source_front_id, source_platform, source_id).
  // To fronter kan ha hver sin "kategori 5" fra hver sin Woo-butikk.
  // Slug-en suffikseres med front-prefix for å unngå global slug-kollisjon.
  const slug = `${data.slug}-${frontId.slice(0, 8)}`;
  await db.execute(sql`
    INSERT INTO product_categories (name, slug, source_platform, source_id, source_front_id)
    VALUES (${data.name}, ${slug}, ${platform}, ${externalId}, ${frontId})
    ON CONFLICT (source_front_id, source_platform, source_id) DO UPDATE SET
      name = EXCLUDED.name,
      slug = EXCLUDED.slug,
      updated_at = NOW()
  `);
}

let categoriesTableEnsured = false;
async function ensureProductCategoriesTable(): Promise<void> {
  if (categoriesTableEnsured) return;
  // En lett-vekts shim-tabell — vi har ikke en egen kategori-modell ennå,
  // men brukeren forventer at "kategorier" havner et sted importerbart.
  await db.execute(sql`CREATE TABLE IF NOT EXISTS product_categories (
    id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    source_platform TEXT,
    source_id TEXT,
    source_front_id VARCHAR,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`);
  // Slug må være unik for å unngå kollisjon med eksisterende slugs i UI-en;
  // vi har allerede front-prefix på slugen i upsertCategoryBySource.
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_categories_slug_uq ON product_categories (slug)`);
  // Migrer bort fra eventuell tidligere global unique-indeks som ikke
  // inkluderte front-id (ville krasje to fronter mot samme kategori-id).
  await db.execute(sql`DROP INDEX IF EXISTS product_categories_source_uq`);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS product_categories_source_per_front_uq
    ON product_categories (source_front_id, source_platform, source_id)
    WHERE source_platform IS NOT NULL AND source_id IS NOT NULL AND source_front_id IS NOT NULL
  `);
  categoriesTableEnsured = true;
}

// ---------------------------------------------------------------------------
// Cleanup — slett utløpte preview-rader (kalt fra worker eller scheduler).
// ---------------------------------------------------------------------------
export async function purgeExpiredPreviews(): Promise<number> {
  const expired = await db
    .select()
    .from(storeImportPreviewCache)
    .where(lt(storeImportPreviewCache.expiresAt, new Date()));
  for (const e of expired) {
    try { await purgeCredentials(e.credentialsRef); } catch { /* best effort */ }
    await db.delete(storeImportPreviewCache).where(eq(storeImportPreviewCache.id, e.id));
  }
  return expired.length;
}

// Re-eksport så routes kan referere til typene direkte.
export type { ImportCredentials, WooImportCredentials, ShopifyImportCredentials };
