import { storage } from './storage';

type RFMSegment = 'champion' | 'loyal' | 'potential' | 'new' | 'at_risk' | 'hibernating' | 'lost';

interface RFMScores {
  recency: number;
  frequency: number;
  monetary: number;
  segment: RFMSegment;
}

function scoreRecency(daysSinceLastOrder: number): number {
  if (daysSinceLastOrder <= 7) return 5;
  if (daysSinceLastOrder <= 30) return 4;
  if (daysSinceLastOrder <= 90) return 3;
  if (daysSinceLastOrder <= 180) return 2;
  return 1;
}

function scoreFrequency(totalOrders: number): number {
  if (totalOrders >= 10) return 5;
  if (totalOrders >= 5) return 4;
  if (totalOrders >= 3) return 3;
  if (totalOrders >= 2) return 2;
  return 1;
}

function scoreMonetary(totalRevenue: number): number {
  const revenueNOK = totalRevenue / 100;
  if (revenueNOK >= 5000) return 5;
  if (revenueNOK >= 2000) return 4;
  if (revenueNOK >= 1000) return 3;
  if (revenueNOK >= 500) return 2;
  return 1;
}

function determineSegment(r: number, f: number, m: number): RFMSegment {
  const avg = (r + f + m) / 3;
  if (r >= 4 && f >= 4 && m >= 4) return 'champion';
  if (f >= 3 && m >= 3) return 'loyal';
  if (r >= 4 && f <= 2) return 'new';
  if (r >= 3 && avg >= 3) return 'potential';
  if (r <= 2 && f >= 3) return 'at_risk';
  if (r <= 2 && f <= 2 && avg <= 2) return 'lost';
  return 'hibernating';
}

export function computeRFM(customer: {
  totalOrders: number | null;
  totalRevenue: number | null;
  lastOrderAt: Date | string | null;
}): RFMScores {
  if (!customer.totalOrders || customer.totalOrders === 0) {
    return { recency: 1, frequency: 1, monetary: 1, segment: 'new' };
  }

  const now = new Date();
  const lastOrder = customer.lastOrderAt ? new Date(customer.lastOrderAt) : null;
  const daysSince = lastOrder ? Math.floor((now.getTime() - lastOrder.getTime()) / (1000 * 60 * 60 * 24)) : 999;

  const r = scoreRecency(daysSince);
  const f = scoreFrequency(customer.totalOrders || 0);
  const m = scoreMonetary(customer.totalRevenue || 0);
  const segment = determineSegment(r, f, m);

  return { recency: r, frequency: f, monetary: m, segment };
}

export async function recomputeAllRFM(): Promise<{ updated: number; errors: number }> {
  let updated = 0;
  let errors = 0;

  try {
    const customers = await storage.getCustomers({ limit: 10000 });

    const BATCH_SIZE = 50;
    for (let i = 0; i < customers.length; i += BATCH_SIZE) {
      const batch = customers.slice(i, i + BATCH_SIZE);
      const updates = batch.map(customer => {
        const rfm = computeRFM({
          totalOrders: customer.totalOrders,
          totalRevenue: customer.totalRevenue,
          lastOrderAt: customer.lastOrderAt,
        });
        return { id: customer.id, rfm };
      });

      const results = await Promise.allSettled(
        updates.map(u =>
          storage.updateCustomer(u.id, {
            rfmRecency: u.rfm.recency,
            rfmFrequency: u.rfm.frequency,
            rfmMonetary: u.rfm.monetary,
            rfmSegment: u.rfm.segment,
          })
        )
      );

      for (const r of results) {
        if (r.status === 'fulfilled') updated++;
        else errors++;
      }
    }
  } catch (error) {
    console.error('[RFM] Error during recomputation:', error);
  }

  console.log(`[RFM] Recomputed ${updated} customers, ${errors} errors`);
  return { updated, errors };
}
