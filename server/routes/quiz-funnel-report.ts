// Admin-API for «Quiz-trakt»-rapporten. Aggregerer hele trakten:
// startere (rader i quiz_starts) → fullføringer (rader i quiz_answers) →
// tilbud utstedt → e-post sendt → påminnet → innløst → kjøpt (med
// totalverdi). Gir også topp-konverterende svar-kombinasjoner og CSV-
// eksport. Front-scoping: admins med frontId i sesjonen begrenses alltid
// til sin egen front, superadmin kan be om bestemt frontId eller alt.

import type { Express, Request, Response } from "express";
import { eq, desc, and, gte, sql, inArray, isNotNull } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import {
  quizRecommendationOffers,
  quizAnswers,
  quizStarts,
  orders,
} from "@shared/schema";
import { ensureQuizRecommendationOffersTable } from "../services/quiz-recommendation-offers-ensure";
import { ensureQuizStartsTable } from "../services/quiz-starts-ensure";
import { isFrontFeatureEnabled } from "../services/front-features";

const TAG = "QuizFunnelReport";

interface SessionShape {
  isAdmin?: boolean;
  role?: string;
  frontId?: string | null;
}

function resolveScopedFrontId(req: Request): { frontId: string | null; superadmin: boolean } {
  const session = (req as Request & { session?: SessionShape }).session ?? {};
  const superadmin = session.role === "superadmin" && !session.frontId;
  const requested = (req.query.frontId as string | undefined) || null;
  if (superadmin) return { frontId: requested, superadmin: true };
  return { frontId: session.frontId ?? null, superadmin: false };
}

interface OfferRow {
  id: string;
  frontId: string;
  quizSlug: string;
  productSlug: string;
  discountCode: string;
  discountKind: string;
  discountValue: number;
  customerEmail: string | null;
  marketingConsent: boolean;
  emailStatus: string;
  emailError: string | null;
  reminderEmailStatus: string | null;
  redeemedOrderId: string | null;
  redeemedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  answerId: string;
}

interface AggregateBucket {
  starters: number;
  completions: number;
  issued: number;
  sent: number;
  reminded: number;
  redeemed: number;
  revenueOre: number;
  conversionRateFromIssued: number;
  conversionRateFromCompletion: number;
}

