import { db } from "./db";
import { dropoutProfiles, pageViews, touchpoints, sessions, orders, abandonedCarts } from "@shared/schema";
import { eq, and, gte, isNull, sql, desc, inArray, not } from "drizzle-orm";

interface ConvertingProfile {
  avgPages: number;
  avgTimeMs: number;
  avgScrollDepth: number;
  commonPages: Map<string, number>;
  commonCategories: Map<string, number>;
  avgCtaClicks: number;
}

const CONTENT_CATEGORIES: Record<string, string[]> = {
  "ingredienser": ["/virkestoffer", "/teknologi", "/maksimal-opptak", "/ingredienser"],
  "kundehistorier": ["/historier"],
  "checkout": ["/bestill"],
  "reviews": ["/blogg"],
  "praktisk_info": ["/support", "/vilkar", "/angrerett-retur", "/faq", "/levering"],
  "vitenskap": ["/forskning", "/studier", "/klinisk"],
};

const FUNNEL_STAGES = ["landing", "product_view", "content_deep", "checkout_start", "checkout_form", "purchase"];

let cachedConvertingProfile: ConvertingProfile | null = null;
let cachedProfileUpdatedAt = 0;

function categorizeUrl(url: string): string[] {
  const categories: string[] = [];
  const path = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0].toLowerCase();
  for (const [category, patterns] of Object.entries(CONTENT_CATEGORIES)) {
    if (patterns.some(p => path.startsWith(p))) {
      categories.push(category);
    }
  }
  if (categories.length === 0 && path === "/") categories.push("hjem");
  if (categories.length === 0) categories.push("annet");
  return categories;
}

function determineFunnelStage(pages: string[], hasCheckoutVisit: boolean, hasFormInteraction: boolean): string {
  if (hasCheckoutVisit && hasFormInteraction) return "checkout_form";
  if (hasCheckoutVisit) return "checkout_start";
  const contentPages = pages.filter(p => {
    const path = p.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    return path !== "/" && !path.startsWith("/bestill");
  });
  if (contentPages.length >= 2) return "content_deep";
  if (contentPages.length >= 1) return "product_view";
  return "landing";
}

function classifyHypothesis(
  categoriesViewed: string[],
  pagesMissing: string[],
  scrollDepth: number,
  timeMs: number,
  ctaClicks: number,
  funnelStage: string,
  exitPage: string
): { category: string; confidence: number; reasoning: string; treatment: string } {
  const hasSocialProof = categoriesViewed.includes("kundehistorier") || categoriesViewed.includes("reviews");
  const hasIngredients = categoriesViewed.includes("ingredienser") || categoriesViewed.includes("vitenskap");
  const hasCheckout = categoriesViewed.includes("checkout");
  const hasPraktisk = categoriesViewed.includes("praktisk_info");
  const missingSocial = pagesMissing.some(p => p.includes("historier") || p.includes("blogg"));
  const missingIngredients = pagesMissing.some(p => p.includes("virkestoffer") || p.includes("teknologi"));

  if (hasCheckout && !hasSocialProof && (funnelStage === "checkout_start" || funnelStage === "checkout_form")) {
    return {
      category: "pris_usikkerhet",
      confidence: 0.78,
      reasoning: `Nådde ${funnelStage} men avhoppet. Ikke sett kundehistorier/reviews. Mulig prisusikkerhet.`,
      treatment: "retarget_pris_verdiberegning",
    };
  }

  if (hasIngredients && !hasSocialProof && missingSocial) {
    return {
      category: "resultat_tvil",
      confidence: 0.75,
      reasoning: `Utforsket ingredienser/vitenskap men ikke sett kundehistorier. Vet hva produktet inneholder, men tviler på at det virker.`,
      treatment: "retarget_resultat_historier",
    };
  }

  if (!hasIngredients && !hasSocialProof && scrollDepth < 50 && timeMs < 60000) {
    return {
      category: "troverdighet",
      confidence: 0.72,
      reasoning: `Kort besøk (${Math.round(timeMs / 1000)}s), lav scroll (${scrollDepth}%). Ikke dykket inn i innhold.`,
      treatment: "retarget_troverdighet_vitenskap",
    };
  }

  if (hasIngredients && hasSocialProof && !hasCheckout && missingSocial === false) {
    return {
      category: "sosial_bevis",
      confidence: 0.80,
      reasoning: `Lest om ingredienser og sett noen historier, men ikke besøkt checkout. Trenger sterkere sosial bevisføring.`,
      treatment: "retarget_sosial_bevis",
    };
  }

  if (hasPraktisk || exitPage.includes("vilkar") || exitPage.includes("angrerett") || exitPage.includes("support")) {
    return {
      category: "praktisk_info",
      confidence: 0.65,
      reasoning: `Besøkte praktisk info (${exitPage}). Usikkerhet om vilkår/levering/retur.`,
      treatment: "retarget_praktisk_faq",
    };
  }

  if (hasCheckout && hasSocialProof && hasIngredients) {
    return {
      category: "pris_usikkerhet",
      confidence: 0.70,
      reasoning: `Utforsket bredt (ingredienser + historier + checkout) men konverterte ikke. Pris kan være barrieren.`,
      treatment: "retarget_pris_sammenligning",
    };
  }

  return {
    category: "generell",
    confidence: 0.50,
    reasoning: `Generelt besøk uten klart mønster. Kategorier: [${categoriesViewed.join(", ")}]. Scroll: ${scrollDepth}%.`,
    treatment: "retarget_generell",
  };
}

