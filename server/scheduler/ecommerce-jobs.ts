import { processAbandonedCarts } from "../abandoned-cart-scheduler";
import { db } from "../db";
import { eq, and, isNotNull } from "drizzle-orm";

let lastReviewRequestRun: string | null = null;
let lastDropoutAnalysisRun: string | null = null;
let lastAudienceSyncRun: string | null = null;
let lastHypothesisLoopRun: string | null = null;
let lastModelRetrainingRun: string | null = null;
let lastSubscriptionSyncRun: string | null = null;
let lastInventorySyncAt = 0;
let lastWooPushSyncAt = 0;

export async function processAbandonedCartsJob(): Promise<void> {
  await processAbandonedCarts();
}

// Task #266 — Rydd opp i forlatte PSP-pending ordre.
// Selve logikken ligger i `server/services/expired-checkouts.ts`. Her
// holder vi bare scheduler-skall + en kort log-linje per kjøring slik at
// admin kan se aktiviteten i scheduler-loggen.
export async function processExpiredCheckouts(): Promise<void> {
  try {
    const { processExpiredCheckouts: cleanup } = await import("../services/expired-checkouts");
    const result = await cleanup();
    if (result.scanned > 0 || result.cancelled > 0 || result.skippedRace > 0) {
      console.log(
        `[Scheduler] Expired checkouts: scanned ${result.scanned}, cancelled ${result.cancelled}, skipped (race) ${result.skippedRace}`,
      );
    }
  } catch (error) {
    console.error("[Scheduler] Expired checkouts error:", error);
  }
}

export async function processDropoutAnalysis(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const today = now.toISOString().split("T")[0];

  if (hour !== 1 || lastDropoutAnalysisRun === today) return;

  try {
    console.log("[Scheduler] Running dropout analysis...");
    const { batchAnalyzeDropouts, recomputeHypothesisPerformance } = await import("../dropout-analyzer");
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const analyzed = await batchAnalyzeDropouts(since);
    await recomputeHypothesisPerformance();
    lastDropoutAnalysisRun = today;
    console.log(`[Scheduler] Dropout analysis complete: ${analyzed} profiles created`);
  } catch (error) {
    console.error("[Scheduler] Dropout analysis error:", error);
  }
}

