import { db } from "./db";
import {
  pageViews, touchpoints, sessions, orders, dropoutProfiles,
  visitorClusters, mlModelVersions, hypothesisPerformance,
} from "@shared/schema";
import { eq, and, gte, sql, desc, not, isNull, inArray } from "drizzle-orm";

const FEATURE_NAMES = [
  "total_pages", "total_time_s", "max_scroll_depth", "avg_scroll_depth",
  "cta_click_count", "exit_intent_count", "form_interactions",
  "pages_before_checkout", "content_depth", "device_mobile",
  "traffic_source_paid", "visit_count", "time_of_day", "funnel_depth",
];

interface VisitorFeatures {
  visitorId: string;
  features: number[];
  converted: boolean;
}

interface ClusterResult {
  clusterId: number;
  name: string;
  centroid: number[];
  size: number;
  conversionRate: number;
  description: string;
}

let loadedModel: any = null;
let modelLoadedAt = 0;

function normalizeMinMax(values: number[]): { normalized: number[]; min: number; max: number } {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  return { normalized: values.map(v => (v - min) / range), min, max };
}

function buildFeatureScalers(allFeatures: number[][]): { mins: number[]; maxes: number[] } {
  const dims = allFeatures[0]?.length || 14;
  const mins = new Array(dims).fill(Infinity);
  const maxes = new Array(dims).fill(-Infinity);
  for (const f of allFeatures) {
    for (let i = 0; i < dims; i++) {
      if (f[i] < mins[i]) mins[i] = f[i];
      if (f[i] > maxes[i]) maxes[i] = f[i];
    }
  }
  return { mins, maxes };
}

function scaleFeatures(features: number[], mins: number[], maxes: number[]): number[] {
  return features.map((v, i) => {
    const range = maxes[i] - mins[i];
    return range > 0 ? (v - mins[i]) / range : 0;
  });
}

function categorizeContent(urls: string[]): Set<string> {
  const cats = new Set<string>();
  for (const url of urls) {
    const path = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0].toLowerCase();
    if (path.startsWith("/virkestoffer") || path.startsWith("/teknologi") || path.startsWith("/maksimal-opptak")) cats.add("ingredienser");
    else if (path.startsWith("/historier")) cats.add("kundehistorier");
    else if (path.startsWith("/bestill")) cats.add("checkout");
    else if (path.startsWith("/blogg")) cats.add("reviews");
    else if (path.startsWith("/support") || path.startsWith("/vilkar") || path.startsWith("/angrerett")) cats.add("praktisk");
    else if (path === "/") cats.add("hjem");
    else cats.add("annet");
  }
  return cats;
}

