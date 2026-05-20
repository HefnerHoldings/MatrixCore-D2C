// Task #480 — admin-me-endepunkter: lister fronter brukeren har tilgang til
// (for site-switcher i top-bar), bytter aktiv front i sesjonen, og leverer
// network-admin-data for super-admin.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { users, fronts, frontUsers, orders, subscriptions, providerDisputes, adminAuditLog } from "@shared/schema";
import { eq, and, sql, inArray, desc } from "drizzle-orm";
import { requireAdmin, requireSuperAdmin } from "../auth";
import * as frontsStore from "../storage/fronts";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { ObjectStorageService } from "../replit_integrations/object_storage/objectStorage";

// Helsestatus for en front. Pure funksjon — eksportert for testing.
// `down`  = front er deaktivert
// `warn`  = mangler admin-tildeling, ingen innlogging siste 14 dager,
//           åpne disputer, eller betalings-feilrate ≥ 5% siste 30 dager
// `ok`    = aktiv + minst én admin + nylig innlogging + ingen åpne disputer
//           + betalings-feilrate < 5%
export const FRONT_HEALTH_LOGIN_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const FRONT_HEALTH_PAYMENT_FAILURE_THRESHOLD = 0.05;
export type FrontHealth = "ok" | "warn" | "down";
export function computeFrontHealth(input: {
  isActive: boolean;
  adminCount: number;
  lastLoginAt: Date | null;
  now: Date;
  // Task #480 — utvidede operative helse-signaler.
  openDisputes?: number;
  orders30d?: number;
  paymentFailures30d?: number;
}): FrontHealth {
  if (!input.isActive) return "down";
  if (input.adminCount <= 0) return "warn";
  if (!input.lastLoginAt) return "warn";
  const recent = input.now.getTime() - input.lastLoginAt.getTime() <= FRONT_HEALTH_LOGIN_WINDOW_MS;
  if (!recent) return "warn";
  if ((input.openDisputes ?? 0) > 0) return "warn";
  // Drift-status: andel ordre med payment_status='failed' siste 30d.
  const orders = input.orders30d ?? 0;
  const failures = input.paymentFailures30d ?? 0;
  if (orders > 0 && failures / orders >= FRONT_HEALTH_PAYMENT_FAILURE_THRESHOLD) return "warn";
  return "ok";
}

// ---------------------------------------------------------------------------
// GET /api/admin/me/fronts — fronter brukeren har tilgang til, m/ rolle.
// Superadmin får ALLE aktive fronter (rolle "owner").
// ---------------------------------------------------------------------------
async function listMyFronts(req: Request, res: Response) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: "Ikke autorisert" });
    const userId = req.session.userId;
    const role = req.session.role;

    const allFronts = await frontsStore.getFronts();

    // Superadmin har implisitt eier-tilgang til alt.
    if (role === "superadmin") {
      const list = allFronts
        .filter((f) => f.isActive !== false)
        .map((f) => ({
          id: f.id,
          slug: f.slug,
          name: f.name,
          domain: f.domain,
          primaryColor: f.primaryColor,
          logoUrl: f.logoUrl,
          isDefault: f.isDefault,
          role: "owner" as const,
          customLabel: null as string | null,
        }));
      return res.json({ activeFrontId: req.session.frontId ?? null, fronts: list });
    }

    const grants = await frontsStore.listFrontUsersByUser(userId);
    const grantsByFront = new Map(grants.map((g) => [g.frontId, g]));
    const list = allFronts
      .filter((f) => grantsByFront.has(f.id) && f.isActive !== false)
      .map((f) => {
        const g = grantsByFront.get(f.id)!;
        return {
          id: f.id,
          slug: f.slug,
          name: f.name,
          domain: f.domain,
          primaryColor: f.primaryColor,
          logoUrl: f.logoUrl,
          isDefault: f.isDefault,
          role: g.role as "owner" | "editor" | "viewer" | "custom",
          customLabel: g.customLabel,
        };
      });

    res.json({ activeFrontId: req.session.frontId ?? null, fronts: list });
  } catch (error) {
    logger.error("AdminMe", "Kunne ikke hente fronter", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke hente fronter" });
  }
}

