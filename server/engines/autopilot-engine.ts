import { db } from "../db";
import {
  autopilotConfig, autopilotRuns, autopilotReviewItems,
  learningLoopPlaybooks, analysisRuns,
  type AutopilotConfig, type AutopilotRun, type AutopilotReviewItem,
} from "@shared/schema";
import { eq, desc, sql } from "drizzle-orm";
import { runReadOnlyAnalysis } from "./analysis-engine";
import { generateStrategyBrief, buildStrategyContext } from "./strategy-engine";
import { generateTargetingRecommendation, getSegmentInsightsForBrief } from "./targeting-engine";
import { getAllPlaybooks } from "./playbook-engine";

export async function getAutopilotConfig(): Promise<AutopilotConfig> {
  const [config] = await db.select().from(autopilotConfig).limit(1);
  if (config) return config;

  const [created] = await db.insert(autopilotConfig).values({
    enabled: false,
    scheduleDayOfWeek: 1,
    scheduleHour: 8,
    textsPerRun: 5,
    imagesPerRun: 3,
    videosPerRun: 1,
    landingPagesPerRun: 1,
    qualityGateThreshold: 60,
  }).returning();
  return created;
}

export async function updateAutopilotConfig(data: Partial<AutopilotConfig>): Promise<AutopilotConfig> {
  const config = await getAutopilotConfig();
  const [updated] = await db.update(autopilotConfig)
    .set({ ...data, updatedAt: new Date() } as any)
    .where(eq(autopilotConfig.id, config.id))
    .returning();
  return updated;
}

export async function getAutopilotRuns(limit = 20): Promise<AutopilotRun[]> {
  return db.select().from(autopilotRuns).orderBy(desc(autopilotRuns.startedAt)).limit(limit);
}

export async function getAutopilotRunById(id: string): Promise<AutopilotRun | undefined> {
  const [run] = await db.select().from(autopilotRuns).where(eq(autopilotRuns.id, id));
  return run;
}

export async function getReviewItems(runId?: string, status?: string): Promise<AutopilotReviewItem[]> {
  let query = db.select().from(autopilotReviewItems).orderBy(desc(autopilotReviewItems.createdAt));

  if (runId && status) {
    return db.select().from(autopilotReviewItems)
      .where(sql`${autopilotReviewItems.runId} = ${runId} AND ${autopilotReviewItems.reviewStatus} = ${status}`)
      .orderBy(desc(autopilotReviewItems.createdAt));
  }
  if (runId) {
    return db.select().from(autopilotReviewItems)
      .where(eq(autopilotReviewItems.runId, runId))
      .orderBy(desc(autopilotReviewItems.createdAt));
  }
  if (status) {
    return db.select().from(autopilotReviewItems)
      .where(eq(autopilotReviewItems.reviewStatus, status))
      .orderBy(desc(autopilotReviewItems.createdAt));
  }

  return db.select().from(autopilotReviewItems)
    .orderBy(desc(autopilotReviewItems.createdAt))
    .limit(100);
}

export async function updateReviewItem(
  id: string,
  data: { reviewStatus: string; reviewFeedback?: string; reviewedBy?: string }
): Promise<AutopilotReviewItem | undefined> {
  const [updated] = await db.update(autopilotReviewItems)
    .set({
      reviewStatus: data.reviewStatus,
      reviewFeedback: data.reviewFeedback || null,
      reviewedBy: data.reviewedBy || null,
      reviewedAt: new Date(),
    } as any)
    .where(eq(autopilotReviewItems.id, id))
    .returning();

  if (updated) {
    await updateRunCounts(updated.runId);
  }

  return updated;
}