async function extractVisitorFeatures(since?: Date): Promise<VisitorFeatures[]> {
  const sinceDate = since || new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

  const visitorsRaw = await db.execute(sql`
    SELECT
      s.visitor_id,
      COUNT(DISTINCT pv.id) as page_count,
      SUM(COALESCE(tp.time_on_page_ms, 0)) as total_time_ms,
      MAX(COALESCE(tp.scroll_depth_max, 0)) as max_scroll,
      AVG(COALESCE(tp.scroll_depth_avg, 0)) as avg_scroll,
      SUM(COALESCE(tp.cta_click_count, 0)) as total_cta,
      SUM(COALESCE(tp.exit_intent_count, 0)) as total_exit_intent,
      SUM(COALESCE(tp.form_interactions, 0)) as total_form,
      MAX(CASE WHEN pv.url ILIKE '%/bestill%' THEN 1 ELSE 0 END) as visited_checkout,
      COUNT(DISTINCT s.id) as session_count,
      MAX(CASE WHEN s.utm_source IS NOT NULL AND s.utm_medium ILIKE '%cpc%' THEN 1 ELSE 0 END) as paid_traffic,
      MAX(CASE WHEN tp.device_type ILIKE '%mobile%' OR tp.device_type ILIKE '%phone%' THEN 1 ELSE 0 END) as is_mobile,
      EXTRACT(HOUR FROM MAX(s.first_seen)) as typical_hour,
      CASE WHEN EXISTS (SELECT 1 FROM orders o WHERE o.visitor_id = s.visitor_id AND o.status IN ('completed','processing')) THEN true ELSE false END as converted
    FROM sessions s
    LEFT JOIN page_views pv ON pv.session_id = s.id
    LEFT JOIN touchpoints tp ON tp.session_id = s.id
    WHERE s.first_seen >= ${sinceDate}
    GROUP BY s.visitor_id
    HAVING COUNT(DISTINCT pv.id) >= 2
    LIMIT 5000
  `);

  const rows = (visitorsRaw.rows || visitorsRaw) as any[];
  const results: VisitorFeatures[] = [];

  for (const row of rows) {
    const pvUrls = await db
      .select({ url: pageViews.url })
      .from(pageViews)
      .where(eq(pageViews.visitorId, row.visitor_id))
      .limit(50);

    const contentTypes = categorizeContent(pvUrls.map(p => p.url));
    const hasCheckout = contentTypes.has("checkout");

    let funnelDepth = 0;
    if (hasCheckout && parseInt(row.total_form) > 0) funnelDepth = 0.75;
    else if (hasCheckout) funnelDepth = 0.5;
    else if (contentTypes.size >= 2) funnelDepth = 0.35;
    else if (parseInt(row.page_count) > 1) funnelDepth = 0.2;
    if (row.converted) funnelDepth = 1.0;

    results.push({
      visitorId: row.visitor_id,
      features: [
        parseInt(row.page_count) || 0,
        (parseInt(row.total_time_ms) || 0) / 1000,
        parseInt(row.max_scroll) || 0,
        parseFloat(row.avg_scroll) || 0,
        parseInt(row.total_cta) || 0,
        parseInt(row.total_exit_intent) || 0,
        parseInt(row.total_form) || 0,
        hasCheckout ? parseInt(row.page_count) : 0,
        contentTypes.size,
        parseInt(row.is_mobile) || 0,
        parseInt(row.paid_traffic) || 0,
        parseInt(row.session_count) || 0,
        (parseFloat(row.typical_hour) || 12) / 24,
        funnelDepth,
      ],
      converted: !!row.converted,
    });
  }

  return results;
}

function generateClusterName(centroid: number[], clusterConversionRate: number): { name: string; description: string } {
  const [pages, time, maxScroll, _avgScroll, cta, exitIntent, _form, checkoutPages, contentDepth, mobile, paid, visits, timeOfDay, funnel] = centroid;

  const traits: string[] = [];

  if (mobile > 0.5) traits.push("Mobil");
  else traits.push("Desktop");

  if (contentDepth > 0.6) traits.push("forskere");
  else if (funnel > 0.5) traits.push("besluttere");
  else if (time > 0.5 && pages > 0.5) traits.push("surfere");
  else traits.push("besøkende");

  if (timeOfDay > 0.75 || timeOfDay < 0.25) traits.push("(kveld/natt)");
  else if (timeOfDay > 0.25 && timeOfDay < 0.5) traits.push("(morgen)");

  if (paid > 0.5) traits.push("via annonse");

  const name = traits.join("-");
  const convPct = (clusterConversionRate * 100).toFixed(1);

  const description = `${name}: Snitt ${(pages * 20).toFixed(0)} sider, ${(time * 600).toFixed(0)}s, ${(maxScroll * 100).toFixed(0)}% scroll, ${convPct}% konv.rate`;

  return { name, description };
}