// ---------------------------------------------------------------------------
// POST /api/admin/me/active-front — bytt aktiv front i sesjonen.
// Body: { frontId: string }
// ---------------------------------------------------------------------------
const setActiveFrontSchema = z.object({
  frontId: z.string().min(1, "frontId er påkrevd"),
});

// ---------------------------------------------------------------------------
// Task #1668 — PATCH /api/admin/me/preferred-locale
//
// Lagrer brukerens foretrukne admin-UI-språk på `users.preferred_locale`,
// slik at valget følger med ved innlogging på en ny enhet. Klienten lagrer
// også i localStorage for umiddelbar effekt; dette endepunktet er den
// kryss-enhets-persistente kilden.
// ---------------------------------------------------------------------------
const setPreferredLocaleSchema = z.object({
  preferredLocale: z.enum(["nb", "en"]),
});

// ---------------------------------------------------------------------------
// Task #1672 — PATCH /api/admin/me/display-preferences
//
// Lagrer brukerens foretrukne tidssone og datoformat på admin-profilen,
// slik at tidsstempler i admin-UIet vises lokalt for brukeren uavhengig
// av hvilken enhet de logger inn fra. Begge feltene er valgfrie og kan
// settes uavhengig (eller settes til null for å fjerne valget).
// ---------------------------------------------------------------------------
const ALLOWED_DATE_FORMATS = ["dd.MM.yyyy", "yyyy-MM-dd", "MM/dd/yyyy", "dd/MM/yyyy"] as const;

function isValidIanaTimezone(tz: string): boolean {
  // Validerer mot Intl runtime — fanger ukjente IANA-navn uten å vedlikeholde
  // en hardkodet allow-list. Tom streng eller åpenbart ugyldig kaster.
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const ALLOWED_DASHBOARD_PERIOD_DAYS = [7, 14, 30, 60, 90, 180, 365] as const;

const setDisplayPreferencesSchema = z
  .object({
    preferredTimezone: z
      .string()
      .max(64)
      .nullable()
      .optional()
      .refine((v) => v == null || v === "" || isValidIanaTimezone(v), {
        message: "Ugyldig tidssone",
      }),
    preferredDateFormat: z
      .enum(ALLOWED_DATE_FORMATS)
      .nullable()
      .optional(),
    // Task #2389 — Per-admin lagret tidsrom for dashboard/rapporter.
    dashboardPeriodDays: z
      .number()
      .int()
      .refine((v) => (ALLOWED_DASHBOARD_PERIOD_DAYS as readonly number[]).includes(v), {
        message: "Ugyldig dashboard-periode",
      })
      .nullable()
      .optional(),
  })
  .refine(
    (v) =>
      v.preferredTimezone !== undefined ||
      v.preferredDateFormat !== undefined ||
      v.dashboardPeriodDays !== undefined,
    { message: "Minst ett felt må oppgis" },
  );

async function setDisplayPreferences(req: Request, res: Response) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: "Ikke autorisert" });
    const parsed = setDisplayPreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
    }
    const patch: {
      preferredTimezone?: string | null;
      preferredDateFormat?: string | null;
      dashboardPeriodDays?: number | null;
    } = {};
    if (parsed.data.preferredTimezone !== undefined) {
      patch.preferredTimezone = parsed.data.preferredTimezone === "" ? null : parsed.data.preferredTimezone;
    }
    if (parsed.data.preferredDateFormat !== undefined) {
      patch.preferredDateFormat = parsed.data.preferredDateFormat;
    }
    if (parsed.data.dashboardPeriodDays !== undefined) {
      patch.dashboardPeriodDays = parsed.data.dashboardPeriodDays;
    }
    await db.update(users).set(patch).where(eq(users.id, req.session.userId));
    logAudit(req, "update", "user_display_preferences", req.session.userId, patch);
    res.json({
      ok: true,
      preferredTimezone: patch.preferredTimezone ?? null,
      preferredDateFormat: patch.preferredDateFormat ?? null,
      dashboardPeriodDays: patch.dashboardPeriodDays ?? null,
    });
  } catch (error) {
    logger.error("AdminMe", "Kunne ikke lagre visnings-preferanser", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke lagre preferanser" });
  }
}