export async function processAutomatedAudienceSync(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const today = now.toISOString().split("T")[0];

  if (hour !== 2 || lastAudienceSyncRun === today) return;

  try {
    console.log("[Scheduler] Running audience sync...");
    const { audienceSegments, audienceSyncRuns } = await import("@shared/schema");
    const { eq, and, sql: sqlTag } = await import("drizzle-orm");
    const { db: database } = await import("../db");

    const activeSegments = await database.select().from(audienceSegments)
      .where(eq(audienceSegments.isActive, true));

    for (const segment of activeSegments) {
      try {
        const audienceName = `${segment.name} - ${today}`;
        const [run] = await database.insert(audienceSyncRuns).values({
          segmentId: segment.id,
          platform: "both",
          status: "running",
          audienceName,
        }).returning();

        const includeValue = segment.includeCustomerValue ?? false;
        const isLookalike = segment.segmentType === "lookalike_seed";

        const customerQuery = includeValue
          ? sqlTag`SELECT email, phone, "firstName", "lastName", "zipCode", city, COALESCE((SELECT c.clv FROM customers c WHERE c.phone = orders.phone LIMIT 1), 0) as clv FROM orders WHERE email IS NOT NULL OR phone IS NOT NULL GROUP BY email, phone, "firstName", "lastName", "zipCode", city`
          : sqlTag`SELECT email, phone, "firstName", "lastName", "zipCode", city FROM orders WHERE email IS NOT NULL OR phone IS NOT NULL GROUP BY email, phone, "firstName", "lastName", "zipCode", city`;
        const customerRows = await database.execute(customerQuery);
        const customers = (customerRows.rows || []) as Array<{email?: string; phone?: string; firstName?: string; lastName?: string; zipCode?: string; city?: string; clv?: number}>;
        const userDataList = customers.map((c: any) => ({
          email: c.email || "", phone: c.phone || "",
          firstName: c.firstName || "", lastName: c.lastName || "",
          zipCode: c.zipCode || "", city: c.city || "", country: "NO",
          value: includeValue ? (Number(c.clv) || 0) : undefined,
        })).filter((u: any) => u.email || u.phone);

        let exported = 0;
        const errors: string[] = [];
        let googleJobResourceName: string | null = null;

        try {
          const { createCustomAudience, uploadCustomAudienceUsers, createLookalikeAudience } = await import("../meta-ads");
          let metaAudienceId = segment.remoteMetaAudienceId;
          if (!metaAudienceId) {
            const audience = await createCustomAudience(audienceName, segment.description || "");
            metaAudienceId = audience.id;
            await database.update(audienceSegments).set({ remoteMetaAudienceId: metaAudienceId }).where(eq(audienceSegments.id, segment.id));
          }
          if (metaAudienceId) {
            const result = await uploadCustomAudienceUsers(metaAudienceId, userDataList, includeValue);
            exported += result.numReceived || 0;

            if (isLookalike && !segment.remoteLookalikeAudienceId) {
              try {
                const lookalikeRatio = (segment.lookalikePercentage || 1) / 100;
                const lookalike = await createLookalikeAudience(
                  metaAudienceId,
                  `${segment.name} - Lookalike ${segment.lookalikePercentage || 1}%`,
                  lookalikeRatio,
                  "NO"
                );
                await database.update(audienceSegments).set({
                  remoteLookalikeAudienceId: lookalike.id,
                }).where(eq(audienceSegments.id, segment.id));
                console.log(`[Scheduler] Created Meta Lookalike: ${lookalike.id}`);
              } catch (err: any) {
                console.warn(`[Scheduler] Lookalike creation failed: ${err.message}`);
                errors.push(`Meta Lookalike: ${err.message}`);
              }
            }
          }
        } catch (err: any) {
          errors.push(`Meta: ${err.message}`);
        }

        try {
          const { createCustomerMatchAudience, uploadCustomerMatchList, hashUserDataForCustomerMatch } = await import("../google-ads");
          let googleResourceName = segment.remoteGoogleAudienceId;
          if (!googleResourceName) {
            const audience = await createCustomerMatchAudience(audienceName);
            googleResourceName = audience.userListResourceName;
            await database.update(audienceSegments).set({ remoteGoogleAudienceId: googleResourceName }).where(eq(audienceSegments.id, segment.id));
          }
          if (googleResourceName) {
            const hashedUsers = userDataList.map((u: any) => hashUserDataForCustomerMatch({
              email: u.email, phone: u.phone,
              firstName: u.firstName, lastName: u.lastName,
              zipCode: u.zipCode, countryCode: u.country,
            }));
            const clvValues = includeValue ? userDataList.map((u: any) => u.value || 0) : undefined;
            const uploadResult = await uploadCustomerMatchList(googleResourceName, hashedUsers, clvValues);
            googleJobResourceName = uploadResult.jobResourceName;
            exported += userDataList.length;
          }
        } catch (err: any) {
          errors.push(`Google: ${err.message}`);
        }

        const syncStatus = errors.length > 0 ? (exported > 0 ? "partial" : "failed") : (googleJobResourceName ? "running" : "completed");
        await database.update(audienceSyncRuns).set({
          status: syncStatus,
          matchedUsers: customers.length,
          exportedUsers: exported,
          errorMessage: errors.length > 0 ? errors.join("; ") : null,
          remoteJobResourceName: googleJobResourceName,
          completedAt: syncStatus === "running" ? null : new Date(),
        }).where(eq(audienceSyncRuns.id, run.id));

        await database.update(audienceSegments).set({
          lastSyncAt: new Date(),
          estimatedSize: customers.length,
          updatedAt: new Date(),
        }).where(eq(audienceSegments.id, segment.id));

        console.log(`[Scheduler] Synced segment: ${segment.name} (${exported} users, ${errors.length} errors)`);
      } catch (err) {
        console.error(`[Scheduler] Sync error for ${segment.name}:`, err);
      }
    }
    lastAudienceSyncRun = today;
  } catch (error) {
    console.error("[Scheduler] Audience sync error:", error);
  }
}

