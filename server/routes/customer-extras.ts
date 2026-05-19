// Task #1984 — Kunder K-2: Backend-endepunkter som mater Kunde360-drawer
// med notater, oppgaver, helse-historikk, lojalitet, abo-sammendrag,
// nylige saker, tags og inline SMS. K-1 (Task #1983) la datamodellen,
// K-2 eksponerer den til admin-UI og legger til mutasjoner.
//
// Alle endepunkter krever `requireAdmin`. Front-skopet auth håndteres
// implisit via `customers.frontId` der relevant — vi gjør en lett
// existence-sjekk på kunden før vi mater data.

import type { Express, Request } from "express";
import { z } from "zod";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import { logger } from "../logger";
import {
  customerNotes,
  customerTasks,
  customerHealthHistory,
  customerActivityComments,
  customerCommentRevisions,
  CUSTOMER_TASK_STATUSES,
} from "@shared/schema/customer-extras";
import { customers, subscriptions, orders } from "@shared/schema/orders";
import { supportThreads } from "@shared/schema/support-threads";
import { users } from "@shared/schema/core";
import { auditLogs } from "@shared/schema/system";
import { broadcastCrossInstance } from "../websocket";

const TAG = "CustomerExtras";

function adminUserId(req: Request): string | null {
  const u = (req as Request & { user?: { id?: string } }).user;
  return u?.id ?? null;
}

function adminUserName(req: Request): string {
  const u = (req as Request & { adminUser?: { username?: string; displayName?: string } }).adminUser;
  return u?.displayName || u?.username || "admin";
}

const noteCreateSchema = z.object({
  body: z.string().trim().min(1, "Notat-tekst er påkrevd").max(8000),
  pinned: z.boolean().optional().default(false),
});

const notePatchSchema = z.object({
  pinned: z.boolean().optional(),
  body: z.string().trim().min(1).max(8000).optional(),
});

const taskCreateSchema = z.object({
  title: z.string().trim().min(1, "Tittel er påkrevd").max(300),
  body: z.string().trim().max(8000).optional().nullable(),
  assignee: z.string().trim().min(1).optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
  relatedThreadId: z.string().trim().min(1).optional().nullable(),
});

const taskPatchSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  body: z.string().trim().max(8000).optional().nullable(),
  assignee: z.string().trim().min(1).optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
  status: z.enum(CUSTOMER_TASK_STATUSES).optional(),
});

const tagsPatchSchema = z.object({
  tags: z.array(z.string().trim().min(1).max(60)).max(40),
});

const sendSmsSchema = z.object({
  body: z.string().trim().min(1, "SMS-tekst er påkrevd").max(1000),
});

