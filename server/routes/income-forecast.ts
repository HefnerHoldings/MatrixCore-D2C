// Task #823 — Inntekts-prognose admin-API.
//
// GET  /api/admin/forecast/income?horizon=30|60|90 — siste snapshot
// POST /api/admin/forecast/income/regenerate?horizon=30|60|90 — bygg nytt
// GET  /api/admin/forecast/income/csv?horizon=30|60|90 — CSV-eksport
// POST /api/admin/forecast/income/email — send siste rapport som e-post
//
// Alle endepunkter krever admin-sesjon. Front-isolasjon styrt av
// session-frontId — partner-admin ser bare egen front.
import type { Express, NextFunction, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  HORIZONS,
  type Horizon,
  buildForecast,
  generateAiSummary,
  saveSnapshot,
  getLatestSnapshot,
  snapshotToCsv,
  escapeHtml,
  computeForecastAccuracy,
  listSnapshotHistory,
} from "../services/income-forecast";
import { sendGenericEmail } from "../email";

// Test-hook: tester kan overstyre `sendGenericEmail` for å fange opp
// argumentene (subject, html, ...) uten å sende ekte e-post via Resend.
// Default peker på den ekte funksjonen. Eksportert kun for test-bruk.
export const __testHooks: { sendGenericEmail: typeof sendGenericEmail } = { sendGenericEmail };
import { evaluateToggle } from "../services/feature-toggles";

const FEATURE_KEY = "income_forecast";

function isSuperadmin(req: Request): boolean {
  const role = (req.session as { role?: string } | undefined)?.role;
  return role === "superadmin";
}

/**
 * Velger frontId for forespørselen.
 * - Superadmin kan eksplisitt overstyre med `?front=<id>` (eller `null`/`system`
 *   for system-bredt snapshot). Uten parameter brukes egen session-front.
 * - Partner-admin er bundet til egen front og får 403 hvis de prøver å lese
 *   data fra en annen front.
 *
 * Returnerer { frontId, error? } — kalleren håndterer feilkoden.
 */
function resolveFrontId(req: Request): { frontId: string | null; error?: { status: number; body: { error: string } } } {
  const sess = (req.session as { frontId?: string } | undefined)?.frontId ?? null;
  const sessionFront = sess ?? req.front?.front?.id ?? null;
  const queryFront = typeof req.query.front === "string" ? req.query.front.trim() : null;

  if (!queryFront) return { frontId: sessionFront };

  // Superadmin: tillat alle verdier, inkludert eksplisitt "null" for system-snapshot.
  if (isSuperadmin(req)) {
    if (queryFront === "" || queryFront === "null" || queryFront === "system") {
      return { frontId: null };
    }
    return { frontId: queryFront };
  }

  // Partner-admin: må matche session-front, ellers 403.
  if (sessionFront && queryFront === sessionFront) return { frontId: sessionFront };
  return {
    frontId: sessionFront,
    error: { status: 403, body: { error: "Du har ikke tilgang til snapshot for en annen front." } },
  };
}

// Feature-gate: blokker både GET, POST, CSV og e-post hvis modulen er av.
// Returnerer 404 (skjuler eksistens) for ikke-superadmin, 403 med info for
// superadmin slik at de vet at modulen må aktiveres i Funksjoner-fanen.
async function requireIncomeForecastEnabled(req: Request, res: Response, next: NextFunction): Promise<void> {
  const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
  const evalResult = await evaluateToggle("admin_module", null, FEATURE_KEY, {
    userId,
    visitorId: userId,
    isSuperAdmin: isSuperadmin(req),
  });
  if (!evalResult.enabled) {
    if (isSuperadmin(req)) {
      res.status(403).json({
        error: "feature_disabled",
        feature: FEATURE_KEY,
        message: "Inntekts-prognose er deaktivert. Aktiver den i Funksjoner → MatrixCore → Inntekts-prognose.",
      });
    } else {
      res.status(404).json({ error: "not_found" });
    }
    return;
  }
  next();
}

function parseHorizon(input: unknown): Horizon {
  const n = Number(input);
  if (HORIZONS.includes(n as Horizon)) return n as Horizon;
  return 30;
}