export async function processCustomerMatchJobPolling(): Promise<void> {
  try {
    const { audienceSyncRuns } = await import("@shared/schema");
    const { db: database } = await import("../db");

    const pendingRuns = await database.select().from(audienceSyncRuns)
      .where(and(
        eq(audienceSyncRuns.status, "running"),
        isNotNull(audienceSyncRuns.remoteJobResourceName)
      ));

    if (pendingRuns.length === 0) return;

    const { checkCustomerMatchJobStatus } = await import("../google-ads");

    for (const run of pendingRuns) {
      try {
        const jobStatus = await checkCustomerMatchJobStatus(run.remoteJobResourceName!);
        if (jobStatus.status === "SUCCESS") {
          await database.update(audienceSyncRuns).set({
            status: "completed",
            completedAt: new Date(),
          }).where(eq(audienceSyncRuns.id, run.id));
          console.log(`[Scheduler] Customer Match job completed: ${run.remoteJobResourceName}`);
        } else if (jobStatus.status === "FAILED") {
          await database.update(audienceSyncRuns).set({
            status: "failed",
            errorMessage: `Google job failed: ${jobStatus.failureReason || "unknown"}`,
            completedAt: new Date(),
          }).where(eq(audienceSyncRuns.id, run.id));
          console.error(`[Scheduler] Customer Match job failed: ${run.remoteJobResourceName} — ${jobStatus.failureReason}`);
        }
      } catch (err: any) {
        console.error(`[Scheduler] Job poll error for ${run.remoteJobResourceName}:`, err.message);
      }
    }
  } catch (error) {
    console.error("[Scheduler] Customer Match job polling error:", error);
  }
}

export async function processHypothesisLoopClosing(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const today = now.toISOString().split("T")[0];

  if (hour !== 3 || lastHypothesisLoopRun === today) return;

  try {
    console.log("[Scheduler] Running hypothesis loop closing...");
    const { closeHypothesisLoop } = await import("../dropout-analyzer");
    const { db: database } = await import("../db");
    const { sql } = await import("drizzle-orm");

    const recentConversions = await database.execute(sql`
      SELECT o.id as order_id, o.visitor_id
      FROM orders o
      WHERE o.status IN ('completed', 'processing')
        AND o.created_at >= NOW() - INTERVAL '24 hours'
        AND o.visitor_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM dropout_profiles dp
          WHERE dp.visitor_id = o.visitor_id AND dp.converted = false
        )
    `);

    const rows = (recentConversions.rows || recentConversions) as any[];
    for (const row of rows) {
      try {
        await closeHypothesisLoop(row.visitor_id, row.order_id);
      } catch {}
    }

    lastHypothesisLoopRun = today;
    console.log(`[Scheduler] Hypothesis loop: closed ${rows.length} conversion(s)`);
  } catch (error) {
    console.error("[Scheduler] Hypothesis loop error:", error);
  }
}

export async function processInventorySync(): Promise<void> {
  const now = Date.now();
  const ONE_HOUR = 60 * 60 * 1000;
  if (now - lastInventorySyncAt < ONE_HOUR) return;

  // Skip stille hvis WooCommerce ikke er koblet til (DB eller env).
  // Bruker samme creds-loader som wooFetch for å unngå å kalle Woo
  // bare for å få "ikke koblet til"-feil i loggen.
  const { getActiveWooCredentials } = await import(
    "../services/woocommerce/credentials"
  );
  const creds = await getActiveWooCredentials();
  if (!creds) {
    return;
  }

  try {
    console.log("[Scheduler] Running inventory sync...");
    const { syncInventory } = await import("../woocommerce");
    const result = await syncInventory();
    lastInventorySyncAt = now;
    console.log(
      `[Scheduler] Inventory sync complete: ${result.created} created, ${result.updated} updated, ${result.skipped} skipped, ${result.errors} errors`,
    );
  } catch (error) {
    console.error("[Scheduler] Inventory sync error:", error);
  }
}

