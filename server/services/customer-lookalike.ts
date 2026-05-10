// Task #1986 — Kunder K-4: Look-alike-segment via enkel feature-vektor
// + Euclidean nærmeste-nabo. Gjenbruker eksisterende kunde-features
// (RFM, total_orders, totalRevenue, healthScore, predictedClv12mOre,
// last_nps_score, country) i stedet for å trene en ny ML-modell.
// Returnerer topp N kunder utenfor seed-segmentet sortert etter
// nærhet (lavest distanse først).
import { db } from "../db";
import { sql } from "drizzle-orm";

interface FeatureVector {
  customerId: string;
  v: number[];
}

const FEATURE_KEYS = [
  "total_orders",
  "total_revenue",
  "rfm_recency",
  "rfm_frequency",
  "rfm_monetary",
  "health_score",
  "predicted_clv_12m_ore",
  "last_nps_score",
] as const;

async function loadFeatures(customerIds: string[] | null): Promise<FeatureVector[]> {
  const rows = customerIds && customerIds.length > 0
    ? (await db.execute(sql`
        SELECT id, total_orders, total_revenue, rfm_recency, rfm_frequency,
               rfm_monetary, health_score, predicted_clv_12m_ore, last_nps_score
        FROM customers WHERE id = ANY(${customerIds})
      `)).rows
    : (await db.execute(sql`
        SELECT id, total_orders, total_revenue, rfm_recency, rfm_frequency,
               rfm_monetary, health_score, predicted_clv_12m_ore, last_nps_score
        FROM customers
        WHERE total_orders IS NOT NULL AND total_orders >= 1
        LIMIT 50000
      `)).rows;

  return (rows as Array<any>).map((r) => ({
    customerId: r.id,
    v: FEATURE_KEYS.map((k) => Number(r[k] ?? 0)),
  }));
}

function computeNormalization(vectors: FeatureVector[]): { mean: number[]; std: number[] } {
  const n = FEATURE_KEYS.length;
  const mean = new Array(n).fill(0);
  const std = new Array(n).fill(0);
  if (vectors.length === 0) return { mean, std: std.map(() => 1) };
  for (const v of vectors) for (let i = 0; i < n; i++) mean[i] += v.v[i];
  for (let i = 0; i < n; i++) mean[i] /= vectors.length;
  for (const v of vectors) for (let i = 0; i < n; i++) std[i] += (v.v[i] - mean[i]) ** 2;
  for (let i = 0; i < n; i++) std[i] = Math.sqrt(std[i] / vectors.length) || 1;
  return { mean, std };
}

function normalize(v: number[], mean: number[], std: number[]): number[] {
  return v.map((x, i) => (x - mean[i]) / std[i]);
}

function distance(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

export interface LookalikeMatch {
  customerId: string;
  distance: number;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  rfmSegment: string | null;
  totalOrders: number | null;
  healthScore: number | null;
}

/**
 * Finn de N kundene som ligner mest på medlemmene i `seedCustomerIds`,
 * ekskludert eksisterende medlemmer.
 */
export async function findLookalikes(
  seedCustomerIds: string[],
  topN: number = 50,
): Promise<LookalikeMatch[]> {
  if (seedCustomerIds.length === 0) return [];

  const seedVecs = await loadFeatures(seedCustomerIds);
  if (seedVecs.length === 0) return [];

  const universeVecs = await loadFeatures(null);
  const seedSet = new Set(seedCustomerIds);
  const candidates = universeVecs.filter((v) => !seedSet.has(v.customerId));

  // Normaliser over hele universet (inkl. seed) for stabil skala.
  const { mean, std } = computeNormalization([...universeVecs, ...seedVecs]);

  // Centroid av seed.
  const seedNorm = seedVecs.map((s) => normalize(s.v, mean, std));
  const centroid = new Array(FEATURE_KEYS.length).fill(0);
  for (const sn of seedNorm) for (let i = 0; i < sn.length; i++) centroid[i] += sn[i];
  for (let i = 0; i < centroid.length; i++) centroid[i] /= Math.max(seedNorm.length, 1);

  const scored = candidates
    .map((c) => ({ id: c.customerId, d: distance(normalize(c.v, mean, std), centroid) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, topN);

  if (scored.length === 0) return [];

  const ids = scored.map((s) => s.id);
  const profileRows = (await db.execute(sql`
    SELECT id, email, first_name, last_name, rfm_segment, total_orders, health_score
    FROM customers WHERE id = ANY(${ids})
  `)).rows as Array<any>;
  const byId = new Map<string, any>();
  for (const r of profileRows) byId.set(r.id, r);

  return scored.map((s) => {
    const p = byId.get(s.id) ?? {};
    return {
      customerId: s.id,
      distance: Number(s.d.toFixed(4)),
      email: p.email ?? null,
      firstName: p.first_name ?? null,
      lastName: p.last_name ?? null,
      rfmSegment: p.rfm_segment ?? null,
      totalOrders: p.total_orders ?? null,
      healthScore: p.health_score ?? null,
    };
  });
}

export async function findLookalikesForSegment(segmentId: string, topN: number = 50): Promise<LookalikeMatch[]> {
  const memberRows = (await db.execute(sql`
    SELECT customer_id FROM audience_segment_members WHERE segment_id = ${segmentId}
  `)).rows as Array<{ customer_id: string }>;
  const seedIds = memberRows.map((r) => r.customer_id);
  return findLookalikes(seedIds, topN);
}