export async function discoverVisitorClusters(): Promise<ClusterResult[]> {
  console.log("[prediction-engine] Starting cluster discovery...");

  const allVisitors = await extractVisitorFeatures();
  if (allVisitors.length < 20) {
    console.log("[prediction-engine] Not enough visitors for clustering, need ≥20");
    return [];
  }

  const rawFeatures = allVisitors.map(v => v.features);
  const { mins, maxes } = buildFeatureScalers(rawFeatures);
  const scaled = rawFeatures.map(f => scaleFeatures(f, mins, maxes));

  const { kmeans } = await import("ml-kmeans");

  let bestK = 4;
  let bestScore = -Infinity;

  for (let k = 3; k <= Math.min(8, Math.floor(allVisitors.length / 5)); k++) {
    try {
      const result = kmeans(scaled, k, { initialization: "kmeans++", maxIterations: 100 });
      const score = -result.centroids.reduce((sum, c, idx) => {
        const members = scaled.filter((_, i) => result.clusters[i] === idx);
        return sum + members.reduce((s, m) => s + m.reduce((ss, v, j) => ss + (v - c[j]) ** 2, 0), 0);
      }, 0) / scaled.length;
      if (score > bestScore) { bestScore = score; bestK = k; }
    } catch {}
  }

  const result = kmeans(scaled, bestK, { initialization: "kmeans++", maxIterations: 200 });
  const clusters: ClusterResult[] = [];

  await db.delete(visitorClusters);
  cachedClusters = null;

  for (let i = 0; i < bestK; i++) {
    const memberIndices = result.clusters.map((c: number, idx: number) => c === i ? idx : -1).filter((idx: number) => idx >= 0);
    const members = memberIndices.map((idx: number) => allVisitors[idx]);
    const convertedCount = members.filter((m: VisitorFeatures) => m.converted).length;
    const convRate = members.length > 0 ? convertedCount / members.length : 0;

    const { name, description } = generateClusterName(result.centroids[i], convRate);

    const clusterResult: ClusterResult = {
      clusterId: i,
      name,
      centroid: result.centroids[i],
      size: members.length,
      conversionRate: convRate,
      description,
    };
    clusters.push(clusterResult);

    await db.insert(visitorClusters).values({
      clusterId: i,
      clusterName: name,
      centroid: result.centroids[i],
      size: members.length,
      conversionRate: convRate,
      avgConversionProbability: 0,
      description,
    });

    for (const member of members) {
      await db.update(dropoutProfiles)
        .set({ visitorCluster: i })
        .where(eq(dropoutProfiles.visitorId, member.visitorId));
    }
  }

  console.log(`[prediction-engine] Discovered ${bestK} clusters from ${allVisitors.length} visitors`);
  return clusters;
}