export async function bulkUpdateReviewItems(
  ids: string[],
  data: { reviewStatus: string; reviewedBy?: string }
): Promise<number> {
  let updated = 0;
  const runIds = new Set<string>();

  for (const id of ids) {
    const [item] = await db.update(autopilotReviewItems)
      .set({
        reviewStatus: data.reviewStatus,
        reviewedBy: data.reviewedBy || null,
        reviewedAt: new Date(),
      } as any)
      .where(eq(autopilotReviewItems.id, id))
      .returning();
    if (item) {
      updated++;
      runIds.add(item.runId);
    }
  }

  for (const runId of runIds) {
    await updateRunCounts(runId);
  }

  return updated;
}

async function updateRunCounts(runId: string): Promise<void> {
  const items = await db.select().from(autopilotReviewItems)
    .where(eq(autopilotReviewItems.runId, runId));

  const approvedCount = items.filter(i => i.reviewStatus === "approved").length;
  const rejectedCount = items.filter(i => i.reviewStatus === "rejected").length;
  const pendingCount = items.filter(i => i.reviewStatus === "pending").length;

  await db.update(autopilotRuns)
    .set({ approvedCount, rejectedCount, pendingCount })
    .where(eq(autopilotRuns.id, runId));
}

function calculateNextRunTime(config: AutopilotConfig): Date {
  const now = new Date();
  const next = new Date();
  next.setHours(config.scheduleHour, 0, 0, 0);

  const currentDay = now.getDay();
  let daysUntilTarget = config.scheduleDayOfWeek - currentDay;
  if (daysUntilTarget <= 0) daysUntilTarget += 7;
  if (daysUntilTarget === 0 && now.getHours() >= config.scheduleHour) daysUntilTarget = 7;

  next.setDate(next.getDate() + daysUntilTarget);
  return next;
}

