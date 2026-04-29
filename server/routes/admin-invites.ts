import type { Express, Request } from "express";
import { storage } from "../storage";
import { requireAdmin, requireSuperAdmin } from "../auth";
import { db } from "../db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { z } from "zod";
import crypto from "node:crypto";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { sendUserInviteEmail } from "../email";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const inviteRoles = ["admin", "superadmin", "viewer", "editor", "marketer"] as const;

const createInviteSchema = z.object({
  email: z.string().email("Ugyldig e-postadresse"),
  role: z.enum(inviteRoles).default("viewer"),
  displayName: z.string().max(100).optional(),
});

const acceptInviteSchema = z.object({
  password: z.string().min(8, "Passord må være minst 8 tegn").max(200),
  displayName: z.string().max(100).optional(),
});

function buildAcceptUrl(req: Request, token: string): string {
  const proto = (req.headers["x-forwarded-proto"] as string)?.split(",")[0] || req.protocol || "https";
  const host = (req.headers["x-forwarded-host"] as string)?.split(",")[0] || req.get("host");
  return `${proto}://${host}/accept-invite/${token}`;
}

function publicInvite(invite: Awaited<ReturnType<typeof storage.getUserInviteByToken>>) {
  if (!invite) return null;
  const now = Date.now();
  const status = invite.acceptedAt
    ? "accepted"
    : invite.revokedAt
      ? "revoked"
      : invite.expiresAt.getTime() < now
        ? "expired"
        : "pending";
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    displayName: invite.displayName,
    invitedByEmail: invite.invitedByEmail,
    expiresAt: invite.expiresAt,
    acceptedAt: invite.acceptedAt,
    revokedAt: invite.revokedAt,
    emailSentAt: invite.emailSentAt,
    createdAt: invite.createdAt,
    status,
  };
}