export async function trainConversionModel(): Promise<{ accuracy: number; version: number }> {
  console.log("[prediction-engine] Training conversion model...");

  const allVisitors = await extractVisitorFeatures();
  const converted = allVisitors.filter(v => v.converted);
  const notConverted = allVisitors.filter(v => !v.converted);

  if (converted.length < 5 || notConverted.length < 5) {
    console.log("[prediction-engine] Not enough data for training (need ≥5 converted + ≥5 not)");
    return { accuracy: 0, version: 0 };
  }

  const balanced = [
    ...converted,
    ...notConverted.slice(0, Math.min(notConverted.length, converted.length * 3)),
  ];

  for (let i = balanced.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [balanced[i], balanced[j]] = [balanced[j], balanced[i]];
  }

  const splitIdx = Math.floor(balanced.length * 0.8);
  const train = balanced.slice(0, splitIdx);
  const test = balanced.slice(splitIdx);

  const rawFeatures = train.map(v => v.features);
  const { mins, maxes } = buildFeatureScalers(rawFeatures);

  const tf = await import("@tensorflow/tfjs");

  const model = tf.sequential();
  model.add(tf.layers.dense({ inputShape: [14], units: 64, activation: "relu" }));
  model.add(tf.layers.dropout({ rate: 0.3 }));
  model.add(tf.layers.dense({ units: 32, activation: "relu" }));
  model.add(tf.layers.dropout({ rate: 0.2 }));
  model.add(tf.layers.dense({ units: 1, activation: "sigmoid" }));

  model.compile({
    optimizer: tf.train.adam(0.001),
    loss: "binaryCrossentropy",
    metrics: ["accuracy"],
  });

  const trainX = tf.tensor2d(train.map(v => scaleFeatures(v.features, mins, maxes)));
  const trainY = tf.tensor2d(train.map(v => [v.converted ? 1 : 0]));

  await model.fit(trainX, trainY, {
    epochs: 50,
    batchSize: 32,
    validationSplit: 0.2,
    verbose: 0,
  });

  const testX = tf.tensor2d(test.map(v => scaleFeatures(v.features, mins, maxes)));
  const predictions = model.predict(testX) as any;
  const predArray = await predictions.data();

  let correct = 0;
  for (let i = 0; i < test.length; i++) {
    const predicted = predArray[i] > 0.5;
    if (predicted === test[i].converted) correct++;
  }
  const accuracy = correct / test.length;

  const featureImportance: Record<string, number> = {};
  const baselinePreds = await (model.predict(tf.tensor2d(test.map(v => scaleFeatures(v.features, mins, maxes)))) as any).data();
  const baselineMean = Array.from(baselinePreds as Float32Array).reduce((a: number, b: number) => a + b, 0) / test.length;

  for (let fi = 0; fi < 14; fi++) {
    const shuffled = test.map(v => {
      const f = [...scaleFeatures(v.features, mins, maxes)];
      f[fi] = Math.random();
      return f;
    });
    const shuffledPreds = await (model.predict(tf.tensor2d(shuffled)) as any).data();
    const shuffledMean = Array.from(shuffledPreds as Float32Array).reduce((a: number, b: number) => a + b, 0) / test.length;
    featureImportance[FEATURE_NAMES[fi]] = Math.abs(baselineMean - shuffledMean);
  }

  const totalImportance = Object.values(featureImportance).reduce((a, b) => a + b, 0) || 1;
  for (const key of Object.keys(featureImportance)) {
    featureImportance[key] = Math.round((featureImportance[key] / totalImportance) * 1000) / 10;
  }

  const existing = await db
    .select()
    .from(mlModelVersions)
    .where(and(eq(mlModelVersions.modelType, "conversion"), eq(mlModelVersions.active, true)))
    .limit(1);

  const newVersion = existing.length > 0 ? (existing[0].version + 1) : 1;

  if (existing.length > 0) {
    await db.update(mlModelVersions).set({ active: false }).where(eq(mlModelVersions.id, existing[0].id));
  }

  await db.insert(mlModelVersions).values({
    modelType: "conversion",
    version: newVersion,
    accuracy,
    samplesTrained: train.length,
    featureImportance,
    active: true,
  });

  loadedModel = { model, mins, maxes };
  modelLoadedAt = Date.now();

  try {
    const fs = await import("fs");
    if (!fs.existsSync("/tmp/conversion-model")) {
      fs.mkdirSync("/tmp/conversion-model", { recursive: true });
    }
    await model.save("file:///tmp/conversion-model");
    fs.writeFileSync("/tmp/conversion-model/meta.json", JSON.stringify({ mins, maxes }));
    console.log("[prediction-engine] Model saved to /tmp/conversion-model/");
  } catch (saveErr: any) {
    console.warn("[prediction-engine] Could not save model to disk:", saveErr.message);
  }

  trainX.dispose(); trainY.dispose(); testX.dispose(); predictions.dispose();

  console.log(`[prediction-engine] Model v${newVersion} trained. Accuracy: ${(accuracy * 100).toFixed(1)}%, samples: ${train.length}`);
  return { accuracy, version: newVersion };
}

export async function predictConversion(visitorFeatures: number[]): Promise<number> {
  if (!loadedModel || Date.now() - modelLoadedAt > 24 * 60 * 60 * 1000) {
    const existing = await db
      .select()
      .from(mlModelVersions)
      .where(and(eq(mlModelVersions.modelType, "conversion"), eq(mlModelVersions.active, true)))
      .limit(1);

    if (existing.length === 0 || !loadedModel) {
      return 0.5;
    }
  }

  if (!loadedModel) return 0.5;

  const tf = await import("@tensorflow/tfjs");
  const scaled = scaleFeatures(visitorFeatures, loadedModel.mins, loadedModel.maxes);
  const input = tf.tensor2d([scaled]);
  const prediction = loadedModel.model.predict(input) as any;
  const value = (await prediction.data())[0];
  input.dispose();
  prediction.dispose();

  return Math.round(value * 1000) / 1000;
}

