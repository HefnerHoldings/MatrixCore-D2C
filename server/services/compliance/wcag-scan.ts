// Task #2755 — WCAG 2.2 nattlig skann av fronter via Puppeteer + axe-core.
//
// Ett scan per aktiv front pr. natt. Bruker default Puppeteer-instansen i
// MatrixCORE (eksisterer allerede for SEO/screenshot-jobber). axe-core
// importeres dynamisk slik at deploy uten dev-dep aksept eres soft-fail.
//
// Resultat:
//   - Skriver én rad i `wcag_scan_runs` med violation-tellere og en
//     kappet liste over top 50 violations (id, impact, nodes-count, help).
//   - Score = 100 - (kritisk*8 + alvorlig*4 + moderat*2 + lett*1), clampet 0-100.
//
// Manuell trigger fra admin-UI via `runWcagScan(frontId, url, "admin")`.

import { db } from "../../db";
import { wcagScanRuns, fronts } from "@shared/schema";
import { eq } from "drizzle-orm";
import { logger } from "../../logger";

const TAG = "WcagScan";

type Impact = "minor" | "moderate" | "serious" | "critical";

interface AxeViolation {
  id: string;
  impact?: Impact | null;
  help?: string;
  helpUrl?: string;
  description?: string;
  nodes?: unknown[];
}

interface AxeResult {
  violations?: AxeViolation[];
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function calcScore(c: number, s: number, m: number, mi: number): number {
  return clamp(100 - (c * 8 + s * 4 + m * 2 + mi * 1), 0, 100);
}

async function loadAxeSource(): Promise<string | null> {
  try {
    // axe-core er optional — pakka kan lastes via require/path.
    const mod: unknown = await import("axe-core" as string);
    const source = (mod as { source?: string; default?: { source?: string } }).source
      ?? (mod as { default?: { source?: string } }).default?.source;
    if (typeof source === "string" && source.length > 0) return source;
  } catch {
    // fallthrough
  }
  try {
    // Fallback: les filen direkte fra node_modules (vil typisk virke
    // i Replit-miljøet selv om import-stilen feiler).
    const path = await import("path");
    const fs = await import("fs/promises");
    const resolved = require.resolve("axe-core/axe.min.js");
    return await fs.readFile(resolved, "utf8");
  } catch {
    return null;
  }
}

export interface WcagScanResult {
  runId: string;
  status: "completed" | "failed";
  score: number;
  violationCount: number;
  errorMessage?: string;
}

export async function runWcagScan(
  frontId: string,
  url: string,
  triggeredBy: "scheduler" | "admin" = "scheduler",
): Promise<WcagScanResult> {
  // Slå opp tenant for snapshot.
  let tenantId: string | null = null;
  try {
    const [f] = await db.select({
      tenantId: fronts.tenantId,
    }).from(fronts).where(eq(fronts.id, frontId)).limit(1);
    tenantId = f?.tenantId ?? null;
  } catch { /* fronts kan ha ulike kolonner — best-effort */ }

  const [run] = await db.insert(wcagScanRuns).values({
    frontId,
    tenantId,
    url,
    status: "running",
    triggeredBy,
  }).returning();

  try {
    const axeSource = await loadAxeSource();
    if (!axeSource) {
      throw new Error("axe-core ikke tilgjengelig (npm install axe-core)");
    }
    const puppeteer = (await import("puppeteer")).default;
    const browser = await puppeteer.launch({
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      headless: true,
    });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 800 });
      await page.goto(url, { waitUntil: "networkidle2", timeout: 30_000 });
      await page.evaluate(axeSource);
      const result = (await page.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (opts: unknown) => Promise<AxeResult> } }).axe;
        return axe.run({
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag22aa"] },
          resultTypes: ["violations"],
        });
      })) as AxeResult;

      const violations = Array.isArray(result.violations) ? result.violations : [];
      let critical = 0, serious = 0, moderate = 0, minor = 0;
      for (const v of violations) {
        switch (v.impact) {
          case "critical": critical++; break;
          case "serious": serious++; break;
          case "moderate": moderate++; break;
          case "minor": minor++; break;
          default: break;
        }
      }
      const score = calcScore(critical, serious, moderate, minor);
      const top = violations.slice(0, 50).map((v) => ({
        id: v.id,
        impact: v.impact ?? null,
        help: v.help ?? null,
        helpUrl: v.helpUrl ?? null,
        description: v.description ?? null,
        nodeCount: Array.isArray(v.nodes) ? v.nodes.length : 0,
      }));

      await db.update(wcagScanRuns).set({
        status: "completed",
        completedAt: new Date(),
        violationCount: violations.length,
        criticalCount: critical,
        seriousCount: serious,
        moderateCount: moderate,
        minorCount: minor,
        score,
        findings: top,
      }).where(eq(wcagScanRuns.id, run.id));

      logger.info(TAG, "Scan completed", { runId: run.id, frontId, url, score, violations: violations.length });
      return { runId: run.id, status: "completed", score, violationCount: violations.length };
    } finally {
      await browser.close().catch(() => undefined);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    await db.update(wcagScanRuns).set({
      status: "failed",
      completedAt: new Date(),
      errorMessage: message.slice(0, 1000),
    }).where(eq(wcagScanRuns.id, run.id));
    logger.warn(TAG, "Scan failed", { runId: run.id, frontId, url, error: message });
    return { runId: run.id, status: "failed", score: 0, violationCount: 0, errorMessage: message };
  }
}