async function loadFunnelData(args: { frontId: string | null; days: number }): Promise<{
  offers: OfferRow[];
  startersByQuiz: Map<string, number>;
  completionsByQuiz: Map<string, number>;
  revenueByOfferId: Map<string, number>;
}> {
  const since = new Date(Date.now() - args.days * 24 * 60 * 60 * 1000);
  const offerWhere = args.frontId
    ? and(gte(quizRecommendationOffers.createdAt, since), eq(quizRecommendationOffers.frontId, args.frontId))
    : gte(quizRecommendationOffers.createdAt, since);
  const offers = await db
    .select()
    .from(quizRecommendationOffers)
    .where(offerWhere)
    .orderBy(desc(quizRecommendationOffers.createdAt))
    .limit(1000);

  const startsWhere = args.frontId
    ? and(gte(quizStarts.createdAt, since), eq(quizStarts.frontId, args.frontId))
    : gte(quizStarts.createdAt, since);
  const startsAgg = await db
    .select({
      quizSlug: quizStarts.quizSlug,
      starters: sql<number>`count(*)::int`,
    })
    .from(quizStarts)
    .where(startsWhere)
    .groupBy(quizStarts.quizSlug);
  const startersByQuiz = new Map<string, number>(
    startsAgg.map((r) => [r.quizSlug, r.starters]),
  );

  const answersWhere = args.frontId
    ? and(gte(quizAnswers.createdAt, since), eq(quizAnswers.frontId, args.frontId))
    : gte(quizAnswers.createdAt, since);
  const completionsAgg = await db
    .select({
      quizSlug: quizAnswers.quizSlug,
      completions: sql<number>`count(*)::int`,
    })
    .from(quizAnswers)
    .where(answersWhere)
    .groupBy(quizAnswers.quizSlug);
  const completionsByQuiz = new Map<string, number>(
    completionsAgg.map((r) => [r.quizSlug, r.completions]),
  );

  const orderIds = offers
    .map((o) => o.redeemedOrderId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const revenueByOfferId = new Map<string, number>();
  if (orderIds.length > 0) {
    const orderRows = await db
      .select({ id: orders.id, orderValue: orders.orderValue })
      .from(orders)
      .where(inArray(orders.id, orderIds));
    const ordersById = new Map(orderRows.map((r) => [r.id, Number(r.orderValue ?? 0) * 100]));
    for (const o of offers) {
      if (o.redeemedOrderId && ordersById.has(o.redeemedOrderId)) {
        revenueByOfferId.set(o.id, ordersById.get(o.redeemedOrderId) ?? 0);
      }
    }
  }

  return {
    offers: offers as unknown as OfferRow[],
    startersByQuiz,
    completionsByQuiz,
    revenueByOfferId,
  };
}

function aggregate(
  offers: OfferRow[],
  startersByQuiz: Map<string, number>,
  completionsByQuiz: Map<string, number>,
  revenueByOfferId: Map<string, number>,
): { totals: AggregateBucket; perQuiz: Array<AggregateBucket & { quizSlug: string }> } {
  const buckets = new Map<string, AggregateBucket>();

  function bucket(slug: string): AggregateBucket {
    let b = buckets.get(slug);
    if (!b) {
      b = {
        starters: startersByQuiz.get(slug) ?? 0,
        completions: 0,
        issued: 0,
        sent: 0,
        reminded: 0,
        redeemed: 0,
        revenueOre: 0,
        conversionRateFromIssued: 0,
        conversionRateFromCompletion: 0,
      };
      buckets.set(slug, b);
    }
    return b;
  }

  // Sørg for at quizer som hadde startere/fullføringer men ingen offers
  // fortsatt dukker opp i rapporten.
  for (const slug of startersByQuiz.keys()) bucket(slug);
  for (const [slug, n] of completionsByQuiz) {
    bucket(slug).completions = n;
  }

  for (const o of offers) {
    const b = bucket(o.quizSlug);
    b.issued += 1;
    if (o.emailStatus === "sent") b.sent += 1;
    if (o.reminderEmailStatus) b.reminded += 1;
    if (o.redeemedOrderId) {
      b.redeemed += 1;
      b.revenueOre += revenueByOfferId.get(o.id) ?? 0;
    }
  }

  for (const b of buckets.values()) {
    b.conversionRateFromIssued = b.issued > 0 ? b.redeemed / b.issued : 0;
    b.conversionRateFromCompletion = b.completions > 0 ? b.redeemed / b.completions : 0;
  }

  const totals: AggregateBucket = {
    starters: 0,
    completions: 0,
    issued: 0,
    sent: 0,
    reminded: 0,
    redeemed: 0,
    revenueOre: 0,
    conversionRateFromIssued: 0,
    conversionRateFromCompletion: 0,
  };
  for (const b of buckets.values()) {
    totals.starters += b.starters;
    totals.completions += b.completions;
    totals.issued += b.issued;
    totals.sent += b.sent;
    totals.reminded += b.reminded;
    totals.redeemed += b.redeemed;
    totals.revenueOre += b.revenueOre;
  }
  totals.conversionRateFromIssued = totals.issued > 0 ? totals.redeemed / totals.issued : 0;
  totals.conversionRateFromCompletion = totals.completions > 0 ? totals.redeemed / totals.completions : 0;

  const perQuiz = Array.from(buckets.entries())
    .map(([quizSlug, b]) => ({ quizSlug, ...b }))
    .sort((a, b) => b.issued - a.issued);

  return { totals, perQuiz };
}

async function loadAnswerCombinationBreakdown(args: {
  frontId: string | null;
  days: number;
  redeemedOnly: boolean;
}): Promise<Array<{ quizSlug: string; combo: string; offers: number; redeemed: number; conversionRate: number }>> {
  const since = new Date(Date.now() - args.days * 24 * 60 * 60 * 1000);
  const where = args.frontId
    ? and(
        gte(quizRecommendationOffers.createdAt, since),
        eq(quizRecommendationOffers.frontId, args.frontId),
        ...(args.redeemedOnly ? [isNotNull(quizRecommendationOffers.redeemedOrderId)] : []),
      )
    : and(
        gte(quizRecommendationOffers.createdAt, since),
        ...(args.redeemedOnly ? [isNotNull(quizRecommendationOffers.redeemedOrderId)] : []),
      );
  const rows = await db
    .select({
      quizSlug: quizRecommendationOffers.quizSlug,
      answerId: quizRecommendationOffers.answerId,
      redeemedOrderId: quizRecommendationOffers.redeemedOrderId,
    })
    .from(quizRecommendationOffers)
    .where(where);
  const answerIds = Array.from(new Set(rows.map((r) => r.answerId)));
  if (answerIds.length === 0) return [];
  const answerRows = await db
    .select({ id: quizAnswers.id, answers: quizAnswers.answers })
    .from(quizAnswers)
    .where(inArray(quizAnswers.id, answerIds));
  const answerById = new Map<string, unknown>(answerRows.map((a) => [a.id, a.answers]));
  const grouped = new Map<string, { offers: number; redeemed: number }>();
  for (const r of rows) {
    const ans = answerById.get(r.answerId);
    if (!Array.isArray(ans)) continue;
    const combo = ans
      .map((a) => {
        const obj = a as { questionId?: unknown; value?: unknown };
        return `${String(obj.questionId)}=${String(obj.value)}`;
      })
      .sort()
      .join("; ");
    const key = `${r.quizSlug} :: ${combo}`;
    let g = grouped.get(key);
    if (!g) {
      g = { offers: 0, redeemed: 0 };
      grouped.set(key, g);
    }
    g.offers += 1;
    if (r.redeemedOrderId) g.redeemed += 1;
  }
  return Array.from(grouped.entries())
    .map(([key, g]) => {
      const [quizSlug, combo] = key.split(" :: ");
      return {
        quizSlug,
        combo,
        offers: g.offers,
        redeemed: g.redeemed,
        conversionRate: g.offers > 0 ? g.redeemed / g.offers : 0,
      };
    })
    .sort((a, b) => b.redeemed - a.redeemed || b.offers - a.offers)
    .slice(0, 20);
}

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function registerQuizFunnelReportRoutes(app: Express): void {
  app.get("/api/admin/quiz-funnel", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureQuizRecommendationOffersTable();
      const { frontId, superadmin } = resolveScopedFrontId(req);

      // Feature-gating: rapporten skal ikke vise ikke-eksisterende data.
      // Hvis vi har en konkret frontId, sjekk om featuren er av — gi
      // 403 så UI-et kan vise et tydelig "Skru på funnel-featuren".
      if (frontId) {
        const enabled = await isFrontFeatureEnabled(frontId, "quiz_conversion_funnel");
        if (!enabled) {
          return res.status(403).json({ error: "feature_disabled", feature: "quiz_conversion_funnel" });
        }
      }

      const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
      await ensureQuizStartsTable();
      const { offers, startersByQuiz, completionsByQuiz, revenueByOfferId } = await loadFunnelData({ frontId, days });
      const { totals, perQuiz } = aggregate(offers, startersByQuiz, completionsByQuiz, revenueByOfferId);
      const topCombos = await loadAnswerCombinationBreakdown({ frontId, days, redeemedOnly: false });

      res.json({
        frontId,
        scope: superadmin ? "all" : "front",
        days,
        totals: { ...totals, revenueKr: totals.revenueOre / 100 },
        perQuiz: perQuiz.map((p) => ({ ...p, revenueKr: p.revenueOre / 100 })),
        topAnswerCombos: topCombos,
        recent: offers.slice(0, 50).map((r) => ({
          id: r.id,
          quizSlug: r.quizSlug,
          productSlug: r.productSlug,
          discountCode: r.discountCode,
          discountKind: r.discountKind,
          discountValue: r.discountValue,
          customerEmail: r.customerEmail,
          marketingConsent: r.marketingConsent,
          emailStatus: r.emailStatus,
          emailError: r.emailError,
          reminderEmailStatus: r.reminderEmailStatus,
          redeemedOrderId: r.redeemedOrderId,
          redeemedAt: r.redeemedAt,
          expiresAt: r.expiresAt,
          createdAt: r.createdAt,
          revenueOre: revenueByOfferId.get(r.id) ?? 0,
        })),
      });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/quiz-funnel feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get("/api/admin/quiz-funnel/export.csv", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureQuizRecommendationOffersTable();
      const { frontId } = resolveScopedFrontId(req);
      if (frontId) {
        const enabled = await isFrontFeatureEnabled(frontId, "quiz_conversion_funnel");
        if (!enabled) {
          return res.status(403).json({ error: "feature_disabled" });
        }
      }
      const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
      const { offers, revenueByOfferId } = await loadFunnelData({ frontId, days });
      const header = [
        "created_at", "quiz_slug", "product_slug", "discount_code",
        "discount_kind", "discount_value", "customer_email", "marketing_consent",
        "email_status", "reminder_email_status", "redeemed_order_id", "redeemed_at",
        "expires_at", "revenue_ore",
      ];
      const lines = [header.join(",")];
      for (const o of offers) {
        lines.push([
          o.createdAt instanceof Date ? o.createdAt.toISOString() : String(o.createdAt),
          o.quizSlug, o.productSlug, o.discountCode,
          o.discountKind, o.discountValue, o.customerEmail ?? "", o.marketingConsent ? "true" : "false",
          o.emailStatus, o.reminderEmailStatus ?? "", o.redeemedOrderId ?? "",
          o.redeemedAt ? (o.redeemedAt instanceof Date ? o.redeemedAt.toISOString() : String(o.redeemedAt)) : "",
          o.expiresAt instanceof Date ? o.expiresAt.toISOString() : String(o.expiresAt),
          revenueByOfferId.get(o.id) ?? 0,
        ].map(csvEscape).join(","));
      }
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="quiz-trakt-${days}d.csv"`);
      res.send(lines.join("\n"));
    } catch (err) {
      logger.error(TAG, "GET /api/admin/quiz-funnel/export.csv feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