// Task #2861 — Outbound Woo-push (MatrixCORE → Woo). Plukker produkter
// endret siden siste push for hver site som står i master-modus og pusher
// dem. Throttle: hvert 5. minutt. Hver site limites til 50 produkter per
// kjøring slik at en stor katalog brer push-batchen utover.
export async function processWooOutboundSync(): Promise<void> {
  const now = Date.now();
  const FIVE_MIN = 5 * 60 * 1000;
  if (now - lastWooPushSyncAt < FIVE_MIN) return;
  lastWooPushSyncAt = now;

  try {
    const { listMasterSites, pushDeltaForSite } = await import(
      "../services/woocommerce/push-sync"
    );
    const masters = await listMasterSites();
    if (masters.length === 0) return;
    for (const site of masters) {
      try {
        const summary = await pushDeltaForSite(site.id, { limit: 50 });
        if (summary.scanned > 0) {
          console.log(
            `[Scheduler] Woo push (${site.name}): scanned ${summary.scanned}, pushed ${summary.pushed} (${summary.created} created), conflicts ${summary.conflicts}, errors ${summary.errors}, skipped ${summary.skipped}`,
          );
        }
      } catch (err) {
        console.error(`[Scheduler] Woo push error for site ${site.name}:`, err);
      }
    }
  } catch (error) {
    console.error("[Scheduler] Woo outbound sync error:", error);
  }
}

export async function processSubscriptionSync(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const today = now.toISOString().split("T")[0];

  if (hour !== 4 || lastSubscriptionSyncRun === today) return;

  // Samme guard som inventory-sync — ikke ring Woo når den er frakoblet.
  const { getActiveWooCredentials } = await import(
    "../services/woocommerce/credentials"
  );
  const creds = await getActiveWooCredentials();
  if (!creds) {
    return;
  }

  try {
    console.log("[Scheduler] Running subscription sync...");
    const { syncSubscriptions } = await import("../woocommerce");
    const result = await syncSubscriptions();
    lastSubscriptionSyncRun = today;
    console.log(`[Scheduler] Subscription sync complete: ${result.synced} synced, ${result.errors} errors`);
  } catch (error) {
    console.error("[Scheduler] Subscription sync error:", error);
  }
}

export async function processModelRetraining(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const day = now.getUTCDay();
  const today = now.toISOString().split("T")[0];

  if (day !== 0 || hour !== 3 || lastModelRetrainingRun === today) return;

  try {
    console.log("[Scheduler] Running weekly model retraining...");
    const { trainConversionModel, discoverVisitorClusters } = await import("../prediction-engine");

    const modelResult = await trainConversionModel();
    const clusters = await discoverVisitorClusters();

    lastModelRetrainingRun = today;
    console.log(`[Scheduler] Model v${modelResult.version} trained (${(modelResult.accuracy * 100).toFixed(1)}% acc), ${clusters.length} clusters discovered`);
  } catch (error) {
    console.error("[Scheduler] Model retraining error:", error);
  }
}

