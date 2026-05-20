import type { Express, Request, Response } from "express";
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
import { grantFrontAccess, listFrontUsersByUser } from "../storage/fronts";

// Task #480 — owner-eller-superadmin guard for invite-flyt.
// Front-eiere må kunne invitere medlemmer til sine egne fronter.
// Returnerer settet av frontIds inviter har owner-rolle på (Set<string>),
// eller "*" som sentinel for super-admin (alle fronter).
async function getInviterScope(userId: string, isSuper: boolean): Promise<Set<string> | "*"> {
  if (isSuper) return "*";
  const grants = await listFrontUsersByUser(userId);
  return new Set(grants.filter((g) => g.role === "owner").map((g) => g.frontId));
}

// Pure validator for invite-payload mot inviters scope.
// Eksportert for unit-tester (server/routes/admin-invites.test.ts).
export type InviteAuthCheck =
  | { ok: true }
  | { ok: false; status: 403; reason: "role_not_allowed" | "front_outside_scope"; detail?: string };

export function checkInviteAuth(input: {
  scope: Set<string> | "*";
  role: string;
  frontRoles?: { frontId: string }[];
}): InviteAuthCheck {
  if (input.scope === "*") return { ok: true };
  if (input.role === "superadmin" || input.role === "admin") {
    return { ok: false, status: 403, reason: "role_not_allowed" };
  }
  if (input.frontRoles && input.frontRoles.length > 0) {
    const outside = input.frontRoles.filter((fr) => !(input.scope as Set<string>).has(fr.frontId));
    if (outside.length > 0) {
      return { ok: false, status: 403, reason: "front_outside_scope", detail: String(outside.length) };
    }
  }
  return { ok: true };
}

