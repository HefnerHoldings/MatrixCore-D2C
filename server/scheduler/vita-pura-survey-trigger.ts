import { and, eq, gte, lte, isNotNull, or, sql, desc, inArray, ne, gt } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  orders,
  orderItems,
  surveys,
  surveyInvitations,
} from "@shared/schema";
import { ensureSurveyTables } from "../services/surveys-ensure";
import { categoryForProduct } from "../services/vita-pura-product-categories";
import { createSurveyToken } from "../services/survey-token";
import { isFrontFeatureEnabled } from "../services/front-features";

const TAG = "VitaPuraSurveyTrigger";
const VITA_PURA_SURVEY_SLUG = "tilfredshets-undersokelse-2026";
const TRIGGER_DAYS = 30;
const WINDOW_HOURS = 24;
const INVITATION_TTL_DAYS = 21;
const INVITATION_DEDUPE_DAYS = 365;
const BATCH = 500;

const QUALIFYING_STATUSES = ["completed", "shipped", "delivered"] as const;
const DISQUALIFYING_STATUSES = ["cancelled", "refunded", "failed", "on-hold"] as const;

export async function processVitaPuraSurveyTrigger(now: Date = new Date()): Promise<{
  scanned: number;
  created: number;
  skipped: number;
}> {
  try {
    await ensureSurveyTables();
  } catch (err) {
    logger.warn(TAG, "ensureSurveyTables feilet", { err: String(err) });
    return { scanned: 0, created: 0, skipped: 0 };
  }

  const windowEnd = new Date(now.getTime() - TRIGGER_DAYS * 86400_000);
  const windowStart = new Date(windowEnd.getTime() - WINDOW_HOURS * 3600_000);
  const dedupeCutoff = new Date(now.getTime() - INVITATION_DEDUPE_DAYS * 86400_000);

  let candidateOrders: Array<typeof orders.$inferSelect>;
  try {
    candidateOrders = await db
      .select()
      .from(orders)
      .where(
        and(
          gte(orders.createdAt, windowStart),
          lte(orders.createdAt, windowEnd),
          isNotNull(orders.frontId),
          isNotNull(orders.email),
          inArray(orders.status, QUALIFYING_STATUSES as unknown as string[]),
        ),
      )
      .limit(BATCH);
  } catch (err) {
    logger.warn(TAG, "ordre-spørring feilet", { err: String(err) });
    return { scanned: 0, created: 0, skipped: 0 };
  }

  if (candidateOrders.length === 0) {
    return { scanned: 0, created: 0, skipped: 0 };
  }

  const surveyByFront = new Map<string, typeof surveys.$inferSelect | null>();
  async function loadSurvey(frontId: string): Promise<typeof surveys.$inferSelect | null> {
    if (surveyByFront.has(frontId)) return surveyByFront.get(frontId) ?? null;
    const [row] = await db
      .select()
      .from(surveys)
      .where(
        and(
          eq(surveys.frontId, frontId),
          eq(surveys.slug, VITA_PURA_SURVEY_SLUG),
          eq(surveys.status, "published"),
        ),
      )
      .limit(1);
    const value = row && row.currentVersionId ? row : null;
    surveyByFront.set(frontId, value);
    return value;
  }

  const featureByFront = new Map<string, boolean>();
  async function featureOn(frontId: string): Promise<boolean> {
    if (featureByFront.has(frontId)) return featureByFront.get(frontId)!;
    let enabled = false;
    try {
      enabled = await isFrontFeatureEnabled(frontId, "vita_pura_satisfaction_survey_2026");
    } catch {
      enabled = false;
    }
    featureByFront.set(frontId, enabled);
    return enabled;
  }

  let created = 0;
  let skipped = 0;
  for (const order of candidateOrders) {
    const frontId = order.frontId;
    if (!frontId) {
      skipped++;
      continue;
    }
    if (!(await featureOn(frontId))) {
      skipped++;
      continue;
    }
    const survey = await loadSurvey(frontId);
    if (!survey || !survey.currentVersionId) {
      skipped++;
      continue;
    }

    const items = await db
      .select({
        productId: orderItems.productId,
        productSlug: orderItems.productSlug,
        sku: orderItems.sku,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    const qualifyingItem = items.find(
      (it) => categoryForProduct(it.productSlug ?? null, it.sku ?? null) !== null,
    );
    if (!qualifyingItem) {
      skipped++;
      continue;
    }
    // Task #871 — knytt invitasjonen til det produktet som kvalifiserte
    // ordren, slik at trend-rapporten kan filtreres per SKU.
    const invitationProductId = qualifyingItem.productId ?? null;

    const email = order.email ?? null;
    const customerId = order.customerId ?? null;

    if (!email && !customerId) {
      skipped++;
      continue;
    }

    // Hopp over kunder med refusjon eller annulering for samme front innen
    // siste 12 mnd — vil ikke spørre om tilfredshet hvis kjøpet endte
    // dårlig på et annet vis. Sjekkes per (front, email/customerId).
    const refundFilters = [
      eq(orders.frontId, frontId),
      gte(orders.createdAt, dedupeCutoff),
      inArray(orders.status, DISQUALIFYING_STATUSES as unknown as string[]),
    ];
    if (email) refundFilters.push(eq(orders.email, email));
    const badHistory = await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(...refundFilters))
      .limit(1);
    if (badHistory.length > 0) {
      skipped++;
      continue;
    }

    // Idempotens + 12-måneders dedupe: hopp over hvis det allerede finnes en
    // invitasjon for samme (surveyId, customerId/email) sendt innen siste år.
    const existing = await db
      .select({ id: surveyInvitations.id })
      .from(surveyInvitations)
      .where(
        and(
          eq(surveyInvitations.surveyId, survey.id),
          gte(surveyInvitations.createdAt, dedupeCutoff),
          or(
            customerId ? eq(surveyInvitations.customerId, customerId) : sql`false`,
            email ? eq(surveyInvitations.customerEmail, email) : sql`false`,
          ),
        ),
      )
      .limit(1);
    if (existing.length > 0) {
      skipped++;
      continue;
    }

    const { tokenId, token } = createSurveyToken();
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_DAYS * 86400_000);
    // Task #846 — A/B-emnefelt: velg variant deterministisk per mottaker så
    // samme adresse alltid får samme variant (også på retries).
    const { pickSubjectVariant } = await import("../services/survey-subject-variants");
    const variant = pickSubjectVariant({
      surveyConfig: (survey as { config?: unknown }).config ?? null,
      recipientKey: `${survey.id}:${email ?? order.phone ?? customerId ?? order.id}`,
    });
    let invitationId: string | null = null;
    try {
      const [row] = await db
        .insert(surveyInvitations)
        .values({
          surveyId: survey.id,
          versionId: survey.currentVersionId,
          frontId,
          tokenId,
          customerEmail: email,
          customerPhone: order.phone ?? null,
          customerId,
          productId: invitationProductId,
          status: "pending",
          subjectVariantKey: variant.key,
          state: { sourceOrderId: order.id, trigger: "vita_pura_post_purchase_30d" },
          expiresAt,
        })
        .returning({ id: surveyInvitations.id });
      invitationId = row?.id ?? null;
      created++;
    } catch (err) {
      logger.warn(TAG, "invitasjon-insert feilet", { err: String(err), orderId: order.id });
      skipped++;
      continue;
    }

    // Task #845 — send selve invitasjons-e-posten med public-token-en.
    // Best-effort: hvis e-post-sending feiler markerer vi invitasjonen som
    // `pending` fortsatt (ingen status-endring) slik at en senere retry kan
    // sende på nytt. Legger til frontId for tenant-billing-måling.
    if (email && invitationId) {
      try {
        const { sendCustomerPortalEmailWithMessageId } = await import("../email");
        const base = (process.env.STOREFRONT_PUBLIC_URL || "").replace(/\/$/, "");
        const surveyUrl = base ? `${base}/survey/${token}` : `/survey/${token}`;
        const result = await sendCustomerPortalEmailWithMessageId({
          to: email,
          templateType: "survey_invitation_satisfaction",
          subjectOverride: variant.subject ?? undefined,
          variables: {
            firstName: "",
            surveyTitle: survey.title ?? "Ditt Selskap tilfredshets-undersøkelse 2026",
            surveyUrl,
            rewardDescription:
              "100 kr gavekort utstedes automatisk når du fullfører undersøkelsen.",
          },
        });
        // Task #846 — persistér Resend message_id slik at webhooken kan
        // oppdatere openedAt/deliveredAt direkte på invitasjons-raden.
        await db
          .update(surveyInvitations)
          .set({
            status: result.ok ? "sent" : "failed",
            sentAt: result.ok ? new Date() : null,
            messageId: result.messageId ?? null,
          })
          .where(eq(surveyInvitations.id, invitationId));
      } catch (mailErr) {
        logger.warn(TAG, "invitasjons-epost feilet", {
          err: String(mailErr),
          invitationId,
        });
      }
    }
  }

  if (created + skipped > 0) {
    logger.info(TAG, `Trigger: scanned=${candidateOrders.length} created=${created} skipped=${skipped}`);
  }
  return { scanned: candidateOrders.length, created, skipped };
}