export async function buildConvertingUserProfile(): Promise<ConvertingProfile> {
  if (cachedConvertingProfile && Date.now() - cachedProfileUpdatedAt < 24 * 60 * 60 * 1000) {
    return cachedConvertingProfile;
  }

  const convertedOrders = await db
    .select({ visitorId: orders.visitorId, sessionId: orders.sessionId })
    .from(orders)
    .where(and(
      eq(orders.status, "completed"),
      not(isNull(orders.visitorId))
    ))
    .orderBy(desc(orders.createdAt))
    .limit(100);

  const visitorIds = convertedOrders.map(o => o.visitorId).filter(Boolean) as string[];

  if (visitorIds.length === 0) {
    cachedConvertingProfile = {
      avgPages: 4, avgTimeMs: 180000, avgScrollDepth: 65,
      commonPages: new Map(), commonCategories: new Map(), avgCtaClicks: 2,
    };
    cachedProfileUpdatedAt = Date.now();
    return cachedConvertingProfile;
  }

  const pvRows = await db
    .select({ url: pageViews.url, visitorId: pageViews.visitorId })
    .from(pageViews)
    .where(inArray(pageViews.visitorId, visitorIds));

  const tpRows = await db
    .select({
      visitorId: touchpoints.visitorId,
      scrollMax: touchpoints.scrollDepthMax,
      timeMs: touchpoints.timeOnPageMs,
      ctaCount: touchpoints.ctaClickCount,
    })
    .from(touchpoints)
    .where(inArray(touchpoints.visitorId, visitorIds));

  const pageCount = new Map<string, number>();
  const categoryCount = new Map<string, number>();
  const visitorPageCounts = new Map<string, number>();

  for (const pv of pvRows) {
    const path = pv.url.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    pageCount.set(path, (pageCount.get(path) || 0) + 1);
    visitorPageCounts.set(pv.visitorId, (visitorPageCounts.get(pv.visitorId) || 0) + 1);
    for (const cat of categorizeUrl(pv.url)) {
      categoryCount.set(cat, (categoryCount.get(cat) || 0) + 1);
    }
  }

  let totalTime = 0, totalScroll = 0, totalCta = 0, tpCount = 0;
  for (const tp of tpRows) {
    totalTime += tp.timeMs || 0;
    totalScroll += tp.scrollMax || 0;
    totalCta += tp.ctaCount || 0;
    tpCount++;
  }

  const avgPages = visitorPageCounts.size > 0
    ? Array.from(visitorPageCounts.values()).reduce((a, b) => a + b, 0) / visitorPageCounts.size
    : 4;

  cachedConvertingProfile = {
    avgPages,
    avgTimeMs: tpCount > 0 ? totalTime / tpCount : 180000,
    avgScrollDepth: tpCount > 0 ? totalScroll / tpCount : 65,
    commonPages: pageCount,
    commonCategories: categoryCount,
    avgCtaClicks: tpCount > 0 ? totalCta / tpCount : 2,
  };
  cachedProfileUpdatedAt = Date.now();
  return cachedConvertingProfile;
}