// ---------------------------------------------------------------------------
// Task #2935 — PATCH /api/admin/me/profile-info
//
// Lagrer agentens tittel/stilling og team/avdeling på `users.title` /
// `users.team`. Begge er valgfrie — tomme strenger lagres som NULL slik
// at chat-popoveren faller pent tilbake til generisk "Kundestøtte".
// Vises i den kunde-vendte ChatBubble-popoveren under agentens navn.
// ---------------------------------------------------------------------------
const setProfileInfoSchema = z
  .object({
    title: z.string().max(120).nullable().optional(),
    team: z.string().max(120).nullable().optional(),
  })
  .refine((v) => v.title !== undefined || v.team !== undefined, {
    message: "Minst ett felt må oppgis",
  });

function normalizeProfileInfoPatch(input: z.infer<typeof setProfileInfoSchema>) {
  const patch: { title?: string | null; team?: string | null } = {};
  if (input.title !== undefined) {
    const trimmed = (input.title ?? "").trim();
    patch.title = trimmed.length > 0 ? trimmed : null;
  }
  if (input.team !== undefined) {
    const trimmed = (input.team ?? "").trim();
    patch.team = trimmed.length > 0 ? trimmed : null;
  }
  return patch;
}

async function setProfileInfo(req: Request, res: Response) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: "Ikke autorisert" });
    const parsed = setProfileInfoSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
    }
    const patch = normalizeProfileInfoPatch(parsed.data);
    await db.update(users).set(patch).where(eq(users.id, req.session.userId));
    logAudit(req, "update", "user_profile_info", req.session.userId, patch);
    res.json({
      ok: true,
      title: patch.title ?? null,
      team: patch.team ?? null,
    });
  } catch (error) {
    logger.error("AdminMe", "Kunne ikke lagre profil-info", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke lagre profil-info" });
  }
}

async function setPreferredLocale(req: Request, res: Response) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: "Ikke autorisert" });
    const parsed = setPreferredLocaleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
    }
    const { preferredLocale } = parsed.data;
    await db
      .update(users)
      .set({ preferredLocale })
      .where(eq(users.id, req.session.userId));
    logAudit(req, "update", "user_preferred_locale", req.session.userId, { preferredLocale });
    res.json({ ok: true, preferredLocale });
  } catch (error) {
    logger.error("AdminMe", "Kunne ikke lagre språkvalg", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke lagre språkvalg" });
  }
}

// ---------------------------------------------------------------------------
// Task #2929 — PATCH /api/admin/me/avatar
//
// Lagrer en profilbilde-URL på `users.avatar_url` for innlogget admin.
// Klient-flyt:
//   1. POST /api/uploads/request-url  → får signed PUT-URL + objectPath
//   2. PUT direkte til GCS med fil-bytes
//   3. PATCH /api/admin/me/avatar { avatarUrl: <uploadURL eller objectPath> }
//      — vi normaliserer og setter ACL public (avataren vises i kunde-vendt
//      chat-widget der besøkende ikke er innlogget).
// Sender `{ avatarUrl: null }` for å fjerne bildet igjen.
// ---------------------------------------------------------------------------
const setAvatarSchema = z.object({
  avatarUrl: z.string().max(2048).nullable(),
});

async function setAvatar(req: Request, res: Response) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: "Ikke autorisert" });
    const parsed = setAvatarSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
    }
    const raw = parsed.data.avatarUrl;
    let normalized: string | null = null;
    if (raw && raw.trim().length > 0) {
      const svc = new ObjectStorageService();
      try {
        // Aksepter både signed PUT-URL (https://storage.googleapis.com/...)
        // og normalisert /objects/<id>-sti. trySetObjectEntityAclPolicy
        // setter ACL=public slik at den kunde-vendte chat-widgeten (uten
        // innlogging) kan vise bildet, og returnerer den normaliserte
        // /objects/<id>-stien som vi lagrer i DB.
        normalized = await svc.trySetObjectEntityAclPolicy(raw, {
          owner: req.session.userId,
          visibility: "public",
        }, {
          // Beste-innsats cost-tracking: ingen tenant-kontekst på admin-me-
          // endepunktet, så vi sender tom; metoden hopper over emit hvis
          // tenantId mangler.
          refType: "admin_avatar",
          refId: req.session.userId,
          subCategory: "admin_avatar",
        });
      } catch (err) {
        logger.error("AdminMe", "Kunne ikke normalisere avatar-URL", { error: String(err) });
        return res.status(400).json({ error: "Ugyldig opplastings-URL" });
      }
    }
    await db
      .update(users)
      .set({ avatarUrl: normalized })
      .where(eq(users.id, req.session.userId));
    logAudit(req, "update", "user_avatar", req.session.userId, { avatarUrl: normalized });
    res.json({ ok: true, avatarUrl: normalized });
  } catch (error) {
    logger.error("AdminMe", "Kunne ikke lagre profilbilde", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke lagre profilbilde" });
  }
}

