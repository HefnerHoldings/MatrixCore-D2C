// Task #741 — Admin-API for import-fra-eksisterende-butikk-wizarden.
//
// Endepunkter (alle krever admin + at brukeren er "owner" av target-fronten,
// med superadmin-bypass):
//
//   POST /api/admin/store-import/test           — test creds
//   POST /api/admin/store-import/preview        — test + tellinger, lagrer
//                                                  midlertidige creds (30 min)
//   POST /api/admin/store-import/start          — opprett jobb (creds flyttes
//                                                  fra preview-cache til jobb)
//   GET  /api/admin/store-import/jobs?frontId=  — list jobber for front
//   GET  /api/admin/store-import/jobs/:id       — én jobb (progress)
//   POST /api/admin/store-import/jobs/:id/cancel
//   POST /api/admin/store-import/jobs/:id/retry — re-start failed jobb
//   POST /api/admin/store-import/jobs/:id/run   — manuelt trigge worker-pass
//                                                  (mest til diagnose; vanligvis
//                                                  kjører drift-jobben det)

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import * as svc from "../services/store-import";
import { getFrontUser } from "../storage/fronts";

const wooCredsSchema = z.object({
  baseUrl: z.string().url(),
  consumerKey: z.string().min(8),
  consumerSecret: z.string().min(8),
});

const shopifyCredsSchema = z.object({
  shopDomain: z.string().min(3),
  accessToken: z.string().min(10),
  apiVersion: z.string().regex(/^\d{4}-\d{2}$/).optional(),
});

const testBody = z.discriminatedUnion("platform", [
  z.object({ platform: z.literal("woocommerce"), creds: wooCredsSchema }),
  z.object({ platform: z.literal("shopify"), creds: shopifyCredsSchema }),
]);

const previewBody = z.object({
  frontId: z.string().min(1),
}).and(testBody);

const scopeSchema = z.object({
  products: z.boolean(),
  customers: z.boolean(),
  orders: z.boolean(),
  categories: z.boolean(),
});

const startBody = z.object({
  frontId: z.string().min(1),
  platform: z.enum(["woocommerce", "shopify"]),
  // Foretrukket: `cacheId` (returnert fra /preview) — stabil og ufølsom for
  // URL-normalisering. `sourceUrl` beholdes for bakoverkompatibilitet.
  // Minst én må være satt.
  cacheId: z.string().min(1).optional(),
  sourceUrl: z.string().min(1).optional(),
  scope: scopeSchema,
}).refine((d) => Boolean(d.cacheId || d.sourceUrl), {
  message: "Enten cacheId eller sourceUrl må oppgis",
  path: ["cacheId"],
});

/**
 * Ekstra autorisasjon på toppen av `requireAdmin`: brukeren må enten være
 * superadmin (frontId=null i session) ELLER ha role=owner på den targeted
 * fronten. Returnerer 403 ellers. Brukes som async-helper inni handlerne
 * fordi vi trenger frontId fra body/query.
 */
async function ensureFrontOwner(req: Request, res: Response, frontId: string): Promise<boolean> {
  const sessionRole = req.session.role;
  const sessionFrontId = req.session.frontId ?? null;
  // Superadmin uten frontId → bypass.
  if (sessionRole === "superadmin" && !sessionFrontId) return true;
  const userId = req.session.userId;
  if (!userId) {
    res.status(401).json({ error: "Ikke autorisert" });
    return false;
  }
  const grant = await getFrontUser(userId, frontId);
  if (!grant || grant.role !== "owner") {
    res.status(403).json({
      error: "Bare front-eieren (eller superadmin) kan starte/se import-jobber for denne fronten.",
    });
    return false;
  }
  return true;
}