export async function analyzeDropout(visitorId: string, sessionId: string | null): Promise<void> {
  const profile = await buildConvertingUserProfile();

  const pvFilter = sessionId
    ? and(eq(pageViews.visitorId, visitorId), eq(pageViews.sessionId, sessionId))
    : eq(pageViews.visitorId, visitorId);

  const pvRows = await db
    .select({ url: pageViews.url, createdAt: pageViews.createdAt })
    .from(pageViews)
    .where(pvFilter)
    .orderBy(pageViews.createdAt);

  const tpFilter = sessionId
    ? and(eq(touchpoints.visitorId, visitorId), eq(touchpoints.sessionId, sessionId))
    : eq(touchpoints.visitorId, visitorId);

  const tpRows = await db
    .select({
      scrollMax: touchpoints.scrollDepthMax,
      timeMs: touchpoints.timeOnPageMs,
      ctaClicks: touchpoints.ctaClicks,
      ctaCount: touchpoints.ctaClickCount,
      exitIntent: touchpoints.exitIntent,
      exitIntentCount: touchpoints.exitIntentCount,
      formInteractions: touchpoints.formInteractions,
      deviceType: touchpoints.deviceType,
    })
    .from(touchpoints)
    .where(tpFilter);

  const sessionFilter = sessionId
    ? eq(sessions.id, sessionId)
    : eq(sessions.visitorId, visitorId);

  const sessionRows = await db
    .select({ utmTerm: sessions.utmTerm, device: sessions.device })
    .from(sessions)
    .where(sessionFilter)
    .limit(1);

  const pagesVisited = pvRows.map(pv => pv.url.replace(/^https?:\/\/[^/]+/, "").split("?")[0]);
  const allCategories = new Set<string>();
  for (const url of pvRows.map(pv => pv.url)) {
    for (const cat of categorizeUrl(url)) {
      allCategories.add(cat);
    }
  }
  const categoriesViewed = Array.from(allCategories);

  let totalTimeMs = 0, maxScroll = 0, totalCta = 0, totalExitIntent = 0;
  let hasFormInteraction = false;
  let deviceType = "unknown";
  const ctaClicksList: string[] = [];

  for (const tp of tpRows) {
    totalTimeMs += tp.timeMs || 0;
    maxScroll = Math.max(maxScroll, tp.scrollMax || 0);
    totalCta += tp.ctaCount || 0;
    totalExitIntent += tp.exitIntentCount || 0;
    if (tp.formInteractions && tp.formInteractions > 0) hasFormInteraction = true;
    if (tp.deviceType) deviceType = tp.deviceType;
    if (tp.ctaClicks) {
      try {
        const parsed = JSON.parse(tp.ctaClicks);
        if (Array.isArray(parsed)) ctaClicksList.push(...parsed);
        else ctaClicksList.push(tp.ctaClicks);
      } catch { ctaClicksList.push(tp.ctaClicks); }
    }
  }

  const hasCheckoutVisit = pagesVisited.some(p => p.startsWith("/bestill"));
  const exitPage = pagesVisited.length > 0 ? pagesVisited[pagesVisited.length - 1] : "/";
  const funnelStage = determineFunnelStage(pagesVisited, hasCheckoutVisit, hasFormInteraction);

  const commonPagePaths = Array.from(profile.commonPages.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([path]) => path);

  const pagesMissing = commonPagePaths.filter(path => !pagesVisited.includes(path));

  const searchTerm = sessionRows[0]?.utmTerm || null;

  const hypothesis = classifyHypothesis(
    categoriesViewed, pagesMissing, maxScroll, totalTimeMs, totalCta, funnelStage, exitPage
  );

  await db.insert(dropoutProfiles).values({
    visitorId,
    sessionId,
    pagesVisited,
    pagesMissing,
    totalTimeMs,
    maxScrollDepth: maxScroll,
    ctaClicks: ctaClicksList,
    exitPage,
    exitIntentCount: totalExitIntent,
    searchTerm,
    deviceType,
    contentCategoriesViewed: categoriesViewed,
    funnelStageReached: funnelStage,
    hypothesisCategory: hypothesis.category,
    hypothesisConfidence: hypothesis.confidence,
    hypothesisReasoning: hypothesis.reasoning,
    recommendedTreatment: hypothesis.treatment,
  });
}

