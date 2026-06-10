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
  surveyResponses,
  surveyVersions,
  surveyInvitations,
  communicationLogs,
  users,
  SURVEY_INTERVIEW_STATUSES,
  SURVEY_REJECTION_REASONS,
  REJECTION_REASON_LABELS,
  SUPPORT_FOLLOWUP_RESOLUTION_REASONS,
  SUPPORT_FOLLOWUP_RESOLUTION_LABELS,
} from "@shared/schema";
import { sendCustomerPortalEmail, sendGenericEmail } from "../email";
import { sendGenericSms } from "../sms";
import { ensureSurveyOfferTables } from "../services/survey-offers-ensure";
import { logApprovalAudit } from "../services/survey-offers-service";
import { issueGiftCard } from "../services/gift-card-balance-service";
import { ObjectStorageService } from "../replit_integrations/object_storage/objectStorage";
import { setObjectAclPolicy } from "../replit_integrations/object_storage/objectAcl";
import { storage } from "../storage";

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

// Task #858 — body for support-svar og lukking av support-followup-rader.
// Allowlist for mal-baserte support-svar for å unngå at admin sender en
// vilkårlig mal (f.eks. faktura-mal) til kunden ved en feiltakelse.
// Fritekst-modus identifiseres ved at både subjectOverride og bodyOverride
// er satt — da hopper vi over template-allowlist-validering siden meldingen
// går via sendGenericEmail (ingen template-lookup).
const SUPPORT_REPLY_TEMPLATES = [
  "survey_followup_negative",
  "survey_thank_you_satisfaction",
  "portal_alert",
  "support_freeform_reply",
] as const;
// Task #884 — SMS-svar støttes som alternativ kanal til e-post i negativ-
// svar-køen. SMS bruker alltid fritekst (bodyOverride), ettersom vi ikke
// har et template-system for SMS som speiler e-postmalene. Mottakeren
// hentes fra survey_invitations.customer_phone, med offer.customer_phone
// som fallback.
const replyBody = z
  .object({
    channel: z.enum(["email", "sms"]).default("email"),
    templateType: z.string().min(1).max(120).default("survey_followup_negative"),
    variables: z.record(z.string(), z.string().max(2000)).default({}),
    subjectOverride: z.string().min(1).max(200).optional(),
    bodyOverride: z.string().min(1).max(8000).optional(),
    // Task #997 — idempotency-nøkkel for å unngå dobbel utsending når
    // support trykker «Prøv igjen» raskt flere ganger eller fra to faner.
    idempotencyKey: z.string().min(1).max(200).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.channel === "sms") {
      // SMS krever en faktisk meldingstekst.
      if (!val.bodyOverride || val.bodyOverride.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["bodyOverride"],
          message: "SMS-svar krever en meldingstekst (bodyOverride).",
        });
      }
      return;
    }
    const isFreeform = !!(val.bodyOverride && val.subjectOverride);
    if (!isFreeform && !SUPPORT_REPLY_TEMPLATES.includes(val.templateType as (typeof SUPPORT_REPLY_TEMPLATES)[number])) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["templateType"],
        message: `templateType må være én av: ${SUPPORT_REPLY_TEMPLATES.join(", ")}`,
      });
    }
  });
const resolveBody = z.object({
  reason: z.enum(SUPPORT_FOLLOWUP_RESOLUTION_REASONS),
  comment: z.string().max(500).optional(),
});

// Task #1574 — Lager menneske-vennlige etiketter på audit-handlinger
// (samme mønster som popover-en for survey-response-flags). Brukes både
// av list-endpointet (siste rad pr. kø-element) og av audit-popover-en.
const AUDIT_ACTION_LABELS: Record<string, string> = {
  check: "hakket av sjekk",
  uncheck: "fjernet hak",
  approve: "godkjente",
  reject: "avviste",
  resolve: "lukket sak",
  interview_status: "endret intervju-status",
  support_reply: "sendte svar",
  support_reply_deduplicated: "duplikat-svar avvist",
};
const CHECK_FIELD_LABELS: Record<string, string> = {
  quality: "Kvalitet",
  representable: "Representerbart",
  relevant: "Relevant",
};