export function registerAdminInviteRoutes(app: Express) {
  // Liste over alle invitasjoner (siste først)
  app.get("/api/admin/invites", requireAdmin, async (_req, res) => {
    try {
      const invites = await storage.listUserInvites();
      res.json(invites.map(publicInvite));
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente invitasjoner", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente invitasjoner" });
    }
  });

  // Opprett ny invitasjon — kun superadmin (matcher admin-users-endpoint)
  app.post("/api/admin/invites", requireSuperAdmin, async (req, res) => {
    try {
      const parsed = createInviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { email, role, displayName } = parsed.data;

      // Bruker finnes allerede?
      const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: "Bruker med denne e-posten finnes allerede" });
      }

      // Trekk tilbake eventuell aktiv invitasjon for samme e-post
      const active = await storage.getActiveInviteByEmail(email);
      if (active) {
        await storage.revokeUserInvite(active.id);
      }

      const token = crypto.randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

      let inviterEmail: string | null = null;
      if (req.session.userId) {
        const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.session.userId)).limit(1);
        inviterEmail = u?.email ?? null;
      }

      const invite = await storage.createUserInvite({
        email,
        role,
        displayName: displayName ?? null,
        token,
        invitedByUserId: req.session.userId ?? null,
        invitedByEmail: inviterEmail,
        expiresAt,
      });

      const acceptUrl = buildAcceptUrl(req, token);
      const sent = await sendUserInviteEmail({
        to: email,
        acceptUrl,
        role,
        inviterName: inviterEmail,
        expiresAt,
      });
      if (sent) {
        await storage.markInviteEmailSent(invite.id);
      }

      logAudit(req, "create", "user_invite", invite.id, { email, role, emailSent: sent });

      const refreshed = await storage.getUserInviteById(invite.id);
      res.json({
        invite: publicInvite(refreshed),
        emailSent: sent,
        acceptUrl,
      });
    } catch (error) {
      logger.error("Admin", "Kunne ikke opprette invitasjon", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette invitasjon" });
    }
  });

  // Send invitasjons-e-posten på nytt
  app.post("/api/admin/invites/:id/resend", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const invite = await storage.getUserInviteById(id);
      if (!invite) return res.status(404).json({ error: "Invitasjon ikke funnet" });
      if (invite.acceptedAt) return res.status(400).json({ error: "Invitasjonen er allerede akseptert" });
      if (invite.revokedAt) return res.status(400).json({ error: "Invitasjonen er trukket tilbake" });

      let inviterEmail: string | null = null;
      if (req.session.userId) {
        const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.session.userId)).limit(1);
        inviterEmail = u?.email ?? null;
      }
      const acceptUrl = buildAcceptUrl(req, invite.token);
      const sent = await sendUserInviteEmail({
        to: invite.email,
        acceptUrl,
        role: invite.role,
        inviterName: inviterEmail,
        expiresAt: invite.expiresAt,
      });
      if (sent) await storage.markInviteEmailSent(invite.id);
      logAudit(req, "update", "user_invite", invite.id, { action: "resend", emailSent: sent });

      const refreshed = await storage.getUserInviteById(invite.id);
      res.json({ invite: publicInvite(refreshed), emailSent: sent });
    } catch (error) {
      logger.error("Admin", "Kunne ikke sende invitasjon på nytt", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke sende invitasjon på nytt" });
    }
  });

  // Trekk tilbake invitasjon
  app.delete("/api/admin/invites/:id", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const invite = await storage.getUserInviteById(id);
      if (!invite) return res.status(404).json({ error: "Invitasjon ikke funnet" });
      if (invite.acceptedAt) return res.status(400).json({ error: "Invitasjonen er allerede akseptert" });
      const updated = await storage.revokeUserInvite(id);
      logAudit(req, "delete", "user_invite", id, { email: invite.email });
      res.json({ invite: publicInvite(updated) });
    } catch (error) {
      logger.error("Admin", "Kunne ikke trekke tilbake invitasjon", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke trekke tilbake invitasjon" });
    }
  });

  // Offentlig: Hent invitasjon for token (registreringsside trenger e-post + rolle)
  app.get("/api/auth/invites/:token", async (req, res) => {
    try {
      const invite = await storage.getUserInviteByToken(req.params.token);
      if (!invite) return res.status(404).json({ error: "Invitasjon ikke funnet" });
      if (invite.revokedAt) return res.status(410).json({ error: "Invitasjonen er trukket tilbake" });
      if (invite.acceptedAt) return res.status(410).json({ error: "Invitasjonen er allerede akseptert" });
      if (invite.expiresAt.getTime() < Date.now()) {
        return res.status(410).json({ error: "Invitasjonen er utløpt" });
      }
      res.json({
        email: invite.email,
        role: invite.role,
        displayName: invite.displayName,
        expiresAt: invite.expiresAt,
      });
    } catch (error) {
      logger.error("Auth", "Kunne ikke hente invitasjon", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente invitasjon" });
    }
  });

  // Offentlig: Aksepter invitasjon — opprett bruker + logg inn
  app.post("/api/auth/invites/:token/accept", async (req, res) => {
    try {
      const invite = await storage.getUserInviteByToken(req.params.token);
      if (!invite) return res.status(404).json({ error: "Invitasjon ikke funnet" });
      if (invite.revokedAt) return res.status(410).json({ error: "Invitasjonen er trukket tilbake" });
      if (invite.acceptedAt) return res.status(410).json({ error: "Invitasjonen er allerede akseptert" });
      if (invite.expiresAt.getTime() < Date.now()) {
        return res.status(410).json({ error: "Invitasjonen er utløpt" });
      }

      const parsed = acceptInviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { password, displayName } = parsed.data;

      // Sjekk at e-posten ikke har blitt opprettet i mellomtiden
      const existing = await db.select().from(users).where(eq(users.email, invite.email)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: "Bruker med denne e-posten finnes allerede" });
      }

      const hashed = await bcrypt.hash(password, 12);
      const [created] = await db.insert(users).values({
        username: invite.email,
        email: invite.email,
        password: hashed,
        role: invite.role,
        displayName: displayName || invite.displayName || invite.email.split("@")[0],
        active: true,
      }).returning({
        id: users.id,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
      });

      await storage.acceptUserInvite(invite.id, created.id);

      // Logg inn brukeren med en gang slik at de havner i admin-panelet
      req.session.userId = created.id;
      req.session.isAdmin = true;
      req.session.role = created.role;
      req.session.email = created.email;

      res.json({ user: created });
    } catch (error) {
      logger.error("Auth", "Kunne ikke akseptere invitasjon", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke akseptere invitasjon" });
    }
  });
}