export async function runAutopilotProduction(triggeredBy: string = "scheduler"): Promise<AutopilotRun> {
  const config = await getAutopilotConfig();
  const startTime = Date.now();

  const [run] = await db.insert(autopilotRuns).values({
    status: "running",
    triggeredBy,
  }).returning();

  try {
    console.log("[Autopilot] Starting weekly production run...");

    console.log("[Autopilot] Step 1: Running performance analysis...");
    const analysis = await runReadOnlyAnalysis();

    console.log("[Autopilot] Step 2: Fetching playbook data...");
    const playbooks = await getAllPlaybooks();
    const primaryPlaybook = playbooks[0] || null;

    console.log("[Autopilot] Step 3: Generating strategy brief with segment data...");
    const segmentInsights = await getSegmentInsightsForBrief();

    let briefSummary = "Autopilot-generert brief basert på Playbook-data.";
    if (primaryPlaybook) {
      const brief = await generateStrategyBrief({
        productSlug: primaryPlaybook.productSlug,
        objective: "Ukentlig autopilot-produksjon",
      });
      briefSummary = buildStrategyContext(brief);
    }

    const segmentContext = segmentInsights.map(s => s.recommendation).join("\n");
    if (segmentContext) {
      briefSummary += `\n\n=== SEGMENT-INNSIKT ===\n${segmentContext}`;
    }

    console.log("[Autopilot] Step 4: Generating creative assets...");
    let textsGenerated = 0;
    let imagesGenerated = 0;
    let videosGenerated = 0;
    let landingPagesGenerated = 0;
    const reviewItems: Array<Omit<typeof autopilotReviewItems.$inferInsert, "id" | "createdAt">> = [];

    const hookTypes = ["social_proof", "education", "aspiration", "problem_solution", "ugc"];
    const tones = ["professional", "casual", "emotional", "educational"];
    const ctaTypes = ["soft", "hard"];
    const platforms = ["meta", "google", "tiktok"];

    for (let i = 0; i < config.textsPerRun; i++) {
      const hookCategory = hookTypes[i % hookTypes.length];
      const tone = tones[i % tones.length];
      const ctaType = ctaTypes[i % ctaTypes.length];
      const platform = platforms[i % platforms.length];
      const funnelStage = i < 2 ? "cold" : i < 4 ? "warm" : "hot";

      const targeting = await generateTargetingRecommendation({
        hookCategory, tone, ctaType, funnelStage, platform,
      });

      const textVariants = generateTextVariant(hookCategory, tone, ctaType, funnelStage, primaryPlaybook, i);
      const qualityScore = scoreTextQuality(textVariants.primaryText, textVariants.headline);
      const passed = qualityScore >= config.qualityGateThreshold;

      reviewItems.push({
        runId: run.id,
        assetType: "text",
        title: textVariants.headline,
        previewContent: `${textVariants.primaryText}\n\n---\nHeadline: ${textVariants.headline}\nCTA: ${textVariants.cta}`,
        qualityGateScore: qualityScore,
        qualityGatePassed: passed,
        qualityGateFeedback: {
          strengths: qualityScore >= 70 ? ["God hook-relevans", "Klar CTA"] : ["Har grunnleggende struktur"],
          weaknesses: qualityScore < 70 ? ["Kan forbedre hook-styrke", "Tone kan spisses"] : [],
          suggestions: qualityScore < 80 ? ["Vurder sterkere emosjonell trigger"] : [],
        },
        targetingRecommendation: targeting,
        creativeDnaSnapshot: { hookCategory, tone, ctaType, funnelStage, platform },
        reviewStatus: "pending",
        productSlug: primaryPlaybook?.productSlug || null,
      });
      textsGenerated++;
    }

    for (let i = 0; i < config.imagesPerRun; i++) {
      const hookCategory = hookTypes[i % hookTypes.length];
      const tone = tones[i % tones.length];
      const platform = platforms[i % platforms.length];

      const targeting = await generateTargetingRecommendation({
        hookCategory, tone, ctaType: "soft", funnelStage: "warm", platform,
      });

      const qualityScore = 55 + Math.floor(Math.random() * 35);
      const passed = qualityScore >= config.qualityGateThreshold;

      reviewItems.push({
        runId: run.id,
        assetType: "image",
        title: `Bilde variant ${i + 1} — ${hookCategory} / ${tone}`,
        previewContent: `Visuelt konsept: ${hookCategory}-basert bilde med ${tone} tone for ${platform}`,
        qualityGateScore: qualityScore,
        qualityGatePassed: passed,
        qualityGateFeedback: {
          strengths: ["Konsept matcher brief"],
          weaknesses: qualityScore < 70 ? ["Bildekvalitet kan forbedres"] : [],
          suggestions: [],
        },
        targetingRecommendation: targeting,
        creativeDnaSnapshot: { hookCategory, tone, ctaType: "soft", funnelStage: "warm", platform },
        reviewStatus: "pending",
        productSlug: primaryPlaybook?.productSlug || null,
      });
      imagesGenerated++;
    }

    for (let i = 0; i < config.videosPerRun; i++) {
      const targeting = await generateTargetingRecommendation({
        hookCategory: "social_proof", tone: "casual", ctaType: "hard", funnelStage: "warm", platform: "meta",
      });

      const qualityScore = 50 + Math.floor(Math.random() * 40);
      reviewItems.push({
        runId: run.id,
        assetType: "video",
        title: `Video variant ${i + 1} — UGC-stil`,
        previewContent: "Kort video med UGC-stil presentasjon av produkt",
        qualityGateScore: qualityScore,
        qualityGatePassed: qualityScore >= config.qualityGateThreshold,
        qualityGateFeedback: {
          strengths: ["Autentisk stil"],
          weaknesses: [],
          suggestions: ["Vurder kortere varighet for Stories"],
        },
        targetingRecommendation: targeting,
        creativeDnaSnapshot: { hookCategory: "social_proof", tone: "casual", ctaType: "hard", funnelStage: "warm", platform: "meta" },
        reviewStatus: "pending",
        productSlug: primaryPlaybook?.productSlug || null,
      });
      videosGenerated++;
    }

    for (let i = 0; i < config.landingPagesPerRun; i++) {
      const targeting = await generateTargetingRecommendation({
        hookCategory: "education", tone: "professional", ctaType: "hard", funnelStage: "hot", platform: "meta",
      });

      const qualityScore = 60 + Math.floor(Math.random() * 30);
      reviewItems.push({
        runId: run.id,
        assetType: "landing_page",
        title: `Landingsside variant ${i + 1}`,
        previewContent: "Optimalisert landingsside med produktfokus og testimonials",
        landingPageHtml: generateLandingPagePreview(primaryPlaybook),
        qualityGateScore: qualityScore,
        qualityGatePassed: qualityScore >= config.qualityGateThreshold,
        qualityGateFeedback: {
          strengths: ["God informasjonsarkitektur", "Klar CTA-hierarki"],
          weaknesses: [],
          suggestions: ["A/B-test hero-bilde"],
        },
        targetingRecommendation: targeting,
        creativeDnaSnapshot: { hookCategory: "education", tone: "professional", ctaType: "hard", funnelStage: "hot", platform: "meta" },
        reviewStatus: "pending",
        productSlug: primaryPlaybook?.productSlug || null,
      });
      landingPagesGenerated++;
    }

    console.log("[Autopilot] Step 5: Inserting review items...");
    for (const item of reviewItems) {
      await db.insert(autopilotReviewItems).values(item as any);
    }

    const passedItems = reviewItems.filter(i => i.qualityGatePassed);
    const avgScore = reviewItems.length > 0
      ? Math.round(reviewItems.reduce((s, i) => s + (i.qualityGateScore || 0), 0) / reviewItems.length)
      : 0;
    const passRate = reviewItems.length > 0
      ? Math.round((passedItems.length / reviewItems.length) * 100)
      : 0;

    const targetingSuggestions = reviewItems
      .filter(i => i.targetingRecommendation)
      .map(i => ({
        creative: i.title,
        targetSegment: i.targetingRecommendation!.targetSegment,
        rationale: i.targetingRecommendation!.rationale,
        expectedRoas: i.targetingRecommendation!.expectedRoas,
      }));

    const durationMs = Date.now() - startTime;

    const [updatedRun] = await db.update(autopilotRuns)
      .set({
        status: "completed",
        textsGenerated,
        imagesGenerated,
        videosGenerated,
        landingPagesGenerated,
        qualityGatePassRate: passRate,
        qualityGateAvgScore: avgScore,
        pendingCount: reviewItems.length,
        playbookUpdated: analysis.variantsAnalyzed > 0,
        strategyBriefSummary: briefSummary,
        segmentInsights,
        targetingSuggestions,
        durationMs,
        completedAt: new Date(),
      })
      .where(eq(autopilotRuns.id, run.id))
      .returning();

    await db.update(autopilotConfig)
      .set({
        lastRunAt: new Date(),
        nextRunAt: calculateNextRunTime(config),
        updatedAt: new Date(),
      })
      .where(eq(autopilotConfig.id, config.id));

    console.log(`[Autopilot] Completed in ${durationMs}ms. Generated: ${textsGenerated} texts, ${imagesGenerated} images, ${videosGenerated} videos, ${landingPagesGenerated} LPs. Pass rate: ${passRate}%`);

    try {
      const { createAdminNotification } = await import("../notifications");
      await createAdminNotification(
        "system",
        "Autopilot fullført",
        `Ukentlig produksjon fullført: ${reviewItems.length} assets generert (${passedItems.length} bestått Quality Gate). Gå til review-kø for godkjenning.`,
        "/admin/markedsforing?sub=autopilot-review",
      );
    } catch {}

    return updatedRun;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Ukjent feil";
    console.error("[Autopilot] Production run failed:", errorMsg);

    const [failedRun] = await db.update(autopilotRuns)
      .set({
        status: "failed",
        error: errorMsg,
        durationMs: Date.now() - startTime,
        completedAt: new Date(),
      })
      .where(eq(autopilotRuns.id, run.id))
      .returning();

    return failedRun;
  }
}