export function registerStoreImportRoutes(app: Express): void {
  app.post(
    "/api/admin/store-import/test",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = testBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Ugyldig data" });
      }
      const result = await svc.testConnection(parsed.data);
      res.json(result);
    }),
  );

  app.post(
    "/api/admin/store-import/preview",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = previewBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Ugyldig data" });
      }
      const { frontId, ...creds } = parsed.data;
      if (!(await ensureFrontOwner(req, res, frontId))) return;
      try {
        const result = await svc.createPreview(frontId, creds);
        res.json({ ok: true, ...result });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(400).json({ ok: false, message: msg });
      }
    }),
  );

  app.post(
    "/api/admin/store-import/start",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = startBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Ugyldig data" });
      }
      if (!(await ensureFrontOwner(req, res, parsed.data.frontId))) return;
      try {
        const job = await svc.startImport({
          frontId: parsed.data.frontId,
          platform: parsed.data.platform,
          cacheId: parsed.data.cacheId,
          sourceUrl: parsed.data.sourceUrl,
          scope: parsed.data.scope,
          createdBy: req.session.userId ?? null,
        });
        res.status(201).json(job);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(400).json({ error: msg });
      }
    }),
  );

  app.get(
    "/api/admin/store-import/jobs",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = String(req.query.frontId ?? "").trim();
      if (!frontId) return res.status(400).json({ error: "frontId er påkrevd" });
      if (!(await ensureFrontOwner(req, res, frontId))) return;
      const limitRaw = Number(req.query.limit ?? 25);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 200)) : 25;
      res.json(await svc.listJobs(frontId, limit));
    }),
  );

  // Task #1090 — admin-side med oversikt over import-jobber på tvers av
  // alle fronter (krever superadmin uten frontId-binding). Driftsteamet
  // åpner /admin/matrixcore/store-imports for å se og styre alt fra ett
  // sted i stedet for å gå inn i hver front-wizard.
  app.get(
    "/api/admin/store-import/jobs/all",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const sessionRole = req.session.role;
      const sessionFrontId = req.session.frontId ?? null;
      if (!(sessionRole === "superadmin" && !sessionFrontId)) {
        return res.status(403).json({
          error: "Bare superadmin kan se import-jobber på tvers av fronter.",
        });
      }
      const statusRaw = String(req.query.status ?? "").trim();
      const allowedStatuses = ["pending", "running", "succeeded", "failed", "cancelled"];
      const status = allowedStatuses.includes(statusRaw)
        ? (statusRaw as "pending" | "running" | "succeeded" | "failed" | "cancelled")
        : undefined;
      const frontId = String(req.query.frontId ?? "").trim() || undefined;
      const search = String(req.query.search ?? "").trim() || undefined;
      const allowedSort = ["updatedAt", "createdAt", "status", "progress", "sourceUrl", "frontName"] as const;
      const sortRaw = String(req.query.sortBy ?? "").trim();
      const sortBy = (allowedSort as readonly string[]).includes(sortRaw)
        ? (sortRaw as typeof allowedSort[number])
        : undefined;
      const sortDir = String(req.query.sortDir ?? "").trim() === "asc" ? "asc" : "desc";
      const limitRaw = Number(req.query.limit ?? 25);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 200)) : 25;
      const offsetRaw = Number(req.query.offset ?? 0);
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      res.json(await svc.listAllJobs({ status, frontId, search, sortBy, sortDir, limit, offset }));
    }),
  );

  // Task #1100 — lett endepunkt som drift-konsoll/Jobber-siden poller for å
  // vise badge på "store-import.process-pending"-raden uten å hente alle
  // jobb-radene. Superadmin only.
  app.get(
    "/api/admin/store-import/failed-count",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const sessionRole = req.session.role;
      const sessionFrontId = req.session.frontId ?? null;
      if (!(sessionRole === "superadmin" && !sessionFrontId)) {
        return res.status(403).json({ error: "Bare superadmin." });
      }
      const hoursRaw = Number(req.query.hours ?? 24);
      const hours = Number.isFinite(hoursRaw) ? Math.max(1, Math.min(hoursRaw, 720)) : 24;
      const count = await svc.countRecentFailedJobs(hours);
      res.json({ count, hours });
    }),
  );

  app.get(
    "/api/admin/store-import/jobs/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const job = await svc.getJob(req.params.id);
      if (!job) return res.status(404).json({ error: "Jobb finnes ikke" });
      if (!(await ensureFrontOwner(req, res, job.frontId))) return;
      res.json(job);
    }),
  );

  app.post(
    "/api/admin/store-import/jobs/:id/cancel",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const existing = await svc.getJob(req.params.id);
      if (!existing) return res.status(404).json({ error: "Jobb finnes ikke" });
      if (!(await ensureFrontOwner(req, res, existing.frontId))) return;
      const updated = await svc.cancelJob(req.params.id);
      res.json(updated);
    }),
  );

  app.post(
    "/api/admin/store-import/jobs/:id/retry",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const existing = await svc.getJob(req.params.id);
      if (!existing) return res.status(404).json({ error: "Jobb finnes ikke" });
      if (!(await ensureFrontOwner(req, res, existing.frontId))) return;
      try {
        const updated = await svc.retryJob(req.params.id);
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  app.post(
    "/api/admin/store-import/jobs/:id/run",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const existing = await svc.getJob(req.params.id);
      if (!existing) return res.status(404).json({ error: "Jobb finnes ikke" });
      if (!(await ensureFrontOwner(req, res, existing.frontId))) return;
      // Trigger generelt worker-pass — det vil plukke opp denne (eller en
      // annen pending) jobb. Vi kjører den synkront slik at admin får
      // umiddelbar tilbakemelding fra UI, og returnerer den oppdaterte
      // jobb-raden så kontrakten matcher de andre /jobs/:id/* rutene.
      await svc.processPendingImportJobs();
      const updated = await svc.getJob(req.params.id);
      if (!updated) return res.status(404).json({ error: "Jobb finnes ikke" });
      res.json(updated);
    }),
  );
}
