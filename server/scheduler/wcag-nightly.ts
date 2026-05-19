// Task #2755 — Nattlig WCAG 2.2-skann pr. aktive front.
//
// Plukker alle aktive fronter med en publik URL og kjører ett axe-core-
// skann pr. front. Skannen sender soft-fail loggføring — én front som
// feiler skal ikke ta ned hele jobben. Tar kun n=10 fronter pr. tikk for
// å begrense Puppeteer-CPU-bruk; resten kommer i neste runde.

import { db } from "../db";
import { fronts, wcagScanRuns } from "@shared/schema";
import { eq } from "drizzle-orm";
import { runWcagScan } from "../services/compliance/wcag-scan";
import { maybeSendWcagAlert } from "../services/compliance/wcag-alert-email";
import { logger } from "../logger";

const TAG = "WcagNightly";

function pickFrontUrl(front: { domain: string | null; slug: string }): string | null {
  if (front.domain && front.domain.trim().length > 0) {
    return front.domain.startsWith("http") ? front.domain : `https://${front.domain}`;
  }
  return null;
}

export async function processWcagNightlyScan(): Promise<{ scanned: number; failed: number }> {
  let scanned = 0;
  let failed = 0;
  try {
    const rows = await db.select().from(fronts).where(eq(fronts.isActive, true)).limit(10);
    for (const f of rows) {
      const url = pickFrontUrl(f);
      if (!url) continue;
      const r = await runWcagScan(f.id, url, "scheduler");
      if (r.status === "failed") failed++;
      else scanned++;

      // Task #2781 — Trigge varslings-e-post hvis score eller kritiske
      // avvik er over terskelen. Throttling håndteres inne i
      // `maybeSendWcagAlert` (maks én e-post pr. front pr. uke).
      if (r.status === "completed") {
        try {
          const [row] = await db
            .select({
              criticalCount: wcagScanRuns.criticalCount,
              violationCount: wcagScanRuns.violationCount,
              findings: wcagScanRuns.findings,
            })
            .from(wcagScanRuns)
            .where(eq(wcagScanRuns.id, r.runId))
            .limit(1);
          if (row) {
            await maybeSendWcagAlert({
              runId: r.runId,
              frontId: f.id,
              url,
              score: r.score,
              criticalCount: row.criticalCount ?? 0,
              violationCount: row.violationCount ?? r.violationCount,
              findings: Array.isArray(row.findings) ? (row.findings as Array<Record<string, unknown>>) : [],
            });
          }
        } catch (err) {
          logger.warn(TAG, "Alert dispatch failed", { runId: r.runId, frontId: f.id, error: String(err) });
        }
      }
    }
    if (scanned > 0 || failed > 0) {
      logger.info(TAG, "Nightly WCAG scan", { scanned, failed });
    }
  } catch (err) {
    logger.error(TAG, "Nightly WCAG scan crashed", { error: String(err) });
  }
  return { scanned, failed };
}