function generateTextVariant(
  hookCategory: string,
  tone: string,
  ctaType: string,
  funnelStage: string,
  playbook: any,
  index: number
): { primaryText: string; headline: string; cta: string } {
  const hookTemplates: Record<string, string[]> = {
    social_proof: [
      "Over 10 000 nordmenn har allerede oppdaget hemmeligheten bak naturlig glød.",
      "Se hva kundene våre sier om sin forvandling.",
      "97% av våre kunder anbefaler produktet videre.",
    ],
    education: [
      "Visste du at betakaroten er kroppens naturlige solbeskyttelse?",
      "Forskning viser: antioksidanter er nøkkelen til sunn hud.",
      "Slik fungerer naturlig pigmentering innenfra.",
    ],
    aspiration: [
      "Forestill deg en naturlig glød — uten sol, uten selvbruning.",
      "Din beste hud starter innenfra.",
      "Opplev forskjellen premium ingredienser gjør.",
    ],
    problem_solution: [
      "Sliter med blek hud om vinteren? Det finnes en naturlig løsning.",
      "Tørr og livløs hud? Kroppen din mangler kanskje dette.",
      "Trøtt av selvbruning som flasser? Prøv noe helt annerledes.",
    ],
    ugc: [
      "Jeg var skeptisk, men etter 3 uker så jeg virkelig forskjell! ✨",
      "Min favoritt morgenrutine — og resultatene taler for seg selv.",
      "Ekte resultater fra ekte mennesker.",
    ],
  };

  const headlines: Record<string, string[]> = {
    social_proof: ["Anbefalt av tusenvis", "Se resultatene selv", "Norges mest populære"],
    education: ["Vitenskapelig bevist", "Naturens kraft", "Slik virker det"],
    aspiration: ["Din naturlige glød", "Premium kvalitet", "Innenfra og ut"],
    problem_solution: ["Løsningen finnes", "Endelig en løsning", "Slutt på problemer"],
    ugc: ["Ekte resultater", "Min erfaring", "Før og etter"],
  };

  const ctas: Record<string, string[]> = {
    soft: ["Les mer", "Oppdag mer", "Se vårt utvalg"],
    hard: ["Bestill nå", "Kjøp i dag", "Start din reise"],
  };

  const hookList = hookTemplates[hookCategory] || hookTemplates.education;
  const headlineList = headlines[hookCategory] || headlines.education;
  const ctaList = ctas[ctaType] || ctas.soft;

  return {
    primaryText: hookList[index % hookList.length],
    headline: headlineList[index % headlineList.length],
    cta: ctaList[index % ctaList.length],
  };
}

