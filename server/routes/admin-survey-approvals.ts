// Admin-API for godkjennings-køen for survey-tilbud.
//
//   GET   /api/admin/survey-approval-queue            → liste (filter på kind/status)
//   GET   /api/admin/survey-approval-queue/:id        → detalj + audit-log + UGC/intervju
//   POST  /api/admin/survey-approval-queue/:id/check  → toggle 1 av 3 hak
//   POST  /api/admin/survey-approval-queue/:id/approve → godkjenn (alle 3 må være satt)
//   POST  /api/admin/survey-approval-queue/:id/reject  → avvis (med begrunnelse)
//   POST  /api/admin/survey-approval-queue/:id/interview-status → oppdater intervju-status

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, inArray as inArrayList, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin, userCanAccessFront } from "../auth";
import {
  surveyApprovalQueue,
  surveyApprovalAudit,
  surveyOpenOffers,
  surveyUgcSubmissions,
  surveyInterviewIntents,
  surveys,
  SURVEY_INTERVIEW_STATUSES,
  SURVEY_REJECTION_REASONS,
  REJECTION_REASON_LABELS,
} from "@shared/schema";
import { sendCustomerPortalEmail } from "../email";
import { ensureSurveyOfferTables } from "../services/survey-offers-ensure";
import { logApprovalAudit } from "../services/survey-offers-service";
import { issueGiftCard } from "../services/gift-card-balance-service";
import { ObjectStorageService } from "../replit_integrations/object_storage/objectStorage";
import { setObjectAclPolicy } from "../replit_integrations/object_storage/objectAcl";

const TAG = "AdminSurveyApprovals";

interface SessionShape { isAdmin?: boolean; role?: string; frontId?: string | null; userId?: string }
function sessionOf(req: Request): SessionShape {
  return ((req as Request & { session?: SessionShape }).session ?? {}) as SessionShape;
}

const checkBody = z.object({
  field: z.enum(["quality", "representable", "relevant"]),
  value: z.boolean(),
});
const rejectBody = z.object({
  reason: z.enum(SURVEY_REJECTION_REASONS),
  comment: z.string().max(500).optional(),
});
const interviewStatusBody = z.object({
  status: z.enum(SURVEY_INTERVIEW_STATUSES),
});

async function loadOwnedRow(req: Request, res: Response, id: string) {
  const [row] = await db.select().from(surveyApprovalQueue).where(eq(surveyApprovalQueue.id, id)).limit(1);
  if (!row) {
    res.status(404).json({ error: "not_found" });
    return null;
  }
  if (!userCanAccessFront(req, row.frontId)) {
    res.status(403).json({ error: "forbidden" });
    return null;
  }
  return row;
}