export async function scoreVisitorRealtime(visitorId: string): Promise<{
  conversionProbability: number;
  clusterName: string | null;
  recommendedAction: string;
}> {
  const visitorData = await db.execute(sql`
    SELECT
      COUNT(DISTINCT pv.id) as page_count,
      SUM(COALESCE(tp.time_on_page_ms, 0)) as total_time_ms,
      MAX(COALESCE(tp.scroll_depth_max, 0)) as max_scroll,
      AVG(COALESCE(tp.scroll_depth_avg, 0)) as avg_scroll,
      SUM(COALESCE(tp.cta_click_count, 0)) as total_cta,
      SUM(COALESCE(tp.exit_intent_count, 0)) as total_exit_intent,
      SUM(COALESCE(tp.form_interactions, 0)) as total_form,
      MAX(CASE WHEN pv.url ILIKE '%/bestill%' THEN 1 ELSE 0 END) as visited_checkout,
      COUNT(DISTINCT s.id) as session_count,
      MAX(CASE WHEN s.utm_source IS NOT NULL AND s.utm_medium ILIKE '%cpc%' THEN 1 ELSE 0 END) as paid_traffic,
      MAX(CASE WHEN tp.device_type ILIKE '%mobile%' OR tp.device_type ILIKE '%phone%' THEN 1 ELSE 0 END) as is_mobile,
      EXTRACT(HOUR FROM NOW()) as current_hour
    FROM sessions s
    LEFT JOIN page_views pv ON pv.session_id = s.id
    LEFT JOIN touchpoints tp ON tp.session_id = s.id
    WHERE s.visitor_id = ${visitorId}
  `);

  const row = ((visitorData.rows || visitorData) as any[])[0];
  if (!row || parseInt(row.page_count) === 0) {
    return { conversionProbability: 0.5, clusterName: null, recommendedAction: "nothing" };
  }

  const pvUrls = await db
    .select({ url: pageViews.url })
    .from(pageViews)
    .where(eq(pageViews.visitorId, visitorId))
    .limit(50);

  const contentTypes = categorizeContent(pvUrls.map(p => p.url));
  const hasCheckout = contentTypes.has("checkout");

  let funnelDepth = 0;
  if (hasCheckout && parseInt(row.total_form) > 0) funnelDepth = 0.75;
  else if (hasCheckout) funnelDepth = 0.5;
  else if (contentTypes.size >= 2) funnelDepth = 0.35;
  else if (parseInt(row.page_count) > 1) funnelDepth = 0.2;

  const features = [
    parseInt(row.page_count) || 0,
    (parseInt(row.total_time_ms) || 0) / 1000,
    parseInt(row.max_scroll) || 0,
    parseFloat(row.avg_scroll) || 0,
    parseInt(row.total_cta) || 0,
    parseInt(row.total_exit_intent) || 0,
    parseInt(row.total_form) || 0,
    hasCheckout ? parseInt(row.page_count) : 0,
    contentTypes.size,
    parseInt(row.is_mobile) || 0,
    parseInt(row.paid_traffic) || 0,
    parseInt(row.session_count) || 0,
    (parseFloat(row.current_hour) || 12) / 24,
    funnelDepth,
  ];

  const probability = await predictConversion(features);

  const clusterInfo = await db
    .select({ visitorCluster: dropoutProfiles.visitorCluster })
    .from(dropoutProfiles)
    .where(eq(dropoutProfiles.visitorId, visitorId))
    .orderBy(desc(dropoutProfiles.createdAt))
    .limit(1);

  let clusterName: string | null = null;
  if (clusterInfo.length > 0 && clusterInfo[0].visitorCluster !== null) {
    const cluster = await db
      .select({ clusterName: visitorClusters.clusterName })
      .from(visitorClusters)
      .where(eq(visitorClusters.clusterId, clusterInfo[0].visitorCluster))
      .limit(1);
    if (cluster.length > 0) clusterName = cluster[0].clusterName;
  }

  let recommendedAction = "nothing";
  if (probability > 0.6) recommendedAction = "subtle_reminder";
  else if (probability > 0.3) recommendedAction = "show_chat";
  else if (probability > 0.15) recommendedAction = "highlight_reviews";
  else recommendedAction = "nothing";

  return { conversionProbability: probability, clusterName, recommendedAction };
}