// ---------------------------------------------------------------------------
// Task #2933 — PATCH /api/admin/users/:id/avatar
//
// Superadmin kan sette eller fjerne profilbilde på en annen admin-bruker
// (nyttig ved onboarding av kundebehandlere). Gjenbruker samme to-stegs
// upload-flyt og normaliserings/ACL-logikk som `/api/admin/me/avatar`,
// men målbrukeren oppgis som path-param og guarden krever superadmin.
// ---------------------------------------------------------------------------
async function setUserAvatar(req: Request, res: Response) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: "Ikke autorisert" });
    const targetId = req.params.id;
    if (!targetId) return res.status(400).json({ error: "Mangler bruker-id" });
    const parsed = setAvatarSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
    }
    const [target] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);
    if (!target) return res.status(404).json({ error: "Bruker ikke funnet" });

    const raw = parsed.data.avatarUrl;
    let normalized: string | null = null;
    if (raw && raw.trim().length > 0) {
      const svc = new ObjectStorageService();
      try {
        normalized = await svc.trySetObjectEntityAclPolicy(raw, {
          owner: targetId,
          visibility: "public",
        }, {
          refType: "admin_avatar",
          refId: targetId,
          subCategory: "admin_avatar",
        });
      } catch (err) {
        logger.error("AdminMe", "Kunne ikke normalisere avatar-URL", { error: String(err) });
        return res.status(400).json({ error: "Ugyldig opplastings-URL" });
      }
    }
    await db
      .update(users)
      .set({ avatarUrl: normalized })
      .where(eq(users.id, targetId));
    logAudit(req, "update", "user_avatar", targetId, {
      avatarUrl: normalized,
      targetUserId: targetId,
      actorUserId: req.session.userId,
    });
    res.json({ ok: true, userId: targetId, avatarUrl: normalized });
  } catch (error) {
    logger.error("AdminMe", "Kunne ikke lagre profilbilde for bruker", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke lagre profilbilde" });
  }
}

// ---------------------------------------------------------------------------
// Task #2938 — PATCH /api/admin/users/:id/profile-info
//
// Superadmin kan sette stilling/tittel og team/avdeling på en annen admin-
// bruker (gjenbruker `setProfileInfoSchema` fra `/api/admin/me/profile-info`
// slik at validering og normalisering er identisk). Brukes fra
// `TeamMedlemDetaljDrawer` ved onboarding av kundebehandlere.
// ---------------------------------------------------------------------------
async function setUserProfileInfo(req: Request, res: Response) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: "Ikke autorisert" });
    const targetId = req.params.id;
    if (!targetId) return res.status(400).json({ error: "Mangler bruker-id" });
    const parsed = setProfileInfoSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
    }
    const [target] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);
    if (!target) return res.status(404).json({ error: "Bruker ikke funnet" });

    const patch = normalizeProfileInfoPatch(parsed.data);
    await db.update(users).set(patch).where(eq(users.id, targetId));
    logAudit(req, "update", "user_profile_info", targetId, {
      ...patch,
      targetUserId: targetId,
      actorUserId: req.session.userId,
    });
    res.json({
      ok: true,
      userId: targetId,
      title: patch.title ?? null,
      team: patch.team ?? null,
    });
  } catch (error) {
    logger.error("AdminMe", "Kunne ikke lagre profil-info for bruker", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke lagre profil-info" });
  }
}

async function setActiveFront(req: Request, res: Response) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: "Ikke autorisert" });
    const parsed = setActiveFrontSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
    }
    const { frontId } = parsed.data;
    const front = await frontsStore.getFrontById(frontId);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });

    // Superadmin kan bytte fritt; alle andre må ha en front_users-rad.
    const role = req.session.role;
    if (role !== "superadmin") {
      const hasAccess = await frontsStore.userHasFrontAccess(req.session.userId, frontId);
      if (!hasAccess) return res.status(403).json({ error: "Ingen tilgang til denne fronten" });
    }

    req.session.frontId = frontId;
    await new Promise<void>((resolve, reject) =>
      req.session.save((err) => (err ? reject(err) : resolve())),
    );
    logAudit(req, "update", "session_active_front", frontId, { frontSlug: front.slug });
    res.json({ ok: true, frontId, slug: front.slug, name: front.name });
  } catch (error) {
    logger.error("AdminMe", "Kunne ikke bytte aktiv front", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke bytte aktiv front" });
  }
}