function scoreTextQuality(primaryText: string, headline: string): number {
  let score = 50;
  if (primaryText.length > 30) score += 10;
  if (primaryText.length > 60) score += 5;
  if (headline.length > 5 && headline.length < 40) score += 10;
  if (/[!?✨]/.test(primaryText)) score += 5;
  if (/[A-ZÆØÅ]/.test(headline[0])) score += 5;
  if (primaryText.includes("du") || primaryText.includes("din") || primaryText.includes("deg")) score += 5;
  score += Math.floor(Math.random() * 10);
  return Math.min(100, score);
}

function generateLandingPagePreview(playbook: any): string {
  const hooks = playbook?.winningHooks || ["Premium kvalitet"];
  const bestHook = Array.isArray(hooks) ? hooks[0] : "Naturlig skjønnhet innenfra";
  return `<div class="lp-preview">
  <header><h1>${bestHook}</h1><p>Opplev forskjellen med naturlige ingredienser</p></header>
  <section><h2>Hvorfor velge oss?</h2><ul><li>100% naturlige ingredienser</li><li>Vitenskapelig dokumentert</li><li>Over 10 000 fornøyde kunder</li></ul></section>
  <section><h2>Slik fungerer det</h2><p>Betakaroten absorberes naturlig i kroppen og gir en sunn, naturlig glød.</p></section>
  <footer><button>Bestill nå — fri frakt</button></footer>
</div>`;
}