export function registerCustomerExtrasRoutes(app: Express) {
  // ===================================================================
  // Task #2427 — Mention-kandidater: lett liste over aktive admins som
  // brukes til @-autocomplete i timeline-svar (og kan gjenbrukes andre
  // steder). Returnerer kun id/username/displayName for å holde payloaden
  // liten — `/api/admin/users` krever `system`-tilgang, denne er åpen for
  // alle innloggede admins siden de uansett ser kommentarene.
  // ===================================================================
  app.get("/api/admin/mention-candidates", requireAdmin, async (_req, res) => {
    try {
      const rows = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        })
        .from(users)
        .where(eq(users.active, true))
        .orderBy(users.username);
      res.json({ users: rows });
    } catch (error: unknown) {
      logger.error(TAG, "mention-candidates feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente mention-kandidater" });
    }
  });

  // ===================================================================
  // Notater
  // ===================================================================
  app.get("/api/admin/customers/:id/notes", requireAdmin, async (req, res) => {
    try {
      // Task #2386 — Include updatedAt + updatedBy(name) so UI kan vise
      // "redigert av Y kl Z" for hver rad. Editor-navn hentes via en
      // separat join-alias siden Drizzle ikke støtter dobbel join på
      // samme tabell uten alias-import-dans — vi gjør et raw subquery.
      const rows = await db
        .select({
          id: customerNotes.id,
          body: customerNotes.body,
          pinned: customerNotes.pinned,
          createdAt: customerNotes.createdAt,
          updatedAt: customerNotes.updatedAt,
          adminId: customerNotes.adminId,
          adminName: sql<string | null>`coalesce(${users.displayName}, ${users.username})`,
          updatedBy: customerNotes.updatedBy,
          updatedByName: sql<string | null>`(
            select coalesce(u2.display_name, u2.username)
            from users u2 where u2.id = ${customerNotes.updatedBy}
          )`,
        })
        .from(customerNotes)
        .leftJoin(users, eq(users.id, customerNotes.adminId))
        .where(eq(customerNotes.customerId, req.params.id))
        .orderBy(desc(customerNotes.pinned), desc(customerNotes.createdAt))
        .limit(200);
      res.json({ notes: rows });
    } catch (error: unknown) {
      logger.error(TAG, "list notes feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente notater" });
    }
  });

  app.post("/api/admin/customers/:id/notes", requireAdmin, async (req, res) => {
    const parsed = noteCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig notat" });
    }
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      const [row] = await db
        .insert(customerNotes)
        .values({
          customerId: req.params.id,
          adminId: adminUserId(req),
          body: parsed.data.body,
          pinned: parsed.data.pinned ?? false,
        })
        .returning();
      // Task #2386 — Real-time push så andre admins ser nytt notat uten reload.
      broadcastCrossInstance("customer:note_changed", {
        customerId: req.params.id,
        noteId: row.id,
        action: "created",
        actorId: adminUserId(req),
        actorName: adminUserName(req),
      });
      res.json({ note: row });
    } catch (error: unknown) {
      logger.error(TAG, "create note feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre notat" });
    }
  });

  app.patch("/api/admin/customers/:id/notes/:noteId", requireAdmin, async (req, res) => {
    const parsed = notePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig oppdatering" });
    }
    try {
      const updates: Partial<typeof customerNotes.$inferInsert> = {};
      if (parsed.data.pinned !== undefined) updates.pinned = parsed.data.pinned;
      if (parsed.data.body !== undefined) updates.body = parsed.data.body;
      if (Object.keys(updates).length === 0) return res.status(400).json({ error: "Ingen endringer" });
      // Task #2436 — Hvis tekst-kropp endres, snapshot den forrige
      // versjonen til `customer_comment_revisions` før vi overskriver.
      // Pin/unpin teller ikke som tekst-revisjon — endrer ikke innhold.
      const callerId = adminUserId(req);
      if (parsed.data.body !== undefined) {
        const [prev] = await db
          .select({
            body: customerNotes.body,
            customerId: customerNotes.customerId,
            adminId: customerNotes.adminId,
            updatedBy: customerNotes.updatedBy,
            updatedAt: customerNotes.updatedAt,
            createdAt: customerNotes.createdAt,
          })
          .from(customerNotes)
          .where(and(eq(customerNotes.id, req.params.noteId), eq(customerNotes.customerId, req.params.id)))
          .limit(1);
        if (prev && prev.body !== parsed.data.body) {
          await db.insert(customerCommentRevisions).values({
            entityType: "note",
            entityId: req.params.noteId,
            customerId: prev.customerId,
            body: prev.body,
            editorId: prev.updatedBy ?? prev.adminId ?? null,
            editedAt: prev.updatedAt ?? prev.createdAt,
          }).catch((err) => {
            logger.error(TAG, "snapshot note revision failed (ikke-fatal)", { error: String(err) });
          });
        }
      }
      // Task #2386 — Sett updated_at + updated_by ved hver patch så UI
      // kan vise "redigert av X kl Y". Pin/unpin teller også som
      // redigering (det viser at noen rørte raden).
      updates.updatedAt = new Date();
      updates.updatedBy = callerId;
      const [row] = await db
        .update(customerNotes)
        .set(updates)
        .where(and(eq(customerNotes.id, req.params.noteId), eq(customerNotes.customerId, req.params.id)))
        .returning();
      if (!row) return res.status(404).json({ error: "Notat ikke funnet" });
      broadcastCrossInstance("customer:note_changed", {
        customerId: req.params.id,
        noteId: row.id,
        action: "updated",
        actorId: adminUserId(req),
        actorName: adminUserName(req),
      });
      res.json({ note: row });
    } catch (error: unknown) {
      logger.error(TAG, "patch note feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere notat" });
    }
  });

  app.delete("/api/admin/customers/:id/notes/:noteId", requireAdmin, async (req, res) => {
    try {
      const result = await db
        .delete(customerNotes)
        .where(and(eq(customerNotes.id, req.params.noteId), eq(customerNotes.customerId, req.params.id)))
        .returning({ id: customerNotes.id });
      if (result.length === 0) return res.status(404).json({ error: "Notat ikke funnet" });
      broadcastCrossInstance("customer:note_changed", {
        customerId: req.params.id,
        noteId: req.params.noteId,
        action: "deleted",
        actorId: adminUserId(req),
        actorName: adminUserName(req),
      });
      res.json({ ok: true });
    } catch (error: unknown) {
      logger.error(TAG, "delete note feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette notat" });
    }
  });

  // ===================================================================
  // Oppgaver
  // ===================================================================
  app.get("/api/admin/customers/:id/tasks", requireAdmin, async (req, res) => {
    try {
      const rows = await db
        .select({
          id: customerTasks.id,
          title: customerTasks.title,
          body: customerTasks.body,
          assignee: customerTasks.assignee,
          assigneeName: sql<string | null>`coalesce(${users.displayName}, ${users.username})`,
          dueAt: customerTasks.dueAt,
          status: customerTasks.status,
          relatedThreadId: customerTasks.relatedThreadId,
          completedAt: customerTasks.completedAt,
          createdAt: customerTasks.createdAt,
          updatedAt: customerTasks.updatedAt,
        })
        .from(customerTasks)
        .leftJoin(users, eq(users.id, customerTasks.assignee))
        .where(eq(customerTasks.customerId, req.params.id))
        .orderBy(
          // open først, deretter eldste forfall først
          sql`CASE ${customerTasks.status} WHEN 'open' THEN 0 WHEN 'done' THEN 1 ELSE 2 END`,
          customerTasks.dueAt,
          desc(customerTasks.createdAt),
        )
        .limit(200);
      res.json({ tasks: rows });
    } catch (error: unknown) {
      logger.error(TAG, "list tasks feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente oppgaver" });
    }
  });

  app.post("/api/admin/customers/:id/tasks", requireAdmin, async (req, res) => {
    const parsed = taskCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig oppgave" });
    }
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      const [row] = await db
        .insert(customerTasks)
        .values({
          customerId: req.params.id,
          title: parsed.data.title,
          body: parsed.data.body ?? null,
          assignee: parsed.data.assignee ?? adminUserId(req),
          dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
          relatedThreadId: parsed.data.relatedThreadId ?? null,
          status: "open",
        })
        .returning();
      res.json({ task: row });
    } catch (error: unknown) {
      logger.error(TAG, "create task feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre oppgave" });
    }
  });

  app.patch("/api/admin/customers/:id/tasks/:taskId", requireAdmin, async (req, res) => {
    const parsed = taskPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig oppdatering" });
    }
    try {
      const updates: Partial<typeof customerTasks.$inferInsert> = { updatedAt: new Date() };
      if (parsed.data.title !== undefined) updates.title = parsed.data.title;
      if (parsed.data.body !== undefined) updates.body = parsed.data.body;
      if (parsed.data.assignee !== undefined) updates.assignee = parsed.data.assignee;
      if (parsed.data.dueAt !== undefined) {
        const due = parsed.data.dueAt as string | null;
        updates.dueAt = due ? new Date(due) : null;
      }
      if (parsed.data.status !== undefined) {
        updates.status = parsed.data.status;
        updates.completedAt = parsed.data.status === "done" ? new Date() : null;
      }
      const [row] = await db
        .update(customerTasks)
        .set(updates)
        .where(and(eq(customerTasks.id, req.params.taskId), eq(customerTasks.customerId, req.params.id)))
        .returning();
      if (!row) return res.status(404).json({ error: "Oppgave ikke funnet" });
      res.json({ task: row });
    } catch (error: unknown) {
      logger.error(TAG, "patch task feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere oppgave" });
    }
  });

  // ===================================================================
  // Helse: historikk + nåværende komponenter
  // ===================================================================
  app.get("/api/admin/customers/:id/health-history", requireAdmin, async (req, res) => {
    try {
      const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - days);
      const sinceDate = since.toISOString().split("T")[0];
      const rows = await db
        .select({
          snapshotDate: customerHealthHistory.snapshotDate,
          healthScore: customerHealthHistory.healthScore,
          components: customerHealthHistory.components,
        })
        .from(customerHealthHistory)
        .where(
          and(
            eq(customerHealthHistory.customerId, req.params.id),
            gte(customerHealthHistory.snapshotDate, sinceDate),
          ),
        )
        .orderBy(customerHealthHistory.snapshotDate);
      res.json({ days, history: rows });
    } catch (error: unknown) {
      logger.error(TAG, "health-history feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente helse-historikk" });
    }
  });

  app.get("/api/admin/customers/:id/health-current", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      const svc = await import("../services/customer-health-service");
      const weights = await svc.loadHealthWeights();
      const snap = await svc.computeHealthForCustomer(req.params.id, weights);
      res.json({
        snapshot: snap,
        // Returnér også de denormaliserte verdiene som ligger på selve
        // kunden (oppdateres av daglig batch). UI bruker dem som fall-
        // back når compute mislykkes / er null.
        denormalized: {
          healthScore: customer.healthScore ?? null,
          healthScoreUpdatedAt: customer.healthScoreUpdatedAt ?? null,
          predictedNextOrderAt: customer.predictedNextOrderAt ?? null,
          predictedClv12mOre: customer.predictedClv12mOre ?? null,
          lastNpsScore: customer.lastNpsScore ?? null,
        },
      });
    } catch (error: unknown) {
      logger.error(TAG, "health-current feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke beregne helse-score" });
    }
  });

  // ===================================================================
  // Lojalitet: snapshot (poeng + tier) — proxy til loyalty-service
  // ===================================================================
  app.get("/api/admin/customers/:id/loyalty-snapshot", requireAdmin, async (req, res) => {
    try {
      const svc = await import("../services/loyalty-service");
      const snap = await svc.getCustomerSnapshot(req.params.id);
      res.json(snap);
    } catch (error: unknown) {
      logger.error(TAG, "loyalty-snapshot feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente lojalitets-data" });
    }
  });

  // ===================================================================
  // Abo-sammendrag: aktive subs + nedtelling til neste fornyelse
  // ===================================================================
  app.get("/api/admin/customers/:id/subscription-summary", requireAdmin, async (req, res) => {
    try {
      const rows = await db
        .select({
          id: subscriptions.id,
          status: subscriptions.status,
          productSlug: subscriptions.productSlug,
          nextBillingAt: subscriptions.nextBillingAt,
          nextPaymentDate: subscriptions.nextPaymentDate,
          pausedUntil: subscriptions.pausedUntil,
          frontId: subscriptions.frontId,
        })
        .from(subscriptions)
        .where(eq(subscriptions.customerId, req.params.id))
        .orderBy(desc(subscriptions.nextBillingAt));
      const active = rows.filter((s) => s.status === "active" || s.status === "paused");
      const upcoming = active
        .map((s) => s.nextBillingAt ?? s.nextPaymentDate)
        .filter((d): d is Date => !!d)
        .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
      const daysUntilNext = upcoming
        ? Math.max(0, Math.ceil((upcoming.getTime() - Date.now()) / 86_400_000))
        : null;
      res.json({
        subscriptions: rows,
        activeCount: active.length,
        nextBillingAt: upcoming,
        daysUntilNext,
      });
    } catch (error: unknown) {
      logger.error(TAG, "subscription-summary feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente abonnements-oversikt" });
    }
  });

  // ===================================================================
  // Nylige saker: siste 5 support-tråder
  // ===================================================================
  app.get("/api/admin/customers/:id/recent-cases", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 5));
      const rows = await db
        .select({
          id: supportThreads.id,
          subject: supportThreads.subject,
          channel: supportThreads.channel,
          status: supportThreads.status,
          priority: supportThreads.priority,
          slaCategory: supportThreads.slaCategory,
          createdAt: supportThreads.createdAt,
          lastCustomerMessageAt: supportThreads.lastCustomerMessageAt,
          lastAgentMessageAt: supportThreads.lastAgentMessageAt,
          resolvedAt: supportThreads.resolvedAt,
        })
        .from(supportThreads)
        .where(eq(supportThreads.customerId, req.params.id))
        .orderBy(desc(supportThreads.createdAt))
        .limit(limit);
      res.json({ cases: rows });
    } catch (error: unknown) {
      logger.error(TAG, "recent-cases feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente saker" });
    }
  });

  // ===================================================================
  // Tags: replace-all (admin chip-editor)
  // ===================================================================
  app.patch("/api/admin/customers/:id/tags", requireAdmin, async (req, res) => {
    const parsed = tagsPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldige tags" });
    }
    try {
      const cleaned = Array.from(new Set(parsed.data.tags.map((t) => t.trim()).filter(Boolean)));
      const [row] = await db
        .update(customers)
        .set({ tags: cleaned, updatedAt: new Date() })
        .where(eq(customers.id, req.params.id))
        .returning({ id: customers.id, tags: customers.tags });
      if (!row) return res.status(404).json({ error: "Kunde ikke funnet" });
      res.json({ tags: row.tags });
    } catch (error: unknown) {
      logger.error(TAG, "patch tags feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere tags" });
    }
  });

  // ===================================================================
  // Inline SMS (parallell til /send-email i intelligence.ts)
  // ===================================================================
  app.post("/api/admin/customers/:id/send-sms", requireAdmin, async (req, res) => {
    const parsed = sendSmsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig SMS" });
    }
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      if (!customer.phone) return res.status(400).json({ error: "Kunden har ikke telefonnummer" });

      const { sendSmsRaw } = await import("../sms");
      let providerSid: string | null = null;
      let status: "sent" | "failed" = "sent";
      let errorMessage: string | null = null;
      try {
        const result = await sendSmsRaw({ to: customer.phone, body: parsed.data.body });
        providerSid = result.providerSid;
      } catch (err: unknown) {
        status = "failed";
        errorMessage = err instanceof Error ? err.message : String(err);
      }

      await storage.createCommunicationLog({
        channel: "sms",
        type: "manual_admin",
        recipientAddress: customer.phone,
        recipientName: `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || null,
        senderAddress: null,
        subject: null,
        htmlContent: null,
        textContent: parsed.data.body,
        status,
        errorMessage,
        relatedEntityType: "customer",
        relatedEntityId: customer.id,
        metadata: { providerSid, sentBy: adminUserName(req) },
      });

      if (status === "failed") {
        return res.status(500).json({ error: errorMessage || "Kunne ikke sende SMS" });
      }
      res.json({ success: true, message: `SMS sendt til ${customer.phone}`, providerSid });
    } catch (error: unknown) {
      logger.error(TAG, "send-sms feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke sende SMS" });
    }
  });

  // ===================================================================
  // Task #2386 — Inline kommentarer på kundens aktivitets-tidslinje.
  // GET grupperer pr. eventKey så klienten kan vise antall + tråd
  // under hver timeline-rad uten å re-fetche pr. event.
  // ===================================================================
  app.get("/api/admin/customers/:id/activity-comments", requireAdmin, async (req, res) => {
    try {
      const rows = await db
        .select({
          id: customerActivityComments.id,
          eventKey: customerActivityComments.eventKey,
          body: customerActivityComments.body,
          adminId: customerActivityComments.adminId,
          adminName: sql<string | null>`coalesce(${users.displayName}, ${users.username})`,
          parentCommentId: customerActivityComments.parentCommentId,
          createdAt: customerActivityComments.createdAt,
          // Task #2429 — Lever edit-spor til UI så vi kan vise
          // "redigert av X" og konflikt-banneren kan oppgi
          // overstyrer-navn også for inline-kommentarer.
          updatedAt: customerActivityComments.updatedAt,
          updatedBy: customerActivityComments.updatedBy,
          updatedByName: sql<string | null>`(
            select coalesce(u2.display_name, u2.username)
            from users u2 where u2.id = ${customerActivityComments.updatedBy}
          )`,
        })
        .from(customerActivityComments)
        .leftJoin(users, eq(users.id, customerActivityComments.adminId))
        .where(eq(customerActivityComments.customerId, req.params.id))
        .orderBy(desc(customerActivityComments.createdAt))
        .limit(500);
      res.json({ comments: rows });
    } catch (error: unknown) {
      logger.error(TAG, "list activity-comments feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kommentarer" });
    }
  });

  const activityCommentSchema = z.object({
    eventKey: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1, "Kommentar-tekst er påkrevd").max(4000),
    // Task #2420 — Tråding: hvis satt, må raden tilhøre samme kunde og
    // samme eventKey (ellers 400). Server validerer for å hindre at
    // klient lager hengende svar mot fremmede tråder.
    parentCommentId: z.string().trim().min(1).optional().nullable(),
  });

  app.post("/api/admin/customers/:id/activity-comments", requireAdmin, async (req, res) => {
    const parsed = activityCommentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig kommentar" });
    }
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });

      // Task #2420 — Hvis svar i tråd: verifiser at parent eksisterer,
      // hører til samme kunde og har samme eventKey. Vi tillater også
      // at parent selv er et svar (flat tråd-modell — alle svar
      // refererer øverste eller mellomliggende rad og rendres innrykket
      // én gang i UI uansett dybde).
      let parentCommentId: string | null = parsed.data.parentCommentId ?? null;
      if (parentCommentId) {
        const [parent] = await db
          .select({
            id: customerActivityComments.id,
            customerId: customerActivityComments.customerId,
            eventKey: customerActivityComments.eventKey,
          })
          .from(customerActivityComments)
          .where(eq(customerActivityComments.id, parentCommentId))
          .limit(1);
        if (!parent || parent.customerId !== req.params.id || parent.eventKey !== parsed.data.eventKey) {
          return res.status(400).json({ error: "Ugyldig foreldre-kommentar" });
        }
      }

      const adminId = adminUserId(req);
      const [row] = await db
        .insert(customerActivityComments)
        .values({
          customerId: req.params.id,
          eventKey: parsed.data.eventKey,
          body: parsed.data.body,
          adminId,
          parentCommentId,
        })
        .returning();

      // Task #2420 — Parse @mentions (`@username` eller `@display.name`)
      // og lag en admin_notifications-rad pr. nevnt admin (unntatt den
      // som skrev kommentaren). Vi matcher mot users.username — hvis
      // displayName også brukes, lar vi det gå (UI viser begge).
      try {
        const mentions = Array.from(
          new Set(
            (parsed.data.body.match(/@([a-zA-Z0-9._-]+)/g) ?? [])
              .map((m) => m.slice(1).toLowerCase())
              .filter((u) => u.length > 0),
          ),
        );
        if (mentions.length > 0) {
          const matched = await db
            .select({ id: users.id, username: users.username, displayName: users.displayName })
            .from(users)
            .where(sql`lower(${users.username}) in (${sql.join(mentions.map((m) => sql`${m}`), sql`, `)})`);
          const customerName = `${customer.firstName ?? ""} ${customer.lastName ?? ""}`.trim()
            || customer.email
            || customer.id.slice(0, 8);
          const fromName = adminUserName(req);
          const link = `/admin/kunder/${customer.id}?tab=timeline&comment=${row.id}`;
          for (const u of matched) {
            if (adminId && u.id === adminId) continue;
            await storage.createAdminNotification({
              type: "mention",
              title: `${fromName} nevnte deg på ${customerName}`,
              message: parsed.data.body.slice(0, 280),
              link,
            });
          }
        }
      } catch (mentionErr) {
        logger.error(TAG, "mention-varsling feilet (ikke-fatal)", { error: String(mentionErr) });
      }

      // Task #2429 — Inkluder actorId/actorName i broadcasten så
      // `TimelineTab` kan ignorere selv-events og vise konflikt-banner
      // med navn på den som overstyrte (samme mønster som notater).
      broadcastCrossInstance("customer:activity_changed", {
        customerId: req.params.id,
        commentId: row.id,
        action: "created",
        actorId: adminUserId(req),
        actorName: adminUserName(req),
      });
      res.json({ comment: row });
    } catch (error: unknown) {
      logger.error(TAG, "create activity-comment feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre kommentar" });
    }
  });

  // Task #2429 — Inline-edit av egen aktivitets-kommentar. Server
  // håndhever forfatter-eierskap (eller superadmin-override) — UI viser
  // bare edit-knappen for egne rader, men direkte API-kall fra annen
  // admin avvises med 403 (IDOR-vern).
  const activityCommentPatchSchema = z.object({
    body: z.string().trim().min(1, "Kommentar-tekst er påkrevd").max(4000),
  });

  app.patch("/api/admin/customers/:id/activity-comments/:commentId", requireAdmin, async (req, res) => {
    const parsed = activityCommentPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig oppdatering" });
    }
    try {
      // Task #2429 — Eier- eller superadmin-sjekk før UPDATE. Vi henter
      // raden først så 404 og 403 kan skilles tydelig.
      const [existing] = await db
        .select({ id: customerActivityComments.id, adminId: customerActivityComments.adminId })
        .from(customerActivityComments)
        .where(and(
          eq(customerActivityComments.id, req.params.commentId),
          eq(customerActivityComments.customerId, req.params.id),
        ))
        .limit(1);
      if (!existing) return res.status(404).json({ error: "Kommentar ikke funnet" });
      const callerId = adminUserId(req);
      const isSuperadmin = req.session.role === "superadmin";
      if (!isSuperadmin && (!callerId || existing.adminId !== callerId)) {
        // Task #2433 — Audit-spor for IDOR-avslag, så vi kan oppdage
        // forsøk på cross-admin overstyring av andres kommentarer.
        await db.insert(auditLogs).values({
          adminUser: adminUserName(req),
          action: "activity_comment_patch_denied",
          entityType: "customer_activity_comment",
          entityId: req.params.commentId,
          details: {
            customerId: req.params.id,
            callerId,
            ownerId: existing.adminId,
            reason: "not_author",
          },
          ipAddress: req.ip ?? null,
        }).catch((err) => {
          logger.error(TAG, "audit insert failed (patch denied)", { error: String(err) });
        });
        return res.status(403).json({ error: "Kun forfatter kan endre denne kommentaren" });
      }
      // Task #2436 — Snapshot forrige versjon før PATCH overskriver,
      // så `customer_comment_revisions` får komplett historikk.
      const [prevBodyRow] = await db
        .select({
          body: customerActivityComments.body,
          adminId: customerActivityComments.adminId,
          updatedBy: customerActivityComments.updatedBy,
          updatedAt: customerActivityComments.updatedAt,
          createdAt: customerActivityComments.createdAt,
        })
        .from(customerActivityComments)
        .where(eq(customerActivityComments.id, req.params.commentId))
        .limit(1);
      if (prevBodyRow && prevBodyRow.body !== parsed.data.body) {
        await db.insert(customerCommentRevisions).values({
          entityType: "activity_comment",
          entityId: req.params.commentId,
          customerId: req.params.id,
          body: prevBodyRow.body,
          editorId: prevBodyRow.updatedBy ?? prevBodyRow.adminId ?? null,
          editedAt: prevBodyRow.updatedAt ?? prevBodyRow.createdAt,
        }).catch((err) => {
          logger.error(TAG, "snapshot activity-comment revision failed (ikke-fatal)", { error: String(err) });
        });
      }
      const [row] = await db
        .update(customerActivityComments)
        .set({
          body: parsed.data.body,
          updatedAt: new Date(),
          updatedBy: callerId,
        })
        .where(and(
          eq(customerActivityComments.id, req.params.commentId),
          eq(customerActivityComments.customerId, req.params.id),
        ))
        .returning();
      if (!row) return res.status(404).json({ error: "Kommentar ikke funnet" });
      broadcastCrossInstance("customer:activity_changed", {
        customerId: req.params.id,
        commentId: row.id,
        action: "updated",
        actorId: adminUserId(req),
        actorName: adminUserName(req),
      });
      res.json({ comment: row });
    } catch (error: unknown) {
      logger.error(TAG, "patch activity-comment feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere kommentar" });
    }
  });

  app.delete("/api/admin/customers/:id/activity-comments/:commentId", requireAdmin, async (req, res) => {
    try {
      // Task #2429 — Samme eier/superadmin-gating som PATCH for konsistent
      // tilgangskontroll på inline-kommentarer.
      const [existing] = await db
        .select({ id: customerActivityComments.id, adminId: customerActivityComments.adminId })
        .from(customerActivityComments)
        .where(and(
          eq(customerActivityComments.id, req.params.commentId),
          eq(customerActivityComments.customerId, req.params.id),
        ))
        .limit(1);
      if (!existing) return res.status(404).json({ error: "Kommentar ikke funnet" });
      const callerId = adminUserId(req);
      const isSuperadmin = req.session.role === "superadmin";
      if (!isSuperadmin && (!callerId || existing.adminId !== callerId)) {
        // Task #2433 — Audit-spor for IDOR-avslag på DELETE.
        await db.insert(auditLogs).values({
          adminUser: adminUserName(req),
          action: "activity_comment_delete_denied",
          entityType: "customer_activity_comment",
          entityId: req.params.commentId,
          details: {
            customerId: req.params.id,
            callerId,
            ownerId: existing.adminId,
            reason: "not_author",
          },
          ipAddress: req.ip ?? null,
        }).catch((err) => {
          logger.error(TAG, "audit insert failed (delete denied)", { error: String(err) });
        });
        return res.status(403).json({ error: "Kun forfatter kan slette denne kommentaren" });
      }
      const result = await db
        .delete(customerActivityComments)
        .where(and(
          eq(customerActivityComments.id, req.params.commentId),
          eq(customerActivityComments.customerId, req.params.id),
        ))
        .returning({ id: customerActivityComments.id });
      if (result.length === 0) return res.status(404).json({ error: "Kommentar ikke funnet" });
      broadcastCrossInstance("customer:activity_changed", {
        customerId: req.params.id,
        commentId: req.params.commentId,
        action: "deleted",
        actorId: adminUserId(req),
        actorName: adminUserName(req),
      });
      res.json({ ok: true });
    } catch (error: unknown) {
      logger.error(TAG, "delete activity-comment feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette kommentar" });
    }
  });

  // ===================================================================
  // Task #2436 — Full redigeringshistorikk for notater og inline
  // kommentarer. Returnerer alle tidligere versjoner sortert nyest
  // først, samt nåværende versjon. Bare forfatter eller superadmin
  // får se selve `body`-feltet — andre admins får kun metadata
  // (forfatter + tidsstempel) så de kan se AT noen har redigert
  // uten å lese sensitivt innhold.
  // ===================================================================
  async function loadRevisionRows(entityType: "note" | "activity_comment", entityId: string, customerId: string) {
    return db
      .select({
        id: customerCommentRevisions.id,
        body: customerCommentRevisions.body,
        editorId: customerCommentRevisions.editorId,
        editorName: sql<string | null>`coalesce(${users.displayName}, ${users.username})`,
        editedAt: customerCommentRevisions.editedAt,
      })
      .from(customerCommentRevisions)
      .leftJoin(users, eq(users.id, customerCommentRevisions.editorId))
      .where(and(
        eq(customerCommentRevisions.entityType, entityType),
        eq(customerCommentRevisions.entityId, entityId),
        eq(customerCommentRevisions.customerId, customerId),
      ))
      .orderBy(desc(customerCommentRevisions.editedAt))
      .limit(100);
  }

  function redactRevisions<R extends { id: string; body: string; editorId: string | null; editorName: string | null; editedAt: Date | null }>(
    rows: R[],
    canViewBody: boolean,
  ) {
    return rows.map((r) => ({
      id: r.id,
      editorId: r.editorId,
      editorName: r.editorName,
      editedAt: r.editedAt,
      body: canViewBody ? r.body : null,
      redacted: !canViewBody,
    }));
  }

  app.get("/api/admin/customers/:id/notes/:noteId/revisions", requireAdmin, async (req, res) => {
    try {
      const [note] = await db
        .select({
          id: customerNotes.id,
          adminId: customerNotes.adminId,
          adminName: sql<string | null>`coalesce(${users.displayName}, ${users.username})`,
          body: customerNotes.body,
          createdAt: customerNotes.createdAt,
          updatedAt: customerNotes.updatedAt,
          updatedBy: customerNotes.updatedBy,
          updatedByName: sql<string | null>`(
            select coalesce(u2.display_name, u2.username)
            from users u2 where u2.id = ${customerNotes.updatedBy}
          )`,
        })
        .from(customerNotes)
        .leftJoin(users, eq(users.id, customerNotes.adminId))
        .where(and(eq(customerNotes.id, req.params.noteId), eq(customerNotes.customerId, req.params.id)))
        .limit(1);
      if (!note) return res.status(404).json({ error: "Notat ikke funnet" });
      const callerId = adminUserId(req);
      const isSuperadmin = req.session.role === "superadmin";
      const canViewBody = isSuperadmin || (!!callerId && note.adminId === callerId);
      const rows = await loadRevisionRows("note", req.params.noteId, req.params.id);
      res.json({
        current: {
          body: canViewBody ? note.body : null,
          editorId: note.updatedBy ?? note.adminId,
          editorName: note.updatedByName ?? note.adminName,
          editedAt: note.updatedAt ?? note.createdAt,
          redacted: !canViewBody,
        },
        revisions: redactRevisions(rows, canViewBody),
        canViewBody,
      });
    } catch (error: unknown) {
      logger.error(TAG, "list note revisions feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente historikk" });
    }
  });

  app.get("/api/admin/customers/:id/activity-comments/:commentId/revisions", requireAdmin, async (req, res) => {
    try {
      const [comment] = await db
        .select({
          id: customerActivityComments.id,
          adminId: customerActivityComments.adminId,
          adminName: sql<string | null>`coalesce(${users.displayName}, ${users.username})`,
          body: customerActivityComments.body,
          createdAt: customerActivityComments.createdAt,
          updatedAt: customerActivityComments.updatedAt,
          updatedBy: customerActivityComments.updatedBy,
          updatedByName: sql<string | null>`(
            select coalesce(u2.display_name, u2.username)
            from users u2 where u2.id = ${customerActivityComments.updatedBy}
          )`,
        })
        .from(customerActivityComments)
        .leftJoin(users, eq(users.id, customerActivityComments.adminId))
        .where(and(
          eq(customerActivityComments.id, req.params.commentId),
          eq(customerActivityComments.customerId, req.params.id),
        ))
        .limit(1);
      if (!comment) return res.status(404).json({ error: "Kommentar ikke funnet" });
      const callerId = adminUserId(req);
      const isSuperadmin = req.session.role === "superadmin";
      const canViewBody = isSuperadmin || (!!callerId && comment.adminId === callerId);
      const rows = await loadRevisionRows("activity_comment", req.params.commentId, req.params.id);
      res.json({
        current: {
          body: canViewBody ? comment.body : null,
          editorId: comment.updatedBy ?? comment.adminId,
          editorName: comment.updatedByName ?? comment.adminName,
          editedAt: comment.updatedAt ?? comment.createdAt,
          redacted: !canViewBody,
        },
        revisions: redactRevisions(rows, canViewBody),
        canViewBody,
      });
    } catch (error: unknown) {
      logger.error(TAG, "list comment revisions feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente historikk" });
    }
  });

  // ===================================================================
  // Task #2386 — CSV-eksport av aktivitets-tidslinjen for én kunde.
  // Eksporterer kun ordre-rader (det stabile uttrekket) — pageviews/
  // funnel-events/touchpoints lever i hub-API'en og er for støyende
  // for et CSV-fokus. Inkluderer inline-kommentarer som egen kolonne.
  // ===================================================================
  app.get("/api/admin/customers/:id/timeline-export.csv", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });

      const orderRows = await db
        .select({
          id: orders.id,
          createdAt: orders.createdAt,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
          orderValue: orders.orderValue,
          currency: orders.currency,
          wooOrderId: orders.wooOrderId,
        })
        .from(orders)
        .where(eq(orders.customerId, req.params.id))
        .orderBy(desc(orders.createdAt))
        .limit(1000);

      const comments = await db
        .select({
          eventKey: customerActivityComments.eventKey,
          body: customerActivityComments.body,
          adminName: sql<string | null>`coalesce(${users.displayName}, ${users.username})`,
          createdAt: customerActivityComments.createdAt,
        })
        .from(customerActivityComments)
        .leftJoin(users, eq(users.id, customerActivityComments.adminId))
        .where(eq(customerActivityComments.customerId, req.params.id))
        .orderBy(customerActivityComments.createdAt);

      const commentsByKey = new Map<string, string[]>();
      for (const c of comments) {
        const tag = `${c.adminName ?? "admin"} ${c.createdAt?.toISOString() ?? ""}: ${c.body}`;
        const arr = commentsByKey.get(c.eventKey) ?? [];
        arr.push(tag);
        commentsByKey.set(c.eventKey, arr);
      }

      const escape = (v: unknown): string => {
        if (v == null) return "";
        const s = String(v).replace(/"/g, '""');
        return /[",\n;]/.test(s) ? `"${s}"` : s;
      };

      const header = ["timestamp", "kind", "id", "label", "value_ore", "currency", "status", "comments"].join(",");
      const lines: string[] = [header];
      for (const o of orderRows) {
        const eventKey = `order:${o.id}`;
        const cmt = (commentsByKey.get(eventKey) ?? []).join(" | ");
        lines.push([
          o.createdAt?.toISOString() ?? "",
          "order",
          o.wooOrderId ? `#${o.wooOrderId}` : o.id,
          `Ordre ${o.wooOrderId ?? o.id.slice(0, 8)}`,
          o.orderValue ?? 0,
          o.currency ?? "",
          [o.status, o.paymentStatus].filter(Boolean).join("/"),
          cmt,
        ].map(escape).join(","));
      }
      // Free-standing kommentarer som ikke er knyttet til en ordre
      // (f.eks. en pageview-kommentar) — eksporter dem som egne rader så
      // ingen blir borte fra revisjons-sporet.
      for (const [key, list] of commentsByKey) {
        if (key.startsWith("order:")) continue;
        lines.push([
          "",
          "comment",
          key,
          "",
          "",
          "",
          "",
          list.join(" | "),
        ].map(escape).join(","));
      }

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="kunde-${req.params.id}-tidslinje.csv"`,
      );
      // BOM så Excel åpner UTF-8 korrekt.
      res.send("\ufeff" + lines.join("\n"));
    } catch (error: unknown) {
      logger.error(TAG, "timeline-export feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke eksportere tidslinje" });
    }
  });
}