export async function batchAnalyzeDropouts(since: Date): Promise<number> {
  const qualifiedVisitors = await db.execute(sql`
    SELECT DISTINCT s.visitor_id, s.id as session_id
    FROM sessions s
    LEFT JOIN page_views pv ON pv.session_id = s.id
    LEFT JOIN touchpoints tp ON tp.session_id = s.id
    WHERE s.first_seen >= ${since}
      AND NOT EXISTS (
        SELECT 1 FROM orders o WHERE o.visitor_id = s.visitor_id AND o.status IN ('completed', 'processing', 'pending')
      )
      AND NOT EXISTS (
        SELECT 1 FROM dropout_profiles dp WHERE dp.visitor_id = s.visitor_id AND dp.session_id = s.id
      )
      AND (
        EXISTS (SELECT 1 FROM page_views pv2 WHERE pv2.session_id = s.id AND pv2.url ILIKE '%/bestill%')
        OR EXISTS (
          SELECT 1 FROM touchpoints tp2 WHERE tp2.session_id = s.id
            AND (tp2.exit_intent = true OR (tp2.scroll_depth_max > 50 AND tp2.time_on_page_ms > 60000))
        )
      )
    LIMIT 500
  `);

  let analyzed = 0;
  const rows = qualifiedVisitors.rows || qualifiedVisitors;

  for (const row of rows as any[]) {
    try {
      await analyzeDropout(row.visitor_id, row.session_id);
      analyzed++;
    } catch (err) {
      console.error(`[dropout-analyzer] Error analyzing visitor ${row.visitor_id}:`, err);
    }
  }

  console.log(`[dropout-analyzer] Batch analyzed ${analyzed} dropouts since ${since.toISOString()}`);
  return analyzed;
}

export async function closeHypothesisLoop(visitorId: string, orderId: string): Promise<void> {
  const profiles = await db
    .select()
    .from(dropoutProfiles)
    .where(and(
      eq(dropoutProfiles.visitorId, visitorId),
      eq(dropoutProfiles.converted, false)
    ))
    .orderBy(desc(dropoutProfiles.createdAt));

  if (profiles.length === 0) return;

  const order = await db
    .select({ utmSource: orders.utmSource, utmMedium: orders.utmMedium })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  let returnedVia = "organic";
  if (order[0]) {
    const src = order[0].utmSource?.toLowerCase() || "";
    const med = order[0].utmMedium?.toLowerCase() || "";
    if (src.includes("google")) returnedVia = "google_ad";
    else if (src.includes("facebook") || src.includes("meta") || src.includes("ig")) returnedVia = "meta_ad";
    else if (med.includes("email")) returnedVia = "email";
    else if (med.includes("sms")) returnedVia = "sms";
  }

  for (const profile of profiles) {
    const confirmed = profile.treatmentDelivered
      ? profile.hypothesisCategory === profile.treatmentDelivered.replace("retarget_", "").split("_")[0]
      : null;

    await db.update(dropoutProfiles)
      .set({
        converted: true,
        convertedAt: new Date(),
        convertedOrderId: orderId,
        returned: true,
        returnedAt: new Date(),
        returnedVia,
        hypothesisConfirmed: confirmed,
      })
      .where(eq(dropoutProfiles.id, profile.id));
  }

  console.log(`[dropout-analyzer] Closed hypothesis loop for visitor ${visitorId}, order ${orderId}`);
}