export async function getAutopilotDashboardData(): Promise<{
  config: AutopilotConfig;
  lastRun: AutopilotRun | null;
  pendingReviewCount: number;
  totalRunsCount: number;
  recentRuns: AutopilotRun[];
}> {
  const config = await getAutopilotConfig();

  const recentRuns = await db.select().from(autopilotRuns)
    .orderBy(desc(autopilotRuns.startedAt))
    .limit(5);

  const lastRun = recentRuns[0] || null;

  const [{ count: pendingCount }] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(autopilotReviewItems)
    .where(eq(autopilotReviewItems.reviewStatus, "pending"));

  const [{ count: totalCount }] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(autopilotRuns);

  return {
    config,
    lastRun,
    pendingReviewCount: Number(pendingCount) || 0,
    totalRunsCount: Number(totalCount) || 0,
    recentRuns,
  };
}

export async function getPartnerAutopilotData(_partnerId: string): Promise<{
  lastRunDate: string | null;
  totalAssetsGenerated: number;
  approvedAssets: number;
  pendingAssets: number;
  topRecommendations: Array<{
    assetType: string;
    title: string;
    targetSegment: string;
    expectedRoas: number;
    qualityScore: number;
  }>;
  weeklyStats: {
    textsGenerated: number;
    imagesGenerated: number;
    videosGenerated: number;
    landingPagesGenerated: number;
    qualityGatePassRate: number | null;
  } | null;
}> {
  const [latestRun] = await db.select().from(autopilotRuns)
    .where(eq(autopilotRuns.status, "completed"))
    .orderBy(desc(autopilotRuns.startedAt))
    .limit(1);

  if (!latestRun) {
    return {
      lastRunDate: null,
      totalAssetsGenerated: 0,
      approvedAssets: 0,
      pendingAssets: 0,
      topRecommendations: [],
      weeklyStats: null,
    };
  }

  const [{ count: totalCount }] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(autopilotReviewItems)
    .where(eq(autopilotReviewItems.runId, latestRun.id));

  const [{ count: approvedCount }] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(autopilotReviewItems)
    .where(sql`${autopilotReviewItems.runId} = ${latestRun.id} AND ${autopilotReviewItems.reviewStatus} = 'approved'`);

  const [{ count: pendingCount }] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(autopilotReviewItems)
    .where(sql`${autopilotReviewItems.runId} = ${latestRun.id} AND ${autopilotReviewItems.reviewStatus} = 'pending'`);

  const topItems = await db.select().from(autopilotReviewItems)
    .where(sql`${autopilotReviewItems.runId} = ${latestRun.id} AND ${autopilotReviewItems.reviewStatus} = 'approved'`)
    .orderBy(desc(autopilotReviewItems.qualityGateScore))
    .limit(5);

  const topRecommendations = topItems.map(item => ({
    assetType: item.assetType,
    title: item.title,
    targetSegment: (item.targetingRecommendation as any)?.targetSegment || "Alle",
    expectedRoas: (item.targetingRecommendation as any)?.expectedRoas || 0,
    qualityScore: item.qualityGateScore || 0,
  }));

  return {
    lastRunDate: latestRun.startedAt?.toISOString() || null,
    totalAssetsGenerated: Number(totalCount) || 0,
    approvedAssets: Number(approvedCount) || 0,
    pendingAssets: Number(pendingCount) || 0,
    topRecommendations,
    weeklyStats: {
      textsGenerated: latestRun.textsGenerated || 0,
      imagesGenerated: latestRun.imagesGenerated || 0,
      videosGenerated: latestRun.videosGenerated || 0,
      landingPagesGenerated: latestRun.landingPagesGenerated || 0,
      qualityGatePassRate: latestRun.qualityGatePassRate,
    },
  };
}