export function registerAdminSurveyApprovalRoutes(app: Express): void {
  app.get("/api/admin/survey-approval-queue", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyOfferTables();
      const session = sessionOf(req);
      const kindFilter = typeof req.query.kind === "string" ? req.query.kind : null;
      const statusFilter = typeof req.query.status === "string" ? req.query.status : "pending";
      const filters = [eq(surveyApprovalQueue.status, statusFilter)];
      if (kindFilter && (kindFilter === "ugc" || kindFilter === "interview")) {
        filters.push(eq(surveyApprovalQueue.kind, kindFilter));
      }
      // Tab-filter: ugc-image / ugc-video / interview. UGC-rader bruker
      // `subjectId` mot survey_ugc_submissions, så vi etterfilterer i JS
      // for å holde SQL enkelt.
      const tabFilter = typeof req.query.tab === "string" ? req.query.tab : null;
      if (session.role !== "superadmin") {
        if (!session.frontId) {
          // Default-deny: en admin uten knyttet front får ikke se noen rader.
          return res.json({ rows: [], overSla: 0, reasons: REJECTION_REASON_LABELS });
        }
        filters.push(eq(surveyApprovalQueue.frontId, session.frontId));
      }
      let rows = await db
        .select()
        .from(surveyApprovalQueue)
        .where(and(...filters))
        .orderBy(asc(surveyApprovalQueue.slaDueAt))
        .limit(200);

      // Etterfilter for fanene: bilder/videoer/intervju.
      if (tabFilter === "interview") {
        rows = rows.filter((r) => r.kind === "interview");
      } else if (tabFilter === "image" || tabFilter === "video") {
        const ugcRows = rows.filter((r) => r.kind === "ugc");
        if (ugcRows.length > 0) {
          const subs = await db
            .select()
            .from(surveyUgcSubmissions)
            .where(inArrayList(surveyUgcSubmissions.id, ugcRows.map((r) => r.subjectId)));
          const kindMap = new Map(subs.map((s) => [s.id, s.kind]));
          rows = ugcRows.filter((r) => kindMap.get(r.subjectId) === tabFilter);
        } else {
          rows = [];
        }
      }

      const now = Date.now();
      const overSla = rows.filter((r) => new Date(r.slaDueAt).getTime() < now && r.status === "pending").length;
      res.json({ rows, overSla, reasons: REJECTION_REASON_LABELS });
    } catch (e) {
      logger.error(TAG, "list feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get("/api/admin/survey-approval-queue/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyOfferTables();
      const row = await loadOwnedRow(req, res, req.params.id);
      if (!row) return;
      const [offer] = await db.select().from(surveyOpenOffers).where(eq(surveyOpenOffers.id, row.offerId)).limit(1);
      let subject: unknown = null;
      if (row.kind === "ugc") {
        const [sub] = await db.select().from(surveyUgcSubmissions).where(eq(surveyUgcSubmissions.id, row.subjectId)).limit(1);
        subject = sub ?? null;
      } else if (row.kind === "interview") {
        const [sub] = await db.select().from(surveyInterviewIntents).where(eq(surveyInterviewIntents.id, row.subjectId)).limit(1);
        subject = sub ?? null;
      }
      const audit = await db
        .select()
        .from(surveyApprovalAudit)
        .where(eq(surveyApprovalAudit.queueId, row.id))
        .orderBy(desc(surveyApprovalAudit.createdAt))
        .limit(50);
      res.json({ row, offer: offer ?? null, subject, audit });
    } catch (e) {
      logger.error(TAG, "detail feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/survey-approval-queue/:id/check", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadOwnedRow(req, res, req.params.id);
      if (!row) return;
      if (row.status !== "pending") return res.status(409).json({ error: "ikke_pending" });
      const body = checkBody.parse(req.body);
      const session = sessionOf(req);
      const update: Record<string, unknown> = { updatedAt: new Date() };
      if (body.field === "quality") update.checkQuality = body.value;
      if (body.field === "representable") update.checkRepresentable = body.value;
      if (body.field === "relevant") update.checkRelevant = body.value;
      await db.update(surveyApprovalQueue).set(update).where(eq(surveyApprovalQueue.id, row.id));
      await logApprovalAudit({
        queueId: row.id,
        actorId: session.userId ?? null,
        actorName: null,
        action: body.value ? "check" : "uncheck",
        details: { field: body.field },
      });
      res.json({ ok: true });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "check feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/survey-approval-queue/:id/approve", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadOwnedRow(req, res, req.params.id);
      if (!row) return;
      if (row.status !== "pending") return res.status(409).json({ error: "ikke_pending" });
      if (!row.checkQuality || !row.checkRepresentable || !row.checkRelevant) {
        return res.status(400).json({ error: "alle_3_haker_kreves" });
      }
      const [offer] = await db.select().from(surveyOpenOffers).where(eq(surveyOpenOffers.id, row.offerId)).limit(1);
      if (!offer) return res.status(404).json({ error: "offer_missing" });

      const session = sessionOf(req);
      let issuedGiftCardId: string | null = null;

      if (row.kind === "ugc" && offer.rewardOre > 0) {
        try {
          const card = await issueGiftCard({
            amountOre: offer.rewardOre,
            customerId: offer.customerId ?? undefined,
            recipientEmail: offer.customerEmail ?? undefined,
            issueSource: "survey_ugc_approval",
            sourceId: row.id,
            issuedFrontId: row.frontId,
            frontScope: "global",
            performedBy: session.userId ?? null,
            note: `Survey UGC-godkjenning (${offer.offerType}) for tilbud ${offer.id}`,
          });
          issuedGiftCardId = card.id;
        } catch (err) {
          logger.error(TAG, "issueGiftCard feilet", { err: String(err), offerId: offer.id });
          return res.status(500).json({ error: "gavekort_feilet", detail: String(err) });
        }
      }

      await db
        .update(surveyApprovalQueue)
        .set({
          status: "approved",
          decidedAt: new Date(),
          decidedBy: session.userId ?? null,
          issuedGiftCardId,
          updatedAt: new Date(),
        })
        .where(eq(surveyApprovalQueue.id, row.id));

      // Reflekter beslutningen på selve tilbuds-raden også, slik at
      // kunde-portalen + reminder-dispatcheren ser riktig sluttstatus.
      await db
        .update(surveyOpenOffers)
        .set({ status: "approved" })
        .where(eq(surveyOpenOffers.id, offer.id));

      if (row.kind === "ugc") {
        const [submission] = await db
          .select()
          .from(surveyUgcSubmissions)
          .where(eq(surveyUgcSubmissions.id, row.subjectId))
          .limit(1);
        await db
          .update(surveyUgcSubmissions)
          .set({ moderationStatus: "approved" })
          .where(eq(surveyUgcSubmissions.id, row.subjectId));

        // Flipp ACL til public på godkjent UGC slik at marketing kan bruke
        // filen. Best-effort: feil i ACL-flippen blokkerer ikke godkjenningen.
        if (submission?.objectPath) {
          try {
            const storage = new ObjectStorageService();
            const file = await storage.getObjectEntityFile(submission.objectPath);
            await setObjectAclPolicy(file, { owner: "system", visibility: "public" });
          } catch (aclErr) {
            logger.warn(TAG, "ACL-flipp til public feilet", { err: String(aclErr), submissionId: row.subjectId });
          }
        }
      }

      await logApprovalAudit({
        queueId: row.id,
        actorId: session.userId ?? null,
        actorName: null,
        action: "approve",
        details: { issuedGiftCardId, rewardOre: offer.rewardOre },
      });

      // E-post til kunden om godkjenning + gavekort. Best-effort.
      if (offer.customerEmail) {
        try {
          const [survey] = await db.select().from(surveys).where(eq(surveys.id, offer.surveyId)).limit(1);
          await sendCustomerPortalEmail({
            to: offer.customerEmail,
            templateType: "survey_offer_approved",
            variables: {
              surveyTitle: survey?.title ?? "Royal Tan-undersøkelse",
              offerType: offer.offerType,
              rewardKr: String(Math.round(offer.rewardOre / 100)),
              giftCardId: issuedGiftCardId ?? "",
            },
          });
        } catch (e) {
          logger.warn(TAG, "approval email failed", { e: String(e) });
        }
      }

      res.json({ ok: true, issuedGiftCardId });
    } catch (e) {
      logger.error(TAG, "approve feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/survey-approval-queue/:id/reject", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadOwnedRow(req, res, req.params.id);
      if (!row) return;
      if (row.status !== "pending") return res.status(409).json({ error: "ikke_pending" });
      const body = rejectBody.parse(req.body);
      const session = sessionOf(req);
      const fullReason = body.comment ? `${body.reason}: ${body.comment}` : body.reason;
      await db
        .update(surveyApprovalQueue)
        .set({
          status: "rejected",
          rejectionReason: fullReason,
          decidedAt: new Date(),
          decidedBy: session.userId ?? null,
          updatedAt: new Date(),
        })
        .where(eq(surveyApprovalQueue.id, row.id));
      if (row.kind === "ugc") {
        await db
          .update(surveyUgcSubmissions)
          .set({ moderationStatus: "rejected" })
          .where(eq(surveyUgcSubmissions.id, row.subjectId));
      }
      await db
        .update(surveyOpenOffers)
        .set({ status: "rejected" })
        .where(eq(surveyOpenOffers.id, row.offerId));
      await logApprovalAudit({
        queueId: row.id,
        actorId: session.userId ?? null,
        actorName: null,
        action: "reject",
        details: { reason: body.reason, comment: body.comment ?? null },
      });
      const [offer] = await db.select().from(surveyOpenOffers).where(eq(surveyOpenOffers.id, row.offerId)).limit(1);
      if (offer?.customerEmail) {
        try {
          const [survey] = await db.select().from(surveys).where(eq(surveys.id, offer.surveyId)).limit(1);
          await sendCustomerPortalEmail({
            to: offer.customerEmail,
            templateType: "survey_offer_rejected",
            variables: {
              surveyTitle: survey?.title ?? "Royal Tan-undersøkelse",
              offerType: offer.offerType,
              reasonLabel: REJECTION_REASON_LABELS[body.reason],
              comment: body.comment ?? "",
            },
          });
        } catch (e) {
          logger.warn(TAG, "rejection email failed", { e: String(e) });
        }
      }
      res.json({ ok: true });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "reject feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/survey-approval-queue/:id/interview-status", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadOwnedRow(req, res, req.params.id);
      if (!row) return;
      if (row.kind !== "interview") return res.status(400).json({ error: "ikke_intervju" });
      const body = interviewStatusBody.parse(req.body);
      const session = sessionOf(req);
      await db
        .update(surveyInterviewIntents)
        .set({ status: body.status })
        .where(eq(surveyInterviewIntents.id, row.subjectId));
      await logApprovalAudit({
        queueId: row.id,
        actorId: session.userId ?? null,
        actorName: null,
        action: "interview_status",
        details: { status: body.status },
      });
      res.json({ ok: true });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "interview-status feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
