// Task #2441 (Kategori D) — Storefront B2B-endepunkter.
// Task #2453 — B2B-login-flow på storefronten + sesjons-basert
// resolusjon av (businessAccountId, customerId, tenantId).
//
// MVP-1 aksepterte (businessAccountId, customerId) i request-body siden
// vi ikke hadde noen B2B-sesjon på storefronten. I prod må B2B-brukere
// kunne logge inn via egen flow — ikke samme cookie som B2C — og rutene
// må hente identitet fra `req.session` i stedet for body. Body-felter
// for `businessAccountId` blir nå avvist (ikke ignorert) så en logget-
// inn bruker ikke kan opptre på vegne av en annen konto ved å sende
// inn en ID i payload.
//
// Innloggingen gjenbruker `business_users`-tabellen — vi sender en
// 6-sifret kode (SMS/e-post) til kunden, verifiserer den mot
// `customer_login_codes` (samme infrastruktur som B2C-portalen), og
// matcher kunden mot `business_users` for å finne gyldige
// bedriftskontoer. Tilhører kunden flere bedrifter må de eksplisitt
// velge én før preview/submit kan brukes.

import type { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { randomBytes, createHash } from "node:crypto";
import { db } from "../db";
import {
  businessAccounts,
  businessAddresses,
  businessCostCenters,
  businessUsers,
  businessUserInvitations,
  businessUserAuditLog,
  BUSINESS_ADDRESS_KINDS,
  customers,
  organizations,
  orders,
  orderItems,
  invoices,
  purchaseApprovals,
  BUSINESS_USER_ROLES,
  BUSINESS_INVITATION_STATUSES,
  type BusinessUserRole,
  type BusinessAuditAction,
} from "@shared/schema";
import { enforceB2bGates, validateOneClickToken } from "../services/b2b/checkout-hooks";
import { decideApproval } from "../services/b2b/purchase-approvals";
import { evaluateCreditForOrder } from "../services/b2b/credit";
import { createRfq } from "../services/b2b/rfq";
import { logger } from "../logger";
import * as portalStorage from "../storage/customer-portal";
import { formatNorwegianPhone, sendLoginCodeSMS } from "../sms";
import { sendCustomerPortalEmail } from "../email";

const TAG = "StorefrontB2B";

// =====================================================================
// Sesjon + middleware
// =====================================================================

export interface B2bSessionContext {
  customerId: string;
  businessAccountId: string;
  tenantId: string;
  role: BusinessUserRole;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      b2bSession?: B2bSessionContext;
    }
  }
}

type B2bSessionFields = { b2bCustomerId?: string; b2bBusinessAccountId?: string };

function readSession(req: Request): B2bSessionFields {
  return (req.session as B2bSessionFields | undefined) ?? {};
}

async function tenantForBusinessAccount(businessAccountId: string): Promise<string | null> {
  const [a] = await db.select({ tenantId: businessAccounts.tenantId })
    .from(businessAccounts).where(eq(businessAccounts.id, businessAccountId)).limit(1);
  return a?.tenantId ?? null;
}

async function memberBelongsToAccount(customerId: string, businessAccountId: string): Promise<boolean> {
  const rows = await db.select({ id: businessUsers.id }).from(businessUsers)
    .where(and(
      eq(businessUsers.businessAccountId, businessAccountId),
      eq(businessUsers.customerId, customerId),
      eq(businessUsers.isActive, true),
    ))
    .limit(1);
  return rows.length > 0;
}

async function membershipRole(customerId: string, businessAccountId: string): Promise<BusinessUserRole | null> {
  const [row] = await db.select({ role: businessUsers.role }).from(businessUsers)
    .where(and(
      eq(businessUsers.businessAccountId, businessAccountId),
      eq(businessUsers.customerId, customerId),
      eq(businessUsers.isActive, true),
    ))
    .limit(1);
  if (!row) return null;
  return (BUSINESS_USER_ROLES as readonly string[]).includes(row.role)
    ? (row.role as BusinessUserRole)
    : null;
}

async function loadActiveB2bSession(req: Request): Promise<B2bSessionContext | null> {
  const sess = readSession(req);
  if (!sess.b2bCustomerId || !sess.b2bBusinessAccountId) return null;
  const tenantId = await tenantForBusinessAccount(sess.b2bBusinessAccountId);
  if (!tenantId) return null;
  const role = await membershipRole(sess.b2bCustomerId, sess.b2bBusinessAccountId);
  if (!role) return null;
  return {
    customerId: sess.b2bCustomerId,
    businessAccountId: sess.b2bBusinessAccountId,
    tenantId,
    role,
  };
}

