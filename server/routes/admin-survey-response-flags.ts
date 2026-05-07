// Admin-API for lest- og oppfølgings-status på fritekst-kommentarer
// (Task #875). Status persisteres i `survey_response_flags` slik at
// flaggene deles mellom redaktører og overlever sesjon/oppdatering.
//
//   GET  /api/admin/survey-response-flags?front=<frontId>|all
//   POST /api/admin/survey-response-flags
//        body: { responseId, frontId, status: "lest"|"oppfolging"|null }
//
// POST er idempotent: samme body to ganger gir samme slutt-tilstand.
// `status: null` (eller utelatt) fjerner et eksisterende flagg.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin, userCanAccessFront } from "../auth";
import {
  surveyResponseFlags,
  surveyResponseFlagAudit,
  SURVEY_RESPONSE_FLAG_STATUSES,
} from "@shared/schema";
import { ensureSurveyResponseFlagTables } from "../services/survey-response-flags-ensure";

const TAG = "AdminSurveyResponseFlags";

interface SessionShape {
  isAdmin?: boolean;
  role?: string;
  frontId?: string | null;
  userId?: string;
  username?: string;
}
function sessionOf(req: Request): SessionShape {
  return ((req as Request & { session?: SessionShape }).session ?? {}) as SessionShape;
}

const setBody = z.object({
  responseId: z.string().min(1).max(120),
  frontId: z.string().min(1).max(80),
  status: z.enum(SURVEY_RESPONSE_FLAG_STATUSES).nullable().optional(),
});

export function registerAdminSurveyResponseFlagRoutes(app: Express): void {
  app.get("/api/admin/survey-response-flags", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyResponseFlagTables();
      const session = sessionOf(req);
      const frontParam = typeof req.query.front === "string" ? req.query.front : "all";

      const filters = [];
      if (session.role !== "superadmin") {
        if (!session.frontId) {
          return res.json({ flags: {} });
        }
        filters.push(eq(surveyResponseFlags.frontId, session.frontId));
      } else if (frontParam && frontParam !== "all") {
        filters.push(eq(surveyResponseFlags.frontId, frontParam));
      }

      const rows = filters.length > 0
        ? await db.select().from(surveyResponseFlags).where(and(...filters))
        : await db.select().from(surveyResponseFlags);

      const flags: Record<string, { status: string; frontId: string; updatedAt: string; actorId: string | null; actorName: string | null }> = {};
      for (const r of rows) {
        flags[r.responseId] = {
          status: r.status,
          frontId: r.frontId,
          updatedAt: r.updatedAt.toISOString(),
          actorId: r.actorId ?? null,
          actorName: r.actorName ?? null,
        };
      }
      res.json({ flags });
    } catch (e) {
      logger.error(TAG, "list feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Audit-historikk for én kommentar. Brukes av popover-en i admin-UI-et
  // slik at redaktørene kan se hele set/clear-loggen for å unngå
  // dobbeltarbeid. Tilgangskontroll: ikke-superadmins kan kun lese audit
  // for sin egen front.
  app.get(
    "/api/admin/survey-response-flags/:responseId/audit",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        await ensureSurveyResponseFlagTables();
        const responseId = String(req.params.responseId ?? "").trim();
        if (!responseId || responseId.length > 120) {
          return res.status(400).json({ error: "invalid_response_id" });
        }

        const rows = await db
          .select()
          .from(surveyResponseFlagAudit)
          .where(eq(surveyResponseFlagAudit.responseId, responseId))
          .orderBy(asc(surveyResponseFlagAudit.createdAt));

        if (rows.length === 0) {
          // Ingen audit-rader: returnér tom liste, men håndhev fortsatt
          // tilgang ved å sjekke evt. eksisterende flag-rad sin frontId.
          const [flag] = await db
            .select()
            .from(surveyResponseFlags)
            .where(eq(surveyResponseFlags.responseId, responseId))
            .limit(1);
          if (flag && !userCanAccessFront(req, flag.frontId)) {
            return res.status(403).json({ error: "forbidden" });
          }
          return res.json({ entries: [] });
        }

        const ownerFrontId = rows[0].frontId;
        if (!userCanAccessFront(req, ownerFrontId)) {
          return res.status(403).json({ error: "forbidden" });
        }

        const entries = rows.map((r) => ({
          id: r.id,
          action: r.action,
          status: r.status ?? null,
          previousStatus: r.previousStatus ?? null,
          actorId: r.actorId ?? null,
          actorName: r.actorName ?? null,
          createdAt: r.createdAt.toISOString(),
        }));
        res.json({ entries });
      } catch (e) {
        logger.error(TAG, "audit feilet", { e: String(e) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post("/api/admin/survey-response-flags", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyResponseFlagTables();
      const body = setBody.parse(req.body);
      const session = sessionOf(req);

      const [existing] = await db
        .select()
        .from(surveyResponseFlags)
        .where(eq(surveyResponseFlags.responseId, body.responseId))
        .limit(1);

      // Tilgangskontroll: når raden finnes må vi sjekke mot
      // *eksisterende* frontId (ikke request-body), ellers kan en
      // admin på front A flagge en kommentar som tilhører front B
      // ved å sende inn sin egen frontId. Når raden ikke finnes
      // brukes body.frontId (det som skal opprettes).
      const ownerFrontId = existing?.frontId ?? body.frontId;
      if (!userCanAccessFront(req, ownerFrontId)) {
        return res.status(403).json({ error: "forbidden" });
      }
      // Forhindre front-reassignering på eksisterende rader.
      if (existing && existing.frontId !== body.frontId) {
        return res.status(409).json({ error: "front_mismatch" });
      }

      const desired = body.status ?? null;
      const previousStatus = existing?.status ?? null;
      const actorId = session.userId ?? null;
      const actorName = session.username ?? null;

      if (desired === null) {
        if (existing) {
          await db
            .delete(surveyResponseFlags)
            .where(
              and(
                eq(surveyResponseFlags.responseId, body.responseId),
                eq(surveyResponseFlags.frontId, ownerFrontId),
              ),
            );
        }
        // Logg kun når noe faktisk endret seg, for å unngå støy ved
        // idempotente kall.
        if (previousStatus !== null) {
          await db.insert(surveyResponseFlagAudit).values({
            responseId: body.responseId,
            frontId: ownerFrontId,
            actorId,
            actorName,
            action: "clear",
            status: null,
            previousStatus,
          });
        }
        return res.json({ ok: true, status: null });
      }

      if (existing) {
        if (existing.status === desired) {
          // Ingen endring — idempotent, ingen audit-rad.
          return res.json({ ok: true, status: desired, unchanged: true });
        }
        await db
          .update(surveyResponseFlags)
          .set({
            status: desired,
            actorId,
            actorName,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(surveyResponseFlags.responseId, body.responseId),
              eq(surveyResponseFlags.frontId, ownerFrontId),
            ),
          );
      } else {
        await db.insert(surveyResponseFlags).values({
          responseId: body.responseId,
          frontId: body.frontId,
          status: desired,
          actorId,
          actorName,
        });
      }

      await db.insert(surveyResponseFlagAudit).values({
        responseId: body.responseId,
        frontId: ownerFrontId,
        actorId,
        actorName,
        action: "set",
        status: desired,
        previousStatus,
      });

      res.json({ ok: true, status: desired });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "set feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