interface EnrichedAuditEntry {
  id: string;
  queueId: string;
  action: string;
  actionLabel: string;
  field: string | null;
  fieldLabel: string | null;
  actorId: string | null;
  actorName: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

async function enrichAuditRows(
  rows: Array<{
    id: string;
    queueId: string;
    action: string;
    actorId: string | null;
    actorName: string | null;
    details: unknown;
    createdAt: Date;
  }>,
): Promise<EnrichedAuditEntry[]> {
  if (rows.length === 0) return [];
  const actorIds = Array.from(
    new Set(rows.map((r) => r.actorId).filter((v): v is string => !!v)),
  );
  const nameById = new Map<string, string>();
  if (actorIds.length > 0) {
    const userRows = await db
      .select({ id: users.id, displayName: users.displayName, email: users.email })
      .from(users)
      .where(inArrayList(users.id, actorIds));
    for (const u of userRows) {
      nameById.set(u.id, u.displayName || u.email || u.id);
    }
  }
  return rows.map((r) => {
    const details = (r.details ?? {}) as Record<string, unknown>;
    const field = typeof details.field === "string" ? details.field : null;
    const resolvedActor = (r.actorId && nameById.get(r.actorId)) || r.actorName || null;
    return {
      id: r.id,
      queueId: r.queueId,
      action: r.action,
      actionLabel: AUDIT_ACTION_LABELS[r.action] ?? r.action,
      field,
      fieldLabel: field ? CHECK_FIELD_LABELS[field] ?? field : null,
      actorId: r.actorId ?? null,
      actorName: resolvedActor,
      details,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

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
      if (kindFilter && (kindFilter === "ugc" || kindFilter === "interview" || kindFilter === "support_followup")) {
        filters.push(eq(surveyApprovalQueue.kind, kindFilter));
      }
      // Tab-filter: image / video / interview / support. UGC-rader bruker
      // `subjectId` mot survey_ugc_submissions, så vi etterfilterer i JS
      // for å holde SQL enkelt.
      const tabFilter = typeof req.query.tab === "string" ? req.query.tab : null;
      // Task #1603 — assignee-filter for support-køen: `unassigned` viser
      // rader uten ack ennå; `me` viser rader tatt av innlogget admin.
      // Filteret brukes kun for support_followup-fanen (UGC/intervju har
      // ikke ack-felter i samme forstand).
      const assigneeFilter =
        typeof req.query.assignee === "string" && (req.query.assignee === "unassigned" || req.query.assignee === "me")
          ? (req.query.assignee as "unassigned" | "me")
          : null;
      if (session.role !== "superadmin") {
        if (!session.frontId) {
          // Default-deny: en admin uten knyttet front får ikke se noen rader.
          return res.json({
            rows: [],
            overSla: 0,
            reasons: REJECTION_REASON_LABELS,
            supportResolutions: SUPPORT_FOLLOWUP_RESOLUTION_LABELS,
          });
        }
        filters.push(eq(surveyApprovalQueue.frontId, session.frontId));
      }
      let rows = await db
        .select()
        .from(surveyApprovalQueue)
        .where(and(...filters))
        .orderBy(asc(surveyApprovalQueue.slaDueAt))
        .limit(200);

      // Etterfilter for fanene: bilder/videoer/intervju/support.
      if (tabFilter === "interview") {
        rows = rows.filter((r) => r.kind === "interview");
      } else if (tabFilter === "support") {
        // Task #858 — egen fane for negativ-svar-køen (support_followup).
        rows = rows.filter((r) => r.kind === "support_followup");
        if (assigneeFilter === "unassigned") {
          rows = rows.filter((r) => !r.acknowledgedBy);
        } else if (assigneeFilter === "me") {
          const me = session.userId ?? null;
          rows = rows.filter((r) => me && r.acknowledgedBy === me);
        }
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

      // Task #1574 — hent siste audit-rad pr. kø-element slik at hver
      // listerad kan vise "Kvalitet hakket av Anne · 14:22". Vi henter
      // alle audit-rader for ID-ene i ett kall og dedupliserer i JS.
      const lastAuditByQueueId: Record<string, EnrichedAuditEntry> = {};
      if (rows.length > 0) {
        const queueIds = rows.map((r) => r.id);
        const auditRows = await db
          .select()
          .from(surveyApprovalAudit)
          .where(inArrayList(surveyApprovalAudit.queueId, queueIds))
          .orderBy(desc(surveyApprovalAudit.createdAt));
        const seen = new Set<string>();
        const latest: typeof auditRows = [];
        for (const r of auditRows) {
          if (seen.has(r.queueId)) continue;
          seen.add(r.queueId);
          latest.push(r);
        }
        const enriched = await enrichAuditRows(latest);
        for (const e of enriched) lastAuditByQueueId[e.queueId] = e;
      }
      const rowsWithAudit = rows.map((r) => ({
        ...r,
        lastAudit: lastAuditByQueueId[r.id] ?? null,
      }));
      res.json({
        rows: rowsWithAudit,
        overSla,
        reasons: REJECTION_REASON_LABELS,
        supportResolutions: SUPPORT_FOLLOWUP_RESOLUTION_LABELS,
      });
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
      const [offer] = row.offerId
        ? await db.select().from(surveyOpenOffers).where(eq(surveyOpenOffers.id, row.offerId)).limit(1)
        : [undefined as never];
      let subject: unknown = null;
      // Task #858 — for support_followup-rader peker subjectId på en
      // survey_responses-rad. Vi laster hele svaret + spørsmåls-etikettene
      // fra graf-versjonen + invitasjonen (kunde-info) + tidligere
      // communication_logs-oppføringer slik at panelet viser hele bildet.
      let response: unknown = null;
      let survey: unknown = null;
      let invitation: unknown = null;
      let questionLabels: Record<string, string> | undefined;
      let communications: unknown[] = [];
      if (row.kind === "ugc") {
        const [sub] = await db.select().from(surveyUgcSubmissions).where(eq(surveyUgcSubmissions.id, row.subjectId)).limit(1);
        subject = sub ?? null;
      } else if (row.kind === "interview") {
        const [sub] = await db.select().from(surveyInterviewIntents).where(eq(surveyInterviewIntents.id, row.subjectId)).limit(1);
        subject = sub ?? null;
      } else if (row.kind === "support_followup") {
        const [resp] = await db.select().from(surveyResponses).where(eq(surveyResponses.id, row.subjectId)).limit(1);
        response = resp ?? null;
        if (resp) {
          const [s] = await db.select().from(surveys).where(eq(surveys.id, resp.surveyId)).limit(1);
          survey = s ?? null;
          if (resp.invitationId) {
            const [inv] = await db.select().from(surveyInvitations).where(eq(surveyInvitations.id, resp.invitationId)).limit(1);
            invitation = inv ?? null;
          }
          const [ver] = await db
            .select({ graph: surveyVersions.graphJson })
            .from(surveyVersions)
            .where(eq(surveyVersions.id, resp.versionId))
            .limit(1);
          if (ver?.graph) {
            const map: Record<string, string> = {};
            const nodes = ((ver.graph as { nodes?: Array<Record<string, unknown>> }).nodes ?? []);
            for (const n of nodes) {
              if (n.kind !== "question") continue;
              const id = String(n.id ?? "");
              const cfg = (n.config ?? {}) as Record<string, unknown>;
              const label = String(cfg.questionText ?? cfg.label ?? cfg.text ?? id);
              if (id) map[id] = label;
            }
            questionLabels = map;
          }
          communications = await db
            .select()
            .from(communicationLogs)
            .where(
              and(
                eq(communicationLogs.relatedEntityType, "survey_response"),
                eq(communicationLogs.relatedEntityId, resp.id),
              ),
            )
            .orderBy(desc(communicationLogs.createdAt))
            .limit(50);
        }
        subject = response;
      }
      const auditRaw = await db
        .select()
        .from(surveyApprovalAudit)
        .where(eq(surveyApprovalAudit.queueId, row.id))
        .orderBy(desc(surveyApprovalAudit.createdAt))
        .limit(50);
      // Task #1574 — enrich audit-rader med actor-navn fra users-tabellen
      // slik at popover-en og aktivitets-loggen viser "Anne" i stedet
      // for en bar uuid.
      const audit = await enrichAuditRows(auditRaw);
      res.json({
        row,
        offer: offer ?? null,
        subject,
        audit,
        // Bare relevant for support_followup-rader; null/undefined for
        // ugc/intervju.
        response: response ?? null,
        survey: survey ?? null,
        invitation: invitation ?? null,
        questionLabels: questionLabels ?? null,
        communications,
      });
    } catch (e) {
      logger.error(TAG, "detail feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #1574 — eget audit-endpoint for popover-en på listen, samme
  // mønster som /api/admin/survey-response-flags/:responseId/audit. Her
  // laster vi kø-raden først for å håndheve front-tilgangskontroll, og
  // returnerer audit-rader sortert eldst først (matcher popover-UI-en).
  app.get(
    "/api/admin/survey-approval-queue/:id/audit",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        await ensureSurveyOfferTables();
        const row = await loadOwnedRow(req, res, req.params.id);
        if (!row) return;
        const auditRaw = await db
          .select()
          .from(surveyApprovalAudit)
          .where(eq(surveyApprovalAudit.queueId, row.id))
          .orderBy(asc(surveyApprovalAudit.createdAt))
          .limit(200);
        const entries = await enrichAuditRows(auditRaw);
        res.json({ entries });
      } catch (e) {
        logger.error(TAG, "audit feilet", { e: String(e) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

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
              surveyTitle: survey?.title ?? "Ditt Produkt-undersøkelse",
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
              surveyTitle: survey?.title ?? "Ditt Produkt-undersøkelse",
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

  // ===================================================================
  // Task #858 — La support svare direkte fra negative-svar-køen.
  // Sender e-post til kunden (mal eller fritekst) og logger til
  // communication_logs slik at Kunde-Hub-tidslinjen viser tråden.
  // ===================================================================
  app.post("/api/admin/survey-approval-queue/:id/reply", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSurveyOfferTables();
      const row = await loadOwnedRow(req, res, req.params.id);
      if (!row) return;
      if (row.kind !== "support_followup") return res.status(400).json({ error: "ikke_support_followup" });
      if (row.status !== "pending") return res.status(409).json({ error: "ikke_pending" });
      const body = replyBody.parse(req.body);
      const session = sessionOf(req);

      // Task #997 — atomisk idempotency-claim med queue-debounce.
      //
      // Steg 1: Forsøk å INSERTe (queueId, idempotencyKey) i
      //   `survey_reply_idempotency`. Tabellen har (queue_id, idempotency_key)
      //   som PRIMARY KEY, så to konkurrente INSERTs med samme nøkkel
      //   kan ALDRI begge lykkes — vinneren får RETURNING-raden, taperen
      //   blir deduplisert. Dette er trygt på tvers av faner / admin-økter
      //   så lenge klienten gjenbruker nøkkelen.
      //
      //   Hvis klienten ikke sender en idempotencyKey, genererer vi en
      //   server-side fallback per request slik at INSERT alltid lykkes
      //   for det requesten. Cross-request dedup faller da tilbake på
      //   queue-debouncen i steg 2.
      //
      // Steg 2: Queue-debounce — sjekk om en ANNEN claim på samme queue
      //   ble registrert STRENGT FØR vår claim, innenfor de siste 5
      //   sekundene. Hvis ja: vi taper kappløpet uavhengig av nøkkel og
      //   returnerer dedup. Det forhindrer dobbel utsending når to
      //   admins / to faner sender med ulike idempotencyKey-er nesten
      //   samtidig. "Strengt før" gir en deterministisk vinner og
      //   forhindrar at to samtidige requests begge tror den andre vant.
      const effectiveKey = body.idempotencyKey ?? `srv-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      const claim = await db.execute<{ created_at: Date }>(sql`
        INSERT INTO survey_reply_idempotency (queue_id, idempotency_key)
        VALUES (${row.id}, ${effectiveKey})
        ON CONFLICT (queue_id, idempotency_key) DO NOTHING
        RETURNING created_at
      `);
      if (claim.rows.length === 0) {
        // Eksakt samme nøkkel allerede prosessert (eller under prosessering).
        await logApprovalAudit({
          queueId: row.id,
          actorId: session.userId ?? null,
          actorName: null,
          action: "support_reply_deduplicated",
          details: {
            reason: "duplicate_key",
            idempotencyKey: effectiveKey,
            channel: body.channel,
          },
        });
        return res.json({ ok: true, deduplicated: true, channel: body.channel, sentOk: true });
      }
      const ourCreatedAt = claim.rows[0].created_at;
      const earlier = await db.execute<{ idempotency_key: string }>(sql`
        SELECT idempotency_key FROM survey_reply_idempotency
        WHERE queue_id = ${row.id}
          AND idempotency_key <> ${effectiveKey}
          AND created_at < ${ourCreatedAt}
          AND created_at > ${ourCreatedAt}::timestamp - interval '5 seconds'
        LIMIT 1
      `);
      if (earlier.rows.length > 0) {
        // En annen retry-claim vant kappløpet. Vi sletter VÅR egen
        // claim slik at en bevisst, senere retry med samme nøkkel
        // fortsatt kan gå igjennom hvis vinnerens utsending feilet.
        await db.execute(sql`
          DELETE FROM survey_reply_idempotency
          WHERE queue_id = ${row.id} AND idempotency_key = ${effectiveKey}
        `);
        await logApprovalAudit({
          queueId: row.id,
          actorId: session.userId ?? null,
          actorName: null,
          action: "support_reply_deduplicated",
          details: {
            reason: "queue_debounce",
            idempotencyKey: effectiveKey,
            winnerKey: earlier.rows[0].idempotency_key,
            channel: body.channel,
          },
        });
        return res.json({ ok: true, deduplicated: true, channel: body.channel, sentOk: true });
      }

      // Hent svaret + invitasjon for å finne mottaker-adresse.
      const [response] = await db
        .select()
        .from(surveyResponses)
        .where(eq(surveyResponses.id, row.subjectId))
        .limit(1);
      if (!response) return res.status(404).json({ error: "response_missing" });
      let recipientEmail: string | null = null;
      let recipientPhone: string | null = null;
      if (response.invitationId) {
        const [inv] = await db
          .select({
            email: surveyInvitations.customerEmail,
            phone: surveyInvitations.customerPhone,
          })
          .from(surveyInvitations)
          .where(eq(surveyInvitations.id, response.invitationId))
          .limit(1);
        recipientEmail = inv?.email ?? null;
        recipientPhone = inv?.phone ?? null;
      }
      // Task #884 — fallback til offer.customerPhone hvis invitasjonen
      // ikke har telefon. Mange kunder oppgir kun telefon i undersøkelsen.
      if (!recipientPhone && row.offerId) {
        const [offerRow] = await db
          .select({ phone: surveyOpenOffers.customerPhone, email: surveyOpenOffers.customerEmail })
          .from(surveyOpenOffers)
          .where(eq(surveyOpenOffers.id, row.offerId))
          .limit(1);
        if (!recipientPhone) recipientPhone = offerRow?.phone ?? null;
        if (!recipientEmail) recipientEmail = offerRow?.email ?? null;
      }

      // Task #884 — SMS-grenen: send via Twilio og logg til
      // communication_logs (channel=sms). sendGenericSms logger selv med
      // riktig relatedEntityType/relatedEntityId, så vi unngår dobbel-
      // logging i Kunde-Hub-tidslinjen.
      if (body.channel === "sms") {
        if (!recipientPhone) return res.status(400).json({ error: "mangler_kunde_telefon" });
        let sentOk = false;
        let sendError: string | null = null;
        try {
          const r = await sendGenericSms({
            to: recipientPhone,
            body: body.bodyOverride!,
            type: "survey_negative_followup_sms",
            relatedEntityType: "survey_response",
            relatedEntityId: response.id,
            frontId: row.frontId,
          });
          sentOk = r.ok;
          if (!r.ok) sendError = r.error ?? "ukjent feil";
        } catch (e) {
          sendError = String(e);
          logger.warn(TAG, "sms reply send failed", { e: String(e) });
        }
        await logApprovalAudit({
          queueId: row.id,
          actorId: session.userId ?? null,
          actorName: null,
          action: "support_reply",
          details: {
            channel: "sms",
            recipientPhone,
            sentOk,
            error: sendError,
            idempotencyKey: body.idempotencyKey ?? null,
          },
        });
        return res.json({ ok: true, sentOk, channel: "sms", recipientPhone, error: sendError });
      }

      if (!recipientEmail) return res.status(400).json({ error: "mangler_kunde_epost" });

      const useFreeText = !!(body.bodyOverride && body.subjectOverride);
      let sentOk = false;

      if (useFreeText) {
        // Ad-hoc fritekst-melding: sendGenericEmail logger selv til
        // communication_logs med riktig relatedEntityType/relatedEntityId,
        // så vi trenger ikke en ekstra rad her (unngår dobbeltlogging i
        // Kunde-Hub-tidslinjen).
        const html = `<!doctype html><html lang="nb"><body style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;background:#f8fafc;padding:24px;color:#0f172a"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;border:1px solid #e2e8f0;padding:24px;white-space:pre-wrap">${body
          .bodyOverride!.replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</div></body></html>`;
        try {
          const r = await sendGenericEmail({
            to: recipientEmail,
            subject: body.subjectOverride!,
            html,
            text: body.bodyOverride!,
            type: "support_freeform_reply",
            relatedEntityType: "survey_response",
            relatedEntityId: response.id,
            metadata: {
              queueId: row.id,
              sentBy: session.userId ?? null,
              surveyId: response.surveyId,
              invitationId: response.invitationId,
              direction: "outbound",
            },
            frontId: row.frontId,
          });
          sentOk = r.ok;
        } catch (e) {
          logger.warn(TAG, "freeform reply send failed", { e: String(e) });
        }
      } else {
        // Mal-svar: bruk valgt template (default = survey_followup_negative).
        // sendCustomerPortalEmail logger med relatedEntityType="customer_portal",
        // så vi MÅ skrive en ekstra rad med relatedEntityType="survey_response"
        // for at meldingen skal dukke opp i tidslinjen til kunden.
        try {
          const sent = await sendCustomerPortalEmail({
            to: recipientEmail,
            templateType: body.templateType,
            variables: body.variables,
          });
          sentOk = sent;
        } catch (e) {
          logger.warn(TAG, "templated reply send failed", { e: String(e) });
        }
        try {
          await storage.createCommunicationLog({
            channel: "email",
            type: body.templateType,
            recipientAddress: recipientEmail,
            recipientName: null,
            senderAddress: "support@matrixcore",
            subject: `Mal: ${body.templateType}`,
            htmlContent: null,
            textContent: `Mal-svar sendt med templateType=${body.templateType}`,
            status: sentOk ? "sent" : "failed",
            errorMessage: sentOk ? null : "Resend-utsendingen feilet eller fant ikke mal",
            relatedEntityType: "survey_response",
            relatedEntityId: response.id,
            metadata: {
              queueId: row.id,
              templateType: body.templateType,
              variables: body.variables,
              sentBy: session.userId ?? null,
              surveyId: response.surveyId,
              invitationId: response.invitationId,
              direction: "outbound",
            },
          });
        } catch (logErr) {
          logger.warn(TAG, "communication log persist feilet", { e: String(logErr) });
        }
      }

      await logApprovalAudit({
        queueId: row.id,
        actorId: session.userId ?? null,
        actorName: null,
        action: "support_reply",
        details: {
          channel: "email",
          templateType: useFreeText ? "support_freeform_reply" : body.templateType,
          recipientEmail,
          sentOk,
          idempotencyKey: body.idempotencyKey ?? null,
        },
      });

      res.json({ ok: true, sentOk, channel: "email", recipientEmail });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "reply feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Lukker support_followup-raden. Status=approved tolkes som «loop
  // lukket» og vi lagrer årsaken i `rejectionReason`-feltet (felles tekst-
  // kolonne for både avvisning og lukking).
  app.post("/api/admin/survey-approval-queue/:id/resolve", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadOwnedRow(req, res, req.params.id);
      if (!row) return;
      if (row.kind !== "support_followup") return res.status(400).json({ error: "ikke_support_followup" });
      if (row.status !== "pending") return res.status(409).json({ error: "ikke_pending" });
      const body = resolveBody.parse(req.body);
      const session = sessionOf(req);
      const fullReason = body.comment ? `${body.reason}: ${body.comment}` : body.reason;
      await db
        .update(surveyApprovalQueue)
        .set({
          status: "approved",
          rejectionReason: fullReason,
          decidedAt: new Date(),
          decidedBy: session.userId ?? null,
          updatedAt: new Date(),
        })
        .where(eq(surveyApprovalQueue.id, row.id));

      // Speil lukkingen til communication_logs — kort intern-notat slik
      // at Kunde-Hub-tidslinjen får siste milepæl.
      try {
        const [response] = await db
          .select({ id: surveyResponses.id, surveyId: surveyResponses.surveyId, invitationId: surveyResponses.invitationId })
          .from(surveyResponses)
          .where(eq(surveyResponses.id, row.subjectId))
          .limit(1);
        let recipient: string | null = null;
        if (response?.invitationId) {
          const [inv] = await db
            .select({ email: surveyInvitations.customerEmail })
            .from(surveyInvitations)
            .where(eq(surveyInvitations.id, response.invitationId))
            .limit(1);
          recipient = inv?.email ?? null;
        }
        if (response) {
          await storage.createCommunicationLog({
            channel: "support",
            type: "survey_negative_followup_resolved",
            recipientAddress: recipient ?? "intern@matrixcore",
            recipientName: null,
            senderAddress: "system@matrixcore",
            subject: `Negativ-svar-sak lukket — ${SUPPORT_FOLLOWUP_RESOLUTION_LABELS[body.reason]}`,
            htmlContent: null,
            textContent: body.comment ?? null,
            status: "sent",
            relatedEntityType: "survey_response",
            relatedEntityId: response.id,
            metadata: {
              queueId: row.id,
              resolutionReason: body.reason,
              comment: body.comment ?? null,
              resolvedBy: session.userId ?? null,
              surveyId: response.surveyId,
            },
          });
        }
      } catch (logErr) {
        logger.warn(TAG, "resolve log persist feilet", { e: String(logErr) });
      }

      await logApprovalAudit({
        queueId: row.id,
        actorId: session.userId ?? null,
        actorName: null,
        action: "resolve",
        details: { reason: body.reason, comment: body.comment ?? null },
      });
      res.json({ ok: true });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "resolve feilet", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