export async function recomputeHypothesisPerformance(): Promise<void> {
  const { hypothesisPerformance: hp } = await import("@shared/schema");

  const categories = ["sosial_bevis", "pris_usikkerhet", "troverdighet", "resultat_tvil", "praktisk_info", "generell"];

  for (const category of categories) {
    const stats = await db.execute(sql`
      SELECT
        COUNT(*) as total,
        COUNT(CASE WHEN treatment_delivered IS NOT NULL THEN 1 END) as delivered,
        COUNT(CASE WHEN returned = true THEN 1 END) as returned_count,
        COUNT(CASE WHEN converted = true THEN 1 END) as converted_count,
        COUNT(CASE WHEN hypothesis_confirmed = true THEN 1 END) as confirmed_count,
        AVG(CASE WHEN returned = true AND returned_at IS NOT NULL AND analyzed_at IS NOT NULL
          THEN EXTRACT(EPOCH FROM (returned_at - analyzed_at)) / 3600.0 END) as avg_return_hours
      FROM dropout_profiles
      WHERE hypothesis_category = ${category}
    `);

    const row = (stats.rows || stats)[0] as any;
    if (!row || row.total === 0) continue;

    const total = parseInt(row.total);
    const delivered = parseInt(row.delivered);
    const returnedCount = parseInt(row.returned_count);
    const convertedCount = parseInt(row.converted_count);
    const confirmedCount = parseInt(row.confirmed_count);

    const deviceStats = await db.execute(sql`
      SELECT device_type, COUNT(*) as cnt,
        COUNT(CASE WHEN converted = true THEN 1 END) as conv
      FROM dropout_profiles
      WHERE hypothesis_category = ${category} AND device_type IS NOT NULL
      GROUP BY device_type
    `);
    const byDevice: Record<string, { total: number; converted: number }> = {};
    for (const dr of (deviceStats.rows || deviceStats) as any[]) {
      byDevice[dr.device_type] = { total: parseInt(dr.cnt), converted: parseInt(dr.conv) };
    }

    const channelStats = await db.execute(sql`
      SELECT returned_via, COUNT(*) as cnt,
        COUNT(CASE WHEN converted = true THEN 1 END) as conv
      FROM dropout_profiles
      WHERE hypothesis_category = ${category} AND returned_via IS NOT NULL
      GROUP BY returned_via
    `);
    const byChannel: Record<string, { total: number; converted: number }> = {};
    for (const cr of (channelStats.rows || channelStats) as any[]) {
      byChannel[cr.returned_via] = { total: parseInt(cr.cnt), converted: parseInt(cr.conv) };
    }

    const bestTreatmentRow = await db.execute(sql`
      SELECT treatment_delivered, COUNT(CASE WHEN converted = true THEN 1 END)::float / NULLIF(COUNT(*), 0) as conv_rate,
        returned_via as platform
      FROM dropout_profiles
      WHERE hypothesis_category = ${category} AND treatment_delivered IS NOT NULL
      GROUP BY treatment_delivered, returned_via
      ORDER BY conv_rate DESC
      LIMIT 1
    `);
    const bt = ((bestTreatmentRow.rows || bestTreatmentRow) as any[])[0];

    const existing = await db
      .select()
      .from(hp)
      .where(and(eq(hp.hypothesisCategory, category), isNull(hp.clusterId)))
      .limit(1);

    const data = {
      hypothesisCategory: category,
      totalHypotheses: total,
      treatmentsDelivered: delivered,
      returned: returnedCount,
      converted: convertedCount,
      confirmed: confirmedCount,
      returnRate: delivered > 0 ? returnedCount / delivered : 0,
      conversionRate: delivered > 0 ? convertedCount / delivered : 0,
      confirmationRate: convertedCount > 0 ? confirmedCount / convertedCount : 0,
      avgTimeToReturnHours: row.avg_return_hours ? parseFloat(row.avg_return_hours) : null,
      bestTreatment: bt?.treatment_delivered || null,
      bestPlatform: bt?.platform || null,
      byDevice,
      byChannel,
      lastComputedAt: new Date(),
    };

    if (existing.length > 0) {
      await db.update(hp).set(data).where(eq(hp.id, existing[0].id));
    } else {
      await db.insert(hp).values(data);
    }
  }

  const clusterRows = await db.execute(sql`
    SELECT DISTINCT visitor_cluster FROM dropout_profiles WHERE visitor_cluster IS NOT NULL
  `);
  const clusterIds = ((clusterRows.rows || clusterRows) as any[]).map((r: any) => r.visitor_cluster);

  for (const clusterId of clusterIds) {
    for (const category of categories) {
      const stats = await db.execute(sql`
        SELECT
          COUNT(*) as total,
          COUNT(CASE WHEN treatment_delivered IS NOT NULL THEN 1 END) as delivered,
          COUNT(CASE WHEN returned = true THEN 1 END) as returned_count,
          COUNT(CASE WHEN converted = true THEN 1 END) as converted_count,
          COUNT(CASE WHEN hypothesis_confirmed = true THEN 1 END) as confirmed_count,
          AVG(CASE WHEN returned = true AND returned_at IS NOT NULL AND analyzed_at IS NOT NULL
            THEN EXTRACT(EPOCH FROM (returned_at - analyzed_at)) / 3600.0 END) as avg_return_hours
        FROM dropout_profiles
        WHERE hypothesis_category = ${category} AND visitor_cluster = ${clusterId}
      `);

      const row = (stats.rows || stats)[0] as any;
      if (!row || parseInt(row.total) === 0) continue;

      const total = parseInt(row.total);
      const delivered = parseInt(row.delivered);
      const returnedCount = parseInt(row.returned_count);
      const convertedCount = parseInt(row.converted_count);
      const confirmedCount = parseInt(row.confirmed_count);

      const btRow = await db.execute(sql`
        SELECT treatment_delivered, COUNT(CASE WHEN converted = true THEN 1 END)::float / NULLIF(COUNT(*), 0) as conv_rate,
          returned_via as platform
        FROM dropout_profiles
        WHERE hypothesis_category = ${category} AND visitor_cluster = ${clusterId} AND treatment_delivered IS NOT NULL
        GROUP BY treatment_delivered, returned_via
        ORDER BY conv_rate DESC
        LIMIT 1
      `);
      const bt = ((btRow.rows || btRow) as any[])[0];

      const existing = await db
        .select()
        .from(hp)
        .where(and(eq(hp.hypothesisCategory, category), eq(hp.clusterId, clusterId)))
        .limit(1);

      const data = {
        hypothesisCategory: category,
        clusterId,
        totalHypotheses: total,
        treatmentsDelivered: delivered,
        returned: returnedCount,
        converted: convertedCount,
        confirmed: confirmedCount,
        returnRate: delivered > 0 ? returnedCount / delivered : 0,
        conversionRate: delivered > 0 ? convertedCount / delivered : 0,
        confirmationRate: convertedCount > 0 ? confirmedCount / convertedCount : 0,
        avgTimeToReturnHours: row.avg_return_hours ? parseFloat(row.avg_return_hours) : null,
        bestTreatment: bt?.treatment_delivered || null,
        bestPlatform: bt?.platform || null,
        lastComputedAt: new Date(),
      };

      if (existing.length > 0) {
        await db.update(hp).set(data).where(eq(hp.id, existing[0].id));
      } else {
        await db.insert(hp).values(data);
      }
    }
  }

  console.log("[dropout-analyzer] Recomputed hypothesis performance (global + per cluster)");
}