// Task #748 — Win-back-køen. Plukker pending-rader fra `winback_queue`
// hvor fire_at <= now, sender riktig template og markerer raden sent.
// Hopper over (status=skipped) hvis abonnementet i mellomtiden er
// reaktivert (status != cancelled OG cancelAtPeriodEnd=false), slik
// at vi ikke spammer kunder som har angret kanselleringen.
let lastWinbackRun = 0;
export async function processWinbackQueue(): Promise<void> {
  // Throttle til hvert 5. minutt — ingen grunn til å spørre DB hvert tikk.
  const now = Date.now();
  if (now - lastWinbackRun < 5 * 60 * 1000) return;
  lastWinbackRun = now;

  try {
    const { winbackQueue, subscriptions, customers, orders } = await import("@shared/schema");
    const { and, eq, lte, sql } = await import("drizzle-orm");
    const { sendWinbackEmail } = await import("../email");

    const due = await db
      .select()
      .from(winbackQueue)
      .where(and(eq(winbackQueue.status, "pending"), lte(winbackQueue.fireAt, new Date())))
      .limit(100);

    for (const row of due) {
      try {
        const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.id, row.subscriptionId)).limit(1);
        // Win-back skal kun gå ut etter at abonnementet faktisk er
        // kansellert. cancelAtPeriodEnd uten cancelled-status betyr
        // at kunden fortsatt er aktiv — vent. Reaktivert (status !=
        // cancelled OG !cancelAtPeriodEnd) skal også droppes.
        if (!sub || sub.status !== "cancelled") {
          await db.update(winbackQueue).set({ status: "skipped", failureReason: "subscription not cancelled" }).where(eq(winbackQueue.id, row.id));
          continue;
        }
        const [cust] = await db.select().from(customers).where(eq(customers.id, row.customerId)).limit(1);
        if (!cust?.email) {
          await db.update(winbackQueue).set({ status: "skipped", failureReason: "no email" }).where(eq(winbackQueue.id, row.id));
          continue;
        }
        // Step 3 — beregn rabatt fra kundens livsverdi (LTV) i stedet for
        // hardkodet beløp. Tier-basert: høy LTV → høyere tilbake-tilbud.
        // Alle beløp i øre for å matche orders.orderValue og kreditt-
        // ledgeren (kun nye kjøp teller, ikke fornyelser).
        let discountAmountOre: number | undefined;
        let discountCode: string | undefined;
        if (row.templateType === "winback_step3") {
          const [agg] = await db
            .select({ total: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)::int` })
            .from(orders)
            .where(eq(orders.customerId, row.customerId));
          const ltvOre = agg?.total ?? 0;
          if (ltvOre >= 200000) discountAmountOre = 40000;       // ≥2000 kr LTV → 400 kr rabatt
          else if (ltvOre >= 50000) discountAmountOre = 20000;   // ≥500 kr LTV → 200 kr rabatt
          else discountAmountOre = 10000;                         // ellers → 100 kr rabatt
          discountCode = `VELKOMMEN-TILBAKE-${row.customerId.slice(0, 6).toUpperCase()}`;

          // Reservér beløpet som redeemable kreditt på kunden FØR vi
          // sender eposten — slik er koden i eposten alltid bakket av en
          // ekte ledger-rad. Idempotent: vi sjekker først om en winback-
          // kreditt med samme winbackQueue-id allerede er bokført.
          try {
            const { customerCredits } = await import("@shared/schema");
            const creditSvc = await import("../services/credit-service");
            const note = `Win-back-tilbud (kode ${discountCode}) winback:${row.id}`;
            const existing = await db
              .select({ id: customerCredits.id })
              .from(customerCredits)
              .where(and(eq(customerCredits.customerId, row.customerId), eq(customerCredits.kind, "winback"), eq(customerCredits.note, note)))
              .limit(1);
            if (existing.length === 0) {
              await creditSvc.addCredit({
                customerId: row.customerId,
                amount: discountAmountOre,
                kind: "winback",
                note,
              });
            }
          } catch (err) {
            console.error("[Scheduler] Winback credit reservation failed:", err);
          }
        }
        const ok = await sendWinbackEmail({
          customerEmail: cust.email,
          firstName: cust.firstName || "Kunde",
          templateType: row.templateType as "winback_step1" | "winback_step2" | "winback_step3",
          // Email viser kr — del på 100 fra øre.
          discountAmount: discountAmountOre !== undefined ? Math.floor(discountAmountOre / 100) : undefined,
          discountCode,
          // Task #2518 — gi sendWinbackEmail kunde-/front-kontekst slik
          // at anbefalings-blokken kan personaliseres + logge events.
          customerId: row.customerId,
          frontId: (sub as { frontId?: string | null }).frontId ?? null,
        });
        if (ok) {
          await db.update(winbackQueue).set({ status: "sent", sentAt: new Date() }).where(eq(winbackQueue.id, row.id));
        } else {
          await db.update(winbackQueue).set({ status: "failed", failureReason: "email send failed" }).where(eq(winbackQueue.id, row.id));
        }
      } catch (err) {
        await db.update(winbackQueue).set({ status: "failed", failureReason: String(err).slice(0, 500) }).where(eq(winbackQueue.id, row.id));
      }
    }
  } catch (err) {
    console.error("[Scheduler] Winback queue error:", err);
  }
}

export async function processConversionRetry(): Promise<void> {
  try {
    const { retryFailedConversions } = await import("../delayed-conversion");
    await retryFailedConversions();
  } catch (error) {
    console.error("[Scheduler] Conversion retry error:", error);
  }
}

export async function processReviewRequests(): Promise<void> {
  const now = new Date();
  const hour = now.getUTCHours() + 1;
  const today = now.toISOString().split("T")[0];

  if (hour !== 10 || lastReviewRequestRun === today) return;

  try {
    console.log("[Scheduler] Running review request emails...");
    const { orders, productReviews } = await import("@shared/schema");
    const { sql } = await import("drizzle-orm");
    const crypto = await import("crypto");
    const { sendReviewRequestEmail } = await import("../email");

    const twentyFiveDaysAgo = new Date(Date.now() - 25 * 24 * 60 * 60 * 1000);
    const twentySevenDaysAgo = new Date(Date.now() - 27 * 24 * 60 * 60 * 1000);

    const eligibleOrders = await db
      .select()
      .from(orders)
      .where(
        sql`${orders.wooStatus} = 'processing'
          AND COALESCE(${orders.processingStartedAt}, ${orders.createdAt}) <= ${twentyFiveDaysAgo}
          AND COALESCE(${orders.processingStartedAt}, ${orders.createdAt}) >= ${twentySevenDaysAgo}
          AND ${orders.reviewRequestSentAt} IS NULL
          AND ${orders.email} IS NOT NULL
          AND ${orders.email} != ''`
      )
      .limit(50);

    let sent = 0;
    const baseUrl = process.env.SITE_URL || "https://betakaroten.plus";

    for (const order of eligibleOrders) {
      try {
        const existingReview = await db
          .select({ id: productReviews.id })
          .from(productReviews)
          .where(sql`${productReviews.orderId} = ${order.id}`)
          .limit(1);
        if (existingReview.length > 0) {
          await db.update(orders).set({ reviewRequestSentAt: new Date() }).where(eq(orders.id, order.id));
          continue;
        }

        const token = crypto.randomBytes(32).toString("base64url");
        const reviewUrl = `${baseUrl}/erfaringer?token=${token}`;
        const videoReviewUrl = `${baseUrl}/erfaringer/video?token=${token}`;

        const success = await sendReviewRequestEmail({
          customerEmail: order.email,
          firstName: order.firstName,
          reviewUrl,
          videoReviewUrl,
        });

        if (success) {
          await db.insert(productReviews).values({
            orderId: order.id,
            customerEmail: order.email,
            customerName: `${order.firstName} ${order.lastName}`.trim(),
            rating: 0,
            title: "",
            content: "",
            reviewToken: token,
            status: "token_pending",
            verifiedPurchase: true,
          });

          await db.update(orders).set({
            reviewRequestSentAt: new Date(),
          }).where(eq(orders.id, order.id));
          sent++;
        }
      } catch (err) {
        console.error(`[Scheduler] Review request error for order ${order.id}:`, err);
      }
    }

    lastReviewRequestRun = today;
    console.log(`[Scheduler] Review request emails: ${sent} sent out of ${eligibleOrders.length} eligible`);
  } catch (error) {
    console.error("[Scheduler] Review request error:", error);
  }
}

// ---------------------------------------------------------------------
// Task #785 — try-on cleanup. Slettes både rader og objekter når
// `expires_at` har passert (24t). Kjøres fra runQuickTasks i scheduler.
// ---------------------------------------------------------------------
export async function processTryOnCleanup(): Promise<void> {
  try {
    const { cleanupExpiredTryOnSessions } = await import("../services/try-on-service");
    const result = await cleanupExpiredTryOnSessions();
    if (result.deleted > 0) {
      console.log(`[Scheduler] TryOn cleanup: ${result.deleted}/${result.scanned} sessions deleted`);
    }
  } catch (err) {
    console.error("[Scheduler] TryOn cleanup error:", err);
  }
}