export async function getOptimalTreatment(
  cluster: number | null,
  hypothesisCategory: string,
  conversionProbability: number
): Promise<{ treatment: string; platform: string; urgency: string; landingVariant: string }> {
  let urgency = "low";
  if (conversionProbability > 0.6) urgency = "mild";
  else if (conversionProbability > 0.3) urgency = "medium";
  else urgency = "high";

  const conditions = [eq(hypothesisPerformance.hypothesisCategory, hypothesisCategory)];
  if (cluster !== null) conditions.push(eq(hypothesisPerformance.clusterId, cluster));

  const bestPerf = await db
    .select()
    .from(hypothesisPerformance)
    .where(and(...conditions))
    .orderBy(desc(hypothesisPerformance.conversionRate))
    .limit(1);

  if (bestPerf.length > 0 && bestPerf[0].totalHypotheses! >= 20 && bestPerf[0].bestTreatment) {
    return {
      treatment: bestPerf[0].bestTreatment,
      platform: bestPerf[0].bestPlatform || "both",
      urgency,
      landingVariant: hypothesisCategory,
    };
  }

  const defaults: Record<string, { treatment: string; platform: string }> = {
    sosial_bevis: { treatment: "kundehistorier_og_anmeldelser", platform: "meta" },
    pris_usikkerhet: { treatment: "verdiberegning_11kr_dag", platform: "both" },
    troverdighet: { treatment: "vitenskap_og_forskning", platform: "google" },
    resultat_tvil: { treatment: "tidslinje_resultater", platform: "meta" },
    praktisk_info: { treatment: "faq_og_vilkaar", platform: "both" },
    generell: { treatment: "generell_retargeting", platform: "both" },
  };

  const d = defaults[hypothesisCategory] || defaults.generell;

  if (urgency === "high") {
    return { ...d, urgency, landingVariant: hypothesisCategory };
  }

  return { ...d, urgency, landingVariant: hypothesisCategory };
}

export async function getModelStatus(): Promise<{
  modelType: string;
  version: number;
  accuracy: number;
  samplesTrained: number;
  featureImportance: any;
  trainedAt: Date;
  isLoaded: boolean;
} | null> {
  const model = await db
    .select()
    .from(mlModelVersions)
    .where(and(eq(mlModelVersions.modelType, "conversion"), eq(mlModelVersions.active, true)))
    .limit(1);

  if (model.length === 0) return null;

  return {
    modelType: model[0].modelType,
    version: model[0].version,
    accuracy: model[0].accuracy || 0,
    samplesTrained: model[0].samplesTrained || 0,
    featureImportance: model[0].featureImportance,
    trainedAt: model[0].trainedAt,
    isLoaded: !!loadedModel,
  };
}

let cachedClusters: any[] | null = null;

export async function getAllClusters(): Promise<any[]> {
  if (cachedClusters && cachedClusters.length > 0) return cachedClusters;
  cachedClusters = await db.select().from(visitorClusters).orderBy(visitorClusters.clusterId);
  return cachedClusters;
}

export async function warmPredictionEngine(): Promise<void> {
  try {
    const tf = await import("@tensorflow/tfjs");
    const fs = await import("fs");

    if (fs.existsSync("/tmp/conversion-model/model.json")) {
      const model = await tf.loadLayersModel("file:///tmp/conversion-model/model.json");
      const metaPath = "/tmp/conversion-model/meta.json";
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
        loadedModel = { model, mins: meta.mins, maxes: meta.maxes };
        modelLoadedAt = Date.now();
        console.log("[prediction-engine] Model warm-up: loaded from /tmp/conversion-model/");
      } else {
        console.log("[prediction-engine] Model warm-up: model.json found but no meta.json, skipping");
      }
    } else {
      console.log("[prediction-engine] Model warm-up: no saved model found, will train on first scheduled run");
    }

    cachedClusters = await db.select().from(visitorClusters).orderBy(visitorClusters.clusterId);
    console.log(`[prediction-engine] Warm-up: loaded ${cachedClusters.length} clusters into cache`);
  } catch (error: any) {
    console.log(`[prediction-engine] Warm-up skipped: ${error.message}`);
  }
}
