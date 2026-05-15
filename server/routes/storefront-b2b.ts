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
import { db } from "../db";
import { businessAccounts, businessUsers, customers, organizations } from "@shared/schema";
import { enforceB2bGates } from "../services/b2b/checkout-hooks";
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

async function loadActiveB2bSession(req: Request): Promise<B2bSessionContext | null> {
  const sess = readSession(req);
  if (!sess.b2bCustomerId || !sess.b2bBusinessAccountId) return null;
  const tenantId = await tenantForBusinessAccount(sess.b2bBusinessAccountId);
  if (!tenantId) return null;
  if (!(await memberBelongsToAccount(sess.b2bCustomerId, sess.b2bBusinessAccountId))) return null;
  return {
    customerId: sess.b2bCustomerId,
    businessAccountId: sess.b2bBusinessAccountId,
    tenantId,
  };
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
  role: string;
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
      role: r.role,
    }));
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
}