// ---------------------------------------------------------------------------
// GET /api/admin/network/fronts — super-admin: liste alle fronter med KPIer
// (ordre siste 30 dager, kunder, helse-status, sist innloggede admin).
// ---------------------------------------------------------------------------
async function networkFrontsOverview(_req: Request, res: Response) {
  try {
    const allFronts = await frontsStore.getFronts();
    if (allFronts.length === 0) return res.json({ fronts: [] });

    const frontIds = allFronts.map((f) => f.id);
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // Ordre-aggregat siste 30 dager per front (count + sum orderValue).
    const orderAgg = await db
      .select({
        frontId: orders.frontId,
        count: sql<number>`count(*)::int`,
        totalSum: sql<number>`coalesce(sum(${orders.orderValue}),0)::float`,
      })
      .from(orders)
      .where(and(inArray(orders.frontId, frontIds), sql`${orders.createdAt} >= ${since}`))
      .groupBy(orders.frontId);
    const orderMap = new Map(orderAgg.map((r) => [r.frontId!, r]));

    // Betalings-feilrate siste 30 dager — `payment_status='failed'`.
    const failureAgg = await db
      .select({
        frontId: orders.frontId,
        failed: sql<number>`count(*) filter (where ${orders.paymentStatus} = 'failed')::int`,
      })
      .from(orders)
      .where(and(inArray(orders.frontId, frontIds), sql`${orders.createdAt} >= ${since}`))
      .groupBy(orders.frontId);
    const failureMap = new Map(failureAgg.map((r) => [r.frontId!, r.failed]));

    // Aktive abonnementer per front (engine='internal' eller 'woo' med status='active').
    const subAgg = await db
      .select({
        frontId: subscriptions.frontId,
        active: sql<number>`count(*) filter (where ${subscriptions.status} = 'active')::int`,
        total: sql<number>`count(*)::int`,
      })
      .from(subscriptions)
      .where(inArray(subscriptions.frontId, frontIds))
      .groupBy(subscriptions.frontId);
    const subMap = new Map(subAgg.map((r) => [r.frontId!, r]));

    // Åpne disputer per front — alt som ikke er lukket eller vunnet.
    const disputeAgg = await db
      .select({
        frontId: providerDisputes.frontId,
        open: sql<number>`count(*) filter (where ${providerDisputes.status} not in ('won','lost','warning_closed'))::int`,
      })
      .from(providerDisputes)
      .where(inArray(providerDisputes.frontId, frontIds))
      .groupBy(providerDisputes.frontId);
    const disputeMap = new Map(disputeAgg.map((r) => [r.frontId!, r.open]));

    // Kunder-aggregat — totalt antall kunder per front (gjennom orders).
    const customerAgg = await db
      .select({
        frontId: orders.frontId,
        customers: sql<number>`count(distinct ${orders.customerId})::int`,
      })
      .from(orders)
      .where(inArray(orders.frontId, frontIds))
      .groupBy(orders.frontId);
    const customerMap = new Map(customerAgg.map((r) => [r.frontId!, r.customers]));

    // Sist innloggede admin per front via front_users join users.
    const allGrants = await frontsStore.listAllFrontUsers();
    const userIds = Array.from(new Set(allGrants.map((g) => g.userId)));
    const userRows = userIds.length
      ? await db
          .select({ id: users.id, email: users.email, displayName: users.displayName, lastLoginAt: users.lastLoginAt })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
    const usersById = new Map(userRows.map((u) => [u.id, u]));

    const lastLoginByFront = new Map<string, { email: string; displayName: string | null; lastLoginAt: Date | null }>();
    for (const g of allGrants) {
      const u = usersById.get(g.userId);
      if (!u || !u.lastLoginAt) continue;
      const cur = lastLoginByFront.get(g.frontId);
      if (!cur || (cur.lastLoginAt && u.lastLoginAt > cur.lastLoginAt) || !cur.lastLoginAt) {
        lastLoginByFront.set(g.frontId, { email: u.email, displayName: u.displayName, lastLoginAt: u.lastLoginAt });
      }
    }

    const adminCountByFront = new Map<string, number>();
    for (const g of allGrants) {
      adminCountByFront.set(g.frontId, (adminCountByFront.get(g.frontId) ?? 0) + 1);
    }

    const out = allFronts.map((f) => {
      const orderRow = orderMap.get(f.id);
      const lastLogin = lastLoginByFront.get(f.id) ?? null;
      const sub = subMap.get(f.id);
      const failures = failureMap.get(f.id) ?? 0;
      const openDisputes = disputeMap.get(f.id) ?? 0;
      const orders30d = orderRow?.count ?? 0;
      const health = computeFrontHealth({
        isActive: f.isActive !== false,
        adminCount: adminCountByFront.get(f.id) ?? 0,
        lastLoginAt: lastLogin?.lastLoginAt ?? null,
        now: new Date(),
        openDisputes,
        orders30d,
        paymentFailures30d: failures,
      });

      return {
        id: f.id,
        slug: f.slug,
        name: f.name,
        domain: f.domain,
        primaryColor: f.primaryColor,
        logoUrl: f.logoUrl,
        isDefault: !!f.isDefault,
        isActive: f.isActive !== false,
        health,
        kpi: {
          orders30d,
          revenue30d: orderRow?.totalSum ?? 0,
          customersTotal: customerMap.get(f.id) ?? 0,
          adminCount: adminCountByFront.get(f.id) ?? 0,
          subscriptionsActive: sub?.active ?? 0,
          subscriptionsTotal: sub?.total ?? 0,
          paymentFailures30d: failures,
          openDisputes,
        },
        lastLogin: lastLogin
          ? {
              email: lastLogin.email,
              displayName: lastLogin.displayName,
              at: lastLogin.lastLoginAt?.toISOString() ?? null,
            }
          : null,
      };
    });

    res.json({ fronts: out });
  } catch (error) {
    logger.error("AdminMe", "Network-oversikt feilet", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke hente network-oversikt" });
  }
}

// ---------------------------------------------------------------------------
// Front-users administrasjon (super-admin).
// ---------------------------------------------------------------------------
async function listFrontUsersForFront(req: Request, res: Response) {
  try {
    const { frontId } = req.params;
    const front = await frontsStore.getFrontById(frontId);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    const grants = await frontsStore.listFrontUsersByFront(frontId);
    if (grants.length === 0) return res.json({ frontId, users: [] });
    const userIds = grants.map((g) => g.userId);
    const userRows = await db
      .select({ id: users.id, email: users.email, displayName: users.displayName, role: users.role, active: users.active })
      .from(users)
      .where(inArray(users.id, userIds));
    const usersById = new Map(userRows.map((u) => [u.id, u]));
    const out = grants
      .map((g) => {
        const u = usersById.get(g.userId);
        if (!u) return null;
        return {
          userId: u.id,
          email: u.email,
          displayName: u.displayName,
          systemRole: u.role,
          active: u.active,
          frontRole: g.role,
          customLabel: g.customLabel,
          grantedAt: g.grantedAt,
          grantedBy: g.grantedBy,
        };
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
    res.json({ frontId, users: out });
  } catch (error) {
    logger.error("AdminMe", "Front-users-liste feilet", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke hente front-brukere" });
  }
}

const grantFrontAccessSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(["owner", "editor", "viewer", "custom"]),
  customLabel: z.string().max(60).optional().nullable(),
});

async function grantAccess(req: Request, res: Response) {
  try {
    const { frontId } = req.params;
    const front = await frontsStore.getFrontById(frontId);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    const parsed = grantFrontAccessSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
    }
    const { userId, role, customLabel } = parsed.data;
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (!user) return res.status(404).json({ error: "Bruker ikke funnet" });
    const grant = await frontsStore.grantFrontAccess({
      userId,
      frontId,
      role,
      customLabel: role === "custom" ? customLabel ?? null : null,
      grantedBy: req.session.userId ?? null,
    });
    logAudit(req, "create", "front_user", grant.id, { userId, frontId, role });
    res.json({ grant });
  } catch (error) {
    logger.error("AdminMe", "Tildeling av front-tilgang feilet", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke tildele tilgang" });
  }
}

async function revokeAccess(req: Request, res: Response) {
  try {
    const { frontId, userId } = req.params;
    const ok = await frontsStore.revokeFrontAccess(userId, frontId);
    logAudit(req, "delete", "front_user", `${userId}:${frontId}`, { ok });
    res.json({ ok });
  } catch (error) {
    logger.error("AdminMe", "Fjerning av front-tilgang feilet", { error: String(error) });
    res.status(500).json({ error: "Kunne ikke fjerne tilgang" });
  }
}

// ---------------------------------------------------------------------------
// Routes-registrering.
// ---------------------------------------------------------------------------
// Task #797 — siste 200 strukturerte tilgangs-events (denied/allowed) fra
// `admin_audit_log`. Bare super-admin: dette inneholder IP-er og endepunkter
// som ikke skal være synlig for vanlige front-admins.
async function listAdminAccessLog(req: Request, res: Response) {
  try {
    const limitRaw = Number.parseInt(String(req.query.limit ?? "200"), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 500) : 200;
    const rows = await db
      .select({
        id: adminAuditLog.id,
        userId: adminAuditLog.userId,
        username: users.username,
        role: adminAuditLog.role,
        frontId: adminAuditLog.frontId,
        ipAddress: adminAuditLog.ipAddress,
        method: adminAuditLog.method,
        endpoint: adminAuditLog.endpoint,
        resourceType: adminAuditLog.resourceType,
        resourceId: adminAuditLog.resourceId,
        outcome: adminAuditLog.outcome,
        reason: adminAuditLog.reason,
        details: adminAuditLog.details,
        createdAt: adminAuditLog.createdAt,
      })
      .from(adminAuditLog)
      .leftJoin(users, eq(adminAuditLog.userId, users.id))
      .orderBy(desc(adminAuditLog.createdAt))
      .limit(limit);
    res.json({ events: rows, total: rows.length });
  } catch (err) {
    logger.error("AdminAccessLog", "Failed to list events", {
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({ error: "internal_error" });
  }
}

export function registerAdminMeRoutes(app: Express) {
  app.get("/api/admin/me/fronts", requireAdmin, listMyFronts);
  app.post("/api/admin/me/active-front", requireAdmin, setActiveFront);
  // Task #1668 — Lagre/oppdater UI-språk-preferanse for innlogget admin.
  app.patch("/api/admin/me/preferred-locale", requireAdmin, setPreferredLocale);
  // Task #1672 — Lagre/oppdater tidssone og datoformat for innlogget admin.
  app.patch("/api/admin/me/display-preferences", requireAdmin, setDisplayPreferences);
  // Task #2935 — Lagre tittel og team for innlogget admin (vises i kunde-
  // vendt chat-popover under agentens navn).
  app.patch("/api/admin/me/profile-info", requireAdmin, setProfileInfo);
  // Task #2929 — Profilbilde for innlogget admin (vises i admin-header og
  // i kunde-vendt chat-widget når agenten har overtatt samtalen).
  app.patch("/api/admin/me/avatar", requireAdmin, setAvatar);
  // Task #2933 — Superadmin kan sette/fjerne profilbilde på andre admin-brukere
  // direkte fra `TeamMedlemDetaljDrawer` i Team & roller.
  app.patch("/api/admin/users/:id/avatar", requireSuperAdmin, setUserAvatar);
  // Task #2938 — Superadmin kan sette stilling/team på andre admin-brukere
  // direkte fra `TeamMedlemDetaljDrawer` (gjenbruker valideringen fra
  // `/api/admin/me/profile-info`).
  app.patch("/api/admin/users/:id/profile-info", requireSuperAdmin, setUserProfileInfo);
  app.get("/api/admin/network/fronts", requireSuperAdmin, networkFrontsOverview);
  app.get("/api/admin/network/fronts/:frontId/users", requireSuperAdmin, listFrontUsersForFront);
  app.post("/api/admin/network/fronts/:frontId/users", requireSuperAdmin, grantAccess);
  app.delete("/api/admin/network/fronts/:frontId/users/:userId", requireSuperAdmin, revokeAccess);
  // Task #797 — strukturert tilgangs-logg.
  app.get("/api/admin/admin-access-log", requireSuperAdmin, listAdminAccessLog);
}