function serialize(snapshot: ReturnType<typeof getLatestSnapshot> extends Promise<infer T> ? T : never) {
  if (!snapshot) return null;
  return {
    id: snapshot.id,
    frontId: snapshot.frontId,
    horizon: snapshot.horizon,
    generatedAt: snapshot.generatedAt,
    modelVersion: snapshot.modelVersion,
    historyDates: snapshot.historyDates,
    historyOneTime: snapshot.historyOneTime,
    historySubscription: snapshot.historySubscription,
    historyAdDriven: snapshot.historyAdDriven,
    forecastDates: snapshot.forecastDates,
    forecastP10: snapshot.forecastP10,
    forecastP50: snapshot.forecastP50,
    forecastP90: snapshot.forecastP90,
    forecastSubscription: snapshot.forecastSubscription,
    totals: {
      30: { p10: snapshot.total30P10, p50: snapshot.total30P50, p90: snapshot.total30P90 },
      60: { p10: snapshot.total60P10, p50: snapshot.total60P50, p90: snapshot.total60P90 },
      90: { p10: snapshot.total90P10, p50: snapshot.total90P50, p90: snapshot.total90P90 },
    },
    totalsSplit: snapshot.totalsSplit,
    confidencePercent: snapshot.confidencePercent,
    aiSummary: snapshot.aiSummary,
    aiProvider: snapshot.aiProvider,
    modelComparison: snapshot.modelComparison,
  };
}

const emailSchema = z.object({
  to: z.string().email(),
  horizon: z.union([z.literal(30), z.literal(60), z.literal(90)]).default(30),
});