export async function getRecommendedTreatment(
  category: string,
  _triggerPattern?: any,
  cluster?: number
): Promise<{ treatment: string; platform: string }> {
  const { hypothesisPerformance: hp } = await import("@shared/schema");

  const conditions = [eq(hp.hypothesisCategory, category)];
  if (cluster !== undefined) conditions.push(eq(hp.clusterId, cluster));

  const results = await db
    .select()
    .from(hp)
    .where(and(...conditions))
    .orderBy(desc(hp.conversionRate))
    .limit(1);

  if (results.length > 0 && results[0].bestTreatment) {
    return {
      treatment: results[0].bestTreatment,
      platform: results[0].bestPlatform || "both",
    };
  }

  const defaults: Record<string, { treatment: string; platform: string }> = {
    sosial_bevis: { treatment: "retarget_sosial_bevis", platform: "meta" },
    pris_usikkerhet: { treatment: "retarget_pris_verdiberegning", platform: "both" },
    troverdighet: { treatment: "retarget_troverdighet_vitenskap", platform: "google" },
    resultat_tvil: { treatment: "retarget_resultat_historier", platform: "meta" },
    praktisk_info: { treatment: "retarget_praktisk_faq", platform: "both" },
    generell: { treatment: "retarget_generell", platform: "both" },
  };

  return defaults[category] || defaults.generell;
}