// Task #2728 — felles audit-helper for KollegerAdminPanel-handlinger.
// Krasjer aldri request-flowen — feiler logging stille (med server-log)
// så en transient DB-feil ikke ruller tilbake en allerede-fullført
// admin-handling. Snapshot-feltene er JSON så vi kan diffe i UI-en.
async function logBusinessAudit(input: {
  businessAccountId: string;
  tenantId: string;
  action: BusinessAuditAction;
  actorCustomerId?: string | null;
  targetUserId?: string | null;
  targetInvitationId?: string | null;
  targetEmail?: string | null;
  targetName?: string | null;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}): Promise<void> {
  try {
    let actorEmail: string | null = null;
    let actorName: string | null = null;
    if (input.actorCustomerId) {
      const [c] = await db
        .select({ email: customers.email, firstName: customers.firstName, lastName: customers.lastName })
        .from(customers)
        .where(eq(customers.id, input.actorCustomerId))
        .limit(1);
      if (c) {
        actorEmail = c.email ?? null;
        const name = `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim();
        actorName = name || null;
      }
    }
    await db.insert(businessUserAuditLog).values({
      businessAccountId: input.businessAccountId,
      tenantId: input.tenantId,
      action: input.action,
      actorCustomerId: input.actorCustomerId ?? null,
      actorEmail,
      actorName,
      targetUserId: input.targetUserId ?? null,
      targetInvitationId: input.targetInvitationId ?? null,
      targetEmail: input.targetEmail ?? null,
      targetName: input.targetName ?? null,
      before: input.before ?? {},
      after: input.after ?? {},
    });
  } catch (err) {
    logger.error(TAG, "audit-logging feilet", { error: String(err), action: input.action });
  }
}

async function requireB2bSession(req: Request, res: Response, next: NextFunction) {
  const ctx = await loadActiveB2bSession(req);
  if (!ctx) {
    res.status(401).json({ error: "Krever innlogget B2B-bruker" });
    return;
  }
  req.b2bSession = ctx;
  next();
}

async function requireB2bAdmin(req: Request, res: Response, next: NextFunction) {
  const ctx = await loadActiveB2bSession(req);
  if (!ctx) {
    res.status(401).json({ error: "Krever innlogget B2B-bruker" });
    return;
  }
  if (ctx.role !== "admin") {
    res.status(403).json({ error: "Krever admin-rolle på bedriftskontoen" });
    return;
  }
  req.b2bSession = ctx;
  next();
}

// =====================================================================
// Helpers for login-flow
// =====================================================================

function clientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0]!.trim();
  return req.ip || req.socket.remoteAddress || "unknown";
}

function normalizePhoneInput(raw: string): string | null {
  if (!raw) return null;
  try {
    const formatted = formatNorwegianPhone(raw);
    if (!/^\+\d{8,15}$/.test(formatted)) return null;
    return formatted;
  } catch {
    return null;
  }
}

function phoneVariants(e164: string): string[] {
  const stripped = e164.replace(/^\+/, "");
  const set = new Set<string>([e164, stripped]);
  if (stripped.startsWith("47") && stripped.length > 2) set.add(stripped.slice(2));
  return Array.from(set);
}

function normalizeEmailInput(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  if (trimmed.length > 200) return null;
  return trimmed;
}

async function findCustomerByPhone(e164: string) {
  const [row] = await db.select().from(customers)
    .where(inArray(customers.phone, phoneVariants(e164))).limit(1);
  return row;
}

async function findCustomerByEmail(email: string) {
  const rows = await db.select().from(customers)
    .where(sql`lower(${customers.email}) = ${email}`).limit(2);
  if (rows.length === 0) return { row: undefined, ambiguous: false } as const;
  if (rows.length > 1) return { row: undefined, ambiguous: true } as const;
  return { row: rows[0], ambiguous: false } as const;
}

interface MembershipSummary {
  businessAccountId: string;
  name: string;
  orgNumber: string | null;
  role: BusinessUserRole;
}

async function listMembershipsForCustomer(customerId: string): Promise<MembershipSummary[]> {
  const rows = await db
    .select({
      businessAccountId: businessUsers.businessAccountId,
      role: businessUsers.role,
      name: businessAccounts.name,
      orgNumber: businessAccounts.orgNumber,
      status: businessAccounts.status,
    })
    .from(businessUsers)
    .innerJoin(businessAccounts, eq(businessAccounts.id, businessUsers.businessAccountId))
    .where(and(
      eq(businessUsers.customerId, customerId),
      eq(businessUsers.isActive, true),
    ));
  return rows
    .filter((r) => r.status !== "suspended")
    .map((r) => ({
      businessAccountId: r.businessAccountId,
      name: r.name,
      orgNumber: r.orgNumber,
      role: (BUSINESS_USER_ROLES as readonly string[]).includes(r.role)
        ? (r.role as BusinessUserRole)
        : ("purchaser" as BusinessUserRole),
    }));
}

// =====================================================================
// Invitations (Task #2461)
// =====================================================================

const INVITATION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 dager

function hashInvitationToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function generateInvitationToken(): string {
  return randomBytes(24).toString("base64url");
}

function roleLabel(role: BusinessUserRole): string {
  switch (role) {
    case "admin": return "Admin";
    case "purchaser": return "Innkjøper";
    case "viewer": return "Lesetilgang";
    default: return role;
  }
}

function storefrontPublicBaseUrl(req: Request): string {
  const env = (process.env.STOREFRONT_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  if (env) return env;
  return `${req.protocol}://${req.get("host")}`;
}

// Task #2709 / Task #2726 — felles helper for å sende B2B-invitasjons-
// e-post og persistere leveringsstatus er flyttet til
// `server/services/b2b/invitation-email.ts` slik at scheduler-retry-
// jobben (#2726) kan kalle den uten å bygge en `req`-shim.
// Rute-laget passerer fortsatt public-base-URL og frontId fra request-en.
import {
  sendB2bInvitationEmail,
  type EmailDeliveryResult,
} from "../services/b2b/invitation-email";

async function sendInvitationEmail(input: {
  invitationId: string;
  to: string;
  rawToken: string;
  role: BusinessUserRole;
  ctx: B2bSessionContext;
  expiresAt: Date;
  frontId: string | null;
  req: Request;
  attemptKind: "invite" | "resend";
}): Promise<EmailDeliveryResult> {
  return sendB2bInvitationEmail({
    invitationId: input.invitationId,
    to: input.to,
    rawToken: input.rawToken,
    role: input.role,
    businessAccountId: input.ctx.businessAccountId,
    tenantId: input.ctx.tenantId,
    inviterCustomerId: input.ctx.customerId,
    expiresAt: input.expiresAt,
    frontId: input.frontId,
    publicBaseUrl: storefrontPublicBaseUrl(input.req),
    attemptKind: input.attemptKind,
  });
}

async function inviterDisplayName(customerId: string): Promise<string> {
  const [row] = await db.select({
    firstName: customers.firstName,
    lastName: customers.lastName,
    email: customers.email,
  }).from(customers).where(eq(customers.id, customerId)).limit(1);
  if (!row) return "En kollega";
  const name = `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim();
  if (name) return name;
  return row.email ?? "En kollega";
}

// =====================================================================
// Schemas
// =====================================================================

const cartLineSchema = z.object({
  productId: z.string().optional().nullable(),
  variantId: z.string().optional().nullable(),
  description: z.string().min(1),
  sku: z.string().optional().nullable(),
  quantity: z.number().int().positive(),
  unitPriceOre: z.number().int().nonnegative(),
  vatRate: z.number().int().min(0).max(100).optional(),
});

const previewSchema = z.object({
  amountOre: z.number().int().nonnegative(),
  // Body-overstyring av businessAccountId er IKKE tillatt — sesjonen er
  // sannhetskilden. Vi avviser eksplisitt så en buggy klient ikke later
  // som vi respekterer feltet.
  businessAccountId: z.never().optional(),
});

const submitSchema = z.object({
  cart: z.array(cartLineSchema).min(1),
  purchaseOrderRef: z.string().optional().nullable(),
  businessAccountId: z.never().optional(),
});

const rfqSchema = z.object({
  // Logget-inn bruker: vi tar businessAccountId fra sesjonen og avviser body.
  // Anonym RFQ: businessAccountId er valgfri (kunden har ingen konto ennå).
  businessAccountId: z.string().optional().nullable(),
  contactName: z.string().min(1),
  contactEmail: z.string().email(),
  contactPhone: z.string().optional().nullable(),
  message: z.string().optional().nullable(),
  currency: z.string().length(3).optional(),
  lines: z.array(z.object({
    productId: z.string().optional().nullable(),
    description: z.string().min(1),
    sku: z.string().optional().nullable(),
    quantity: z.number().int().positive(),
    targetUnitPriceOre: z.number().int().nonnegative().optional().nullable(),
    notes: z.string().optional().nullable(),
  })).min(1),
});

const requestCodeSchema = z.union([
  z.object({ phone: z.string().min(8).max(20), email: z.undefined().optional() }),
  z.object({ email: z.string().email().max(200), phone: z.undefined().optional() }),
]);

const verifyCodeSchema = z.union([
  z.object({
    phone: z.string().min(8).max(20),
    email: z.undefined().optional(),
    code: z.string().regex(/^\d{6}$/),
  }),
  z.object({
    email: z.string().email().max(200),
    phone: z.undefined().optional(),
    code: z.string().regex(/^\d{6}$/),
  }),
]);

const selectAccountSchema = z.object({
  businessAccountId: z.string().min(1),
});

const inviteSchema = z.object({
  email: z.string().email().max(200),
  phone: z.string().min(8).max(20).optional().nullable(),
  role: z.enum(BUSINESS_USER_ROLES).optional(),
  canApproveAboveOre: z.number().int().nonnegative().max(1_000_000_000).optional(),
});

const acceptInvitationSchema = z.object({
  token: z.string().min(10).max(200),
});

const memberIdParamSchema = z.object({
  id: z.string().min(1),
});

const updateMemberSchema = z.object({
  role: z.enum(BUSINESS_USER_ROLES).optional(),
  canApproveAboveOre: z.number().int().nonnegative().max(1_000_000_000).nullable().optional(),
}).refine((d) => d.role !== undefined || d.canApproveAboveOre !== undefined, {
  message: "Minst ett felt må endres",
});

// Task #2727 — body for reaktivering. Begge felt er valgfrie; admin kan velge
// å samtidig justere rolle/grense, eller bare snu `isActive` tilbake til true.
const reactivateMemberSchema = z.object({
  role: z.enum(BUSINESS_USER_ROLES).optional(),
  canApproveAboveOre: z.number().int().nonnegative().max(1_000_000_000).nullable().optional(),
});

// Task #2720 — body for rolle-bytte via POST /members/:id/role.
const memberRoleBodySchema = z.object({
  role: z.enum(BUSINESS_USER_ROLES),
});

// =====================================================================
// Routes
// =====================================================================

export function registerStorefrontB2BRoutes(app: Express) {
  // -------------------------------------------------------------------
  // AUTH
  // -------------------------------------------------------------------

  // POST /api/storefront/b2b/auth/request-code
  app.post("/api/storefront/b2b/auth/request-code", async (req, res) => {
    const ip = clientIp(req);
    try {
      const parsed = requestCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig telefonnummer eller e-postadresse" });
        return;
      }
      const rawPhone = "phone" in parsed.data ? parsed.data.phone : undefined;
      const rawEmail = "email" in parsed.data ? parsed.data.email : undefined;

      let identifier: portalStorage.LoginIdentifier;
      if (rawPhone) {
        const phone = normalizePhoneInput(rawPhone);
        if (!phone) { res.status(400).json({ error: "Ugyldig telefonnummer" }); return; }
        identifier = { channel: "sms", phone };
      } else {
        const email = rawEmail ? normalizeEmailInput(rawEmail) : null;
        if (!email) { res.status(400).json({ error: "Ugyldig e-postadresse" }); return; }
        identifier = { channel: "email", email };
      }

      const recentByIdentifier = await portalStorage.countRecentRequests({
        phone: identifier.channel === "sms" ? identifier.phone! : undefined,
        email: identifier.channel === "email" ? identifier.email! : undefined,
        withinMs: 60 * 60 * 1000,
      });
      const identifierLimit = identifier.channel === "sms"
        ? portalStorage.REQUEST_LIMIT_PER_HOUR_PER_PHONE
        : portalStorage.REQUEST_LIMIT_PER_HOUR_PER_EMAIL;
      if (recentByIdentifier >= identifierLimit) {
        res.status(429).json({ error: "Du har bedt om for mange koder. Prøv igjen om en time." });
        return;
      }
      const recentByIp = await portalStorage.countRecentRequests({
        ipAddress: ip, withinMs: 60 * 60 * 1000,
      });
      if (recentByIp >= portalStorage.REQUEST_LIMIT_PER_HOUR_PER_IP) {
        res.status(429).json({ error: "For mange forespørsler fra denne enheten. Prøv igjen senere." });
        return;
      }

      // Account-enumeration prevention: alltid samme svar uansett om kunden
      // finnes eller ikke. Vi sender bare faktisk kode til registrerte
      // business_users (kunden må være medlem av minst én bedrift).
      let customer: typeof customers.$inferSelect | undefined;
      let ambiguous = false;
      if (identifier.channel === "sms") {
        customer = await findCustomerByPhone(identifier.phone!);
      } else {
        const lookup = await findCustomerByEmail(identifier.email!);
        customer = lookup.row;
        ambiguous = lookup.ambiguous;
      }

      await portalStorage.logAttempt({
        identifier, ipAddress: ip, kind: "request", success: true,
        reason: ambiguous ? "ambiguous_email" : undefined,
      });

      if (customer && !ambiguous) {
        const memberships = await listMembershipsForCustomer(customer.id);
        if (memberships.length > 0) {
          await portalStorage.expireExistingCodesFor(identifier);
          const code = portalStorage.generateNumericCode(6);
          await portalStorage.createLoginCode({ identifier, rawCode: code, ipAddress: ip });
          if (identifier.channel === "sms") {
            sendLoginCodeSMS(identifier.phone!, code).catch((err) =>
              logger.error(TAG, "SMS send failed", { error: String(err) }));
          } else {
            sendCustomerPortalEmail({
              to: identifier.email!,
              templateType: "portal_login_code",
              variables: { firstName: customer.firstName || "kunde", code },
            }).catch((err) => logger.error(TAG, "Email send failed", { error: String(err) }));
          }
        }
      }

      res.json({
        ok: true,
        message: identifier.channel === "sms"
          ? "Hvis nummeret er knyttet til en bedriftskonto, har vi sendt en kode på SMS."
          : "Hvis e-postadressen er knyttet til en bedriftskonto, har vi sendt en kode på e-post.",
      });
    } catch (err) {
      logger.error(TAG, "request-code feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke sende kode. Prøv igjen senere." });
    }
  });

  // POST /api/storefront/b2b/auth/verify-code
  app.post("/api/storefront/b2b/auth/verify-code", async (req, res) => {
    const ip = clientIp(req);
    try {
      const parsed = verifyCodeSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig kode eller kontaktinfo" }); return; }
      const rawPhone = "phone" in parsed.data ? parsed.data.phone : undefined;
      const rawEmail = "email" in parsed.data ? parsed.data.email : undefined;

      let identifier: portalStorage.LoginIdentifier;
      if (rawPhone) {
        const phone = normalizePhoneInput(rawPhone);
        if (!phone) { res.status(400).json({ error: "Ugyldig telefonnummer" }); return; }
        identifier = { channel: "sms", phone };
      } else {
        const email = rawEmail ? normalizeEmailInput(rawEmail) : null;
        if (!email) { res.status(400).json({ error: "Ugyldig e-postadresse" }); return; }
        identifier = { channel: "email", email };
      }

      const active = await portalStorage.getActiveCodeFor(identifier);
      if (!active) { res.status(400).json({ error: "Koden er utløpt. Be om en ny." }); return; }
      if (active.attempts >= portalStorage.MAX_VERIFY_ATTEMPTS) {
        await portalStorage.consumeCode(active.id);
        res.status(429).json({ error: "For mange forsøk. Be om en ny kode." });
        return;
      }
      const matches = await portalStorage.verifyCodeMatches(parsed.data.code, active.codeHash);
      if (!matches) {
        const newCount = await portalStorage.incrementCodeAttempts(active.id);
        const remaining = Math.max(0, portalStorage.MAX_VERIFY_ATTEMPTS - newCount);
        res.status(400).json({ error: `Feil kode. ${remaining} forsøk igjen.` });
        return;
      }
      await portalStorage.consumeCode(active.id);

      let customer: typeof customers.$inferSelect | undefined;
      if (identifier.channel === "sms") {
        customer = await findCustomerByPhone(identifier.phone!);
      } else {
        const lookup = await findCustomerByEmail(identifier.email!);
        customer = lookup.row;
      }
      if (!customer) {
        res.status(404).json({ error: "Vi finner ingen konto som matcher." });
        return;
      }

      const memberships = await listMembershipsForCustomer(customer.id);
      if (memberships.length === 0) {
        res.status(403).json({ error: "Denne kontoen er ikke knyttet til noen bedriftskonto." });
        return;
      }

      // Regenerate session-id for å hindre fixation.
      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((err) => (err ? reject(err) : resolve())));
      req.session.b2bCustomerId = customer.id;
      // Hvis bare én bedrift: auto-velg. Ellers må klienten kalle
      // /auth/select-account før preview/submit virker.
      if (memberships.length === 1) {
        req.session.b2bBusinessAccountId = memberships[0].businessAccountId;
      }
      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve())));

      await portalStorage.logAttempt({ identifier, ipAddress: ip, kind: "verify", success: true });

      res.json({
        ok: true,
        customer: { id: customer.id, firstName: customer.firstName, lastName: customer.lastName },
        memberships,
        activeBusinessAccountId: memberships.length === 1 ? memberships[0].businessAccountId : null,
        requiresAccountSelection: memberships.length > 1,
      });
    } catch (err) {
      logger.error(TAG, "verify-code feilet", { error: String(err) });
      res.status(500).json({ error: "Innlogging feilet. Prøv igjen." });
    }
  });

  // POST /api/storefront/b2b/auth/select-account
  app.post("/api/storefront/b2b/auth/select-account", async (req, res) => {
    try {
      const parsed = selectAccountSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig body" }); return; }
      const sess = readSession(req);
      if (!sess.b2bCustomerId) { res.status(401).json({ error: "Ikke innlogget" }); return; }
      if (!(await memberBelongsToAccount(sess.b2bCustomerId, parsed.data.businessAccountId))) {
        res.status(403).json({ error: "Du er ikke medlem av denne bedriftskontoen" });
        return;
      }
      req.session.b2bBusinessAccountId = parsed.data.businessAccountId;
      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve())));
      res.json({ ok: true, activeBusinessAccountId: parsed.data.businessAccountId });
    } catch (err) {
      logger.error(TAG, "select-account feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // POST /api/storefront/b2b/auth/logout
  app.post("/api/storefront/b2b/auth/logout", (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
  });

  // GET /api/storefront/b2b/auth/me
  app.get("/api/storefront/b2b/auth/me", async (req, res) => {
    try {
      const sess = readSession(req);
      if (!sess.b2bCustomerId) { res.json({ authenticated: false }); return; }
      const [customer] = await db.select().from(customers)
        .where(eq(customers.id, sess.b2bCustomerId)).limit(1);
      if (!customer) { res.json({ authenticated: false }); return; }
      const memberships = await listMembershipsForCustomer(customer.id);
      const active = sess.b2bBusinessAccountId && memberships.find(m => m.businessAccountId === sess.b2bBusinessAccountId)
        ? memberships.find(m => m.businessAccountId === sess.b2bBusinessAccountId)!
        : null;
      res.json({
        authenticated: true,
        customer: {
          id: customer.id,
          firstName: customer.firstName,
          lastName: customer.lastName,
          email: customer.email,
          phone: customer.phone,
        },
        memberships,
        activeBusinessAccount: active,
        requiresAccountSelection: !active && memberships.length > 1,
      });
    } catch (err) {
      logger.error(TAG, "me feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // -------------------------------------------------------------------
  // MEMBERS / INVITATIONS (Task #2461)
  // Bedrifts-admin self-service: invitere kolleger via e-post, liste
  // medlemmer, deaktivere/fjerne medlemmer, revoke invitasjoner.
  // -------------------------------------------------------------------

  // GET /api/storefront/b2b/members
  // Returnerer alle invitasjoner uavhengig av status — admin trenger å se
  // hvilke som er aktive, brukt, trukket tilbake eller utløpt.
  // `status`-felter i DB-en er rå (pending/accepted/revoked/expired), men
  // vi deriverer også "expired" fra `expiresAt < now` for rader som
  // fortsatt står som pending (scheduler-en som flytter dem til
  // "expired" kjører periodisk og kan henge etter).
  app.get("/api/storefront/b2b/members", requireB2bSession, async (req: Request, res: Response) => {
    try {
      const ctx = req.b2bSession!;
      const members = await db
        .select({
          id: businessUsers.id,
          customerId: businessUsers.customerId,
          role: businessUsers.role,
          isActive: businessUsers.isActive,
          canApproveAboveOre: businessUsers.canApproveAboveOre,
          invitedAt: businessUsers.invitedAt,
          acceptedAt: businessUsers.acceptedAt,
          createdAt: businessUsers.createdAt,
          firstName: customers.firstName,
          lastName: customers.lastName,
          email: customers.email,
          phone: customers.phone,
        })
        .from(businessUsers)
        .leftJoin(customers, eq(customers.id, businessUsers.customerId))
        .where(eq(businessUsers.businessAccountId, ctx.businessAccountId));

      const rawInvitations = await db
        .select({
          id: businessUserInvitations.id,
          email: businessUserInvitations.email,
          phone: businessUserInvitations.phone,
          role: businessUserInvitations.role,
          canApproveAboveOre: businessUserInvitations.canApproveAboveOre,
          status: businessUserInvitations.status,
          expiresAt: businessUserInvitations.expiresAt,
          createdAt: businessUserInvitations.createdAt,
          acceptedAt: businessUserInvitations.acceptedAt,
          // Task #2709 — leveringsstatus så admin-UI kan vise
          // sent/failed/blocked_dev og evt feilmelding, og tilby resend.
          lastEmailStatus: businessUserInvitations.lastEmailStatus,
          lastEmailError: businessUserInvitations.lastEmailError,
          lastEmailAttemptAt: businessUserInvitations.lastEmailAttemptAt,
          emailAttempts: businessUserInvitations.emailAttempts,
          // Task #2706 — rate-limit-metadata for "Send på nytt"-knappen.
          lastResendAt: businessUserInvitations.lastResendAt,
          resendCount: businessUserInvitations.resendCount,
        })
        .from(businessUserInvitations)
        .where(eq(businessUserInvitations.businessAccountId, ctx.businessAccountId));

      const now = Date.now();
      const allInvitations = rawInvitations.map((inv) => {
        const effectiveStatus =
          inv.status === "pending" && inv.expiresAt.getTime() < now
            ? "expired"
            : inv.status;
        return { ...inv, effectiveStatus };
      });
      // Nyeste først.
      allInvitations.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

      const statusFilter = typeof req.query.status === "string" ? req.query.status : null;
      const filtered = statusFilter && (BUSINESS_INVITATION_STATUSES as readonly string[]).includes(statusFilter)
        ? allInvitations.filter((inv) => inv.effectiveStatus === statusFilter)
        : allInvitations;

      // Behold `pendingInvitations` for bakover-kompat med eksisterende
      // kallere — kun pending som faktisk ikke er utløpt.
      const pendingInvitations = allInvitations.filter((inv) => inv.effectiveStatus === "pending");

      res.json({
        members,
        invitations: filtered,
        pendingInvitations,
        viewerRole: ctx.role,
      });
    } catch (err) {
      logger.error(TAG, "list members feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // GET /api/storefront/b2b/members/audit (Task #2728)
  // Paginert audit-historikk for KollegerAdminPanel. Returnerer kun
  // rader for den aktive bedriftskontoen (sesjons-skopet) — alle roller
  // kan lese den; vi viser samme "hvem gjorde hva"-historikk til både
  // admin og purchaser/viewer for å gjøre kontoen transparent for alle
  // medlemmer.
  app.get("/api/storefront/b2b/members/audit", requireB2bSession, async (req: Request, res: Response) => {
    try {
      const ctx = req.b2bSession!;
      const { limit, offset } = clampPagination(req, 25, 100);
      const { desc } = await import("drizzle-orm");
      const where = eq(businessUserAuditLog.businessAccountId, ctx.businessAccountId);
      const [rows, totals] = await Promise.all([
        db.select().from(businessUserAuditLog).where(where)
          .orderBy(desc(businessUserAuditLog.createdAt))
          .limit(limit).offset(offset),
        db.select({ count: sql<number>`count(*)::int` }).from(businessUserAuditLog).where(where),
      ]);
      res.json({
        total: totals[0]?.count ?? 0,
        limit,
        offset,
        entries: rows.map((r) => ({
          id: r.id,
          action: r.action,
          actorCustomerId: r.actorCustomerId,
          actorEmail: r.actorEmail,
          actorName: r.actorName,
          targetUserId: r.targetUserId,
          targetInvitationId: r.targetInvitationId,
          targetEmail: r.targetEmail,
          targetName: r.targetName,
          before: r.before,
          after: r.after,
          createdAt: r.createdAt,
        })),
      });
    } catch (err) {
      logger.error(TAG, "audit-list feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // POST /api/storefront/b2b/members/invite
  app.post("/api/storefront/b2b/members/invite", requireB2bAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = inviteSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig invitasjons-data", details: parsed.error.flatten() });
        return;
      }
      const ctx = req.b2bSession!;
      const email = normalizeEmailInput(parsed.data.email);
      if (!email) { res.status(400).json({ error: "Ugyldig e-postadresse" }); return; }

      let phone: string | null = null;
      if (parsed.data.phone) {
        phone = normalizePhoneInput(parsed.data.phone);
        if (!phone) { res.status(400).json({ error: "Ugyldig telefonnummer" }); return; }
      }

      const role: BusinessUserRole = parsed.data.role ?? "purchaser";
      const canApproveAboveOre = parsed.data.canApproveAboveOre ?? 0;

      // Hvis e-posten allerede er aktivt medlem: avvis i stedet for å sende
      // duplikat-invitasjon. Vi sjekker via en eksisterende kunde-rad —
      // skulle e-posten matche flere kunder (cross-tenant), lar vi det
      // passere og inviterer som vanlig (token-claim håndterer matching).
      const existingLookup = await findCustomerByEmail(email);
      if (existingLookup.row && !existingLookup.ambiguous) {
        const already = await memberBelongsToAccount(existingLookup.row.id, ctx.businessAccountId);
        if (already) {
          res.status(409).json({ error: "Denne personen er allerede medlem av bedriftskontoen" });
          return;
        }
      }

      // Marker tidligere pending-invitasjoner for samme e-post som revoked.
      await db.update(businessUserInvitations)
        .set({ status: "revoked" })
        .where(and(
          eq(businessUserInvitations.businessAccountId, ctx.businessAccountId),
          eq(businessUserInvitations.email, email),
          eq(businessUserInvitations.status, "pending"),
        ));

      const rawToken = generateInvitationToken();
      const tokenHash = hashInvitationToken(rawToken);
      const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

      const [invitation] = await db.insert(businessUserInvitations).values({
        businessAccountId: ctx.businessAccountId,
        tenantId: ctx.tenantId,
        email,
        phone,
        role,
        canApproveAboveOre,
        tokenHash,
        expiresAt,
        status: "pending",
        invitedByCustomerId: ctx.customerId,
      }).returning();

      // Task #2709 — utsendingen er bevisst synkron slik at vi kan
      // returnere leveringsstatus til admin-UI med en gang. Selve
      // invitasjonen er allerede lagret, så hvis Resend feiler får
      // admin et tydelig signal + tilbud om å resende. Vi feiler ikke
      // request-en på e-post-feil (raden eksisterer).
      const delivery = await sendInvitationEmail({
        invitationId: invitation.id,
        to: email,
        rawToken,
        role,
        ctx,
        expiresAt,
        frontId: req.front?.front?.id ?? null,
        req,
        attemptKind: "invite",
      });

      await logBusinessAudit({
        businessAccountId: ctx.businessAccountId,
        tenantId: ctx.tenantId,
        action: "invitation_sent",
        actorCustomerId: ctx.customerId,
        targetInvitationId: invitation.id,
        targetEmail: email,
        after: { email, role, canApproveAboveOre, expiresAt: invitation.expiresAt },
      });

      res.status(201).json({
        ok: true,
        invitation: {
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          expiresAt: invitation.expiresAt,
          status: invitation.status,
          lastEmailStatus: delivery.status,
          lastEmailError: delivery.error,
          lastEmailAttemptAt: delivery.attemptedAt,
        },
        email: {
          delivered: delivery.status === "sent" || delivery.status === "blocked_dev",
          status: delivery.status,
          error: delivery.error,
        },
      });
    } catch (err) {
      logger.error(TAG, "invite feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke sende invitasjon" });
    }
  });

  // POST /api/storefront/b2b/members/:id/deactivate
  app.post("/api/storefront/b2b/members/:id/deactivate", requireB2bAdmin, async (req: Request, res: Response) => {
    try {
      const params = memberIdParamSchema.safeParse(req.params);
      if (!params.success) { res.status(400).json({ error: "Ugyldig id" }); return; }
      const ctx = req.b2bSession!;

      // Finn raden, sikre at den hører til admin-ens egen konto.
      const [row] = await db.select().from(businessUsers)
        .where(and(
          eq(businessUsers.id, params.data.id),
          eq(businessUsers.businessAccountId, ctx.businessAccountId),
        )).limit(1);
      if (!row) { res.status(404).json({ error: "Medlem ikke funnet" }); return; }

      // Self-deactivate-guard: sammenligner customerId-er (memberId er
      // businessUsers.id, ikke customerId — fix i forhold til opprinnelig
      // implementasjon der sammenligningen aldri kunne matche).
      if (row.customerId === ctx.customerId) {
        res.status(409).json({ error: "Du kan ikke deaktivere deg selv" });
        return;
      }

      // Krever minst én aktiv admin igjen for å unngå å låse seg ute.
      if (row.role === "admin" && row.isActive) {
        const [{ count }] = await db.select({
          count: sql<number>`count(*)::int`,
        }).from(businessUsers).where(and(
          eq(businessUsers.businessAccountId, ctx.businessAccountId),
          eq(businessUsers.role, "admin"),
          eq(businessUsers.isActive, true),
        ));
        if (count <= 1) {
          res.status(409).json({ error: "Kan ikke deaktivere siste admin. Tildel admin-rolle til en annen først." });
          return;
        }
      }

      const [updated] = await db.update(businessUsers)
        .set({ isActive: false })
        .where(eq(businessUsers.id, row.id))
        .returning();

      const [targetCustomer] = await db
        .select({ email: customers.email, firstName: customers.firstName, lastName: customers.lastName })
        .from(customers).where(eq(customers.id, row.customerId)).limit(1);
      const targetName = targetCustomer
        ? `${targetCustomer.firstName ?? ""} ${targetCustomer.lastName ?? ""}`.trim() || null
        : null;
      await logBusinessAudit({
        businessAccountId: ctx.businessAccountId,
        tenantId: ctx.tenantId,
        action: "member_deactivated",
        actorCustomerId: ctx.customerId,
        targetUserId: row.id,
        targetEmail: targetCustomer?.email ?? null,
        targetName,
        before: { isActive: row.isActive, role: row.role, canApproveAboveOre: row.canApproveAboveOre },
        after: { isActive: false, role: row.role, canApproveAboveOre: row.canApproveAboveOre },
      });

      res.json({ ok: true, member: { id: updated.id, isActive: updated.isActive } });
    } catch (err) {
      logger.error(TAG, "deactivate feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // POST /api/storefront/b2b/members/:id/reactivate (Task #2727)
  // Reaktiverer et tidligere deaktivert medlem. Admin kan eventuelt sende
  // med ny rolle/godkjenningsgrense i samme operasjon. Krever admin-rolle og
  // at medlemmet hører til samme bedriftskonto. Allerede aktive medlemmer
  // returnerer 409 så UI-en kan vise tydelig feilmelding.
  app.post("/api/storefront/b2b/members/:id/reactivate", requireB2bAdmin, async (req: Request, res: Response) => {
    try {
      const params = memberIdParamSchema.safeParse(req.params);
      if (!params.success) { res.status(400).json({ error: "Ugyldig id" }); return; }
      const parsed = reactivateMemberSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig data", details: parsed.error.flatten() });
        return;
      }
      const ctx = req.b2bSession!;

      const [row] = await db.select().from(businessUsers)
        .where(and(
          eq(businessUsers.id, params.data.id),
          eq(businessUsers.businessAccountId, ctx.businessAccountId),
        )).limit(1);
      if (!row) { res.status(404).json({ error: "Medlem ikke funnet" }); return; }

      if (row.isActive) {
        res.status(409).json({ error: "Medlemmet er allerede aktivt" });
        return;
      }

      const updates: { isActive: boolean; role?: BusinessUserRole; canApproveAboveOre?: number | null } = {
        isActive: true,
      };
      if (parsed.data.role !== undefined) updates.role = parsed.data.role;
      if (parsed.data.canApproveAboveOre !== undefined) updates.canApproveAboveOre = parsed.data.canApproveAboveOre;

      const [updated] = await db.update(businessUsers)
        .set(updates)
        .where(eq(businessUsers.id, row.id))
        .returning();
      res.json({
        ok: true,
        member: {
          id: updated.id,
          role: updated.role,
          canApproveAboveOre: updated.canApproveAboveOre,
          isActive: updated.isActive,
        },
      });
    } catch (err) {
      logger.error(TAG, "reactivate feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // POST /api/storefront/b2b/members/:id/role
  // Task #2720 — bedrifts-admin kan promotere/demotere kolleger mellom
  // admin / purchaser / viewer. Beskytter mot ut-lockout: hvis en admin
  // demoteres slik at det ikke er flere aktive admins igjen, returneres
  // 409. Admin kan ikke endre sin egen rolle (må delegere til en annen
  // admin først). Inaktive medlemmer kan ikke få ny rolle — re-aktiver
  // først.
  //
  // Merk: Task #2705 har en bredere PATCH /members/:id som også kan
  // endre rolle (+ canApproveAboveOre, + audit-log). Dette endepunktet
  // bevares for å holde kontrakten fra #2720, og fungerer som en
  // enklere fokusert variant kun for rolle-bytte.
  app.post("/api/storefront/b2b/members/:id/role", requireB2bAdmin, async (req: Request, res: Response) => {
    try {
      const params = memberIdParamSchema.safeParse(req.params);
      if (!params.success) { res.status(400).json({ error: "Ugyldig id" }); return; }
      const body = memberRoleBodySchema.safeParse(req.body);
      if (!body.success) { res.status(400).json({ error: "Ugyldig rolle" }); return; }
      const ctx = req.b2bSession!;
      const newRole = body.data.role;

      const [row] = await db.select().from(businessUsers)
        .where(and(
          eq(businessUsers.id, params.data.id),
          eq(businessUsers.businessAccountId, ctx.businessAccountId),
        )).limit(1);
      if (!row) { res.status(404).json({ error: "Medlem ikke funnet" }); return; }

      if (row.customerId === ctx.customerId) {
        res.status(409).json({ error: "Du kan ikke endre din egen rolle. Be en annen admin gjøre det." });
        return;
      }

      if (!row.isActive) {
        res.status(409).json({ error: "Kan ikke endre rolle på et inaktivt medlem." });
        return;
      }

      if (row.role === newRole) {
        res.json({ ok: true, member: { id: row.id, role: row.role, isActive: row.isActive } });
        return;
      }

      // Siste-admin-guard ved demotering fra admin.
      if (row.role === "admin" && newRole !== "admin") {
        const [{ count }] = await db.select({
          count: sql<number>`count(*)::int`,
        }).from(businessUsers).where(and(
          eq(businessUsers.businessAccountId, ctx.businessAccountId),
          eq(businessUsers.role, "admin"),
          eq(businessUsers.isActive, true),
        ));
        if (count <= 1) {
          res.status(409).json({ error: "Kan ikke fjerne siste admin. Gi admin-rollen til en annen først." });
          return;
        }
      }

      const [updated] = await db.update(businessUsers)
        .set({ role: newRole })
        .where(eq(businessUsers.id, row.id))
        .returning();
      res.json({ ok: true, member: { id: updated.id, role: updated.role, isActive: updated.isActive } });
    } catch (err) {
      logger.error(TAG, "endring av rolle feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // POST /api/storefront/b2b/invitations/:id/resend
  // Task #2709 — manuelt re-send-endepunkt. Genererer nytt token (gammelt
  // blir ugyldig fordi vi overskriver `tokenHash`), forlenger utløp, og
  // sender e-posten på nytt med samme `sendInvitationEmail`-helper som
  // invite-ruta. Bare admins på samme bedriftskonto kan resende.
  //
  // Task #2710 — utvidet til også å akseptere utløpte (`status='pending'`
  // men `expiresAt < now`) og tilbaketrukne invitasjoner: admin må kunne
  // gjenopplive dem fra UI-en uten å måtte slette og lage ny. Accepted-
  // rader avvises fortsatt (409). Når status ikke er pending (revoked/
  // expired-i-DB) settes den tilbake til 'pending' og `invitedByCustomerId`
  // oppdateres så audit-trail viser hvem som re-sendte.
  //
  // Task #2706 — rate-limit per invitasjon (60s cooldown + maks 5 resends
  // totalt) for å hindre spam. `lastResendAt`/`resendCount` oppdateres
  // synkront, og `reminderSentAt` nullstilles slik at reminder-jobben
  // kan sende én ny påminnelse etter resend.
  app.post("/api/storefront/b2b/invitations/:id/resend", requireB2bAdmin, async (req: Request, res: Response) => {
    try {
      const params = memberIdParamSchema.safeParse(req.params);
      if (!params.success) { res.status(400).json({ error: "Ugyldig id" }); return; }
      const ctx = req.b2bSession!;
      const [inv] = await db.select().from(businessUserInvitations)
        .where(and(
          eq(businessUserInvitations.id, params.data.id),
          eq(businessUserInvitations.businessAccountId, ctx.businessAccountId),
        )).limit(1);
      if (!inv) { res.status(404).json({ error: "Invitasjon ikke funnet" }); return; }
      if (inv.status === "accepted") {
        res.status(409).json({ error: "Invitasjonen er allerede akseptert" });
        return;
      }

      // Task #2706 — rate-limit.
      const nowMs = Date.now();
      const RESEND_COOLDOWN_MS = 60 * 1000;
      const MAX_RESENDS = 5;
      if (inv.lastResendAt) {
        const elapsed = nowMs - inv.lastResendAt.getTime();
        if (elapsed < RESEND_COOLDOWN_MS) {
          const retryInSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
          res.status(429).json({
            error: `Vent ${retryInSec} sekunder før du sender på nytt`,
            retryInSec,
          });
          return;
        }
      }
      if ((inv.resendCount ?? 0) >= MAX_RESENDS) {
        res.status(429).json({
          error: `Du har nådd maks antall resends (${MAX_RESENDS}). Trekk tilbake og send en ny invitasjon.`,
        });
        return;
      }

      // Hvis e-posten i mellomtiden er blitt aktivt medlem: avvis.
      const lookup = await findCustomerByEmail(inv.email);
      if (lookup.row && !lookup.ambiguous) {
        const already = await memberBelongsToAccount(lookup.row.id, ctx.businessAccountId);
        if (already) {
          res.status(409).json({ error: "Denne personen er allerede medlem av bedriftskontoen" });
          return;
        }
      }

      const rawToken = generateInvitationToken();
      const tokenHash = hashInvitationToken(rawToken);
      const expiresAt = new Date(nowMs + INVITATION_TTL_MS);
      await db.update(businessUserInvitations)
        .set({
          tokenHash,
          expiresAt,
          status: "pending",
          invitedByCustomerId: ctx.customerId,
          lastResendAt: new Date(nowMs),
          resendCount: (inv.resendCount ?? 0) + 1,
          reminderSentAt: null,
        })
        .where(eq(businessUserInvitations.id, inv.id));

      await logBusinessAudit({
        businessAccountId: ctx.businessAccountId,
        tenantId: ctx.tenantId,
        action: "invitation_resent",
        actorCustomerId: ctx.customerId,
        targetInvitationId: inv.id,
        targetEmail: inv.email,
        before: { status: inv.status, expiresAt: inv.expiresAt },
        after: { status: "pending", expiresAt, role: inv.role, canApproveAboveOre: inv.canApproveAboveOre },
      });

      const role = (BUSINESS_USER_ROLES as readonly string[]).includes(inv.role)
        ? (inv.role as BusinessUserRole)
        : ("purchaser" as BusinessUserRole);
      const delivery = await sendInvitationEmail({
        invitationId: inv.id,
        to: inv.email,
        rawToken,
        role,
        ctx,
        expiresAt,
        frontId: req.front?.front?.id ?? null,
        req,
        attemptKind: "resend",
      });

      res.json({
        ok: true,
        invitation: {
          id: inv.id,
          email: inv.email,
          role: inv.role,
          expiresAt,
          status: "pending" as const,
          lastEmailStatus: delivery.status,
          lastEmailError: delivery.error,
          lastEmailAttemptAt: delivery.attemptedAt,
          lastResendAt: new Date(nowMs),
          resendCount: (inv.resendCount ?? 0) + 1,
        },
        email: {
          delivered: delivery.status === "sent" || delivery.status === "blocked_dev",
          status: delivery.status,
          error: delivery.error,
        },
      });
    } catch (err) {
      logger.error(TAG, "resend invitasjon feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke resende invitasjon" });
    }
  });

  // PATCH /api/storefront/b2b/members/:id (Task #2705)
  // Endre rolle og/eller godkjenningsgrense på et eksisterende medlem.
  // Krever admin-rolle, og hvis dette nedgraderer den siste admin-en
  // (eller deaktiverer admin-statusen til seg selv som siste admin)
  // avvises endringen.
  app.patch("/api/storefront/b2b/members/:id", requireB2bAdmin, async (req: Request, res: Response) => {
    try {
      const params = memberIdParamSchema.safeParse(req.params);
      if (!params.success) { res.status(400).json({ error: "Ugyldig id" }); return; }
      const parsed = updateMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig data", details: parsed.error.flatten() });
        return;
      }
      const ctx = req.b2bSession!;

      const [row] = await db.select().from(businessUsers)
        .where(and(
          eq(businessUsers.id, params.data.id),
          eq(businessUsers.businessAccountId, ctx.businessAccountId),
        )).limit(1);
      if (!row) { res.status(404).json({ error: "Medlem ikke funnet" }); return; }

      if (!row.isActive) {
        res.status(409).json({ error: "Kan ikke endre et deaktivert medlem. Re-aktiver først." });
        return;
      }

      const newRole = (parsed.data.role ?? row.role) as BusinessUserRole;
      const willDowngradeFromAdmin = row.role === "admin" && newRole !== "admin";

      if (willDowngradeFromAdmin) {
        const [{ count }] = await db.select({
          count: sql<number>`count(*)::int`,
        }).from(businessUsers).where(and(
          eq(businessUsers.businessAccountId, ctx.businessAccountId),
          eq(businessUsers.role, "admin"),
          eq(businessUsers.isActive, true),
        ));
        if (count <= 1) {
          res.status(409).json({ error: "Kan ikke nedgradere siste admin. Tildel admin-rolle til en annen først." });
          return;
        }
      }

      const updates: { role?: BusinessUserRole; canApproveAboveOre?: number | null } = {};
      if (parsed.data.role !== undefined) updates.role = parsed.data.role;
      if (parsed.data.canApproveAboveOre !== undefined) updates.canApproveAboveOre = parsed.data.canApproveAboveOre;

      const [updated] = await db.update(businessUsers)
        .set(updates)
        .where(eq(businessUsers.id, row.id))
        .returning();

      const [targetCustomer] = await db
        .select({ email: customers.email, firstName: customers.firstName, lastName: customers.lastName })
        .from(customers).where(eq(customers.id, row.customerId)).limit(1);
      const targetName = targetCustomer
        ? `${targetCustomer.firstName ?? ""} ${targetCustomer.lastName ?? ""}`.trim() || null
        : null;
      const roleChanged = updates.role !== undefined && updates.role !== row.role;
      const limitChanged = updates.canApproveAboveOre !== undefined
        && updates.canApproveAboveOre !== row.canApproveAboveOre;
      if (roleChanged) {
        await logBusinessAudit({
          businessAccountId: ctx.businessAccountId,
          tenantId: ctx.tenantId,
          action: "member_role_changed",
          actorCustomerId: ctx.customerId,
          targetUserId: row.id,
          targetEmail: targetCustomer?.email ?? null,
          targetName,
          before: { role: row.role },
          after: { role: updated.role },
        });
      }
      if (limitChanged) {
        await logBusinessAudit({
          businessAccountId: ctx.businessAccountId,
          tenantId: ctx.tenantId,
          action: "member_limit_changed",
          actorCustomerId: ctx.customerId,
          targetUserId: row.id,
          targetEmail: targetCustomer?.email ?? null,
          targetName,
          before: { canApproveAboveOre: row.canApproveAboveOre },
          after: { canApproveAboveOre: updated.canApproveAboveOre },
        });
      }

      res.json({
        ok: true,
        member: {
          id: updated.id,
          role: updated.role,
          canApproveAboveOre: updated.canApproveAboveOre,
          isActive: updated.isActive,
        },
      });
    } catch (err) {
      logger.error(TAG, "update member feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // POST /api/storefront/b2b/invitations/:id/revoke
  app.post("/api/storefront/b2b/invitations/:id/revoke", requireB2bAdmin, async (req: Request, res: Response) => {
    try {
      const params = memberIdParamSchema.safeParse(req.params);
      if (!params.success) { res.status(400).json({ error: "Ugyldig id" }); return; }
      const ctx = req.b2bSession!;
      // Tillat revoke både av pending OG utløpte rader (utløpte står
      // fortsatt som "pending" i DB hvis scheduler-en ikke har ryddet
      // ennå — admin skal kunne fjerne dem fra listen).
      const [row] = await db.update(businessUserInvitations)
        .set({ status: "revoked" })
        .where(and(
          eq(businessUserInvitations.id, params.data.id),
          eq(businessUserInvitations.businessAccountId, ctx.businessAccountId),
          eq(businessUserInvitations.status, "pending"),
        ))
        .returning();
      if (!row) { res.status(404).json({ error: "Invitasjon ikke funnet eller allerede behandlet" }); return; }
      await logBusinessAudit({
        businessAccountId: ctx.businessAccountId,
        tenantId: ctx.tenantId,
        action: "invitation_revoked",
        actorCustomerId: ctx.customerId,
        targetInvitationId: row.id,
        targetEmail: row.email,
        before: { status: "pending", role: row.role, canApproveAboveOre: row.canApproveAboveOre },
        after: { status: "revoked" },
      });
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "revoke feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // GET /api/storefront/b2b/invitations/lookup?token=...
  // Public — viser invitasjons-detaljer for accept-siden uten å avsløre
  // hvilke e-poster vi har koblet til (token er sannhetskilde).
  app.get("/api/storefront/b2b/invitations/lookup", async (req: Request, res: Response) => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      if (!token) { res.status(400).json({ error: "Mangler token" }); return; }
      const tokenHash = hashInvitationToken(token);
      const [row] = await db
        .select({
          invitation: businessUserInvitations,
          companyName: businessAccounts.name,
        })
        .from(businessUserInvitations)
        .innerJoin(businessAccounts, eq(businessAccounts.id, businessUserInvitations.businessAccountId))
        .where(eq(businessUserInvitations.tokenHash, tokenHash))
        .limit(1);
      if (!row) { res.status(404).json({ error: "Ugyldig eller utløpt invitasjon" }); return; }
      const inv = row.invitation;
      if (inv.status !== "pending" || inv.expiresAt.getTime() < Date.now()) {
        res.status(410).json({ error: "Invitasjonen er ikke lenger gyldig", status: inv.status });
        return;
      }
      const inviterName = inv.invitedByCustomerId
        ? await inviterDisplayName(inv.invitedByCustomerId)
        : "En kollega";
      res.json({
        email: inv.email,
        role: inv.role,
        roleLabel: roleLabel(inv.role as BusinessUserRole),
        companyName: row.companyName,
        inviterName,
        expiresAt: inv.expiresAt,
      });
    } catch (err) {
      logger.error(TAG, "lookup feilet", { error: String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // POST /api/storefront/b2b/invitations/accept
  // Engangs-claim: validerer token, finner/oppretter en kunde-rad og
  // lager den endelige `business_users`-raden. Token-en i e-posten er
  // bevis på e-post-eierskap (klassisk magic-link-mønster), så vi
  // krever ikke separat login-kode her.
  app.post("/api/storefront/b2b/invitations/accept", async (req: Request, res: Response) => {
    try {
      const parsed = acceptInvitationSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig body" }); return; }
      const tokenHash = hashInvitationToken(parsed.data.token);

      const [inv] = await db.select().from(businessUserInvitations)
        .where(eq(businessUserInvitations.tokenHash, tokenHash)).limit(1);
      if (!inv) { res.status(404).json({ error: "Ugyldig invitasjon" }); return; }
      // Idempotens: hvis invitasjonen allerede er akseptert, returner samme
      // payload som ved første kall — ingen ny business_users-rad opprettes
      // (ON CONFLICT-en under ville uansett dedupe på (account, customer)).
      if (inv.status === "accepted" && inv.acceptedCustomerId) {
        const [existingMember] = await db.select().from(businessUsers).where(and(
          eq(businessUsers.businessAccountId, inv.businessAccountId),
          eq(businessUsers.customerId, inv.acceptedCustomerId),
        )).limit(1);
        const [existingCustomer] = await db.select().from(customers)
          .where(eq(customers.id, inv.acceptedCustomerId)).limit(1);
        res.json({
          ok: true,
          businessAccountId: inv.businessAccountId,
          memberId: existingMember?.id ?? null,
          loginEmail: existingCustomer?.email ?? inv.email,
          alreadyAccepted: true,
        });
        return;
      }
      if (inv.status !== "pending") {
        res.status(410).json({ error: "Invitasjonen er allerede behandlet" });
        return;
      }
      if (inv.expiresAt.getTime() < Date.now()) {
        await db.update(businessUserInvitations)
          .set({ status: "expired" })
          .where(eq(businessUserInvitations.id, inv.id));
        res.status(410).json({ error: "Invitasjonen er utløpt" });
        return;
      }

      // Finn eksisterende kunde via e-post (entydig) eller telefon, ellers opprett ny.
      let customer: typeof customers.$inferSelect | undefined;
      const emailLookup = await findCustomerByEmail(inv.email);
      if (emailLookup.row && !emailLookup.ambiguous) customer = emailLookup.row;
      if (!customer && inv.phone) {
        const byPhone = await findCustomerByPhone(inv.phone);
        if (byPhone) customer = byPhone;
      }
      if (!customer) {
        const [created] = await db.insert(customers).values({
          email: inv.email,
          phone: inv.phone,
          customerType: "b2b",
        }).returning();
        customer = created;
      }

      // Hvis raden allerede finnes (idempotent retry): oppdater til aktiv,
      // ellers insert. ON CONFLICT på (businessAccountId, customerId) gir oss
      // garantert én rad uten dupe.
      const [memberRow] = await db.insert(businessUsers).values({
        businessAccountId: inv.businessAccountId,
        customerId: customer.id,
        role: inv.role,
        canApproveAboveOre: inv.canApproveAboveOre,
        isActive: true,
        invitedAt: inv.createdAt,
        acceptedAt: new Date(),
      })
        .onConflictDoUpdate({
          target: [businessUsers.businessAccountId, businessUsers.customerId],
          set: {
            role: inv.role,
            canApproveAboveOre: inv.canApproveAboveOre,
            isActive: true,
            acceptedAt: new Date(),
          },
        })
        .returning();

      await db.update(businessUserInvitations)
        .set({
          status: "accepted",
          acceptedCustomerId: customer.id,
          acceptedAt: new Date(),
        })
        .where(eq(businessUserInvitations.id, inv.id));

      await logBusinessAudit({
        businessAccountId: inv.businessAccountId,
        tenantId: inv.tenantId,
        action: "invitation_accepted",
        actorCustomerId: customer.id,
        targetUserId: memberRow.id,
        targetInvitationId: inv.id,
        targetEmail: customer.email ?? inv.email,
        before: { status: "pending" },
        after: { status: "accepted", role: inv.role, canApproveAboveOre: inv.canApproveAboveOre },
      });

      res.json({
        ok: true,
        businessAccountId: inv.businessAccountId,
        memberId: memberRow.id,
        loginEmail: customer.email,
      });
    } catch (err) {
      logger.error(TAG, "accept feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke akseptere invitasjon" });
    }
  });

  // GET /b2b/invitasjon — accept-side (server-rendered).
  app.get("/b2b/invitasjon", (_req: Request, res: Response) => {
    res.type("html").send(`<!doctype html>
<html lang="nb"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>B2B-invitasjon</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; max-width: 520px; margin: 60px auto; padding: 0 16px; color:#111; }
  h1 { font-size: 24px; margin-bottom: 8px; }
  .card { background:#fafafa; border:1px solid #eee; padding:20px; border-radius:8px; margin:16px 0; }
  .row { display:flex; justify-content:space-between; padding:6px 0; font-size:14px; }
  .row span:first-child { color:#666; }
  button { padding:12px 24px; background:#0a7a3d; color:#fff; border:none; border-radius:4px; font-size:16px; cursor:pointer; margin-top:8px; }
  .ok { background:#e8f5e9; color:#1b5e20; padding:12px; border-radius:4px; margin-top:16px; }
  .err { background:#ffebee; color:#b71c1c; padding:12px; border-radius:4px; margin-top:16px; }
  a { color:#0a7a3d; }
</style>
</head><body>
  <h1>B2B-invitasjon</h1>
  <div id="status">Sjekker invitasjon...</div>
  <div id="details" style="display:none">
    <div class="card">
      <div class="row"><span>Bedrift</span><strong id="company" data-testid="text-invite-company"></strong></div>
      <div class="row"><span>Invitert av</span><strong id="inviter" data-testid="text-invite-inviter"></strong></div>
      <div class="row"><span>E-post</span><strong id="email" data-testid="text-invite-email"></strong></div>
      <div class="row"><span>Rolle</span><strong id="role" data-testid="text-invite-role"></strong></div>
    </div>
    <button id="accept-btn" data-testid="button-invite-accept">Aksepter invitasjon</button>
  </div>
  <div id="result"></div>
  <script>
    const params = new URLSearchParams(location.search);
    const token = params.get('token') || '';
    const $ = (id) => document.getElementById(id);
    function setStatus(kind, text) { $('result').className = kind || ''; $('result').textContent = text || ''; }

    async function load() {
      if (!token) { $('status').textContent = 'Mangler invitasjons-token.'; return; }
      try {
        const r = await fetch('/api/storefront/b2b/invitations/lookup?token=' + encodeURIComponent(token));
        const j = await r.json();
        if (!r.ok) { $('status').textContent = j.error || 'Ugyldig invitasjon'; return; }
        $('status').style.display = 'none';
        $('details').style.display = 'block';
        $('company').textContent = j.companyName;
        $('inviter').textContent = j.inviterName;
        $('email').textContent = j.email;
        $('role').textContent = j.roleLabel;
      } catch (e) { $('status').textContent = 'Feil: ' + e.message; }
    }

    $('accept-btn').addEventListener('click', async () => {
      $('accept-btn').disabled = true;
      setStatus('', 'Aksepterer...');
      try {
        const r = await fetch('/api/storefront/b2b/invitations/accept', {
          method:'POST', headers:{'content-type':'application/json'},
          body: JSON.stringify({ token }),
        });
        const j = await r.json();
        if (!r.ok) {
          setStatus('err', j.error || 'Kunne ikke akseptere');
          $('accept-btn').disabled = false;
          return;
        }
        setStatus('ok', 'Du er nå medlem av bedriftskontoen. Logg inn på /b2b med e-posten din for å komme i gang.');
        $('accept-btn').style.display = 'none';
      } catch (e) { setStatus('err', 'Feil: ' + e.message); $('accept-btn').disabled = false; }
    });

    load();
  </script>
</body></html>`);
  });

  // -------------------------------------------------------------------
  // B2B-handlinger (krever sesjon)
  // -------------------------------------------------------------------

  // -- Cart-preview: returnerer kreditt-status + om godkjenning kreves.
  app.post("/api/storefront/b2b/preview", requireB2bSession, async (req: Request, res: Response) => {
    try {
      // Avvis body-felt som prøver å overstyre konto-ID (sikkerhets-guard).
      if ("businessAccountId" in (req.body ?? {})) {
        res.status(400).json({ error: "businessAccountId kan ikke overstyres i body — bruk sesjonen" });
        return;
      }
      const parsed = previewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() });
        return;
      }
      const ctx = req.b2bSession!;
      const decision = await enforceB2bGates({
        tenantId: ctx.tenantId,
        businessAccountId: ctx.businessAccountId,
        requestingCustomerId: ctx.customerId,
        amountOre: parsed.data.amountOre,
        cartSnapshot: { preview: true },
      });
      // Preview skal ikke faktisk opprette approval — slett raden hvis vi laget en.
      if (decision.decision === "requires_approval") {
        const { purchaseApprovals } = await import("@shared/schema");
        await db.delete(purchaseApprovals).where(eq(purchaseApprovals.id, decision.approvalId));
      }
      res.json({ decision: decision.decision, reason: "reason" in decision ? decision.reason : null });
    } catch (err) {
      logger.error(TAG, "Preview feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // -- Submit: kjør gates på ekte cart og opprett approval/ordre.
  app.post("/api/storefront/b2b/submit", requireB2bSession, async (req: Request, res: Response) => {
    try {
      if ("businessAccountId" in (req.body ?? {})) {
        res.status(400).json({ error: "businessAccountId kan ikke overstyres i body — bruk sesjonen" });
        return;
      }
      const parsed = submitSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() }); return; }
      const ctx = req.b2bSession!;

      const totalOre = parsed.data.cart.reduce((s, l) => {
        const gross = l.unitPriceOre * l.quantity;
        const vat = Math.round((gross * (l.vatRate ?? 25)) / 100);
        return s + gross + vat;
      }, 0);

      const decision = await enforceB2bGates({
        tenantId: ctx.tenantId,
        businessAccountId: ctx.businessAccountId,
        requestingCustomerId: ctx.customerId,
        amountOre: totalOre,
        cartSnapshot: { lines: parsed.data.cart, totalOre },
        purchaseOrderRef: parsed.data.purchaseOrderRef ?? null,
      });
      res.json({ ...decision, totalOre });
    } catch (err) {
      logger.error(TAG, "Submit feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // -- RFQ submit fra storefront. Kan brukes både logget-inn (auto-fyller
  // businessAccountId fra sesjonen) og anonymt (kunden har ingen konto).
  app.post("/api/storefront/b2b/rfq", async (req: Request, res: Response) => {
    try {
      const parsed = rfqSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() }); return; }

      const sessionCtx = await loadActiveB2bSession(req);

      // Hvis logget inn: ignorér body.businessAccountId og bruk sesjonen.
      // Body-overstyring er ikke tillatt for logget-inn brukere.
      let businessAccountId: string | null = null;
      let tenantId: string | null = null;
      if (sessionCtx) {
        if (parsed.data.businessAccountId && parsed.data.businessAccountId !== sessionCtx.businessAccountId) {
          res.status(400).json({ error: "businessAccountId kan ikke overstyres når du er logget inn" });
          return;
        }
        businessAccountId = sessionCtx.businessAccountId;
        tenantId = sessionCtx.tenantId;
      } else if (parsed.data.businessAccountId) {
        // Anonym RFQ med eksisterende konto-ID — vi tillater ikke å sende
        // RFQ på vegne av en annen bedrift uten innlogging. Avvis.
        res.status(401).json({ error: "Logg inn for å sende inn forespørsel for en eksisterende bedriftskonto" });
        return;
      } else {
        // Anonym RFQ uten konto-ID — bruk front-context for tenant-resolusjon.
        const orgId = req.front?.front?.organizationId ?? null;
        if (orgId) {
          const [org] = await db.select({ tenantId: organizations.tenantId })
            .from(organizations).where(eq(organizations.id, orgId)).limit(1);
          tenantId = org?.tenantId ?? null;
        }
      }
      if (!tenantId) {
        res.status(400).json({ error: "Kan ikke avgjøre tenant for forespørselen" });
        return;
      }
      const result = await createRfq({
        tenantId,
        businessAccountId,
        contactName: parsed.data.contactName,
        contactEmail: parsed.data.contactEmail,
        contactPhone: parsed.data.contactPhone ?? null,
        currency: parsed.data.currency,
        message: parsed.data.message ?? null,
        lines: parsed.data.lines,
        source: "storefront",
      });
      res.json({ ok: true, rfqId: result.rfq.id, rfqNumber: result.rfq.rfqNumber });
    } catch (err) {
      logger.error(TAG, "RFQ feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // -------------------------------------------------------------------
  // Portal-data (Task #2460): ordre-/faktura-/godkjennings-historikk
  // for innlogget bedriftskonto. Alle endepunkter er sesjons-baserte og
  // bruker `req.b2bSession.tenantId` for å tenant-isolere oppslagene.
  // Vi henter via medlems-graf (business_users → customers.id) siden
  // `orders`/`invoices` ikke har `business_account_id`-kolonne.
  // -------------------------------------------------------------------

  async function memberCustomerIds(businessAccountId: string): Promise<string[]> {
    const rows = await db.select({ customerId: businessUsers.customerId })
      .from(businessUsers)
      .where(and(
        eq(businessUsers.businessAccountId, businessAccountId),
        eq(businessUsers.isActive, true),
      ));
    return Array.from(new Set(rows.map((r) => r.customerId).filter(Boolean) as string[]));
  }

  function clampPagination(req: Request, defLimit = 20, max = 100) {
    const l = Number.parseInt(String(req.query.limit ?? defLimit), 10);
    const o = Number.parseInt(String(req.query.offset ?? "0"), 10);
    return {
      limit: Number.isFinite(l) ? Math.min(Math.max(l, 1), max) : defLimit,
      offset: Number.isFinite(o) ? Math.max(o, 0) : 0,
    };
  }

  // GET /api/storefront/b2b/orders — ordre lagt inn av enhver innkjøper
  // på bedriftskontoen, tenant-skopet.
  app.get("/api/storefront/b2b/orders", requireB2bSession, async (req: Request, res: Response) => {
    try {
      const ctx = req.b2bSession!;
      const { limit, offset } = clampPagination(req);
      const memberIds = await memberCustomerIds(ctx.businessAccountId);
      if (memberIds.length === 0) {
        res.json({ total: 0, limit, offset, orders: [] });
        return;
      }
      const where = and(
        eq(orders.tenantId, ctx.tenantId),
        inArray(orders.customerId, memberIds),
      );
      const { desc } = await import("drizzle-orm");
      const [rows, totals] = await Promise.all([
        db.select().from(orders).where(where).orderBy(desc(orders.createdAt)).limit(limit).offset(offset),
        db.select({ count: sql<number>`count(*)::int` }).from(orders).where(where),
      ]);
      const total = totals[0]?.count ?? 0;
      const ids = rows.map((r) => r.id);
      const items = ids.length
        ? await db.select({
            orderId: orderItems.orderId,
            productName: orderItems.productName,
            quantity: orderItems.quantity,
          }).from(orderItems).where(inArray(orderItems.orderId, ids))
        : [];
      const firstByOrder = new Map<string, { productName: string; quantity: number }>();
      for (const it of items) {
        if (!firstByOrder.has(it.orderId)) {
          firstByOrder.set(it.orderId, { productName: it.productName, quantity: it.quantity });
        }
      }
      res.json({
        total, limit, offset,
        orders: rows.map((o) => ({
          id: o.id,
          status: o.status,
          paymentStatus: o.paymentStatus,
          orderValue: o.orderValue,
          currency: o.currency,
          buyerName: `${o.firstName ?? ""} ${o.lastName ?? ""}`.trim(),
          buyerEmail: o.email,
          productName: firstByOrder.get(o.id)?.productName ?? null,
          quantity: firstByOrder.get(o.id)?.quantity ?? null,
          purchaseOrderRef: null,
          createdAt: o.createdAt,
        })),
      });
    } catch (err) {
      logger.error(TAG, "Orders feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // GET /api/storefront/b2b/invoices — fakturaer til bedriftens
  // innkjøpere. Vi filtrerer på `invoices.customerId` siden invoices ikke
  // bærer `business_account_id` direkte; tenant-isoleres indirekte via
  // bedriftens medlemmer (som alle har customer-records).
  app.get("/api/storefront/b2b/invoices", requireB2bSession, async (req: Request, res: Response) => {
    try {
      const ctx = req.b2bSession!;
      const { limit, offset } = clampPagination(req);
      const memberIds = await memberCustomerIds(ctx.businessAccountId);
      if (memberIds.length === 0) {
        res.json({ total: 0, limit, offset, invoices: [] });
        return;
      }
      const where = inArray(invoices.customerId, memberIds);
      const { desc } = await import("drizzle-orm");
      const [rows, totals] = await Promise.all([
        db.select().from(invoices).where(where).orderBy(desc(invoices.createdAt)).limit(limit).offset(offset),
        db.select({ count: sql<number>`count(*)::int` }).from(invoices).where(where),
      ]);
      res.json({
        total: totals[0]?.count ?? 0, limit, offset,
        invoices: rows.map((i) => ({
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          status: i.status,
          amount: i.amount,
          vatAmount: i.vatAmount,
          currency: i.currency,
          dueAt: i.dueAt,
          issuedAt: i.issuedAt,
          paidAt: i.paidAt,
          customerOrgNumber: i.customerOrgNumber,
          orderId: i.orderId,
          pdfUrl: i.pdfUrl,
          createdAt: i.createdAt,
        })),
      });
    } catch (err) {
      logger.error(TAG, "Invoices feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // GET /api/storefront/b2b/approvals — godkjennings-køen for kontoen.
  // Med `?mine=1` ser innkjøperen kun sine egne forespørsler. Default
  // viser alt for kontoen (innkjøpere ser hverandres status, som er
  // nyttig når flere bestiller mot samme PO).
  app.get("/api/storefront/b2b/approvals", requireB2bSession, async (req: Request, res: Response) => {
    try {
      const ctx = req.b2bSession!;
      const { limit, offset } = clampPagination(req);
      const onlyMine = String(req.query.mine ?? "") === "1";
      const where = onlyMine
        ? and(
            eq(purchaseApprovals.businessAccountId, ctx.businessAccountId),
            eq(purchaseApprovals.requestedByCustomerId, ctx.customerId),
          )
        : eq(purchaseApprovals.businessAccountId, ctx.businessAccountId);
      const { desc } = await import("drizzle-orm");
      const [rows, totals] = await Promise.all([
        db.select().from(purchaseApprovals).where(where).orderBy(desc(purchaseApprovals.requestedAt)).limit(limit).offset(offset),
        db.select({ count: sql<number>`count(*)::int` }).from(purchaseApprovals).where(where),
      ]);
      const requesterIds = Array.from(new Set(rows.map((r) => r.requestedByCustomerId).filter(Boolean) as string[]));
      const requesterRows = requesterIds.length
        ? await db.select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName, email: customers.email })
            .from(customers).where(inArray(customers.id, requesterIds))
        : [];
      const requesterById = new Map(requesterRows.map((r) => [r.id, r] as const));
      res.json({
        total: totals[0]?.count ?? 0, limit, offset,
        onlyMine,
        approvals: rows.map((a) => {
          const r = requesterById.get(a.requestedByCustomerId);
          return {
            id: a.id,
            status: a.status,
            amountOre: a.amountOre,
            currency: a.currency,
            purchaseOrderRef: a.purchaseOrderRef,
            comment: a.comment,
            requestedAt: a.requestedAt,
            decidedAt: a.decidedAt,
            expiresAt: a.expiresAt,
            orderId: a.orderId,
            isOwn: a.requestedByCustomerId === ctx.customerId,
            requestedBy: r ? {
              name: `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() || r.email || "ukjent",
              email: r.email,
            } : null,
          };
        }),
      });
    } catch (err) {
      logger.error(TAG, "Approvals feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // Task #2752 — Ett-klikks-godkjenning fra e-post. Godkjenneren klikker
  // på lenken i mailen og blir tatt direkte til en bekreftelses-side uten
  // å måtte logge inn i admin. Tokenet er en engangs-nøkkel som ble
  // generert da godkjenningen ble opprettet (sha256-hash i DB). GET er
  // OK her fordi tokenet kun fungerer én gang og rate-limites av at
  // godkjenningen flipper status etter første treff.
  app.get("/api/storefront/b2b/approvals/:id/one-click", async (req: Request, res: Response) => {
    const action = String(req.query.action ?? "");
    const token = String(req.query.token ?? "");
    const renderResult = (ok: boolean, title: string, body: string) => {
      res.status(ok ? 200 : 400).type("html").send(`<!doctype html>
<html lang="nb"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>body{font-family:-apple-system,system-ui,sans-serif;max-width:520px;margin:64px auto;padding:0 16px;color:#111}
h1{font-size:24px;margin:0 0 8px}.box{padding:20px;border-radius:8px;margin-top:16px}
.ok{background:#dcfce7;color:#14532d}.err{background:#fee2e2;color:#7f1d1d}
.muted{color:#666;font-size:13px;margin-top:24px}</style>
</head><body><h1>${title}</h1><div class="box ${ok ? "ok" : "err"}">${body}</div>
<p class="muted">MatrixCORE B2B</p></body></html>`);
    };
    if (action !== "approve" && action !== "reject") {
      return renderResult(false, "Ugyldig handling", "Lenken må inneholde action=approve eller action=reject.");
    }
    const validation = await validateOneClickToken({ approvalId: req.params.id, token });
    if (!validation.ok) {
      return renderResult(false, "Lenken kan ikke brukes", validation.reason);
    }
    try {
      const row = await decideApproval({
        approvalId: req.params.id,
        tenantId: validation.tenantId,
        decidedByCustomerId: "email-one-click",
        approve: action === "approve",
      });
      if (!row) {
        return renderResult(false, "Allerede behandlet", "Denne godkjenningen er allerede avgjort.");
      }
      const verb = action === "approve" ? "godkjent" : "avvist";
      return renderResult(true, `Kjøpet er ${verb}`,
        `Takk! Godkjenningen er nå <strong>${verb}</strong>. Innkjøperen får en bekreftelses-e-post.`);
    } catch (err) {
      logger.error(TAG, "One-click feilet", { err: err instanceof Error ? err.message : String(err) });
      return renderResult(false, "Noe gikk galt", "Vi fikk ikke fullført handlingen. Prøv igjen eller åpne admin.");
    }
  });

  // GET /api/storefront/b2b/credit — kreditt-status (limit, utestående,
  // gjenstående) for bedriftens dashboard-toppbar.
  app.get("/api/storefront/b2b/credit", requireB2bSession, async (req: Request, res: Response) => {
    try {
      const ctx = req.b2bSession!;
      const [account] = await db.select().from(businessAccounts)
        .where(eq(businessAccounts.id, ctx.businessAccountId)).limit(1);
      if (!account) { res.status(404).json({ error: "Bedriftskonto finnes ikke" }); return; }
      // amountOre: 0 → kun status, ingen ekte gate-evaluering.
      const credit = await evaluateCreditForOrder({ businessAccountId: ctx.businessAccountId, amountOre: 0 });
      res.json({
        accountName: account.name,
        orgNumber: account.orgNumber,
        status: account.status,
        creditCurrency: account.creditCurrency,
        paymentTermsDays: account.paymentTermsDays,
        approvalThresholdOre: account.approvalThresholdOre,
        limitOre: credit.limitOre,
        outstandingOre: credit.outstandingOre,
        remainingOre: credit.remainingOre,
        riskBand: credit.riskBand,
        lastCheckedAt: credit.lastCheckedAt,
      });
    } catch (err) {
      logger.error(TAG, "Credit feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // GET /b2b/dashboard — server-rendert innlogget portal-side for B2B.
  // Henter ordre, fakturaer, godkjenninger og kreditt via fetch mot
  // endepunktene over. Hvis brukeren ikke er innlogget, redirecter vi
  // til /b2b (login + RFQ-side).
  app.get("/b2b/dashboard", (_req: Request, res: Response) => {
    res.type("html").send(`<!doctype html>
<html lang="nb"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>B2B-dashbord</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; max-width: 1080px; margin: 24px auto; padding: 0 16px; color:#111; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  h2 { font-size: 20px; margin: 32px 0 8px; }
  .lead { color:#555; margin-bottom: 16px; }
  .banner { background:#e3f2fd; color:#0d47a1; padding:12px 16px; border-radius:6px; margin-bottom: 16px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; }
  .banner strong { font-weight:600; }
  .grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap:12px; margin: 12px 0 24px; }
  .card { background:#fafafa; border:1px solid #eee; padding:14px; border-radius:6px; }
  .card .label { color:#666; font-size:12px; text-transform:uppercase; letter-spacing:.04em; }
  .card .value { font-size:22px; font-weight:600; margin-top:4px; }
  .card .sub { color:#777; font-size:12px; margin-top:4px; }
  table { width:100%; border-collapse: collapse; font-size:14px; margin-top:8px; }
  th, td { text-align:left; padding:8px 10px; border-bottom:1px solid #eee; vertical-align:top; }
  th { color:#555; font-weight:600; background:#fafafa; }
  .badge { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:600; }
  .badge.ok { background:#e8f5e9; color:#1b5e20; }
  .badge.warn { background:#fff8e1; color:#7c5e00; }
  .badge.bad { background:#ffebee; color:#b71c1c; }
  .badge.muted { background:#eceff1; color:#455a64; }
  .empty { color:#888; font-style:italic; padding:12px 0; }
  .row-actions a { color:#0a7a3d; text-decoration:none; font-size:13px; margin-right:8px; }
  button.link { background:none; border:none; color:#0a7a3d; cursor:pointer; padding:0; font-size:14px; text-decoration:underline; }
  .tabs { display:flex; gap:4px; border-bottom:1px solid #eee; margin-top:24px; }
  .tabs button { background:none; border:none; padding:10px 14px; cursor:pointer; font-size:14px; color:#555; border-bottom:2px solid transparent; }
  .tabs button.active { color:#0a7a3d; border-bottom-color:#0a7a3d; font-weight:600; }
  .tabpanel.hidden { display:none; }
  .toolbar { display:flex; align-items:center; gap:12px; margin: 8px 0; font-size:13px; color:#555; }
  .toolbar label { display:flex; align-items:center; gap:6px; }
</style>
</head><body>
  <h1>Bedrifts-dashbord</h1>
  <p class="lead">Oversikt over ordrer, fakturaer og godkjenninger for bedriftskontoen din.</p>

  <div id="banner" class="banner" style="display:none;">
    <span data-testid="text-b2b-account">Logget inn som <strong id="account-name"></strong> <span id="account-orgnr" style="color:#555;"></span></span>
    <span><a href="/b2b" data-testid="link-b2b-rfq">Be om nytt tilbud</a> · <button type="button" class="link" id="logout-btn" data-testid="button-b2b-logout">Logg ut</button></span>
  </div>

  <div id="not-authed" style="display:none;">
    <p>Du må logge inn for å se dashbordet. <a href="/b2b">Gå til innlogging</a>.</p>
  </div>

  <section id="dashboard" style="display:none;">
    <h2>Kreditt</h2>
    <div class="grid" id="credit-cards"></div>

    <div class="tabs">
      <button type="button" class="tab-btn active" data-tab="orders" data-testid="tab-b2b-orders">Ordrer</button>
      <button type="button" class="tab-btn" data-tab="invoices" data-testid="tab-b2b-invoices">Fakturaer</button>
      <button type="button" class="tab-btn" data-tab="approvals" data-testid="tab-b2b-approvals">Godkjenninger</button>
    </div>

    <div id="tab-orders" class="tabpanel">
      <h2>Ordrer</h2>
      <div id="orders-body"></div>
    </div>
    <div id="tab-invoices" class="tabpanel hidden">
      <h2>Fakturaer</h2>
      <div id="invoices-body"></div>
    </div>
    <div id="tab-approvals" class="tabpanel hidden">
      <h2>Godkjenninger</h2>
      <div class="toolbar">
        <label><input type="checkbox" id="approvals-mine" data-testid="checkbox-approvals-mine"> Vis kun mine</label>
      </div>
      <div id="approvals-body"></div>
    </div>
  </section>

  <script>
    const $ = (id) => document.getElementById(id);

    function fmtOre(ore, currency) {
      if (ore == null) return '—';
      const v = (Number(ore) / 100).toLocaleString('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return v + ' ' + (currency || 'NOK');
    }
    function fmtDate(s) {
      if (!s) return '—';
      try { return new Date(s).toLocaleDateString('nb-NO', { day:'numeric', month:'short', year:'numeric' }); }
      catch (e) { return String(s); }
    }
    function statusBadge(s, kind) {
      const cls = (kind && kind[s]) || 'muted';
      return '<span class="badge ' + cls + '">' + (s || '—') + '</span>';
    }
    const ORDER_KIND = { pending:'warn', processing:'warn', completed:'ok', shipped:'ok', delivered:'ok', cancelled:'bad', refunded:'bad', failed:'bad' };
    const INVOICE_KIND = { draft:'muted', issued:'warn', paid:'ok', overdue:'bad', cancelled:'muted' };
    const APPROVAL_KIND = { pending:'warn', approved:'ok', rejected:'bad', expired:'muted' };

    async function bootstrap() {
      const r = await fetch('/api/storefront/b2b/auth/me', { credentials:'include' });
      const j = await r.json();
      if (!j.authenticated || !j.activeBusinessAccount) {
        $('not-authed').style.display = 'block';
        return;
      }
      $('banner').style.display = 'flex';
      $('account-name').textContent = j.activeBusinessAccount.name;
      if (j.activeBusinessAccount.orgNumber) {
        $('account-orgnr').textContent = '(' + j.activeBusinessAccount.orgNumber + ')';
      }
      $('dashboard').style.display = 'block';
      await Promise.all([loadCredit(), loadOrders(), loadInvoices(), loadApprovals(false)]);
    }

    async function loadCredit() {
      try {
        const r = await fetch('/api/storefront/b2b/credit', { credentials:'include' });
        if (!r.ok) return;
        const c = await r.json();
        const riskKind = { white:'ok', yellow:'warn', red:'bad', unknown:'muted' };
        $('credit-cards').innerHTML = [
          card('Kreditt-grense', fmtOre(c.limitOre, c.creditCurrency)),
          card('Utestående', fmtOre(c.outstandingOre, c.creditCurrency)),
          card('Gjenstående', fmtOre(c.remainingOre, c.creditCurrency)),
          card('Risk-band', statusBadge(c.riskBand || 'unknown', riskKind), c.lastCheckedAt ? 'Sist sjekket ' + fmtDate(c.lastCheckedAt) : ''),
          card('Betalings-frist', (c.paymentTermsDays ?? 0) + ' dager', c.approvalThresholdOre ? 'Godkjenning fra ' + fmtOre(c.approvalThresholdOre, c.creditCurrency) : 'Ingen godkjennings-terskel'),
        ].join('');
      } catch (e) {}
    }
    function card(label, value, sub) {
      return '<div class="card"><div class="label">' + label + '</div><div class="value">' + value + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>';
    }

    async function loadOrders() {
      const body = $('orders-body');
      body.innerHTML = '<p class="empty">Henter…</p>';
      try {
        const r = await fetch('/api/storefront/b2b/orders?limit=50', { credentials:'include' });
        const j = await r.json();
        if (!j.orders || j.orders.length === 0) { body.innerHTML = '<p class="empty">Ingen ordrer ennå.</p>'; return; }
        body.innerHTML = '<table data-testid="table-b2b-orders"><thead><tr><th>Dato</th><th>Innkjøper</th><th>Produkt</th><th>Beløp</th><th>Status</th></tr></thead><tbody>' +
          j.orders.map(o =>
            '<tr data-testid="row-b2b-order-' + o.id + '"><td>' + fmtDate(o.createdAt) + '</td><td>' + escapeHtml(o.buyerName || o.buyerEmail || '—') + '</td><td>' +
            escapeHtml(o.productName || '—') + (o.quantity ? ' × ' + o.quantity : '') + '</td><td>' +
            fmtOre(o.orderValue, o.currency) + '</td><td>' + statusBadge(o.status, ORDER_KIND) + '</td></tr>'
          ).join('') + '</tbody></table>';
      } catch (e) { body.innerHTML = '<p class="empty">Kunne ikke laste ordrer.</p>'; }
    }

    async function loadInvoices() {
      const body = $('invoices-body');
      body.innerHTML = '<p class="empty">Henter…</p>';
      try {
        const r = await fetch('/api/storefront/b2b/invoices?limit=50', { credentials:'include' });
        const j = await r.json();
        if (!j.invoices || j.invoices.length === 0) { body.innerHTML = '<p class="empty">Ingen fakturaer ennå.</p>'; return; }
        body.innerHTML = '<table data-testid="table-b2b-invoices"><thead><tr><th>Nr.</th><th>Utstedt</th><th>Forfall</th><th>Beløp</th><th>Status</th><th></th></tr></thead><tbody>' +
          j.invoices.map(i =>
            '<tr data-testid="row-b2b-invoice-' + i.id + '"><td>' + escapeHtml(i.invoiceNumber || '—') + '</td><td>' + fmtDate(i.issuedAt) + '</td><td>' +
            fmtDate(i.dueAt) + '</td><td>' + fmtOre(i.amount, i.currency) + '</td><td>' + statusBadge(i.status, INVOICE_KIND) + '</td><td class="row-actions">' +
            (i.pdfUrl ? '<a href="' + escapeAttr(i.pdfUrl) + '" target="_blank" rel="noopener" data-testid="link-invoice-pdf-' + i.id + '">PDF</a>' : '') + '</td></tr>'
          ).join('') + '</tbody></table>';
      } catch (e) { body.innerHTML = '<p class="empty">Kunne ikke laste fakturaer.</p>'; }
    }

    async function loadApprovals(onlyMine) {
      const body = $('approvals-body');
      body.innerHTML = '<p class="empty">Henter…</p>';
      try {
        const r = await fetch('/api/storefront/b2b/approvals?limit=50' + (onlyMine ? '&mine=1' : ''), { credentials:'include' });
        const j = await r.json();
        if (!j.approvals || j.approvals.length === 0) { body.innerHTML = '<p class="empty">Ingen godkjennings-forespørsler.</p>'; return; }
        body.innerHTML = '<table data-testid="table-b2b-approvals"><thead><tr><th>Sendt</th><th>Innkjøper</th><th>Beløp</th><th>PO-ref</th><th>Status</th><th>Avgjort</th></tr></thead><tbody>' +
          j.approvals.map(a =>
            '<tr data-testid="row-b2b-approval-' + a.id + '"><td>' + fmtDate(a.requestedAt) + '</td><td>' +
            escapeHtml((a.requestedBy && a.requestedBy.name) || '—') + (a.isOwn ? ' <span class="badge muted">deg</span>' : '') + '</td><td>' +
            fmtOre(a.amountOre, a.currency) + '</td><td>' + escapeHtml(a.purchaseOrderRef || '—') + '</td><td>' +
            statusBadge(a.status, APPROVAL_KIND) + '</td><td>' + (a.decidedAt ? fmtDate(a.decidedAt) : '—') + '</td></tr>'
          ).join('') + '</tbody></table>';
      } catch (e) { body.innerHTML = '<p class="empty">Kunne ikke laste godkjenninger.</p>'; }
    }

    function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]); }
    function escapeAttr(s) { return escapeHtml(s).replace(/'/g, '&#39;'); }

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.getAttribute('data-tab');
        ['orders','invoices','approvals'].forEach((t) => {
          $('tab-' + t).classList.toggle('hidden', t !== tab);
        });
      });
    });

    $('approvals-mine').addEventListener('change', (e) => loadApprovals(e.target.checked));
    $('logout-btn').addEventListener('click', async () => {
      try { await fetch('/api/storefront/b2b/auth/logout', { method:'POST', credentials:'include' }); } catch (e) {}
      location.href = '/b2b';
    });

    bootstrap();
  </script>
</body></html>`);
  });

  // -- Server-rendered /b2b portal-side med RFQ + login. JS bootstraper
  // sesjons-status fra /api/storefront/b2b/auth/me og toggler login/skjema.
  app.get("/b2b", (_req: Request, res: Response) => {
    res.type("html").send(`<!doctype html>
<html lang="nb"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>B2B — Be om tilbud</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 16px; color:#111; }
  h1 { font-size: 28px; margin-bottom: 8px; }
  h2 { font-size: 20px; margin: 24px 0 8px; }
  p.lead { color:#555; margin-bottom: 24px; }
  label { display:block; margin-top: 16px; font-weight: 600; font-size: 14px; }
  input, textarea, select { width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-top:4px; box-sizing:border-box; font-size:14px; }
  .lines { margin-top: 24px; }
  .line { display:grid; grid-template-columns: 3fr 1fr 1fr auto; gap:8px; align-items:end; margin-bottom:8px; }
  .line label { margin:0; font-weight:400; font-size:12px; color:#666; }
  button { padding:12px 24px; background:#0a7a3d; color:#fff; border:none; border-radius:4px; font-size:16px; cursor:pointer; margin-top:24px; }
  button.secondary { background:#666; }
  button.link { background:none; color:#0a7a3d; padding:0; margin:0; font-size:14px; text-decoration:underline; }
  .ok { background:#e8f5e9; color:#1b5e20; padding:12px; border-radius:4px; margin-top:16px; }
  .err { background:#ffebee; color:#b71c1c; padding:12px; border-radius:4px; margin-top:16px; }
  .session-banner { background:#e3f2fd; color:#0d47a1; padding:12px 16px; border-radius:4px; margin-bottom:24px; display:flex; justify-content:space-between; align-items:center; }
  .session-banner strong { font-weight:600; }
  .login-box { background:#fafafa; border:1px solid #eee; padding:16px; border-radius:4px; margin-bottom:24px; }
  .hidden { display:none; }
</style>
</head><body>
  <h1>Be om tilbud (B2B)</h1>
  <p class="lead">Send oss en forespørsel, så kommer en av våre rådgivere tilbake innen 1 virkedag.</p>

  <div id="session-banner" class="session-banner hidden">
    <span data-testid="text-b2b-session">Logget inn som <strong id="session-company"></strong></span>
    <button type="button" class="link" id="logout-btn" data-testid="button-b2b-logout">Logg ut</button>
  </div>

  <div id="login-box" class="login-box">
    <h2>Allerede B2B-kunde hos oss?</h2>
    <p style="color:#666; font-size:14px; margin:4px 0 12px;">Logg inn så slipper du å skrive inn org.nr — vi henter bedriftsinfo automatisk.</p>
    <div id="login-step1">
      <label>E-post eller telefon
        <input id="login-id" placeholder="navn@firma.no eller 99887766" data-testid="input-b2b-login-id">
      </label>
      <button type="button" id="send-code-btn" data-testid="button-b2b-send-code">Send innloggings-kode</button>
      <div id="login-msg"></div>
    </div>
    <div id="login-step2" class="hidden">
      <label>Kode (6 sifre)
        <input id="login-code" inputmode="numeric" maxlength="6" pattern="\\d{6}" data-testid="input-b2b-login-code">
      </label>
      <button type="button" id="verify-code-btn" data-testid="button-b2b-verify-code">Logg inn</button>
      <button type="button" class="link" id="restart-login-btn">Bruk annen e-post/telefon</button>
    </div>
    <div id="account-picker" class="hidden">
      <label>Velg bedrift
        <select id="account-select" data-testid="select-b2b-account"></select>
      </label>
      <button type="button" id="select-account-btn" data-testid="button-b2b-select-account">Bruk denne</button>
    </div>
  </div>

  <form id="rfq-form">
    <h2>Forespørsel</h2>
    <label>Navn *<input name="contactName" required data-testid="input-rfq-name"></label>
    <label>E-post *<input name="contactEmail" type="email" required data-testid="input-rfq-email"></label>
    <label>Telefon<input name="contactPhone" data-testid="input-rfq-phone"></label>
    <label id="orgnr-label">Org.nr / firmanavn (valgfritt)<input name="businessAccountId" placeholder="Bruk eksisterende konto-ID hvis du har en" data-testid="input-rfq-orgnr"></label>
    <label>Valuta<select name="currency"><option>NOK</option><option>EUR</option><option>USD</option><option>SEK</option><option>DKK</option></select></label>
    <div class="lines">
      <strong>Linjer</strong>
      <div class="line"><div><label>Beskrivelse</label><input name="d0" required></div><div><label>Antall</label><input name="q0" type="number" value="1" min="1"></div><div><label>Mål-pris (kr/stk)</label><input name="t0" type="number" min="0" step="0.01"></div><div></div></div>
      <div class="line"><div><label>Beskrivelse</label><input name="d1"></div><div><label>Antall</label><input name="q1" type="number" min="1"></div><div><label>Mål-pris (kr/stk)</label><input name="t1" type="number" min="0" step="0.01"></div><div></div></div>
      <div class="line"><div><label>Beskrivelse</label><input name="d2"></div><div><label>Antall</label><input name="q2" type="number" min="1"></div><div><label>Mål-pris (kr/stk)</label><input name="t2" type="number" min="0" step="0.01"></div><div></div></div>
    </div>
    <label>Melding<textarea name="message" rows="4"></textarea></label>
    <button type="submit" data-testid="button-rfq-submit">Send forespørsel</button>
    <div id="result"></div>
  </form>

  <script>
    const $ = (id) => document.getElementById(id);

    function setMsg(el, kind, text) { el.className = kind || ''; el.textContent = text || ''; }

    async function refreshSession() {
      try {
        const r = await fetch('/api/storefront/b2b/auth/me', { credentials: 'include' });
        const j = await r.json();
        if (j.authenticated && j.activeBusinessAccount) {
          $('session-banner').classList.remove('hidden');
          $('session-company').textContent = j.activeBusinessAccount.name + (j.activeBusinessAccount.orgNumber ? ' (' + j.activeBusinessAccount.orgNumber + ')' : '');
          $('login-box').classList.add('hidden');
          // Forhåndsutfyll skjema
          const form = $('rfq-form');
          if (j.customer.firstName || j.customer.lastName) {
            form.contactName.value = ((j.customer.firstName||'') + ' ' + (j.customer.lastName||'')).trim();
          }
          if (j.customer.email) form.contactEmail.value = j.customer.email;
          if (j.customer.phone) form.contactPhone.value = j.customer.phone;
          form.businessAccountId.value = j.activeBusinessAccount.businessAccountId;
          form.businessAccountId.readOnly = true;
          $('orgnr-label').firstChild.textContent = 'Bedriftskonto (logget inn)';
        } else if (j.authenticated && j.requiresAccountSelection) {
          $('login-box').classList.remove('hidden');
          $('login-step1').classList.add('hidden');
          $('login-step2').classList.add('hidden');
          renderAccountPicker(j.memberships);
        } else {
          $('session-banner').classList.add('hidden');
          $('login-box').classList.remove('hidden');
        }
      } catch (e) { /* offline-friendly: la skjemaet stå åpent */ }
    }

    function renderAccountPicker(memberships) {
      const sel = $('account-select');
      sel.innerHTML = '';
      memberships.forEach(m => {
        const o = document.createElement('option');
        o.value = m.businessAccountId;
        o.textContent = m.name + (m.orgNumber ? ' (' + m.orgNumber + ')' : '');
        sel.appendChild(o);
      });
      $('account-picker').classList.remove('hidden');
    }

    let pendingIdentifier = null;

    $('send-code-btn').addEventListener('click', async () => {
      const raw = $('login-id').value.trim();
      if (!raw) return;
      const isEmail = raw.includes('@');
      const body = isEmail ? { email: raw } : { phone: raw };
      pendingIdentifier = body;
      setMsg($('login-msg'), '', 'Sender...');
      try {
        const r = await fetch('/api/storefront/b2b/auth/request-code', {
          method:'POST', headers:{'content-type':'application/json'},
          credentials:'include', body: JSON.stringify(body),
        });
        const j = await r.json();
        if (r.ok) {
          setMsg($('login-msg'), 'ok', j.message);
          $('login-step1').classList.add('hidden');
          $('login-step2').classList.remove('hidden');
        } else {
          setMsg($('login-msg'), 'err', j.error || 'Kunne ikke sende kode');
        }
      } catch (e) { setMsg($('login-msg'), 'err', String(e)); }
    });

    $('restart-login-btn').addEventListener('click', () => {
      $('login-step2').classList.add('hidden');
      $('login-step1').classList.remove('hidden');
      $('login-code').value = '';
      setMsg($('login-msg'), '', '');
    });

    $('verify-code-btn').addEventListener('click', async () => {
      if (!pendingIdentifier) return;
      const code = $('login-code').value.trim();
      if (!/^\\d{6}$/.test(code)) { setMsg($('login-msg'), 'err', 'Koden må være 6 sifre'); return; }
      setMsg($('login-msg'), '', 'Logger inn...');
      try {
        const r = await fetch('/api/storefront/b2b/auth/verify-code', {
          method:'POST', headers:{'content-type':'application/json'},
          credentials:'include', body: JSON.stringify({ ...pendingIdentifier, code }),
        });
        const j = await r.json();
        if (!r.ok) { setMsg($('login-msg'), 'err', j.error || 'Innlogging feilet'); return; }
        if (j.requiresAccountSelection) {
          $('login-step2').classList.add('hidden');
          renderAccountPicker(j.memberships);
        } else {
          await refreshSession();
        }
      } catch (e) { setMsg($('login-msg'), 'err', String(e)); }
    });

    $('select-account-btn').addEventListener('click', async () => {
      const id = $('account-select').value;
      if (!id) return;
      try {
        const r = await fetch('/api/storefront/b2b/auth/select-account', {
          method:'POST', headers:{'content-type':'application/json'},
          credentials:'include', body: JSON.stringify({ businessAccountId: id }),
        });
        const j = await r.json();
        if (!r.ok) { setMsg($('login-msg'), 'err', j.error || 'Kunne ikke velge bedrift'); return; }
        await refreshSession();
      } catch (e) { setMsg($('login-msg'), 'err', String(e)); }
    });

    $('logout-btn').addEventListener('click', async () => {
      try { await fetch('/api/storefront/b2b/auth/logout', { method:'POST', credentials:'include' }); } catch (e) {}
      location.reload();
    });

    $('rfq-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const lines = [];
      for (let i=0;i<3;i++) {
        const d = f['d'+i].value.trim();
        const q = parseInt(f['q'+i].value || '0', 10);
        if (!d || q <= 0) continue;
        const t = parseFloat(f['t'+i].value || '0');
        lines.push({ description: d, quantity: q, targetUnitPriceOre: t > 0 ? Math.round(t*100) : null });
      }
      const body = {
        contactName: f.contactName.value, contactEmail: f.contactEmail.value,
        contactPhone: f.contactPhone.value || null,
        currency: f.currency.value, message: f.message.value || null,
        lines,
      };
      // Bare send med businessAccountId hvis brukeren faktisk skrev inn én
      // selv (anonym flyt). Logget-inn brukere bruker sesjonen — server
      // avviser body-overstyring som ikke matcher sesjonen.
      if (!f.businessAccountId.readOnly && f.businessAccountId.value) {
        body.businessAccountId = f.businessAccountId.value;
      }
      const result = $('result');
      setMsg(result, '', 'Sender...');
      try {
        const r = await fetch('/api/storefront/b2b/rfq', {
          method:'POST', headers:{'content-type':'application/json'},
          credentials:'include', body: JSON.stringify(body),
        });
        const j = await r.json();
        if (r.ok) { setMsg(result, 'ok', 'Takk! Forespørsel ' + j.rfqNumber + ' er mottatt.'); }
        else { setMsg(result, 'err', 'Feil: ' + (j.error || r.statusText)); }
      } catch (err) { setMsg(result, 'err', 'Feil: ' + err.message); }
    });

    refreshSession();
  </script>
</body></html>`);
  });

  // ===================================================================
  // Task #2874 — Bedrifts-admin: leverings-adresser + kostnadssteder.
  // Selvbetjent CRUD i /min-side/bedrift/innstillinger. Kun rolle
  // 'admin' kan endre; alle medlemmer kan liste (brukes ved checkout).
  // ===================================================================

  const addressSchema = z.object({
    label: z.string().min(1).max(120),
    kind: z.enum(BUSINESS_ADDRESS_KINDS).default("shipping"),
    recipientName: z.string().max(200).nullable().optional(),
    contactPhone: z.string().max(40).nullable().optional(),
    street1: z.string().min(1).max(200),
    street2: z.string().max(200).nullable().optional(),
    postalCode: z.string().min(1).max(20),
    city: z.string().min(1).max(120),
    countryCode: z.string().min(2).max(2).default("NO"),
    reference: z.string().max(120).nullable().optional(),
    notes: z.string().max(500).nullable().optional(),
    isDefault: z.boolean().optional(),
  });

  const costCenterSchema = z.object({
    code: z.string().min(1).max(40),
    name: z.string().min(1).max(200),
    description: z.string().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
  });

  app.get("/api/storefront/b2b/addresses", requireB2bSession, async (req: Request, res: Response) => {
    const ctx = req.b2bSession!;
    const rows = await db.select().from(businessAddresses)
      .where(eq(businessAddresses.businessAccountId, ctx.businessAccountId));
    res.json({ addresses: rows, viewerRole: ctx.role });
  });

  app.post("/api/storefront/b2b/addresses", requireB2bAdmin, async (req: Request, res: Response) => {
    const ctx = req.b2bSession!;
    const parsed = addressSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() }); return; }
    const data = parsed.data;
    try {
      const [created] = await db.transaction(async (tx) => {
        if (data.isDefault) {
          await tx.update(businessAddresses)
            .set({ isDefault: false, updatedAt: new Date() })
            .where(and(
              eq(businessAddresses.businessAccountId, ctx.businessAccountId),
              eq(businessAddresses.kind, data.kind),
            ));
        }
        return tx.insert(businessAddresses).values({
          businessAccountId: ctx.businessAccountId,
          tenantId: ctx.tenantId,
          label: data.label,
          kind: data.kind,
          recipientName: data.recipientName ?? null,
          contactPhone: data.contactPhone ?? null,
          street1: data.street1,
          street2: data.street2 ?? null,
          postalCode: data.postalCode,
          city: data.city,
          countryCode: data.countryCode,
          reference: data.reference ?? null,
          notes: data.notes ?? null,
          isDefault: data.isDefault ?? false,
        }).returning();
      });
      res.status(201).json({ address: created });
    } catch (err) {
      logger.error(TAG, "create address feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke opprette adresse" });
    }
  });

  app.patch("/api/storefront/b2b/addresses/:id", requireB2bAdmin, async (req: Request, res: Response) => {
    const ctx = req.b2bSession!;
    const id = req.params.id;
    const parsed = addressSchema.partial().safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() }); return; }
    const data = parsed.data;
    try {
      const [existing] = await db.select().from(businessAddresses)
        .where(and(eq(businessAddresses.id, id), eq(businessAddresses.businessAccountId, ctx.businessAccountId)))
        .limit(1);
      if (!existing) { res.status(404).json({ error: "Adresse ikke funnet" }); return; }
      const [updated] = await db.transaction(async (tx) => {
        if (data.isDefault) {
          await tx.update(businessAddresses)
            .set({ isDefault: false, updatedAt: new Date() })
            .where(and(
              eq(businessAddresses.businessAccountId, ctx.businessAccountId),
              eq(businessAddresses.kind, data.kind ?? existing.kind),
            ));
        }
        return tx.update(businessAddresses)
          .set({
            ...data,
            updatedAt: new Date(),
          })
          .where(eq(businessAddresses.id, id))
          .returning();
      });
      res.json({ address: updated });
    } catch (err) {
      logger.error(TAG, "patch address feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke oppdatere adresse" });
    }
  });

  app.delete("/api/storefront/b2b/addresses/:id", requireB2bAdmin, async (req: Request, res: Response) => {
    const ctx = req.b2bSession!;
    const id = req.params.id;
    try {
      const result = await db.delete(businessAddresses)
        .where(and(eq(businessAddresses.id, id), eq(businessAddresses.businessAccountId, ctx.businessAccountId)))
        .returning({ id: businessAddresses.id });
      if (result.length === 0) { res.status(404).json({ error: "Adresse ikke funnet" }); return; }
      res.json({ deleted: true });
    } catch (err) {
      logger.error(TAG, "delete address feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke slette adresse" });
    }
  });

  app.get("/api/storefront/b2b/cost-centers", requireB2bSession, async (req: Request, res: Response) => {
    const ctx = req.b2bSession!;
    const rows = await db.select().from(businessCostCenters)
      .where(eq(businessCostCenters.businessAccountId, ctx.businessAccountId));
    res.json({ costCenters: rows, viewerRole: ctx.role });
  });

  app.post("/api/storefront/b2b/cost-centers", requireB2bAdmin, async (req: Request, res: Response) => {
    const ctx = req.b2bSession!;
    const parsed = costCenterSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() }); return; }
    try {
      const [created] = await db.insert(businessCostCenters).values({
        businessAccountId: ctx.businessAccountId,
        tenantId: ctx.tenantId,
        code: parsed.data.code,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        isActive: parsed.data.isActive ?? true,
      }).returning();
      res.status(201).json({ costCenter: created });
    } catch (err) {
      const msg = String(err);
      if (msg.includes("business_cost_centers_account_code_uq")) {
        res.status(409).json({ error: "Kostnadssted med samme kode finnes allerede" });
        return;
      }
      logger.error(TAG, "create cost-center feilet", { error: msg });
      res.status(500).json({ error: "Kunne ikke opprette kostnadssted" });
    }
  });

  app.patch("/api/storefront/b2b/cost-centers/:id", requireB2bAdmin, async (req: Request, res: Response) => {
    const ctx = req.b2bSession!;
    const id = req.params.id;
    const parsed = costCenterSchema.partial().safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() }); return; }
    try {
      const [updated] = await db.update(businessCostCenters)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(businessCostCenters.id, id), eq(businessCostCenters.businessAccountId, ctx.businessAccountId)))
        .returning();
      if (!updated) { res.status(404).json({ error: "Kostnadssted ikke funnet" }); return; }
      res.json({ costCenter: updated });
    } catch (err) {
      logger.error(TAG, "patch cost-center feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke oppdatere kostnadssted" });
    }
  });

  app.delete("/api/storefront/b2b/cost-centers/:id", requireB2bAdmin, async (req: Request, res: Response) => {
    const ctx = req.b2bSession!;
    const id = req.params.id;
    try {
      const result = await db.delete(businessCostCenters)
        .where(and(eq(businessCostCenters.id, id), eq(businessCostCenters.businessAccountId, ctx.businessAccountId)))
        .returning({ id: businessCostCenters.id });
      if (result.length === 0) { res.status(404).json({ error: "Kostnadssted ikke funnet" }); return; }
      res.json({ deleted: true });
    } catch (err) {
      logger.error(TAG, "delete cost-center feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke slette kostnadssted" });
    }
  });
}