async function requireInviter(req: Request, res: Response): Promise<{ userId: string; scope: Set<string> | "*" } | null> {
  const userId = req.session?.userId;
  if (!userId) {
    res.status(401).json({ error: "Ikke innlogget" });
    return null;
  }
  const isSuper = req.session?.role === "superadmin";
  const scope = await getInviterScope(userId, isSuper);
  if (scope !== "*" && scope.size === 0) {
    res.status(403).json({ error: "Bare super-admin eller front-eiere kan invitere medlemmer" });
    return null;
  }
  return { userId, scope };
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const inviteRoles = ["admin", "superadmin", "viewer", "editor", "marketer"] as const;

// Task #480 — per-front rolle-tildelinger som påføres ved aksept.
const frontRoleEnum = ["owner", "editor", "viewer", "custom"] as const;
const frontRoleEntrySchema = z.object({
  frontId: z.string().min(1),
  role: z.enum(frontRoleEnum),
  customLabel: z.string().max(100).optional(),
});
type FrontRoleEntry = z.infer<typeof frontRoleEntrySchema>;

const createInviteSchema = z.object({
  email: z.string().email("Ugyldig e-postadresse"),
  role: z.enum(inviteRoles).default("viewer"),
  displayName: z.string().max(100).optional(),
  frontRoles: z.array(frontRoleEntrySchema).optional(),
  // Task #2944 — Forhåndsutfylt stilling og team. Tomme strenger
  // behandles som "ikke satt" så dagens flyt bevares.
  title: z.string().max(100).optional(),
  team: z.string().max(100).optional(),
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
    // Task #2946 — vis forhåndsutfylt stilling/team i invite-listen.
    // Task #2945 — frontRoles eksponeres så edit-modalen kan prefille.
    title: invite.title ?? null,
    team: invite.team ?? null,
    frontRoles: (invite.frontRoles as FrontRoleEntry[] | null) ?? null,
    status,
  };
}

// Task #2945 — PATCH-payload for redigering. Alle felter er valgfrie; kun
// medsendte felter oppdateres. `email`/`token`/`expiresAt` er bevisst utelatt
// så invitasjonslenken som allerede er sendt fortsatt fungerer.
const updateInviteSchema = z.object({
  role: z.enum(inviteRoles).optional(),
  displayName: z.string().max(100).nullable().optional(),
  title: z.string().max(100).nullable().optional(),
  team: z.string().max(100).nullable().optional(),
  frontRoles: z.array(frontRoleEntrySchema).nullable().optional(),
});

export function registerAdminInviteRoutes(app: Express) {
  // Liste over invitasjoner — super-admin ser alle. Front-eiere ser kun
  // invitasjoner de selv har sendt eller som dekker en av deres egne fronter.
  app.get("/api/admin/invites", requireAdmin, async (req, res) => {
    try {
      const inviter = await requireInviter(req, res);
      if (!inviter) return;
      const invites = await storage.listUserInvites();
      const filtered = inviter.scope === "*"
        ? invites
        : invites.filter((inv) => {
            if (inv.invitedByUserId === inviter.userId) return true;
            const fronts = ((inv.frontRoles as FrontRoleEntry[] | null) ?? []).map((fr) => fr.frontId);
            return fronts.some((f) => (inviter.scope as Set<string>).has(f));
          });
      res.json(filtered.map(publicInvite));
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente invitasjoner", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente invitasjoner" });
    }
  });

  // Opprett ny invitasjon — super-admin eller front-eier.
  // Front-eiere kan kun gi roller til fronter de selv eier (server-side
  // validering nedenfor). Super-admin kan invitere til hva som helst og
  // bruke globale roller (admin/superadmin); ikke-super-admin er begrenset
  // til viewer/editor/marketer for å unngå privilegie-eskalering.
  app.post("/api/admin/invites", requireAdmin, async (req, res) => {
    try {
      const inviter = await requireInviter(req, res);
      if (!inviter) return; // already wrote response
      const parsed = createInviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { email, role, displayName, frontRoles, title, team } = parsed.data;

      // Privilegie-tak for ikke-super-admin: kan ikke utstede admin/superadmin
      if (inviter.scope !== "*" && (role === "superadmin" || role === "admin")) {
        return res.status(403).json({ error: "Bare super-admin kan invitere admins" });
      }
      // Per-front roller må være innenfor inviters scope
      if (inviter.scope !== "*" && frontRoles && frontRoles.length > 0) {
        const outside = frontRoles.filter((fr) => !(inviter.scope as Set<string>).has(fr.frontId));
        if (outside.length > 0) {
          return res.status(403).json({
            error: `Du har ikke owner-tilgang til ${outside.length} av valgte fronter`,
          });
        }
      }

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
        // Task #480 — per-front roller påføres ved aksept
        frontRoles: frontRoles && frontRoles.length > 0 ? frontRoles : null,
        // Task #2944 — prefilled stilling/team. Tomme strenger lagres som null
        // så accept-flyten faller tilbake til dagens oppførsel.
        title: title?.trim() ? title.trim() : null,
        team: team?.trim() ? team.trim() : null,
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

  // Send invitasjons-e-posten på nytt — super-admin eller front-eier
  // som opprettet den (eller som eier en av invite.frontRoles-frontene).
  app.post("/api/admin/invites/:id/resend", requireAdmin, async (req, res) => {
    try {
      const inviter = await requireInviter(req, res);
      if (!inviter) return;
      const { id } = req.params;
      const invite = await storage.getUserInviteById(id);
      if (!invite) return res.status(404).json({ error: "Invitasjon ikke funnet" });
      if (inviter.scope !== "*") {
        const inviteFronts = ((invite.frontRoles as FrontRoleEntry[] | null) ?? []).map((fr) => fr.frontId);
        const ownsSome = inviteFronts.some((f) => (inviter.scope as Set<string>).has(f));
        const isInviter = invite.invitedByUserId === inviter.userId;
        if (!isInviter && !ownsSome) {
          return res.status(403).json({ error: "Du har ikke tilgang til denne invitasjonen" });
        }
      }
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

  // Task #2945 — Rediger en utestående invitasjon uten å rotere tokenet.
  // Lar superadmin/front-eier rette opp rolle, stilling, team, displayName og
  // per-front-roller på `pending`-invitasjoner. Email/token/expiresAt endres
  // ikke, så lenken som allerede er sendt fortsatt fungerer.
  app.patch("/api/admin/invites/:id", requireAdmin, async (req, res) => {
    try {
      const inviter = await requireInviter(req, res);
      if (!inviter) return;
      const { id } = req.params;
      const invite = await storage.getUserInviteById(id);
      if (!invite) return res.status(404).json({ error: "Invitasjon ikke funnet" });

      // Samme tilgangskontroll som resend/revoke: super-admin, inviter selv,
      // eller front-eier på en av invitasjonens fronter.
      if (inviter.scope !== "*") {
        const inviteFronts = ((invite.frontRoles as FrontRoleEntry[] | null) ?? []).map((fr) => fr.frontId);
        const ownsSome = inviteFronts.some((f) => (inviter.scope as Set<string>).has(f));
        const isInviter = invite.invitedByUserId === inviter.userId;
        if (!isInviter && !ownsSome) {
          return res.status(403).json({ error: "Du har ikke tilgang til denne invitasjonen" });
        }
      }

      if (invite.acceptedAt) return res.status(400).json({ error: "Invitasjonen er allerede akseptert" });
      if (invite.revokedAt) return res.status(400).json({ error: "Invitasjonen er trukket tilbake" });
      if (invite.expiresAt.getTime() < Date.now()) {
        return res.status(400).json({ error: "Invitasjonen er utløpt" });
      }

      const parsed = updateInviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const patch = parsed.data;

      // Effektive verdier etter patch — brukes til authz-sjekk slik at en
      // front-eier ikke kan eskalere til admin/superadmin eller flytte invitasjonen
      // til en front utenfor egen scope.
      const effectiveRole = patch.role ?? invite.role;
      const effectiveFrontRoles =
        patch.frontRoles === undefined
          ? ((invite.frontRoles as FrontRoleEntry[] | null) ?? undefined)
          : (patch.frontRoles ?? undefined);
      const authz = checkInviteAuth({
        scope: inviter.scope,
        role: effectiveRole,
        frontRoles: effectiveFrontRoles,
      });
      if (!authz.ok) {
        if (authz.reason === "role_not_allowed") {
          return res.status(403).json({ error: "Bare super-admin kan invitere admins" });
        }
        return res.status(403).json({
          error: `Du har ikke owner-tilgang til ${authz.detail ?? "noen"} av valgte fronter`,
        });
      }

      // Bygg storage-patch. Tomme strenger normaliseres til null så de
      // matcher dagens convention i createUserInvite.
      const storagePatch: {
        role?: string;
        displayName?: string | null;
        title?: string | null;
        team?: string | null;
        frontRoles?: FrontRoleEntry[] | null;
      } = {};
      if (patch.role !== undefined) storagePatch.role = patch.role;
      if (patch.displayName !== undefined) {
        storagePatch.displayName = patch.displayName?.trim() ? patch.displayName.trim() : null;
      }
      if (patch.title !== undefined) {
        storagePatch.title = patch.title?.trim() ? patch.title.trim() : null;
      }
      if (patch.team !== undefined) {
        storagePatch.team = patch.team?.trim() ? patch.team.trim() : null;
      }
      if (patch.frontRoles !== undefined) {
        storagePatch.frontRoles = patch.frontRoles && patch.frontRoles.length > 0 ? patch.frontRoles : null;
      }

      const updated = await storage.updateUserInvite(id, storagePatch);
      logAudit(req, "update", "user_invite", id, { action: "edit", fields: Object.keys(storagePatch) });
      res.json({ invite: publicInvite(updated) });
    } catch (error) {
      logger.error("Admin", "Kunne ikke redigere invitasjon", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke redigere invitasjon" });
    }
  });

  // Trekk tilbake invitasjon — super-admin eller front-eier
  app.delete("/api/admin/invites/:id", requireAdmin, async (req, res) => {
    try {
      const inviter = await requireInviter(req, res);
      if (!inviter) return;
      const { id } = req.params;
      const invite = await storage.getUserInviteById(id);
      if (!invite) return res.status(404).json({ error: "Invitasjon ikke funnet" });
      if (inviter.scope !== "*") {
        const inviteFronts = ((invite.frontRoles as FrontRoleEntry[] | null) ?? []).map((fr) => fr.frontId);
        const ownsSome = inviteFronts.some((f) => (inviter.scope as Set<string>).has(f));
        const isInviter = invite.invitedByUserId === inviter.userId;
        if (!isInviter && !ownsSome) {
          return res.status(403).json({ error: "Du har ikke tilgang til denne invitasjonen" });
        }
      }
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
        // Task #2944 — prefilled stilling/team fra invitasjonen
        title: invite.title ?? null,
        team: invite.team ?? null,
        active: true,
      }).returning({
        id: users.id,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
      });

      await storage.acceptUserInvite(invite.id, created.id);

      // Task #480 — påfør per-front roller fra invitasjonen.
      const inviteFrontRoles = (invite.frontRoles as FrontRoleEntry[] | null) ?? null;
      if (inviteFrontRoles && Array.isArray(inviteFrontRoles)) {
        for (const fr of inviteFrontRoles) {
          try {
            await grantFrontAccess({
              userId: created.id,
              frontId: fr.frontId,
              role: fr.role,
              customLabel: fr.customLabel ?? null,
              grantedBy: invite.invitedByUserId,
            });
          } catch (err) {
            logger.error("Auth", "Kunne ikke påføre front-rolle ved aksept", { frontId: fr.frontId, error: String(err) });
          }
        }
      }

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