export function registerIncomeForecastRoutes(app: Express): void {
  app.get("/api/admin/forecast/income", requireAdmin, requireIncomeForecastEnabled, async (req: Request, res: Response) => {
    try {
      const fr = resolveFrontId(req);
      if (fr.error) return res.status(fr.error.status).json(fr.error.body);
      const frontId = fr.frontId;
      const horizon = parseHorizon(req.query.horizon);
      const snap = await getLatestSnapshot(frontId, horizon);
      if (!snap) {
        return res.json({ snapshot: null, message: "Ingen prognose tilgjengelig ennå. Trykk 'Bygg på nytt' for å generere." });
      }
      res.json({ snapshot: serialize(snap) });
    } catch (err) {
      logger.error("income-forecast", "GET failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente inntekts-prognose" });
    }
  });

  app.post("/api/admin/forecast/income/regenerate", requireAdmin, requireIncomeForecastEnabled, async (req: Request, res: Response) => {
    try {
      const fr = resolveFrontId(req);
      if (fr.error) return res.status(fr.error.status).json(fr.error.body);
      const frontId = fr.frontId;
      const horizon = parseHorizon(req.query.horizon ?? req.body?.horizon);
      const data = await buildForecast(frontId, 90);
      const ai = await generateAiSummary(data);
      const horizonData = {
        ...data,
        horizon,
        forecastDates: data.forecastDates.slice(0, horizon),
        forecastP10: data.forecastP10.slice(0, horizon),
        forecastP50: data.forecastP50.slice(0, horizon),
        forecastP90: data.forecastP90.slice(0, horizon),
        forecastSubscription: data.forecastSubscription.slice(0, horizon),
      };
      const snap = await saveSnapshot(horizonData, ai);
      res.json({ snapshot: serialize(snap) });
    } catch (err) {
      logger.error("income-forecast", "regenerate failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke generere ny prognose" });
    }
  });

  app.get("/api/admin/forecast/income/csv", requireAdmin, requireIncomeForecastEnabled, async (req: Request, res: Response) => {
    try {
      const fr = resolveFrontId(req);
      if (fr.error) return res.status(fr.error.status).json(fr.error.body);
      const frontId = fr.frontId;
      const horizon = parseHorizon(req.query.horizon);
      const snap = await getLatestSnapshot(frontId, horizon);
      if (!snap) return res.status(404).json({ error: "Ingen snapshot å eksportere" });
      const csv = snapshotToCsv(snap);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="inntekts-prognose-${horizon}d-${snap.id}.csv"`);
      res.send(csv);
    } catch (err) {
      logger.error("income-forecast", "csv failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke eksportere CSV" });
    }
  });

  // Task #830 — treffsikkerhet: faktisk vs P10/P50/P90 for siste N dager.
  app.get("/api/admin/forecast/income/accuracy", requireAdmin, requireIncomeForecastEnabled, async (req: Request, res: Response) => {
    try {
      const fr = resolveFrontId(req);
      if (fr.error) return res.status(fr.error.status).json(fr.error.body);
      const frontId = fr.frontId;
      const days = Math.max(1, Math.min(90, Number(req.query.days) || 14));
      const accuracy = await computeForecastAccuracy(frontId, days);
      const considered = accuracy.filter((d) => d.status !== "no_forecast");
      const inside = considered.filter((d) => d.status === "inside").length;
      // Streak må være sammenhengende KALENDER-dager: både "inside" og
      // "no_forecast" bryter den (matcher checkForecastBandBreachAndAlert).
      const breachStreak = (() => {
        let s = 0;
        for (let i = accuracy.length - 1; i >= 0; i--) {
          const st = accuracy[i].status;
          if (st === "below" || st === "above") s++;
          else break;
        }
        return s;
      })();
      res.json({
        days,
        frontId,
        accuracy,
        summary: {
          total: considered.length,
          inside,
          insidePercent: considered.length > 0 ? Math.round((inside / considered.length) * 100) : 0,
          breachStreak,
        },
      });
    } catch (err) {
      logger.error("income-forecast", "accuracy failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke beregne treffsikkerhet" });
    }
  });

  // Task #830 — søkbar snapshot-historikk for admin/debug.
  app.get("/api/admin/forecast/income/history", requireAdmin, requireIncomeForecastEnabled, async (req: Request, res: Response) => {
    try {
      const fr = resolveFrontId(req);
      if (fr.error) return res.status(fr.error.status).json(fr.error.body);
      const frontId = fr.frontId;
      const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
      const horizonRaw = req.query.horizon ? Number(req.query.horizon) : null;
      const horizon = horizonRaw && HORIZONS.includes(horizonRaw as Horizon) ? (horizonRaw as Horizon) : null;
      const rows = await listSnapshotHistory(frontId, days, horizon);
      res.json({ days, frontId, horizon, snapshots: rows });
    } catch (err) {
      logger.error("income-forecast", "history failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente snapshot-historikk" });
    }
  });

  app.post("/api/admin/forecast/income/email", requireAdmin, requireIncomeForecastEnabled, async (req: Request, res: Response) => {
    try {
      const parsed = emailSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig forespørsel", details: parsed.error.format() });
      }
      const fr = resolveFrontId(req);
      if (fr.error) return res.status(fr.error.status).json(fr.error.body);
      const frontId = fr.frontId;
      const snap = await getLatestSnapshot(frontId, parsed.data.horizon);
      if (!snap) return res.status(404).json({ error: "Ingen snapshot å sende" });
      const ai = (snap.aiSummary ?? {}) as { headline?: string; risks?: Array<{ level: string; title: string; detail: string; source?: string | null }> };
      // ALL AI-derived tekst rømmes før interpolering — AI-output er ikke
      // tillitsverdig og kunne ellers smugle <script> eller HTML-attributter
      // inn i mottakerens innboks.
      const safeLevel = (l: string) => (["info", "warn", "crit"].includes(l) ? l : "info");
      const risksHtml = (ai.risks ?? [])
        .map((r) => `<li><strong>[${escapeHtml(safeLevel(r.level))}]</strong> ${escapeHtml(r.title ?? "")} — ${escapeHtml(r.detail ?? "")}</li>`)
        .join("");
      const html = `
        <h2>Inntekts-prognose ${snap.horizon} dager</h2>
        <p><strong>Forventet omsetning (P50):</strong> ${snap.total30P50} NOK (30d) · ${snap.total60P50} NOK (60d) · ${snap.total90P50} NOK (90d)</p>
        <p><strong>Konfidens:</strong> ${Math.round(snap.confidencePercent)}%</p>
        <h3>${escapeHtml(ai.headline ?? "AI-tolkning")}</h3>
        <ul>${risksHtml}</ul>
        <p>CSV vedlagt: hent den fra "Last ned CSV"-knappen i admin.</p>
      `;
      const result = await __testHooks.sendGenericEmail({
        to: parsed.data.to,
        subject: `Inntekts-prognose ${snap.horizon} dager`,
        html,
        type: "income_forecast_export",
        relatedEntityType: "income_forecast_snapshot",
        relatedEntityId: snap.id,
        frontId,
      });
      if (!result.ok) return res.status(502).json({ error: result.error ?? "E-post-sending feilet" });
      res.json({ ok: true, snapshotId: snap.id });
    } catch (err) {
      logger.error("income-forecast", "email failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke sende e-post" });
    }
  });
}
