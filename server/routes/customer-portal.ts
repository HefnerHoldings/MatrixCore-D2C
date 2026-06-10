import type { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { db } from "../db";
import {
  customers,
  subscriptions,
  orders,
  orderItems,
  subscriptionPlans,
  loyaltyTiers,
  loyaltyRewards as loyaltyRewardsTable,
} from "@shared/schema";
import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import * as portalStorage from "../storage/customer-portal";
import * as subActions from "../services/subscription-actions";
import * as subStorage from "../storage/subscriptions";
import * as loyaltySvc from "../services/loyalty-service";
import * as referralSvc from "../services/referral-service";
import {
  formatNorwegianPhone,
  sendLoginCodeSMS,
  sendCustomerPortalActionSMS,
} from "../sms";
import { sendCustomerPortalEmail, sendGiftCardReceiptEmail, sendCancellationSurveyNotification } from "../email";
import { logger } from "../logger";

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

// Returns every plausible string representation of the phone we might find
// in the DB. Existing customer rows were imported from many sources and use
// inconsistent formats (e.g. "99887766", "+4799887766", "47-998-87-766").
// We normalize to a canonical E.164 form for storage of login attempts/codes
// but search across these variants when looking up the customer record.
function phoneVariants(e164: string): string[] {
  const stripped = e164.replace(/^\+/, "");
  const set = new Set<string>([e164, stripped]);
  if (stripped.startsWith("47") && stripped.length > 2) set.add(stripped.slice(2));
  return Array.from(set);
}

async function findCustomerByPhone(e164: string) {
  const variants = phoneVariants(e164);
  const [row] = await db
    .select()
    .from(customers)
    .where(inArray(customers.phone, variants))
    .limit(1);
  return row;
}

function normalizeEmailInput(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  // Cheap RFC-ish check; full validation happens via the Zod schema before
  // we ever reach this point.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  if (trimmed.length > 200) return null;
  return trimmed;
}

async function findCustomerByEmail(email: string) {
  // Customer rows historically contain email addresses with mixed casing.
  // We match case-insensitively so legacy rows still resolve.
  //
  // The `customers.email` column is NOT unique in the schema (legacy WC
  // imports can produce duplicates), so we explicitly require a unique match
  // before accepting an email-based login. If two or more customers share
  // the same address we refuse to bind a session — better to fail closed than
  // to silently log the user into the wrong account. Callers must treat the
  // "ambiguous" case the same as "no customer".
  const rows = await db
    .select()
    .from(customers)
    .where(sql`lower(${customers.email}) = ${email}`)
    .limit(2);
  if (rows.length === 0) return { row: undefined, ambiguous: false } as const;
  if (rows.length > 1) return { row: undefined, ambiguous: true } as const;
  return { row: rows[0], ambiguous: false } as const;
}

function clientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0]!.trim();
  return req.ip || req.socket.remoteAddress || "unknown";
}

function formatNoDate(d: Date | string | null | undefined): string {
  if (!d) return "ukjent";
  const date = d instanceof Date ? d : new Date(d);
  return date.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
}

async function requireCustomerSession(req: Request, res: Response, next: NextFunction) {
  if (!req.session.customerId) {
    return res.status(401).json({ error: "Du må logge inn først" });
  }
  next();
}

// Used to check that a subscription belongs to the logged-in customer (by
// customerId or by phone fallback for legacy subs without customerId).
async function loadOwnedSubscription(
  req: Request,
  subscriptionId: string,
): Promise<{ ok: true; sub: typeof subscriptions.$inferSelect; customer: typeof customers.$inferSelect } | { ok: false; status: number; error: string }> {
  const sub = await subStorage.getSubscription(subscriptionId);
  if (!sub) return { ok: false, status: 404, error: "Abonnement finnes ikke" };
  const [customer] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, req.session.customerId!))
    .limit(1);
  if (!customer) return { ok: false, status: 401, error: "Bruker finnes ikke" };
  const ownsByCustomerId = sub.customerId === customer.id;
  // Match across all plausible phone-format variants because legacy WooCommerce
  // imports stored phones inconsistently (e.g. "99887766", "+4799887766").
  const customerPhoneE164 = customer.phone ? normalizePhoneInput(customer.phone) : null;
  const customerVariants = customerPhoneE164 ? new Set(phoneVariants(customerPhoneE164)) : new Set<string>();
  if (customer.phone) customerVariants.add(customer.phone);
  const ownsByPhone = !!sub.phone && customerVariants.has(sub.phone);
  if (!ownsByCustomerId && !ownsByPhone) {
    return { ok: false, status: 403, error: "Du har ikke tilgang til dette abonnementet" };
  }
  return { ok: true, sub, customer };
}

// Returns all phone-format variants that should match this customer's records
// in legacy DB rows (subscriptions/orders imported from various sources).
function customerPhoneSearchSet(customer: { phone: string | null }): string[] {
  if (!customer.phone) return [];
  const e164 = normalizePhoneInput(customer.phone);
  const set = new Set<string>([customer.phone]);
  if (e164) for (const v of phoneVariants(e164)) set.add(v);
  return Array.from(set);
}

// The auth endpoints accept either a phone number OR an email address —
// exactly one must be present. We use a discriminated union so the Zod
// error messages stay precise.
const requestCodeSchema = z.union([
  z.object({ phone: z.string().min(8).max(20), email: z.undefined().optional() }),
  z.object({ email: z.string().email().max(200), phone: z.undefined().optional() }),
]);

const verifyCodeSchema = z.union([
  z.object({
    phone: z.string().min(8).max(20),
    email: z.undefined().optional(),
    code: z.string().regex(/^\d{6}$/, "Koden må være 6 sifre"),
  }),
  z.object({
    email: z.string().email().max(200),
    phone: z.undefined().optional(),
    code: z.string().regex(/^\d{6}$/, "Koden må være 6 sifre"),
  }),
]);

const changeNextDateSchema = z.object({
  date: z.string().refine((s) => !isNaN(Date.parse(s)), "Ugyldig dato"),
});

const pauseSchema = z.object({
  until: z.string().nullable().optional(),
});

const cancelSchema = z.object({
  atPeriodEnd: z.boolean().default(true),
  reason: z.string().max(500).optional(),
});

const cancellationSurveySchema = z.object({
  reason: z.enum(["price", "not_a_fit", "not_using", "missing_feature", "support_experience", "found_alternative"]),
  freeText: z.string().max(2000).optional(),
  savedBy: z.enum(["pause", "downgrade", "none"]).default("none"),
});

const updateAddressSchema = z.object({
  firstName: z.string().min(1).max(120),
  lastName: z.string().min(1).max(120),
  email: z.string().email().max(200),
  address: z.string().min(1).max(200),
  zipCode: z.string().min(4).max(10),
  city: z.string().min(1).max(120),
});

export function registerCustomerPortalRoutes(app: Express) {
  // ---------- Auth ----------

  app.post("/api/customer-portal/auth/request-code", async (req, res) => {
    const ip = clientIp(req);
    try {
      const parsed = requestCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig telefonnummer eller e-postadresse" });
      }

      // Resolve which channel the request is for. The Zod union guarantees
      // exactly one of phone/email is present, but we still re-validate the
      // value (E.164 formatting / lowercase normalization).
      const rawPhone = "phone" in parsed.data ? parsed.data.phone : undefined;
      const rawEmail = "email" in parsed.data ? parsed.data.email : undefined;

      let identifier: portalStorage.LoginIdentifier;
      let displayKind: "phone" | "email";
      if (rawPhone) {
        const phone = normalizePhoneInput(rawPhone);
        if (!phone) {
          return res.status(400).json({ error: "Ugyldig telefonnummer" });
        }
        identifier = { channel: "sms", phone };
        displayKind = "phone";
      } else {
        const email = rawEmail ? normalizeEmailInput(rawEmail) : null;
        if (!email) {
          return res.status(400).json({ error: "Ugyldig e-postadresse" });
        }
        identifier = { channel: "email", email };
        displayKind = "email";
      }

      // Per-identifier rate limit (separate buckets for phone vs e-post).
      const recentByIdentifier = await portalStorage.countRecentRequests({
        phone: identifier.channel === "sms" ? identifier.phone! : undefined,
        email: identifier.channel === "email" ? identifier.email! : undefined,
        withinMs: 60 * 60 * 1000,
      });
      const identifierLimit =
        identifier.channel === "sms"
          ? portalStorage.REQUEST_LIMIT_PER_HOUR_PER_PHONE
          : portalStorage.REQUEST_LIMIT_PER_HOUR_PER_EMAIL;
      if (recentByIdentifier >= identifierLimit) {
        await portalStorage.logAttempt({
          identifier,
          ipAddress: ip,
          kind: "request",
          success: false,
          reason: identifier.channel === "sms" ? "rate_limit_phone" : "rate_limit_email",
        });
        return res
          .status(429)
          .json({ error: "Du har bedt om for mange koder. Prøv igjen om en time." });
      }
      const recentByIp = await portalStorage.countRecentRequests({
        ipAddress: ip,
        withinMs: 60 * 60 * 1000,
      });
      if (recentByIp >= portalStorage.REQUEST_LIMIT_PER_HOUR_PER_IP) {
        await portalStorage.logAttempt({
          identifier,
          ipAddress: ip,
          kind: "request",
          success: false,
          reason: "rate_limit_ip",
        });
        return res
          .status(429)
          .json({ error: "For mange forespørsler fra denne enheten. Prøv igjen senere." });
      }

      // We always tell the user we sent a code, regardless of whether the
      // identifier exists in our system (account-enumeration prevention).
      // We only actually send if the customer record exists.
      let customer: typeof customers.$inferSelect | undefined;
      let ambiguousEmail = false;
      if (identifier.channel === "sms") {
        customer = await findCustomerByPhone(identifier.phone!);
      } else {
        const lookup = await findCustomerByEmail(identifier.email!);
        customer = lookup.row;
        ambiguousEmail = lookup.ambiguous;
      }

      await portalStorage.logAttempt({
        identifier,
        ipAddress: ip,
        kind: "request",
        success: true,
        // Track ambiguous-email lookups so support can investigate datakvalitet.
        reason: ambiguousEmail ? "ambiguous_email" : undefined,
      });

      if (ambiguousEmail) {
        // Multiple customers share this email address. Refuse to send a code
        // — sending one would let either record be authenticated by typing
        // the same address. The user-facing message stays generic so we
        // don't leak which addresses are duplicated.
        logger.warn("CustomerPortal", "ambiguous email login refused", {
          email: identifier.email,
        });
      }

      if (customer && !ambiguousEmail) {
        await portalStorage.expireExistingCodesFor(identifier);
        const code = portalStorage.generateNumericCode(6);
        await portalStorage.createLoginCode({ identifier, rawCode: code, ipAddress: ip });

        if (identifier.channel === "sms") {
          // Fire-and-forget the SMS so a slow Twilio response doesn't slow
          // the user down. We always log the failure on the SMS side.
          sendLoginCodeSMS(identifier.phone!, code).catch((err) =>
            logger.error("CustomerPortal", "SMS send failed", {
              phone: identifier.phone,
              error: String(err),
            }),
          );

          // Email the code as a backup channel if the customer has an email.
          if (customer.email) {
            sendCustomerPortalEmail({
              to: customer.email,
              templateType: "portal_login_code",
              variables: {
                firstName: customer.firstName || "kunde",
                code,
              },
            }).catch((err) =>
              logger.error("CustomerPortal", "Email send failed", {
                email: customer.email,
                error: String(err),
              }),
            );
          }
        } else {
          // Email-channel login: send the code to the address the user typed,
          // not the customer record's email. They are equivalent here (we
          // looked the customer up by email), but using the requested address
          // means we never leak a different stored address.
          sendCustomerPortalEmail({
            to: identifier.email!,
            templateType: "portal_login_code",
            variables: {
              firstName: customer.firstName || "kunde",
              code,
            },
          }).catch((err) =>
            logger.error("CustomerPortal", "Email send failed", {
              email: identifier.email,
              error: String(err),
            }),
          );
        }
      }

      return res.json({
        ok: true,
        message:
          displayKind === "phone"
            ? "Hvis nummeret er registrert, har vi sendt en kode på SMS."
            : "Hvis e-postadressen er registrert, har vi sendt en kode på e-post.",
      });
    } catch (err) {
      logger.error("CustomerPortal", "request-code failed", { error: String(err) });
      return res.status(500).json({ error: "Kunne ikke sende kode. Prøv igjen senere." });
    }
  });

  app.post("/api/customer-portal/auth/verify-code", async (req, res) => {
    const ip = clientIp(req);
    try {
      const parsed = verifyCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig kode eller kontaktinfo" });
      }

      const rawPhone = "phone" in parsed.data ? parsed.data.phone : undefined;
      const rawEmail = "email" in parsed.data ? parsed.data.email : undefined;

      let identifier: portalStorage.LoginIdentifier;
      if (rawPhone) {
        const phone = normalizePhoneInput(rawPhone);
        if (!phone) {
          return res.status(400).json({ error: "Ugyldig telefonnummer" });
        }
        identifier = { channel: "sms", phone };
      } else {
        const email = rawEmail ? normalizeEmailInput(rawEmail) : null;
        if (!email) {
          return res.status(400).json({ error: "Ugyldig e-postadresse" });
        }
        identifier = { channel: "email", email };
      }

      const active = await portalStorage.getActiveCodeFor(identifier);
      if (!active) {
        await portalStorage.logAttempt({
          identifier,
          ipAddress: ip,
          kind: "verify",
          success: false,
          reason: "no_active_code",
        });
        return res.status(400).json({ error: "Koden er utløpt. Be om en ny." });
      }
      if (active.attempts >= portalStorage.MAX_VERIFY_ATTEMPTS) {
        await portalStorage.consumeCode(active.id);
        await portalStorage.logAttempt({
          identifier,
          ipAddress: ip,
          kind: "verify",
          success: false,
          reason: "too_many_attempts",
        });
        return res
          .status(429)
          .json({ error: "For mange forsøk. Be om en ny kode og prøv igjen." });
      }

      const matches = await portalStorage.verifyCodeMatches(parsed.data.code, active.codeHash);
      if (!matches) {
        const newCount = await portalStorage.incrementCodeAttempts(active.id);
        await portalStorage.logAttempt({
          identifier,
          ipAddress: ip,
          kind: "verify",
          success: false,
          reason: "wrong_code",
        });
        const remaining = Math.max(0, portalStorage.MAX_VERIFY_ATTEMPTS - newCount);
        return res
          .status(400)
          .json({ error: `Feil kode. ${remaining} forsøk igjen.` });
      }

      await portalStorage.consumeCode(active.id);

      // Bind the matched customer to the session.
      let customer: typeof customers.$inferSelect | undefined;
      let ambiguousEmail = false;
      if (identifier.channel === "sms") {
        customer = await findCustomerByPhone(identifier.phone!);
      } else {
        const lookup = await findCustomerByEmail(identifier.email!);
        customer = lookup.row;
        ambiguousEmail = lookup.ambiguous;
      }

      if (ambiguousEmail) {
        // Two or more customer rows share this email — refuse to bind a
        // session rather than guess. Defensive: should never reach here
        // because request-code refuses to send a code in this case.
        logger.warn("CustomerPortal", "ambiguous email at verify", {
          email: identifier.email,
        });
        await portalStorage.logAttempt({
          identifier,
          ipAddress: ip,
          kind: "verify",
          success: false,
          reason: "ambiguous_email",
        });
        return res.status(409).json({
          error:
            "Vi finner flere kontoer med denne e-postadressen. Logg inn med telefonnummer i stedet, eller kontakt support.",
        });
      }

      if (!customer) {
        // Defensive: if the request-code path correctly hides enumeration, we
        // should never reach this branch. But we don't want a verified code to
        // produce a 500 if the customer was deleted mid-flow.
        await portalStorage.logAttempt({
          identifier,
          ipAddress: ip,
          kind: "verify",
          success: false,
          reason: "no_customer",
        });
        return res
          .status(404)
          .json({
            error:
              identifier.channel === "sms"
                ? "Vi finner ingen konto for dette nummeret."
                : "Vi finner ingen konto for denne e-postadressen.",
          });
      }

      // Regenerate the session id on login to defend against fixation.
      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((err) => (err ? reject(err) : resolve())),
      );
      req.session.customerId = customer.id;
      req.session.customerPhone = customer.phone;
      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve())),
      );

      await portalStorage.logAttempt({
        identifier,
        ipAddress: ip,
        kind: "verify",
        success: true,
      });

      return res.json({
        ok: true,
        customer: {
          id: customer.id,
          firstName: customer.firstName,
          lastName: customer.lastName,
          phone: customer.phone,
          email: customer.email,
        },
      });
    } catch (err) {
      logger.error("CustomerPortal", "verify-code failed", { error: String(err) });
      return res.status(500).json({ error: "Innlogging feilet. Prøv igjen." });
    }
  });

  app.post("/api/customer-portal/auth/logout", async (req, res) => {
    const phone = req.session.customerPhone;
    if (phone) {
      await portalStorage.logAttempt({
        identifier: { channel: "sms", phone },
        ipAddress: clientIp(req),
        kind: "logout",
        success: true,
      });
    }
    delete req.session.customerId;
    delete req.session.customerPhone;
    req.session.save(() => res.json({ ok: true }));
  });

  // ---------- Account ----------

  app.get("/api/customer-portal/me", requireCustomerSession, async (req, res) => {
    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, req.session.customerId!))
      .limit(1);
    if (!customer) {
      delete req.session.customerId;
      delete req.session.customerPhone;
      return res.status(401).json({ error: "Konto finnes ikke lenger" });
    }

    // Active + recent subscriptions for this customer (by id and by phone for
    // legacy rows).
    const subRows = await db
      .select()
      .from(subscriptions)
      .where(
        customer.phone
          ? // eq fallback covers the legacy rows where customerId was never
            // populated by the woo importer.
            // drizzle's `or` would be cleaner; but most rows match by id.
            eq(subscriptions.customerId, customer.id)
          : eq(subscriptions.customerId, customer.id),
      )
      .orderBy(desc(subscriptions.createdAt))
      .limit(20);

    // Pull in any subscriptions matched by phone but missing customerId, so
    // the user always sees their data even if our pipeline is mid-migration.
    // We match across all plausible phone-format variants.
    let phoneOnly: typeof subRows = [];
    const phoneSet = customerPhoneSearchSet(customer);
    if (phoneSet.length > 0) {
      phoneOnly = await db
        .select()
        .from(subscriptions)
        .where(inArray(subscriptions.phone, phoneSet))
        .orderBy(desc(subscriptions.createdAt))
        .limit(20);
    }
    const seen = new Set(subRows.map((s) => s.id));
    const merged = [...subRows, ...phoneOnly.filter((s) => !seen.has(s.id))];

    // Hydrate plan names where possible so the UI can render readable labels.
    const planIds = Array.from(new Set(merged.map((s) => s.planId).filter(Boolean) as string[]));
    const planMap = new Map<string, { id: string; name: string; basePriceOre: number }>();
    if (planIds.length > 0) {
      const plans = await db.select().from(subscriptionPlans);
      for (const p of plans) planMap.set(p.id, { id: p.id, name: p.name, basePriceOre: p.basePriceOre });
    }

    // Pull loyalty tiers per plan so we can show the customer their current
    // discount tier and how many renewals are left to the next one.
    const tiersByPlan = new Map<string, typeof loyaltyTiers.$inferSelect[]>();
    if (planIds.length > 0) {
      const allTiers = await db
        .select()
        .from(loyaltyTiers)
        .where(inArray(loyaltyTiers.planId, planIds));
      for (const t of allTiers) {
        const list = tiersByPlan.get(t.planId) ?? [];
        list.push(t);
        tiersByPlan.set(t.planId, list);
      }
      // Sort each plan's tiers by sequence so threshold lookups are deterministic.
      for (const list of tiersByPlan.values()) list.sort((a, b) => a.sequence - b.sequence);
    }
    function loyaltyFor(s: typeof merged[number]) {
      if (!s.planId) return null;
      const tiers = tiersByPlan.get(s.planId);
      if (!tiers || tiers.length === 0) return null;
      const cycles = s.currentCycleNumber ?? 0;
      // Active tier = the highest one whose threshold the customer has reached.
      let active: typeof tiers[number] | null = null;
      for (const t of tiers) {
        if (cycles >= t.threshold) active = t;
      }
      // Next tier = the first one above the customer's current cycles.
      const next = tiers.find((t) => t.threshold > cycles) ?? null;
      return {
        tierName: active?.name ?? null,
        tierSequence: active?.sequence ?? 0,
        discountMode: active?.discountMode ?? null,
        discountValue: active?.value ?? 0,
        nextTierName: next?.name ?? null,
        nextTierThreshold: next?.threshold ?? null,
        renewalsToNextTier: next ? Math.max(0, next.threshold - cycles) : null,
        nextTierDiscountMode: next?.discountMode ?? null,
        nextTierDiscountValue: next?.value ?? 0,
        // Full ladder so the UI can render every tier with name, threshold and
        // discount, highlighting current and next without a second round-trip.
        tiers: tiers.map((t) => ({
          sequence: t.sequence,
          name: t.name,
          threshold: t.threshold,
          thresholdKind: t.thresholdKind,
          discountMode: t.discountMode,
          discountValue: t.value,
          isCurrent: active != null && t.sequence === active.sequence,
          isNext: next != null && t.sequence === next.sequence,
        })),
      };
    }

    // The customer record itself doesn't store an address — that lives on
    // each order/customerAddresses row. Pull the most recent address so the
    // portal can pre-fill the address form.
    const lastOrder = await db
      .select({
        firstName: orders.firstName,
        lastName: orders.lastName,
        email: orders.email,
        address: orders.address,
        zipCode: orders.zipCode,
        city: orders.city,
      })
      .from(orders)
      .where(phoneSet.length > 0 ? inArray(orders.phone, phoneSet) : sql`false`)
      .orderBy(desc(orders.createdAt))
      .limit(1)
      .then((rows) => rows[0]);

    // Task #2412 — Legacy prisliste-oppslag (Sales-Engine `price_lists`)
    // er fjernet. Min-side viser ikke lenger tildelt prisliste-navn;
    // unified-resolveren returnerer riktig pris ved produkt-oppslag.
    const priceListInfo: { id: string; name: string } | null = null;

    return res.json({
      customer: {
        id: customer.id,
        firstName: customer.firstName ?? lastOrder?.firstName ?? null,
        lastName: customer.lastName ?? lastOrder?.lastName ?? null,
        phone: customer.phone,
        email: customer.email ?? lastOrder?.email ?? null,
        address: lastOrder?.address ?? null,
        zipCode: lastOrder?.zipCode ?? null,
        city: lastOrder?.city ?? null,
      },
      priceList: priceListInfo,
      subscriptions: merged.map((s) => ({
        id: s.id,
        engine: s.engine,
        status: s.status,
        planId: s.planId,
        planName: s.planId ? planMap.get(s.planId)?.name ?? null : null,
        basePriceOre: s.planId ? planMap.get(s.planId)?.basePriceOre ?? null : null,
        recurringAmount: s.recurringAmount,
        nextBillingAt: s.nextBillingAt,
        nextPaymentDate: s.nextPaymentDate,
        pausedUntil: s.pausedUntil,
        cancelAtPeriodEnd: s.cancelAtPeriodEnd,
        cancelledDate: s.cancelledDate,
        cycleFrequencyUnit: s.cycleFrequencyUnit,
        cycleFrequencyValue: s.cycleFrequencyValue,
        quantityPerDelivery: s.quantityPerDelivery,
        currentCycleNumber: s.currentCycleNumber,
        startDate: s.startDate,
        loyalty: loyaltyFor(s),
      })),
    });
  });

  // ---------- Order history ----------

  app.get("/api/customer-portal/orders", requireCustomerSession, async (req, res) => {
    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, req.session.customerId!))
      .limit(1);
    if (!customer) return res.status(401).json({ error: "Konto finnes ikke" });

    // Pagination — capped so a noisy customer can't DoS us, default page size
    // is comfortable for the mobile UI.
    const limitRaw = Number.parseInt(String(req.query.limit ?? "20"), 10);
    const offsetRaw = Number.parseInt(String(req.query.offset ?? "0"), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 20;
    const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;

    // Match by phone (across all plausible variants) since every order carries
    // it; that gives a complete history regardless of pipeline state. Run the
    // page + total count in parallel so pagination metadata stays accurate.
    const phoneSet = customerPhoneSearchSet(customer);
    const phoneFilter = phoneSet.length > 0 ? inArray(orders.phone, phoneSet) : sql`false`;
    const [rows, totalRows] = await Promise.all([
      db
        .select()
        .from(orders)
        .where(phoneFilter)
        .orderBy(desc(orders.createdAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(phoneFilter),
    ]);
    const total = totalRows[0]?.count ?? 0;

    // Pull the first item per order so we can show a product name/qty in the
    // history list. We do one bulk query rather than N+1.
    const orderIds = rows.map((r) => r.id);
    const items = orderIds.length
      ? await db
          .select({
            orderId: orderItems.orderId,
            productName: orderItems.productName,
            quantity: orderItems.quantity,
          })
          .from(orderItems)
          .where(inArray(orderItems.orderId, orderIds))
      : [];
    const firstItemByOrder = new Map<string, { productName: string; quantity: number }>();
    for (const it of items) {
      if (!firstItemByOrder.has(it.orderId)) {
        firstItemByOrder.set(it.orderId, { productName: it.productName, quantity: it.quantity });
      }
    }

    return res.json({
      total,
      limit,
      offset,
      orders: rows.map((o) => {
        const item = firstItemByOrder.get(o.id);
        return {
          id: o.id,
          wooOrderId: o.wooOrderId,
          status: o.status,
          wooStatus: o.wooStatus,
          totalAmount: o.orderValue,
          productName: item?.productName ?? null,
          quantity: item?.quantity ?? null,
          sourceKind: o.sourceKind,
          subscriptionId: o.subscriptionId,
          parentOrderId: o.parentOrderId,
          isRenewal: o.isRenewal ?? false,
          createdAt: o.createdAt,
        };
      }),
    });
  });

  // ---------- Order detail + Angrerett (Task #224 / T3) ----------

  // Hjelper: bekreft at en ordre tilhører innlogget kunde (via customerId
  // ELLER telefonvarianter — eldre ordre kan mangle customerId).
  async function loadOwnedOrder(req: Request, orderId: string) {
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) return { ok: false as const, status: 404, error: "Ordre finnes ikke" };
    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, req.session.customerId!))
      .limit(1);
    if (!customer) return { ok: false as const, status: 401, error: "Bruker finnes ikke" };
    if (order.customerId === customer.id) return { ok: true as const, order, customer };
    const phoneSet = customerPhoneSearchSet(customer);
    if (order.phone && phoneSet.includes(order.phone)) return { ok: true as const, order, customer };
    return { ok: false as const, status: 403, error: "Du har ikke tilgang til denne ordren" };
  }

  app.get("/api/customer-portal/orders/:orderId", requireCustomerSession, async (req, res) => {
    const owned = await loadOwnedOrder(req, req.params.orderId);
    if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
    const { order } = owned;

    const { customerDocuments, withdrawalRequests, shipments, communicationLogs, shipmentTrackingEvents } = await import("@shared/schema");
    const { asc } = await import("drizzle-orm");

    const [items, docs, withdrawal, shipRows, commLogs] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
      db.select().from(customerDocuments).where(eq(customerDocuments.relatedOrderId, order.id)).orderBy(desc(customerDocuments.createdAt)),
      db.select().from(withdrawalRequests).where(eq(withdrawalRequests.orderId, order.id)).orderBy(desc(withdrawalRequests.requestedAt)).limit(1),
      db.select().from(shipments).where(eq(shipments.orderId, order.id)).orderBy(desc(shipments.createdAt)),
      db.select().from(communicationLogs).where(and(eq(communicationLogs.relatedEntityType, "order"), eq(communicationLogs.relatedEntityId, order.id))).orderBy(desc(communicationLogs.createdAt)).limit(20),
    ]);

    // Task #615 — hent normaliserte tracking-events for shipments + retur.
    const shipmentIds = shipRows.map((s) => s.id);
    const withdrawalIds = withdrawal[0] ? [withdrawal[0].id] : [];
    type Ev = typeof shipmentTrackingEvents.$inferSelect;
    const allEvents: Ev[] = (shipmentIds.length === 0 && withdrawalIds.length === 0)
      ? []
      : await db.select().from(shipmentTrackingEvents)
        .where(and(
          // OR: (shipment, in shipmentIds) ELLER (withdrawal, in withdrawalIds)
          ((): ReturnType<typeof and> => {
            const conds = [];
            if (shipmentIds.length > 0) {
              conds.push(and(eq(shipmentTrackingEvents.subjectType, "shipment"), inArray(shipmentTrackingEvents.subjectId, shipmentIds)));
            }
            if (withdrawalIds.length > 0) {
              conds.push(and(eq(shipmentTrackingEvents.subjectType, "withdrawal"), inArray(shipmentTrackingEvents.subjectId, withdrawalIds)));
            }
            return or(...conds);
          })(),
        ))
        .orderBy(asc(shipmentTrackingEvents.occurredAt));
    const eventsByShipment = new Map<string, Ev[]>();
    const eventsByWithdrawal = new Map<string, Ev[]>();
    for (const ev of allEvents) {
      const map = ev.subjectType === "withdrawal" ? eventsByWithdrawal : eventsByShipment;
      const arr = map.get(ev.subjectId) ?? [];
      arr.push(ev);
      map.set(ev.subjectId, arr);
    }

    // Angrerett-nedtelling — hvis withdrawalDeadline finnes og er i fremtiden.
    let withdrawalCountdownDays: number | null = null;
    if (order.withdrawalDeadline) {
      const ms = new Date(order.withdrawalDeadline).getTime() - Date.now();
      withdrawalCountdownDays = ms > 0 ? Math.ceil(ms / 86400000) : 0;
    }

    return res.json({
      order: {
        id: order.id,
        ref: order.wooOrderId ?? order.id,
        status: order.status,
        engine: order.engine,
        deliveryMethod: order.deliveryMethod,
        total: order.orderValue,
        createdAt: order.createdAt,
        withdrawalDeadline: order.withdrawalDeadline,
        withdrawalCountdownDays,
        canWithdraw: !withdrawal[0] && (withdrawalCountdownDays ?? 0) > 0,
      },
      items: items.map((it) => ({
        productName: it.productName,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
      })),
      shipments: shipRows.map((s) => ({
        id: s.id,
        status: s.status,
        carrier: s.carrier,
        trackingNumber: s.trackingNumber,
        trackingUrl: s.trackingUrl ?? (s.carrier && s.trackingNumber
          ? (s.carrier === "bring"
            ? `https://tracking.bring.no/tracking/${encodeURIComponent(s.trackingNumber)}`
            : `https://sporing.posten.no/sporing?KOLLINUMMER=${encodeURIComponent(s.trackingNumber)}`)
          : null),
        shippedAt: s.shippedAt,
        deliveredAt: s.deliveredAt,
        events: (eventsByShipment.get(s.id) ?? []).map((ev) => ({
          type: ev.type,
          status: ev.status,
          occurredAt: ev.occurredAt,
          location: ev.location,
          description: ev.description,
        })),
      })),
      documents: docs.map((d) => ({
        id: d.id,
        kind: d.kind,
        sentAt: d.sentAt,
        downloadUrl: `/api/customer-portal/documents/${d.id}`,
      })),
      timeline: commLogs.map((c) => ({
        at: c.createdAt,
        kind: c.type,
        channel: c.channel,
        subject: c.subject,
        status: c.status,
      })),
      withdrawal: withdrawal[0] ? {
        id: withdrawal[0].id,
        status: withdrawal[0].status,
        requestedAt: withdrawal[0].requestedAt,
        reason: withdrawal[0].reason,
        refundedAt: withdrawal[0].refundedAt,
        refundAmount: withdrawal[0].refundAmount,
        adminNote: withdrawal[0].adminNote,
        carrier: withdrawal[0].carrier,
        trackingNumber: withdrawal[0].trackingNumber,
        carrierState: withdrawal[0].carrierState,
        carrierUpdatedAt: withdrawal[0].carrierUpdatedAt,
        events: (eventsByWithdrawal.get(withdrawal[0].id) ?? []).map((ev) => ({
          type: ev.type,
          status: ev.status,
          occurredAt: ev.occurredAt,
          location: ev.location,
          description: ev.description,
        })),
      } : null,
    });
  });

  // Task #1047 — Live leverings-tidslinje. Returnerer normaliserte
  // tracking-events (subjectType=shipment) for alle shipments knyttet til
  // ordren, sortert kronologisk. Min side-UI bygger et visuelt steg-løp
  // (Bestilt → Pakket → Sendt → Ute for levering → Levert) på toppen av
  // dette. `orderedAt` returneres separat slik at fronten alltid kan
  // markere "Bestilt"-steget som nådd, selv før carrier har plukket
  // pakken og generert sin første event.
  app.get("/api/customer-portal/orders/:orderId/tracking", requireCustomerSession, async (req, res) => {
    const owned = await loadOwnedOrder(req, req.params.orderId);
    if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
    const { order } = owned;

    const { shipments, shipmentTrackingEvents } = await import("@shared/schema");
    const { asc } = await import("drizzle-orm");

    const shipRows = await db.select().from(shipments).where(eq(shipments.orderId, order.id));
    const shipmentIds = shipRows.map((s) => s.id);

    const events = shipmentIds.length === 0
      ? []
      : await db.select().from(shipmentTrackingEvents)
        .where(and(
          eq(shipmentTrackingEvents.subjectType, "shipment"),
          inArray(shipmentTrackingEvents.subjectId, shipmentIds),
        ))
        .orderBy(asc(shipmentTrackingEvents.occurredAt));

    return res.json({
      orderId: order.id,
      orderedAt: order.createdAt,
      shipments: shipRows.map((s) => ({
        id: s.id,
        carrier: s.carrier,
        trackingNumber: s.trackingNumber,
      })),
      events: events.map((ev) => ({
        id: ev.id,
        shipmentId: ev.subjectId,
        carrier: ev.carrier,
        type: ev.type,
        status: ev.status,
        occurredAt: ev.occurredAt,
        location: ev.location,
        description: ev.description,
      })),
    });
  });

  // POST: kunde melder bruk av angreretten.
  const withdrawalRequestSchema = z.object({
    reason: z.string().max(2000).optional(),
  });
  app.post("/api/customer-portal/orders/:orderId/withdrawal", requireCustomerSession, async (req, res) => {
    const owned = await loadOwnedOrder(req, req.params.orderId);
    if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
    const parsed = withdrawalRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "Ugyldig forespørsel" });

    const { withdrawalRequests, termsVersions } = await import("@shared/schema");
    const { sendOrderEmail } = await import("../services/email/dispatcher");

    // Idempotent — én pending/approved sak per ordre.
    const [existing] = await db.select().from(withdrawalRequests)
      .where(and(eq(withdrawalRequests.orderId, owned.order.id), inArray(withdrawalRequests.status, ["pending", "approved", "refunded"])))
      .limit(1);
    if (existing) {
      return res.json({ id: existing.id, status: existing.status, alreadyExists: true });
    }

    // Snapshot vilkår.
    const [terms] = await db.select().from(termsVersions)
      .where(eq(termsVersions.kind, "withdrawal"))
      .orderBy(desc(termsVersions.effectiveAt)).limit(1);

    const [created] = await db.insert(withdrawalRequests).values({
      orderId: owned.order.id,
      frontId: owned.order.frontId ?? null,
      customerId: owned.customer.id,
      reason: parsed.data.reason ?? null,
      status: "pending",
      termsVersionId: terms?.id ?? null,
    }).returning();

    // E-post til kunden — bekrefter mottak. Idempotent via outbox.
    try {
      await sendOrderEmail({
        kind: "withdrawal_received",
        orderId: owned.order.id,
      });
    } catch (err: unknown) {
      logger.error("CustomerPortal", "withdrawal_received email failed", { orderId: owned.order.id, error: String(err) });
    }

    return res.json({ id: created.id, status: created.status, requestedAt: created.requestedAt });
  });

  app.get("/api/customer-portal/orders/:orderId/withdrawal", requireCustomerSession, async (req, res) => {
    const owned = await loadOwnedOrder(req, req.params.orderId);
    if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
    const { withdrawalRequests } = await import("@shared/schema");
    const [row] = await db.select().from(withdrawalRequests)
      .where(eq(withdrawalRequests.orderId, owned.order.id))
      .orderBy(desc(withdrawalRequests.requestedAt)).limit(1);
    if (!row) return res.status(404).json({ error: "Ingen angre-sak funnet" });
    return res.json({
      id: row.id,
      status: row.status,
      requestedAt: row.requestedAt,
      reason: row.reason,
      refundedAt: row.refundedAt,
      refundAmount: row.refundAmount,
      adminNote: row.adminNote,
    });
  });

  // Last ned et lagret kunde-dokument (faktura/angreskjema/etc).
  app.get("/api/customer-portal/documents/:docId", requireCustomerSession, async (req, res) => {
    const { customerDocuments } = await import("@shared/schema");
    const [doc] = await db.select().from(customerDocuments).where(eq(customerDocuments.id, req.params.docId)).limit(1);
    if (!doc) return res.status(404).json({ error: "Dokument finnes ikke" });
    if (!doc.relatedOrderId) return res.status(403).json({ error: "Ikke tilgjengelig" });
    const owned = await loadOwnedOrder(req, doc.relatedOrderId);
    if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
    try {
      const { objectStorageClient } = await import("../replit_integrations/object_storage");
      const path = doc.pdfPath.startsWith("/") ? doc.pdfPath : `/${doc.pdfPath}`;
      const parts = path.split("/").filter((p) => p.length > 0);
      const [bucketName, ...rest] = parts;
      const file = objectStorageClient.bucket(bucketName).file(rest.join("/"));
      const [bytes] = await file.download();
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${doc.kind}-${doc.id}.pdf"`);
      return res.send(bytes);
    } catch (err: unknown) {
      logger.error("CustomerPortal", "document download failed", { docId: doc.id, error: String(err) });
      return res.status(500).json({ error: "Kunne ikke hente dokumentet" });
    }
  });

  // ---------- Faktura-oversikt (Task #227 T6) ----------

  // Reskontro for innlogget kunde — alle fakturaer + restanse-sum.
  app.get("/api/customer-portal/fakturaer", requireCustomerSession, async (req, res) => {
    const customerId = req.session.customerId!;
    try {
      const rows = await db.execute(sql`
        SELECT i.id AS "invoiceId",
               i.invoice_number AS "invoiceNumber",
               i.order_id AS "orderId",
               i.status,
               i.amount,
               i.currency,
               i.issued_at AS "issuedAt",
               i.due_at AS "dueAt",
               i.paid_at AS "paidAt",
               ix.kid,
               COALESCE(SUM(l.amount), 0)::bigint AS outstanding,
               COALESCE(SUM(CASE WHEN l.event_type = 'amended' THEN 1 ELSE 0 END), 0)::int AS "amendmentCount",
               MAX(CASE WHEN l.event_type = 'amended' THEN l.occurred_at END) AS "lastAmendedAt"
        FROM invoices i
        LEFT JOIN invoice_extra ix ON ix.invoice_id = i.id
        LEFT JOIN invoice_ledger l ON l.invoice_id = i.id
        WHERE i.customer_id = ${customerId}
        GROUP BY i.id, ix.kid
        ORDER BY i.issued_at DESC NULLS LAST
        LIMIT 200
      `);

      // Finn nyeste PDF per faktura fra customer_documents (kind='invoice').
      const docMap = new Map<string, { docId: string; pdfPath: string } | null>();
      const docs = await db.execute(sql`
        SELECT DISTINCT ON (related_order_id)
               id, related_order_id, pdf_path, created_at
        FROM customer_documents
        WHERE customer_id = ${customerId}
          AND kind = 'invoice'
        ORDER BY related_order_id, created_at DESC
      `);
      for (const d of docs.rows as Array<{ id: string; related_order_id: string | null; pdf_path: string }>) {
        if (d.related_order_id) docMap.set(d.related_order_id, { docId: d.id, pdfPath: d.pdf_path });
      }

      const items = rows.rows.map((r) => {
        const orderId = (r as Record<string, unknown>).orderId as string | null;
        const doc = orderId ? docMap.get(orderId) ?? null : null;
        return { ...(r as Record<string, unknown>), pdfDocId: doc?.docId ?? null };
      });
      const openItems = items.filter((i) => Number((i as Record<string, unknown>).outstanding ?? 0) > 0);
      const totalOpen = openItems.reduce((s, i) => s + Number((i as Record<string, unknown>).outstanding ?? 0), 0);

      res.json({
        invoices: items,
        totals: { openCount: openItems.length, openAmount: totalOpen },
      });
    } catch (err: unknown) {
      logger.error("CustomerPortal", "fakturaer feilet", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente fakturaer" });
    }
  });

  // ---------- Subscription actions ----------

  app.post(
    "/api/customer-portal/subscription/:id/skip-next",
    requireCustomerSession,
    async (req, res) => {
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      if (owned.sub.engine !== "internal") {
        return res
          .status(400)
          .json({ error: "Dette abonnementet kan ikke endres fra Min side" });
      }
      const result = await subActions.skipNextCycle(owned.sub.id, { actor: "customer" });
      if (!result.ok) return res.status(400).json({ error: result.error });

      sendActionConfirmations(owned.customer, "subscription_skip_next", {
        firstName: firstNameFor(owned.customer),
        newDate: formatNoDate(result.subscription?.nextBillingAt ?? null),
      });
      return res.json({ ok: true, subscription: result.subscription });
    },
  );

  // List plans the customer is allowed to swap to (same product, active only).
  app.get("/api/customer-portal/subscription/:id/swap-candidates", requireCustomerSession, async (req, res) => {
    const owned = await loadOwnedSubscription(req, req.params.id);
    if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
    if (owned.sub.engine !== "internal") return res.json({ candidates: [] });
    const targets = await subActions.listAllowedSwapTargets(owned.sub.id, "same_product");
    res.json({
      candidates: targets.map((p) => ({
        id: p.id,
        name: p.name,
        basePriceOre: p.basePriceOre,
        cycleFrequencyUnit: p.cycleFrequencyUnit,
        cycleFrequencyValue: p.cycleFrequencyValue,
        quantityPerDelivery: p.quantityPerDelivery,
      })),
    });
  });

  app.post(
    "/api/customer-portal/subscription/:id/swap-plan/preview",
    requireCustomerSession,
    async (req, res) => {
      const schema = z.object({ newPlanId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Mangler newPlanId" });
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      if (owned.sub.engine !== "internal") {
        return res.status(400).json({ error: "Dette abonnementet kan ikke endres fra Min side" });
      }
      const result = await subActions.previewSwapPlan(owned.sub.id, {
        newPlanId: parsed.data.newPlanId,
        scope: "same_product",
      });
      if (!result.ok) return res.status(400).json({ error: result.error });
      res.json(result);
    },
  );

  app.post(
    "/api/customer-portal/subscription/:id/swap-plan",
    requireCustomerSession,
    async (req, res) => {
      const schema = z.object({
        newPlanId: z.string().min(1),
        timing: z.enum(["immediate", "at_next_renewal"]).default("at_next_renewal"),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig forespørsel" });
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      if (owned.sub.engine !== "internal") {
        return res.status(400).json({ error: "Dette abonnementet kan ikke endres fra Min side" });
      }
      const result = await subActions.swapPlan(owned.sub.id, {
        newPlanId: parsed.data.newPlanId,
        timing: parsed.data.timing,
        scope: "same_product",
        actor: "customer",
      });
      if (!result.ok) return res.status(400).json({ error: result.error });
      const timingLine = parsed.data.timing === "immediate"
        ? "Endringen trer i kraft umiddelbart, og vi har trukket fra ubrukt kreditt fra inneværende periode."
        : "Endringen trer i kraft fra og med din neste leveranse.";
      sendActionConfirmations(owned.customer, "subscription_swapped", {
        firstName: firstNameFor(owned.customer),
        newPlanName: result.newPlanName ?? "ny plan",
        timingLine,
        newDate: formatNoDate(result.subscription?.nextBillingAt ?? null),
      });
      return res.json({ ok: true, subscription: result.subscription, proration: result.proration });
    },
  );

  app.post(
    "/api/customer-portal/subscription/:id/change-next-date",
    requireCustomerSession,
    async (req, res) => {
      const parsed = changeNextDateSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig dato" });
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      if (owned.sub.engine !== "internal") {
        return res.status(400).json({ error: "Dette abonnementet kan ikke endres fra Min side" });
      }
      const date = new Date(parsed.data.date);
      // Spec: customers can move the next delivery between 2 and 90 days out.
      const minDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      const maxDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
      if (date < minDate || date > maxDate) {
        return res
          .status(400)
          .json({ error: "Datoen må være mellom 2 og 90 dager fram i tid" });
      }
      const result = await subActions.setNextBillingAt(owned.sub.id, {
        date,
        actor: "customer",
      });
      if (!result.ok) return res.status(400).json({ error: result.error });

      sendActionConfirmations(owned.customer, "subscription_date_changed", {
        firstName: firstNameFor(owned.customer),
        newDate: formatNoDate(date),
      });
      return res.json({ ok: true, subscription: result.subscription });
    },
  );

  app.post(
    "/api/customer-portal/subscription/:id/pause",
    requireCustomerSession,
    async (req, res) => {
      const parsed = pauseSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig pausedato" });
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      if (owned.sub.engine !== "internal") {
        return res.status(400).json({ error: "Dette abonnementet kan ikke endres fra Min side" });
      }
      let until: Date | null = null;
      if (parsed.data.until) {
        until = new Date(parsed.data.until);
        const max = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
        if (isNaN(until.getTime()) || until <= new Date() || until > max) {
          return res.status(400).json({ error: "Pausedato må være innen ett år fram i tid" });
        }
      }
      const result = await subActions.pauseSubscription(owned.sub.id, {
        until,
        actor: "customer",
      });
      if (!result.ok) return res.status(400).json({ error: result.error });

      const untilLine = until
        ? `Vi starter den igjen ${formatNoDate(until)}.`
        : "Du kan starte abonnementet igjen når du ønsker.";
      sendActionConfirmations(owned.customer, "subscription_paused", {
        firstName: firstNameFor(owned.customer),
        untilLine,
      });
      return res.json({ ok: true, subscription: result.subscription });
    },
  );

  app.post(
    "/api/customer-portal/subscription/:id/resume",
    requireCustomerSession,
    async (req, res) => {
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      if (owned.sub.engine !== "internal") {
        return res.status(400).json({ error: "Dette abonnementet kan ikke endres fra Min side" });
      }
      const result = await subActions.resumeSubscription(owned.sub.id, { actor: "customer" });
      if (!result.ok) return res.status(400).json({ error: result.error });

      sendActionConfirmations(owned.customer, "subscription_resumed", {
        firstName: firstNameFor(owned.customer),
        newDate: formatNoDate(result.subscription?.nextBillingAt ?? null),
      });
      return res.json({ ok: true, subscription: result.subscription });
    },
  );

  app.post(
    "/api/customer-portal/subscription/:id/cancel",
    requireCustomerSession,
    async (req, res) => {
      const parsed = cancelSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig forespørsel" });
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      if (owned.sub.engine !== "internal") {
        return res.status(400).json({ error: "Dette abonnementet kan ikke endres fra Min side" });
      }
      const result = await subActions.cancelSubscription(owned.sub.id, {
        atPeriodEnd: parsed.data.atPeriodEnd,
        actor: "customer",
      });
      if (!result.ok) return res.status(400).json({ error: result.error });

      // Persist the optional reason as a separate event so the admin can see
      // it next to the cancellation entry.
      if (parsed.data.reason && parsed.data.reason.trim().length > 0) {
        try {
          await subStorage.recordSubscriptionEvent({
            subscriptionId: owned.sub.id,
            kind: "cancel_reason",
            payload: { reason: parsed.data.reason.trim() },
            actor: "customer",
          });
        } catch (err) {
          logger.warn("CustomerPortal", "Failed to log cancel reason", { error: String(err) });
        }
      }

      const endingLine = parsed.data.atPeriodEnd
        ? `Vi sender én siste leveranse ${formatNoDate(owned.sub.nextBillingAt)} før vi avslutter.`
        : "Abonnementet er avsluttet umiddelbart.";
      sendActionConfirmations(owned.customer, "subscription_cancelled", {
        firstName: firstNameFor(owned.customer),
        endingLine,
      });
      return res.json({ ok: true, subscription: result.subscription });
    },
  );

  // ---------- Kansellerings-survey (Task #3141) ----------
  // POST etter at kansellering allerede er gjennomført. Lagrer strukturert
  // årsak + fritekst i subscription_cancellation_responses. Idempotent —
  // kunden kan bare sende inn én survey per kansellering (vi oppdaterer
  // heller enn å inserere en duplikat).
  app.post(
    "/api/customer-portal/subscription/:id/cancellation-survey",
    requireCustomerSession,
    async (req, res) => {
      const parsed = cancellationSurveySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig forespørsel" });
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      try {
        const { subscriptionCancellationResponses } = await import("@shared/schema");
        // Task #3141 — upsert: én rad per kansellering. Dersom kunden sender
        // inn survey to ganger (f.eks. gjentatt klikk) oppdaterer vi heller
        // enn å inserere en duplikat. Bruker `onConflictDoUpdate` mot den
        // unike nøkkelen `sub_cancellation_unique_sub` (subscription_id).
        await db.insert(subscriptionCancellationResponses).values({
          subscriptionId: owned.sub.id,
          customerId: owned.customer.id,
          tenantId: owned.customer.tenantId ?? "matrixcore",
          reason: parsed.data.reason,
          freeText: parsed.data.freeText?.trim() || null,
          savedBy: parsed.data.savedBy,
        }).onConflictDoUpdate({
          target: subscriptionCancellationResponses.subscriptionId,
          set: {
            reason: parsed.data.reason,
            freeText: parsed.data.freeText?.trim() || null,
            savedBy: parsed.data.savedBy,
          },
        });
        // Task #3150 — Send intern varslingsmail til admin (best-effort,
        // blokkerer ikke svaret til kunden ved feil).
        sendCancellationSurveyNotification({
          subscriptionId: owned.sub.id,
          customerEmail: owned.customer.email ?? null,
          customerPhone: owned.customer.phone ?? null,
          reason: parsed.data.reason,
          freeText: parsed.data.freeText?.trim() || null,
          savedBy: parsed.data.savedBy ?? null,
        }).catch((err) => {
          logger.warn("CustomerPortal", "Kansellerings-survey-varsel feilet", { error: String(err) });
        });
        // Task #3166 — Re-enqueue win-back-flyten dersom det allerede finnes
        // pending steg og kunden nå sender inn et oppdatert kansellerings-svar.
        // Fire-and-forget; feil her blokkerer ikke svaret til kunden.
        setImmediate(async () => {
          try {
            const { reEnqueueWinbackFlowOnSurveyUpdate } = await import("../services/subscription-actions");
            await reEnqueueWinbackFlowOnSurveyUpdate(owned.sub.id, owned.customer.id, parsed.data.reason);
          } catch (err) {
            logger.warn("CustomerPortal", "Winback re-enqueue feilet (soft)", { error: String(err) });
          }
        });
        // Task #3145 — Cancellation Save Agent (fire-and-forget; ikke-blokkerende).
        setImmediate(async () => {
          try {
            const { runCancellationSaveAgent } = await import("../services/agents/cancellation-save-agent");
            const profileRow = (await db.execute(sql`
              SELECT churn_probability, payment_health_score, ltv_ore
              FROM customer_revenue_profiles WHERE customer_id = ${owned.customer.id} LIMIT 1
            `)).rows[0] as { churn_probability?: number; payment_health_score?: number; ltv_ore?: number } | undefined;
            const subValueRow = (await db.execute(sql`
              SELECT recurring_amount FROM subscriptions WHERE id = ${owned.sub.id} LIMIT 1
            `)).rows[0] as { recurring_amount?: number } | undefined;
            const cancellationCount = ((await db.execute(sql`
              SELECT COUNT(*)::int AS cnt FROM subscription_cancellation_responses
              WHERE customer_id = ${owned.customer.id}
            `)).rows[0] as { cnt?: number })?.cnt ?? 0;
            const subAgeMonths = Math.floor(
              (Date.now() - new Date(owned.sub.createdAt ?? Date.now()).getTime()) / (1000 * 60 * 60 * 24 * 30)
            );
            await runCancellationSaveAgent({
              subscriptionId: owned.sub.id,
              customerId: owned.customer.id,
              surveyResponseId: null,
              reason: parsed.data.reason,
              freeText: parsed.data.freeText?.trim() || null,
              churnProbability: profileRow?.churn_probability ?? null,
              paymentHealthScore: profileRow?.payment_health_score ?? null,
              planValueOre: typeof subValueRow?.recurring_amount === "number" ? subValueRow.recurring_amount : null,
              ltvOre: profileRow?.ltv_ore ?? null,
              subscriptionAgeMonths: subAgeMonths,
              previousCancellations: cancellationCount,
              tenantId: owned.customer.tenantId ?? "matrixcore",
            });
          } catch (err) {
            logger.warn("CustomerPortal", "CancellationSaveAgent feilet (soft)", { error: String(err) });
          }
        });
        return res.json({ ok: true });
      } catch (err) {
        logger.error("CustomerPortal", "Failed to save cancellation survey", { error: String(err) });
        return res.status(500).json({ error: "Klarte ikke lagre svar" });
      }
    },
  );

  // ---------- Bytt betalingsmetode (Task #2389) ----------
  // Oppretter en Stripe SetupIntent slik at kunden kan bytte ut det
  // lagrede kortet uten å gå gjennom en ny ordre. Klienten bruker
  // returnert `clientSecret` med Stripe.js til å bekrefte SetupIntent;
  // webhooken (`setup_intent.succeeded`) bytter `paymentMethodId` på
  // siste vellykkede `payments`-rad slik at neste fornying belaster nytt
  // kort. Krever at det finnes en tidligere Stripe-betaling med
  // `providerCustomerId` — ellers er det ingen Stripe-customer å feste
  // metoden på.
  app.post(
    "/api/customer-portal/subscription/:id/payment-method",
    requireCustomerSession,
    async (req, res) => {
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      try {
        const { payments } = await import("@shared/schema/payments");
        const [prev] = await db
          .select()
          .from(payments)
          .where(and(
            eq(payments.subscriptionId, owned.sub.id),
            eq(payments.provider, "stripe"),
            eq(payments.status, "succeeded"),
          ))
          .orderBy(desc(payments.createdAt))
          .limit(1);
        if (!prev || !prev.providerCustomerId) {
          return res.status(400).json({
            error: "Du må først gjennomføre én betaling med kort før du kan bytte betalingsmetode her.",
          });
        }
        const { resolveProvider } = await import("../services/payments/registry");
        const { StripeAdapter } = await import("../services/payments/stripe-adapter");
        let provider;
        try {
          provider = await resolveProvider(owned.sub.frontId ?? null, "stripe");
        } catch {
          return res.status(503).json({ error: "Stripe er ikke konfigurert for denne fronten" });
        }
        if (!(provider instanceof StripeAdapter)) {
          return res.status(503).json({ error: "PSP-en støtter ikke bytte av betalingsmetode" });
        }
        const intent = await provider.getRawClient().setupIntents.create({
          customer: prev.providerCustomerId,
          usage: "off_session",
          payment_method_types: ["card"],
          metadata: {
            subscriptionId: owned.sub.id,
            customerId: owned.customer.id,
            kind: "swap_payment_method",
          },
        });
        // Hent publishable-key slik at klienten kan initialisere Stripe.js
        // og montere Elements direkte i Min side (Task #2408). Uten denne
        // måtte vi sende kunden via e-postlenke eller Customer Portal.
        const { getPublishableKey } = await import("../services/payments/registry");
        const publishableKey = await getPublishableKey(owned.sub.frontId ?? null, "stripe").catch(() => null);
        return res.json({
          ok: true,
          provider: "stripe",
          clientSecret: intent.client_secret,
          setupIntentId: intent.id,
          providerCustomerId: prev.providerCustomerId,
          publishableKey,
        });
      } catch (err) {
        logger.error("CustomerPortal", "Kunne ikke opprette SetupIntent", { error: String(err) });
        return res.status(500).json({ error: "Kunne ikke starte bytte av betalingsmetode" });
      }
    },
  );

  // Bekreft Stripe SetupIntent fra Min side. Klienten har allerede kjørt
  // stripe.confirmCardSetup med clientSecret; her leser vi PaymentMethod
  // fra SetupIntent, gjør den til default på Stripe-customer og -sub,
  // oppdaterer payments.metadata slik at fornyings-adapteren plukker den
  // opp, lagrer sist-4 i subscription_events og returnerer kort-detaljer
  // for visning. Idempotent — webhook (`setup_intent.succeeded`) gjør
  // samme jobb og kan overlappe trygt.
  const confirmPaymentMethodSchema = z.object({
    setupIntentId: z.string().min(1),
  });
  app.post(
    "/api/customer-portal/subscription/:id/payment-method/confirm",
    requireCustomerSession,
    async (req, res) => {
      const parsed = confirmPaymentMethodSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig forespørsel" });
      const owned = await loadOwnedSubscription(req, req.params.id);
      if (!owned.ok) return res.status(owned.status).json({ error: owned.error });
      try {
        const { payments } = await import("@shared/schema/payments");
        const [prev] = await db
          .select()
          .from(payments)
          .where(and(
            eq(payments.subscriptionId, owned.sub.id),
            eq(payments.provider, "stripe"),
            eq(payments.status, "succeeded"),
          ))
          .orderBy(desc(payments.createdAt))
          .limit(1);
        if (!prev || !prev.providerCustomerId) {
          return res.status(400).json({ error: "Fant ingen tidligere Stripe-betaling" });
        }
        const { resolveProvider } = await import("../services/payments/registry");
        const { StripeAdapter } = await import("../services/payments/stripe-adapter");
        let provider;
        try {
          provider = await resolveProvider(owned.sub.frontId ?? null, "stripe");
        } catch {
          return res.status(503).json({ error: "Stripe er ikke konfigurert for denne fronten" });
        }
        if (!(provider instanceof StripeAdapter)) {
          return res.status(503).json({ error: "PSP-en støtter ikke bytte av betalingsmetode" });
        }
        const stripe = provider.getRawClient();
        const intent = await stripe.setupIntents.retrieve(parsed.data.setupIntentId);
        // Sikre at SetupIntent tilhører dette abonnementet — ellers kan en
        // ondsinnet kunde sende inn en annens setupIntentId for å hijacke
        // kortet deres.
        if (intent.metadata?.subscriptionId !== owned.sub.id) {
          return res.status(403).json({ error: "SetupIntent tilhører ikke dette abonnementet" });
        }
        if (intent.status !== "succeeded") {
          return res.status(400).json({ error: `SetupIntent er ikke fullført (status=${intent.status})` });
        }
        const paymentMethodId = typeof intent.payment_method === "string"
          ? intent.payment_method
          : intent.payment_method?.id ?? null;
        if (!paymentMethodId) {
          return res.status(400).json({ error: "SetupIntent mangler PaymentMethod" });
        }

        // Hent kort-detaljer for visning + audit-log.
        const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
        const last4 = pm.card?.last4 ?? null;
        const brand = pm.card?.brand ?? null;
        const expMonth = pm.card?.exp_month ?? null;
        const expYear = pm.card?.exp_year ?? null;

        // Sett default på customer (fremtidige fakturaer/nye sub-er).
        await stripe.customers.update(prev.providerCustomerId, {
          invoice_settings: { default_payment_method: paymentMethodId },
        });
        // Sett default på Stripe-side subscription hvis vi har en.
        if (prev.providerSubscriptionId) {
          await stripe.subscriptions.update(prev.providerSubscriptionId, {
            default_payment_method: paymentMethodId,
          });
        }

        // Oppdater payments.metadata.paymentMethodId på siste vellykkede
        // betaling slik at StripeBillingAdapter.chargeRenewal bruker det
        // nye kortet for off-session belasting.
        const prevMeta = (prev.metadata as Record<string, unknown> | null) ?? {};
        await db.update(payments).set({
          metadata: { ...prevMeta, paymentMethodId },
          updatedAt: new Date(),
        }).where(eq(payments.id, prev.id));

        // Audit-log + visning av nytt kort i admin.
        await subStorage.recordSubscriptionEvent({
          subscriptionId: owned.sub.id,
          kind: "payment_method_changed",
          actor: "customer",
          payload: {
            setupIntentId: intent.id,
            paymentMethodId,
            cardLast4: last4,
            cardBrand: brand,
            cardExpMonth: expMonth,
            cardExpYear: expYear,
          },
        });

        return res.json({
          ok: true,
          card: { last4, brand, expMonth, expYear },
        });
      } catch (err) {
        logger.error("CustomerPortal", "Kunne ikke bekrefte ny betalingsmetode", { error: String(err) });
        return res.status(500).json({ error: "Kunne ikke bekrefte ny betalingsmetode" });
      }
    },
  );

  // ---------- Notification preferences (Task #1046) ----------
  // Eneste preferansen i dag er sporings-varsler (out_for_delivery,
  // delivered, withdrawal_returned_at_warehouse). Holder formen åpen for
  // å legge til flere kategorier senere uten å bryte UI-kontrakten.

  app.get(
    "/api/customer-portal/me/notification-preferences",
    requireCustomerSession,
    async (req, res) => {
      const [customer] = await db
        .select({
          trackingNotificationsEnabled: customers.trackingNotificationsEnabled,
        })
        .from(customers)
        .where(eq(customers.id, req.session.customerId!))
        .limit(1);
      if (!customer) return res.status(401).json({ error: "Konto finnes ikke" });
      return res.json({
        preferences: {
          trackingNotificationsEnabled:
            customer.trackingNotificationsEnabled ?? true,
        },
      });
    },
  );

  const updateNotificationPreferencesSchema = z.object({
    trackingNotificationsEnabled: z.boolean(),
  });

  app.put(
    "/api/customer-portal/me/notification-preferences",
    requireCustomerSession,
    async (req, res) => {
      const parsed = updateNotificationPreferencesSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: "Ugyldig preferanse", details: parsed.error.issues });
      }
      const [updated] = await db
        .update(customers)
        .set({
          trackingNotificationsEnabled: parsed.data.trackingNotificationsEnabled,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, req.session.customerId!))
        .returning({
          trackingNotificationsEnabled: customers.trackingNotificationsEnabled,
        });
      if (!updated) return res.status(401).json({ error: "Konto finnes ikke" });
      return res.json({
        ok: true,
        preferences: {
          trackingNotificationsEnabled:
            updated.trackingNotificationsEnabled ?? true,
        },
      });
    },
  );

  // ---------- Address ----------

  app.put("/api/customer-portal/me/address", requireCustomerSession, async (req, res) => {
    const parsed = updateAddressSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig adresse", details: parsed.error.issues });
    }
    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, req.session.customerId!))
      .limit(1);
    if (!customer) return res.status(401).json({ error: "Konto finnes ikke" });

    const fName = parsed.data.firstName.trim();
    const lName = parsed.data.lastName.trim();
    await db
      .update(customers)
      .set({
        firstName: fName,
        lastName: lName,
        email: parsed.data.email.trim(),
        updatedAt: new Date(),
      })
      .where(eq(customers.id, customer.id));

    // The renewal worker copies the delivery address from each
    // subscription's `sourceOrderId` order (see recordRenewalOrder). To make
    // the customer's address change actually affect future deliveries, we
    // update the source order's address fields for every active internal
    // subscription this customer owns. Historical order data is mutable in
    // this codebase (admins also edit it), so this matches existing patterns.
    try {
      // Include legacy subs that were never linked to customerId by the woo
      // importer — match them by phone (across all variants) the same way
      // loadOwnedSubscription does, so address changes propagate consistently.
      const phoneSet = customerPhoneSearchSet(customer);
      const ownership = phoneSet.length > 0
        ? or(
            eq(subscriptions.customerId, customer.id),
            inArray(subscriptions.phone, phoneSet),
          )!
        : eq(subscriptions.customerId, customer.id);
      const subs = await db
        .select({ id: subscriptions.id, sourceOrderId: subscriptions.sourceOrderId })
        .from(subscriptions)
        .where(and(ownership, eq(subscriptions.engine, "internal")));
      for (const s of subs) {
        if (s.sourceOrderId) {
          await db
            .update(orders)
            .set({
              firstName: fName,
              lastName: lName,
              email: parsed.data.email.trim(),
              address: parsed.data.address.trim(),
              zipCode: parsed.data.zipCode.trim(),
              city: parsed.data.city.trim(),
            })
            .where(eq(orders.id, s.sourceOrderId));
        }
        await subStorage.recordSubscriptionEvent({
          subscriptionId: s.id,
          kind: "address_changed",
          payload: {
            address: parsed.data.address,
            zipCode: parsed.data.zipCode,
            city: parsed.data.city,
          },
          actor: "customer",
        });
      }
    } catch (err) {
      logger.warn("CustomerPortal", "Failed to propagate address change", {
        error: String(err),
      });
    }

    const fullAddress = `${parsed.data.address.trim()}, ${parsed.data.zipCode.trim()} ${parsed.data.city.trim()}`;
    sendActionConfirmations(
      { ...customer, firstName: fName, lastName: lName, email: parsed.data.email.trim() },
      "customer_address_changed",
      {
        firstName: fName || firstNameFor(customer),
        address: parsed.data.address.trim(),
        zipCode: parsed.data.zipCode.trim(),
        city: parsed.data.city.trim(),
        fullAddress,
      },
    );

    return res.json({
      ok: true,
      customer: {
        id: customer.id,
        firstName: fName,
        lastName: lName,
        phone: customer.phone,
        email: parsed.data.email,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
      },
    });
  });

  // ---------- Lojalitet & Verv-en-venn (Task #453) ----------
  // Disse rutene speiler poeng-saldo, tier-progresjon, opptjenings-historikk
  // og personlig verve-lenke til kunden. Re-bruker session-guarden.

  app.get("/api/customer-portal/loyalty", requireCustomerSession, async (req, res) => {
    try {
      const snapshot = await loyaltySvc.getCustomerSnapshot(req.session.customerId!);
      const ledger = await loyaltySvc.getLedger(req.session.customerId!, 50);
      // Plukk de aktive belønningene knyttet til programmet så front-endet
      // kan vise "innløsbart nå" basert på saldoen.
      const rewards = snapshot.programId
        ? await db
            .select()
            .from(loyaltyRewardsTable)
            .where(
              and(
                eq(loyaltyRewardsTable.programId, snapshot.programId),
                eq(loyaltyRewardsTable.isActive, true),
              ),
            )
            .orderBy(loyaltyRewardsTable.pointsCost)
        : [];
      res.json({
        balance: snapshot.pointsBalance,
        lifetimePoints: snapshot.lifetimePoints,
        currentTier: snapshot.tier,
        nextTier: snapshot.nextTier,
        pointsToNextTier: snapshot.pointsToNextTier,
        ladder: snapshot.ladder,
        history: ledger.map((l) => ({
          id: l.id,
          eventKind: l.eventKind,
          points: l.points,
          balanceAfter: l.balanceAfter,
          orderId: l.orderId,
          referralId: l.referralId,
          note: l.note,
          createdAt: l.createdAt,
        })),
        rewards: rewards.map((r) => ({
          id: r.id,
          name: r.name,
          kind: r.kind,
          pointsCost: r.pointsCost,
          valueText: r.valueText,
          canRedeem: snapshot.pointsBalance >= r.pointsCost,
        })),
      });
    } catch (err) {
      logger.error("CustomerPortal", `loyalty fetch failed: ${(err as Error).message}`);
      res.status(500).json({ error: "Kunne ikke hente lojalitets-data" });
    }
  });

  app.post("/api/customer-portal/loyalty/preview-redemption", requireCustomerSession, async (req, res) => {
    try {
      const orderTotalOre = Number(req.body?.orderTotalOre);
      const requestedPoints = Number(req.body?.points ?? 0);
      if (!Number.isFinite(orderTotalOre) || orderTotalOre <= 0) {
        return res.status(400).json({ error: "orderTotalOre må være et positivt tall" });
      }
      const preview = await loyaltySvc.previewRedemption({
        customerId: req.session.customerId!,
        orderTotalOre: Math.floor(orderTotalOre),
        requestedPoints: Math.floor(requestedPoints),
      });
      if (!preview) {
        return res.json({
          available: false,
          balance: 0,
          acceptedPoints: 0,
          discountOre: 0,
          maxRedeemableOre: 0,
          maxRedeemPct: 0,
          valueOrePerPoint: 0,
        });
      }
      res.json({ available: true, ...preview });
    } catch (err) {
      logger.error("CustomerPortal", `loyalty preview failed: ${(err as Error).message}`);
      res.status(500).json({ error: "Kunne ikke beregne rabatt" });
    }
  });

  app.post("/api/customer-portal/loyalty/redeem", requireCustomerSession, async (req, res) => {
    try {
      const rewardId = String(req.body.rewardId ?? "").trim();
      if (!rewardId) return res.status(400).json({ error: "rewardId må sendes med" });
      const result = await loyaltySvc.redeemReward({ customerId: req.session.customerId!, rewardId });
      res.json({
        success: true,
        rewardName: result.rewardName,
        valueText: result.valueText,
        pointsSpent: result.pointsCost,
        balanceAfter: result.balanceAfter,
      });
    } catch (err) {
      if (err instanceof loyaltySvc.InsufficientPointsError) {
        return res.status(400).json({ error: err.message, required: err.required, available: err.available });
      }
      logger.error("CustomerPortal", `loyalty redeem failed: ${(err as Error).message}`);
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Task #748 — Intern kreditt-konto. Viser saldo + ledger til kunden.
  // Innløsning skjer kun via kassen (server/checkout-flyten); det
  // finnes derfor ingen redeem-endpoint her.
  app.get("/api/customer-portal/credits", requireCustomerSession, async (req, res) => {
    try {
      const customerId = req.session.customerId!;
      const creditSvc = await import("../services/credit-service");
      const [balance, ledger] = await Promise.all([
        creditSvc.getBalance(customerId),
        creditSvc.listForCustomer(customerId, 100),
      ]);
      res.json({
        balance,
        currency: "NOK",
        ledger: ledger.map((row) => ({
          id: row.id,
          amount: row.amount,
          kind: row.kind,
          note: row.note,
          orderId: row.orderId,
          createdAt: row.createdAt,
        })),
      });
    } catch (err) {
      logger.error("CustomerPortal", `credits fetch failed: ${(err as Error).message}`);
      res.status(500).json({ error: "Kunne ikke hente kreditt-saldo" });
    }
  });

  // Multi-front gavekort. Innlogget kunde ser sine egne kort
  // (kort utstedt til customerId) + transaksjons-historikk. Innløsning
  // skjer kun via kassen. eksponer også som
  // `/api/account/gift-cards` (Min-side-konvensjon).
  const giftCardsHandler = async (req: Request, res: Response) => {
    try {
      const customerId = req.session.customerId!;
      const svc = await import("../services/gift-card-balance-service");
      // Min side må også vise kort utstedt fra admin der
      // bare e-post ble lagt inn (customerId ikke bundet ved utstedelse).
      // Vi slår derfor opp kundens verifiserte e-post fra session og
      // utvider lookup-en til å OR-e på recipientEmail.
      const [cust] = await db
        .select({ email: customers.email })
        .from(customers)
        .where(eq(customers.id, customerId))
        .limit(1);
      const cards = await svc.listCardsForCustomerOrEmail(customerId, cust?.email ?? null);
      const withTx = await Promise.all(cards.map(async (c) => {
        const txs = await svc.listTransactionsForCard(c.id);
        // Task #1443 — slå opp ordre-referanse (wooOrderId ?? id-prefiks)
        // for hver transaksjon slik at kunden kan koble en innløsning
        // eller refusjon til ordren sin på Min side.
        const orderIds = Array.from(new Set(txs.map((t) => t.orderId).filter((x): x is string => !!x)));
        const orderRefs = new Map<string, string>();
        if (orderIds.length > 0) {
          const rows = await db
            .select({ id: orders.id, wooOrderId: orders.wooOrderId })
            .from(orders)
            .where(inArray(orders.id, orderIds));
          for (const r of rows) {
            orderRefs.set(r.id, r.wooOrderId ?? r.id);
          }
        }
        return {
          id: c.id,
          code: c.code,
          balanceOre: c.currentBalanceOre,
          initialBalanceOre: c.initialBalanceOre,
          status: c.status,
          frontScope: c.frontScope,
          frontIds: c.frontIds,
          issuedAt: c.createdAt,
          expiresAt: c.expiresAt,
          transactions: txs.map((t) => ({
            id: t.id,
            kind: t.kind,
            amountOre: t.amountOre,
            balanceAfterOre: t.balanceAfterOre,
            orderId: t.orderId,
            orderRef: t.orderId ? (orderRefs.get(t.orderId) ?? t.orderId) : null,
            note: t.note,
            createdAt: t.createdAt,
          })),
        };
      }));
      res.json({ cards: withTx });
    } catch (err) {
      logger.error("CustomerPortal", `gift-cards fetch failed: ${(err as Error).message}`);
      res.status(500).json({ error: "Kunne ikke hente gavekort" });
    }
  };
  app.get("/api/customer-portal/gift-cards", requireCustomerSession, giftCardsHandler);
  app.get("/api/account/gift-cards", requireCustomerSession, giftCardsHandler);

  // Task #2615 — auto-refusjoner. Når booking/billett-utstedelse feilet
  // ETTER vellykket Stripe-betaling refunderer vi automatisk og
  // persisterer raden i `auto_refunds`. Vi matcher mot kundens e-post
  // (case-insensitive) — det er e-posten kunden oppga i checkout. Phone-
  // matching brukes ikke fordi booking/event-flyten ikke krever telefon.
  app.get("/api/customer-portal/auto-refunds", requireCustomerSession, async (req, res) => {
    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, req.session.customerId!))
      .limit(1);
    if (!customer) return res.status(401).json({ error: "Konto finnes ikke" });
    if (!customer.email) return res.json({ autoRefunds: [] });
    const { autoRefunds: autoRefundsTbl } = await import("@shared/schema");
    const rows = await db
      .select()
      .from(autoRefundsTbl)
      .where(sql`lower(${autoRefundsTbl.contactEmail}) = ${customer.email.trim().toLowerCase()}`)
      .orderBy(desc(autoRefundsTbl.createdAt))
      .limit(50);
    return res.json({
      autoRefunds: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        reason: r.reason,
        amountOre: r.amountOre,
        currency: r.currency,
        originalError: r.originalError,
        stripePaymentIntentId: r.stripePaymentIntentId,
        stripeRefundId: r.stripeRefundId,
        createdAt: r.createdAt,
      })),
    });
  });

  // Task #1444 — re-autentisert visning av full gavekort-kode.
  // Vi maskerer koden på Min side (GC-XXXX-****-****). Kunden kan
  // be om en frisk engangskode på SMS eller e-post for å vise hele
  // koden. Avsløringen logges i `gift_cards.metadata.revealAudit`
  // slik at admin har et audit-spor per kort.
  const revealRequestSchema = z.object({
    channel: z.enum(["sms", "email"]).optional(),
  });
  app.post(
    "/api/customer-portal/gift-cards/:id/reveal/request",
    requireCustomerSession,
    async (req, res) => {
      try {
        const giftCardId = String(req.params.id);
        const customerId = req.session.customerId!;
        const [cust] = await db
          .select({ email: customers.email, phone: customers.phone, firstName: customers.firstName })
          .from(customers)
          .where(eq(customers.id, customerId))
          .limit(1);
        if (!cust) return res.status(404).json({ error: "Bruker finnes ikke" });

        const svc = await import("../services/gift-card-balance-service");
        const card = await svc.getGiftCardOwnedByCustomer(giftCardId, customerId, cust.email ?? null);
        if (!card) return res.status(404).json({ error: "Fant ikke gavekortet" });

        const parsed = revealRequestSchema.safeParse(req.body ?? {});
        if (!parsed.success) return res.status(400).json({ error: "Ugyldig forespørsel" });

        const phone = cust.phone ? normalizePhoneInput(cust.phone) : null;
        const email = cust.email ? normalizeEmailInput(cust.email) : null;

        // Velg kanal: respektér eksplisitt ønske hvis vi har destinasjon,
        // ellers velg SMS hvis vi har telefonnummer, fallback til e-post.
        let channel: "sms" | "email" | null = parsed.data.channel ?? null;
        if (channel === "sms" && !phone) channel = null;
        if (channel === "email" && !email) channel = null;
        if (!channel) channel = phone ? "sms" : email ? "email" : null;
        if (!channel) {
          return res.status(400).json({
            error: "Vi mangler både telefonnummer og e-post på profilen — kontakt kundeservice.",
          });
        }
        const destination = channel === "sms" ? phone! : email!;

        const start = await svc.startGiftCardReveal({
          giftCardId: card.id,
          channel,
          destination,
        });

        const firstName = cust.firstName || "kunde";
        if (channel === "sms") {
          const body = `Hei ${firstName}! Engangskode for å vise gavekortet ditt: ${start.rawCode}. Gyldig i 5 minutter. — Ditt Produkt`;
          sendCustomerPortalActionSMS(destination, body, "gift_card_reveal_code").catch((err) =>
            logger.error("CustomerPortal", "Gift card reveal SMS failed", {
              cardId: card.id,
              error: String(err),
            }),
          );
        } else {
          sendCustomerPortalEmail({
            to: destination,
            templateType: "portal_login_code",
            variables: { firstName, code: start.rawCode },
          }).catch((err) =>
            logger.error("CustomerPortal", "Gift card reveal email failed", {
              cardId: card.id,
              error: String(err),
            }),
          );
        }

        return res.json({
          ok: true,
          channel: start.channel,
          maskedDestination: start.maskedDestination,
          expiresAt: start.expiresAt.toISOString(),
        });
      } catch (err) {
        logger.error("CustomerPortal", `gift-card reveal request failed: ${(err as Error).message}`);
        return res.status(500).json({ error: "Kunne ikke sende engangskode" });
      }
    },
  );

  const revealVerifySchema = z.object({
    code: z.string().regex(/^\d{6}$/, "Ugyldig kode"),
  });
  app.post(
    "/api/customer-portal/gift-cards/:id/reveal/verify",
    requireCustomerSession,
    async (req, res) => {
      try {
        const giftCardId = String(req.params.id);
        const customerId = req.session.customerId!;
        const [cust] = await db
          .select({ email: customers.email })
          .from(customers)
          .where(eq(customers.id, customerId))
          .limit(1);
        if (!cust) return res.status(404).json({ error: "Bruker finnes ikke" });

        const svc = await import("../services/gift-card-balance-service");
        const card = await svc.getGiftCardOwnedByCustomer(giftCardId, customerId, cust.email ?? null);
        if (!card) return res.status(404).json({ error: "Fant ikke gavekortet" });

        const parsed = revealVerifySchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          return res.status(400).json({ error: "Ugyldig kode" });
        }

        const result = await svc.verifyGiftCardReveal({
          giftCardId: card.id,
          rawCode: parsed.data.code,
          ipAddress: clientIp(req),
        });

        if (!result.ok) {
          const messages: Record<typeof result.reason, string> = {
            no_active_code: "Ingen aktiv engangskode. Be om en ny.",
            expired: "Engangskoden er utløpt. Be om en ny.",
            too_many_attempts: "For mange forsøk. Be om en ny kode.",
            code_mismatch: "Feil kode.",
          };
          return res.status(400).json({
            error: messages[result.reason],
            reason: result.reason,
            attemptsRemaining: result.attemptsRemaining,
          });
        }

        return res.json({
          ok: true,
          code: result.code,
          channel: result.channel,
          revealExpiresAt: result.revealExpiresAt.toISOString(),
          revealWindowSec: svc.GIFT_CARD_REVEAL_WINDOW_SEC,
        });
      } catch (err) {
        logger.error("CustomerPortal", `gift-card reveal verify failed: ${(err as Error).message}`);
        return res.status(500).json({ error: "Kunne ikke verifisere koden" });
      }
    },
  );

  // Task #1599 — last ned gavekort-bruk som kvittering (CSV/PDF).
  // Vi gjenbruker `getGiftCardOwnedByCustomer` for autorisasjon (kort
  // bundet til kundens id ELLER utstedt til verifisert session-epost)
  // og bygger samme transaksjons-historikk vi viser i «Vis bruk»-listen
  // på Min side, slik at eksporten matcher det kunden ser på skjermen.
  // PDF-en gjenbruker pdfkit-mønsteret fra faktura-PDF-ene
  // (`server/services/billing/pdf.ts`).
  // Task #1717 — felles datalasting for både nedlasting og e-post-versjonen
  // av gavekort-kvitteringen. Returnerer alt som trengs for å bygge CSV/PDF
  // (inkl. firma-profil og maskert kode), eller en {error, status} hvis
  // kortet ikke finnes / ikke tilhører den innloggede kunden.
  const loadGiftCardReceiptContext = async (
    giftCardId: string,
    customerId: string,
  ): Promise<
    | { ok: true; data: {
        cust: { id: string; email: string | null; firstName: string | null; lastName: string | null };
        card: Awaited<ReturnType<typeof import("../services/gift-card-balance-service").getGiftCardOwnedByCustomer>>;
        receiptCard: import("../services/gift-card-receipt").ReceiptCard;
        receiptTxs: import("../services/gift-card-receipt").ReceiptTransaction[];
        company: import("@shared/schema").CompanyProfile | null;
        baseFilename: string;
        receipt: typeof import("../services/gift-card-receipt");
      }}
    | { ok: false; status: number; error: string }
  > => {
    const [cust] = await db
      .select({ id: customers.id, email: customers.email, firstName: customers.firstName, lastName: customers.lastName })
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!cust) return { ok: false, status: 404, error: "Bruker finnes ikke" };

    const svc = await import("../services/gift-card-balance-service");
    const card = await svc.getGiftCardOwnedByCustomer(giftCardId, customerId, cust.email ?? null);
    if (!card) return { ok: false, status: 404, error: "Fant ikke gavekortet" };

    const txs = await svc.listTransactionsForCard(card.id);
    const orderIds = Array.from(new Set(txs.map((t) => t.orderId).filter((x): x is string => !!x)));
    const orderRefs = new Map<string, string>();
    if (orderIds.length > 0) {
      const rows = await db
        .select({ id: orders.id, wooOrderId: orders.wooOrderId })
        .from(orders)
        .where(inArray(orders.id, orderIds));
      for (const r of rows) {
        orderRefs.set(r.id, r.wooOrderId ?? r.id);
      }
    }

    const receiptTxs = txs.map((t) => ({
      id: t.id,
      kind: t.kind,
      amountOre: t.amountOre,
      balanceAfterOre: t.balanceAfterOre,
      orderRef: t.orderId ? (orderRefs.get(t.orderId) ?? t.orderId) : null,
      note: t.note,
      createdAt: t.createdAt,
    }));

    const receiptCard = {
      id: card.id,
      code: card.code,
      initialBalanceOre: card.initialBalanceOre,
      currentBalanceOre: card.currentBalanceOre,
      status: card.status,
      issuedAt: card.createdAt,
      expiresAt: card.expiresAt,
    };

    const { fronts, companyProfiles } = await import("@shared/schema");
    let company: typeof companyProfiles.$inferSelect | null = null;
    const cardFrontIds = (card.frontIds as string[] | null) ?? [];
    const probeFrontId = card.issuedFrontId ?? cardFrontIds[0] ?? null;
    if (probeFrontId) {
      const [front] = await db.select().from(fronts).where(eq(fronts.id, probeFrontId)).limit(1);
      if (front?.companyProfileId) {
        const [c] = await db
          .select()
          .from(companyProfiles)
          .where(eq(companyProfiles.id, front.companyProfileId))
          .limit(1);
        if (c) company = c;
      }
    }
    if (!company) {
      const [def] = await db.select().from(companyProfiles).where(eq(companyProfiles.isDefault, true)).limit(1);
      if (def) company = def;
      else {
        const [any] = await db.select().from(companyProfiles).limit(1);
        if (any) company = any;
      }
    }

    const receipt = await import("../services/gift-card-receipt");
    const safeCode = receipt.maskFilenameToken(card.code);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const baseFilename = `gavekort-${safeCode}-${dateStamp}`;

    return { ok: true, data: { cust, card, receiptCard, receiptTxs, company, baseFilename, receipt } };
  };

  const giftCardUsageDownload = async (req: Request, res: Response, format: "csv" | "pdf") => {
    try {
      const giftCardId = String(req.params.id);
      const customerId = req.session.customerId!;
      const ctx = await loadGiftCardReceiptContext(giftCardId, customerId);
      if (!ctx.ok) return res.status(ctx.status).json({ error: ctx.error });
      const { cust, receiptCard, receiptTxs, company, baseFilename, receipt } = ctx.data;

      if (format === "csv") {
        const csv = receipt.buildGiftCardReceiptCsv(receiptCard, receiptTxs);
        // BOM + CRLF gjør at Excel for Windows åpner CSV-en med æøå
        // intakt og uten ekstra import-veiviser.
        const body = "\uFEFF" + csv.replace(/\n/g, "\r\n");
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${baseFilename}.csv"`);
        return res.send(body);
      }

      const customerName = [cust.firstName, cust.lastName].filter(Boolean).join(" ").trim() || null;
      const pdf = await receipt.buildGiftCardReceiptPdf({
        card: receiptCard,
        txs: receiptTxs,
        company,
        customer: { name: customerName, email: cust.email ?? null },
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${baseFilename}.pdf"`);
      return res.send(pdf);
    } catch (err) {
      logger.error("CustomerPortal", `gift-card usage download failed: ${(err as Error).message}`);
      return res.status(500).json({ error: "Kunne ikke generere kvittering" });
    }
  };

  // Task #1717 — send PDF-kvitteringen rett til kundens registrerte
  // e-post (samme PDF-bygger som /usage.pdf-nedlastingen). Vi bruker
  // alltid den lagrede e-posten i `customers`-raden — ikke en input fra
  // klienten — slik at noen ikke kan misbruke ruten til å sende kvittering
  // til vilkårlige adresser. Avviser hvis kunden ikke har en e-post.
  const giftCardUsageEmail = async (req: Request, res: Response) => {
    try {
      const giftCardId = String(req.params.id);
      const customerId = req.session.customerId!;
      const ctx = await loadGiftCardReceiptContext(giftCardId, customerId);
      if (!ctx.ok) return res.status(ctx.status).json({ error: ctx.error });
      const { cust, card, receiptCard, receiptTxs, company, baseFilename, receipt } = ctx.data;

      if (!cust.email) {
        return res.status(400).json({ error: "Du må ha en registrert e-postadresse for å motta kvitteringen." });
      }

      const customerName = [cust.firstName, cust.lastName].filter(Boolean).join(" ").trim() || null;
      const pdf = await receipt.buildGiftCardReceiptPdf({
        card: receiptCard,
        txs: receiptTxs,
        company,
        customer: { name: customerName, email: cust.email },
      });

      const { maskCode } = await import("../services/gift-card-balance-service");
      const fmtKr = (ore: number) =>
        `kr ${(ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      const result = await sendGiftCardReceiptEmail({
        to: cust.email,
        recipientName: customerName ?? undefined,
        pdf,
        pdfFilename: `${baseFilename}.pdf`,
        variables: {
          firstName: cust.firstName?.trim() || "kunde",
          maskedCode: maskCode(card!.code),
          currentBalanceFormatted: fmtKr(receiptCard.currentBalanceOre),
          initialBalanceFormatted: fmtKr(receiptCard.initialBalanceOre),
          txCount: String(receiptTxs.length),
          minSideUrl: process.env.STOREFRONT_PUBLIC_URL
            ? `${process.env.STOREFRONT_PUBLIC_URL.replace(/\/$/, "")}/min-side`
            : "https://betakaroten.plus/min-side",
        },
        relatedEntityType: "gift_card",
        relatedEntityId: card!.id,
        metadata: { source: "customer_portal", giftCardId: card!.id },
      });

      if (!result.ok) {
        logger.error(
          "CustomerPortal",
          `gift-card receipt email failed for card ${card!.id}: ${result.error ?? "unknown"}`,
        );
        return res.status(502).json({ error: "Kunne ikke sende kvitteringen akkurat nå. Prøv igjen senere." });
      }

      return res.json({ ok: true, sentTo: cust.email });
    } catch (err) {
      logger.error("CustomerPortal", `gift-card usage email failed: ${(err as Error).message}`);
      return res.status(500).json({ error: "Kunne ikke sende kvitteringen" });
    }
  };
  app.get(
    "/api/customer-portal/gift-cards/:id/usage.csv",
    requireCustomerSession,
    (req, res) => giftCardUsageDownload(req, res, "csv"),
  );
  app.get(
    "/api/customer-portal/gift-cards/:id/usage.pdf",
    requireCustomerSession,
    (req, res) => giftCardUsageDownload(req, res, "pdf"),
  );
  // Task #1717 — send PDF-kvitteringen til kundens registrerte e-post.
  app.post(
    "/api/customer-portal/gift-cards/:id/usage/email",
    requireCustomerSession,
    giftCardUsageEmail,
  );

  // Mine tilbud (åpne survey-tilbud / UGC / intervju).
  const surveyOffersHandler = async (req: Request, res: Response) => {
    try {
      const customerId = req.session.customerId!;
      const [customer] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
      if (!customer) return res.status(404).json({ error: "Bruker finnes ikke" });
      const { listOffersForCustomer } = await import("../services/survey-offers-service");
      const offers = await listOffersForCustomer({
        customerId,
        email: customer.email ? customer.email.toLowerCase() : null,
      });
      res.json({
        offers: offers.map((o) => ({
          id: o.id,
          surveyTitle: o.surveyTitle,
          offerType: o.offerType,
          rewardOre: o.rewardOre,
          status: o.status,
          expiresAt: o.expiresAt,
          createdAt: o.createdAt,
          submittedAt: o.submittedAt,
          resumeToken: o.resumeToken,
        })),
      });
    } catch (err) {
      logger.error("CustomerPortal", `survey-offers fetch failed: ${(err as Error).message}`);
      res.status(500).json({ error: "Kunne ikke hente tilbud" });
    }
  };
  app.get("/api/customer-portal/survey-offers", requireCustomerSession, surveyOffersHandler);
  app.get("/api/account/survey-offers", requireCustomerSession, surveyOffersHandler);

  app.get("/api/customer-portal/referrals", requireCustomerSession, async (req, res) => {
    try {
      const customerId = req.session.customerId!;
      const { code } = await referralSvc.getOrCreateReferralCode(customerId);
      const list = await referralSvc.listReferralsForCustomer(customerId);
      const origin = req.headers.origin || `https://${req.headers.host}`;
      const link = `${origin}/?ref=${encodeURIComponent(code)}`;
      const converted = list.filter((r) => r.status === "converted");
      const totalRewardEarned = converted.reduce((s, r) => s + r.rewardPointsReferrer, 0);
      res.json({
        code,
        link,
        rewardPerConversion: referralSvc.REFERRAL_REWARD_REFERRER_DEFAULT,
        refereeBonus: referralSvc.REFERRAL_REWARD_REFEREE_DEFAULT,
        convertedCount: converted.length,
        totalRewardEarned,
        history: list.map((r) => ({
          id: r.id,
          status: r.status,
          refereePhone: r.refereePhone,
          refereeEmail: r.refereeEmail,
          rewardPoints: r.rewardPointsReferrer,
          convertedAt: r.convertedAt,
          createdAt: r.createdAt,
        })),
      });
    } catch (err) {
      logger.error("CustomerPortal", `referrals fetch failed: ${(err as Error).message}`);
      res.status(500).json({ error: "Kunne ikke hente verve-data" });
    }
  });

  // ===========================================================
  // Task #449 — Returer (selvbetjent) + GDPR-portal (Mine data)
  // ===========================================================

  // List kundens egne returer (alle statuser, nyeste først).
  app.get("/api/customer-portal/returns", requireCustomerSession, async (req, res) => {
    const { withdrawalRequests } = await import("@shared/schema");
    const customerId = req.session.customerId!;
    const rows = await db.select().from(withdrawalRequests)
      .where(eq(withdrawalRequests.customerId, customerId))
      .orderBy(desc(withdrawalRequests.requestedAt))
      .limit(50);

    // Slå opp ordre-nummer for visning av eksisterende returer.
    const orderIds = Array.from(new Set(rows.map((r) => r.orderId).filter(Boolean)));
    const orderMap = orderIds.length
      ? new Map((await db.select().from(orders).where(inArray(orders.id, orderIds))).map((o) => [o.id, o]))
      : new Map();

    // Hent ordrer som er kvalifisert for retur: paid, < 60 dager, og som
    // ikke allerede har en aktiv (ikke-rejected/cancelled) retur-sak.
    const cutoff = new Date(Date.now() - 60 * 86400 * 1000);
    const customerOrders = await db.select().from(orders)
      .where(and(
        eq(orders.customerId, customerId),
        gte(orders.createdAt, cutoff),
      ))
      .orderBy(desc(orders.createdAt))
      .limit(20);
    const blockedOrderIds = new Set(
      rows.filter((r) => r.status !== "rejected" && r.status !== "cancelled").map((r) => r.orderId),
    );
    const eligibleOrderRows = customerOrders.filter((o) =>
      !blockedOrderIds.has(o.id)
      && (o.paymentStatus === "paid" || o.paymentStatus === "captured" || o.status === "completed"),
    );
    // Hent linjevarer for de kvalifiserte ordrene.
    const eligibleOrderIds = eligibleOrderRows.map((o) => o.id);
    const itemsByOrder = new Map<string, Array<{ id: string; productName: string; quantity: number; unitPrice: number; sku: string | null }>>();
    if (eligibleOrderIds.length > 0) {
      const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, eligibleOrderIds));
      for (const it of items) {
        const arr = itemsByOrder.get(it.orderId) ?? [];
        arr.push({
          id: it.id,
          productName: it.productName,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          sku: it.sku,
        });
        itemsByOrder.set(it.orderId, arr);
      }
    }

    return res.json({
      returns: rows.map((r) => {
        const o = orderMap.get(r.orderId);
        return {
          id: r.id,
          orderId: r.orderId,
          orderRef: o?.wooOrderId ?? r.orderId.slice(0, 8),
          status: r.status,
          requestedAt: r.requestedAt,
          reason: r.reason,
          lineSelections: r.lineSelections ?? [],
          proposedRefundAmount: r.proposedRefundAmount,
          refundAmount: r.refundAmount,
          refundedAt: r.refundedAt,
          trackingNumber: r.trackingNumber,
          trackingUrl: r.trackingNumber && r.carrier
            ? (r.carrier === "bring"
              ? `https://tracking.bring.no/tracking/${encodeURIComponent(r.trackingNumber)}`
              : `https://sporing.posten.no/sporing?KOLLINUMMER=${encodeURIComponent(r.trackingNumber)}`)
            : null,
          shippingLabelUrl: r.shippingLabelUrl,
          carrier: r.carrier,
          carrierState: r.carrierState,
          adminNote: r.adminNote,
        };
      }),
      eligibleOrders: eligibleOrderRows.map((o) => ({
        id: o.id,
        wooOrderId: o.wooOrderId,
        createdAt: o.createdAt,
        orderValue: o.orderValue,
        productName: o.productName,
        items: itemsByOrder.get(o.id) ?? [],
      })),
    });
  });

  // Opprett ny retur. Tar imot ordreId + linjevalg + grunn.
  // Bestiller fraktlapp via PostNord/Bring (Task #611). Faller tilbake
  // til carrierState='label_failed' uten å blokkere returen hvis API-et
  // er nede — admin kan retrye via /api/admin/withdrawals/:id/retry-label.
  const createReturnSchema = z.object({
    orderId: z.string().min(1),
    lineSelections: z.array(z.object({
      orderItemId: z.string().min(1),
      quantity: z.number().int().min(1).max(100),
    })).min(1, "Du må velge minst én vare"),
    reason: z.string().max(2000).optional(),
    customerPhotoPath: z.string().max(500).optional(),
  });
  app.post("/api/customer-portal/returns", requireCustomerSession, async (req, res) => {
    const parsed = createReturnSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig forespørsel", details: parsed.error.format() });
    }
    const owned = await loadOwnedOrder(req, parsed.data.orderId);
    if (!owned.ok) return res.status(owned.status).json({ error: owned.error });

    // Task #2221 — server-side validering av opplastet kundebilde.
    // Magic bytes (JPEG/PNG/WebP), maks 5 MB, og Sharp må kunne dekode.
    // Ugyldige objekter slettes fra storage og vi returnerer 400.
    if (parsed.data.customerPhotoPath) {
      const { validatePersistedImage } = await import("../services/image-upload-validator");
      const imgResult = await validatePersistedImage(parsed.data.customerPhotoPath);
      if (!imgResult.ok) {
        return res.status(400).json({ error: "invalid_photo", message: imgResult.message });
      }
    }

    const { withdrawalRequests, termsVersions, customerDocuments } = await import("@shared/schema");

    // Idempotent — én aktiv retur per ordre.
    const [existing] = await db.select().from(withdrawalRequests)
      .where(and(
        eq(withdrawalRequests.orderId, owned.order.id),
        inArray(withdrawalRequests.status, ["pending", "approved", "in_transit", "received", "refunded"]),
      ))
      .limit(1);
    if (existing) {
      return res.status(409).json({ error: "Du har allerede en aktiv retur på denne ordren", id: existing.id });
    }

    // Beregn foreslått refusjon basert på valgte linjer.
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, owned.order.id));
    const itemMap = new Map(items.map((it) => [it.id, it]));
    let proposedRefund = 0;
    for (const sel of parsed.data.lineSelections) {
      const it = itemMap.get(sel.orderItemId);
      if (!it) {
        return res.status(400).json({ error: `Ukjent varelinje: ${sel.orderItemId}` });
      }
      if (sel.quantity > it.quantity) {
        return res.status(400).json({ error: `Du kan ikke returnere flere enn ${it.quantity} av ${it.productName}` });
      }
      proposedRefund += (it.unitPrice ?? 0) * sel.quantity;
    }

    const [terms] = await db.select().from(termsVersions)
      .where(eq(termsVersions.kind, "withdrawal"))
      .orderBy(desc(termsVersions.effectiveAt)).limit(1);

    // Pre-insert returrad — vi vil at returen skal eksistere selv om
    // fraktselskapet er nede. Label/tracking fylles inn rett etter ved
    // suksess; ellers settes carrierState='label_failed' og admin kan
    // retrye fra Returbehandling.
    const { shippingService, getDefaultCarrier, orderAddressToShippingAddress } = await import("../services/shipping");
    // Task #1971 — bruk lager-spesifikk mottaks-adresse for retur så
    // pakken havner hos riktig 3PL/lager når flere finnes.
    const { getShipFromAddressForWarehouse } = await import("../services/warehouse-router");
    const { buildParcelForItems } = await import("../services/shipping/parcel");
    const { ShippingError } = await import("../services/shipping/types");

    const [created] = await db.insert(withdrawalRequests).values({
      orderId: owned.order.id,
      frontId: owned.order.frontId ?? null,
      customerId: owned.customer.id,
      reason: parsed.data.reason ?? null,
      status: "pending",
      lineSelections: parsed.data.lineSelections,
      customerPhotoPath: parsed.data.customerPhotoPath ?? null,
      proposedRefundAmount: proposedRefund,
      carrier: getDefaultCarrier(),
      carrierState: "label_pending",
      carrierUpdatedAt: new Date(),
      termsVersionId: terms?.id ?? null,
    }).returning();

    const carrier = getDefaultCarrier();
    let trackingNumber: string | null = null;
    let trackingUrl: string | null = null;
    let labelError: string | null = null;
    // Task #616 — vi sender returlapp-e-posten først etter at vi har bekreftet
    // at carrieren returnerte en gyldig label (eller stub i lokal-modus).
    let labelEmailPayload: {
      carrier: string;
      trackingNumber: string;
      trackingUrl: string;
      labelUrl: string;
      labelId: string;
      isStub: boolean;
    } | null = null;
    const toAddress = orderAddressToShippingAddress(owned.order);
    if (!toAddress) {
      labelError = "Ordren mangler leveringsadresse — fraktlapp kan ikke bestilles automatisk.";
      await db.update(withdrawalRequests)
        .set({ carrierState: "label_failed", carrierUpdatedAt: new Date(), adminNote: labelError })
        .where(eq(withdrawalRequests.id, created.id));
      logger.warn("CustomerPortal", "return label skipped — missing address", { returnId: created.id, orderId: owned.order.id });
    } else {
      try {
        const aggregated = await buildParcelForItems(parsed.data.lineSelections.map((sel) => {
          const it = itemMap.get(sel.orderItemId);
          return {
            productId: it?.productId ?? null,
            productSlug: it?.productSlug ?? null,
            quantity: sel.quantity,
            description: it?.productName ?? null,
          };
        }));
        const label = await shippingService.createLabel({
          carrier,
          fromAddress: toAddress, // kunden er avsender ved retur
          toAddress: await getShipFromAddressForWarehouse(owned.order.warehouseId ?? null), // lager er mottaker
          parcel: { ...aggregated.parcel, description: aggregated.parcel.description ?? "Retur" },
          reference: `ret-${created.id}`,
          serviceCode: aggregated.serviceCode ?? undefined,
          isReturn: true,
        });
        trackingNumber = label.trackingNumber;
        trackingUrl = label.trackingUrl;
        if (aggregated.itemsMissingWeight > 0) {
          logger.warn("CustomerPortal", "return label brukte fallback-vekt for noen produkter", {
            returnId: created.id, itemsMissingWeight: aggregated.itemsMissingWeight, weightGrams: aggregated.parcel.weightGrams,
          });
        }
        await db.update(withdrawalRequests).set({
          shippingLabelId: label.labelId,
          shippingLabelUrl: label.labelUrl,
          trackingNumber: label.trackingNumber,
          carrier: label.carrier,
          carrierState: label.isStub ? "label_issued_stub" : "label_issued",
          carrierUpdatedAt: new Date(),
        }).where(eq(withdrawalRequests.id, created.id));
        labelEmailPayload = {
          carrier: label.carrier,
          trackingNumber: label.trackingNumber,
          trackingUrl: label.trackingUrl,
          labelUrl: label.labelUrl,
          labelId: label.labelId,
          isStub: label.isStub,
        };
      } catch (err: unknown) {
        const isShipping = err instanceof ShippingError;
        const code = isShipping ? err.code : "unknown";
        labelError = isShipping
          ? "Vi klarte ikke å bestille fraktlapp akkurat nå. Vi prøver igjen, eller du kan kontakte oss."
          : "Uventet feil ved bestilling av fraktlapp.";
        await db.update(withdrawalRequests).set({
          carrierState: "label_failed",
          carrierUpdatedAt: new Date(),
        }).where(eq(withdrawalRequests.id, created.id));
        logger.error("CustomerPortal", "return label failed", { returnId: created.id, code, error: String(err) });
      }
    }

    // Bekreftelse til kunden via outbox (samme dispatcher som angre-flyt).
    try {
      const { sendOrderEmail } = await import("../services/email/dispatcher");
      const trackingSection = trackingNumber
        ? `<div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #C9A432;border-radius:8px;padding:16px 20px;margin:0 0 20px"><p style="color:#1C1C1C;margin:0 0 6px;font-size:13px;font-weight:600">Returforsendelse</p><p style="color:#666;font-size:12px;line-height:1.7;margin:0 0 6px">Sporings-nummer: <span style="font-family:monospace">${trackingNumber}</span></p>${trackingUrl ? `<p style="margin:0"><a href="${trackingUrl}" style="color:#C9A432;font-size:12px">Spor returen din</a></p>` : ""}</div>`
        : "";
      await sendOrderEmail({
        kind: "withdrawal_received",
        orderId: owned.order.id,
        variables: {
          trackingNumber: trackingNumber ?? "",
          trackingUrl: trackingUrl ?? "",
          trackingSection,
        },
      });
    } catch (err) {
      logger.error("CustomerPortal", "return confirmation email failed", { returnId: created.id, error: String(err) });
    }

    // Task #616 — separat e-post med returlapp + tracking når carrieren
    // faktisk leverte en label. Dispatcher er idempotent på (orderId, kind),
    // så en eventuell retry-flyt fra admin treffer ikke samme rad to ganger.
    if (labelEmailPayload) {
      try {
        const { sendOrderEmail } = await import("../services/email/dispatcher");
        const { fetchLabelPdfBytes, carrierDisplayName, shippingLabelFilename } =
          await import("../services/email/shipping-label-attachment");
        const pdfBytes = await fetchLabelPdfBytes(labelEmailPayload.labelUrl);
        await sendOrderEmail({
          kind: "return_label_ready",
          orderId: owned.order.id,
          variables: {
            trackingNumber: labelEmailPayload.trackingNumber,
            trackingUrl: labelEmailPayload.trackingUrl,
            carrierName: carrierDisplayName(labelEmailPayload.carrier),
          },
          attachments: pdfBytes
            ? [{
                kind: "shipping_label",
                pdf: pdfBytes,
                filename: shippingLabelFilename({
                  trackingNumber: labelEmailPayload.trackingNumber,
                  prefix: "returlapp",
                }),
                metadata: {
                  carrier: labelEmailPayload.carrier,
                  trackingNumber: labelEmailPayload.trackingNumber,
                  labelId: labelEmailPayload.labelId,
                  isStub: labelEmailPayload.isStub,
                  returnRequestId: created.id,
                },
              }]
            : undefined,
        });
      } catch (err) {
        logger.warn("CustomerPortal", "return label notification failed", {
          returnId: created.id, error: String(err),
        });
      }

      // Task #629 — varsle også via SMS med kort sporings-lenke for retur.
      // Idempotent på (orderId, kind), respekterer kundens transactional/
      // marketing-samtykke, og kaster aldri ut av retur-flyten.
      try {
        const { sendOrderSms } = await import("../services/sms/dispatcher");
        const { carrierDisplayName } = await import("../services/email/shipping-label-attachment");
        await sendOrderSms({
          kind: "return_label_ready_sms",
          orderId: owned.order.id,
          variables: {
            carrierName: carrierDisplayName(labelEmailPayload.carrier),
            // Task #633 — eksponér rå carrier-id og tracking-nummer slik at
            // admin-redigerte SMS-maler kan bruke `{{carrier}}`/
            // `{{trackingNumber}}`-plassholderne uten å falle tilbake til rå
            // `{{var}}`-tekst i utsendelsen.
            carrier: labelEmailPayload.carrier,
            trackingNumber: labelEmailPayload.trackingNumber ?? "",
            trackingUrl: labelEmailPayload.trackingUrl ?? "",
          },
        });
      } catch (smsErr) {
        logger.warn("CustomerPortal", "return label sms notification failed", {
          returnId: created.id, error: String(smsErr),
        });
      }
    }

    // Task #2004 (RR-2) — auto-decision-motor kjøres umiddelbart etter
    // insert. Best-effort: hvis motoren feiler logger vi, men returnerer
    // fortsatt 200 så kunden får bekreftelse — saken havner i 'pending'
    // og en agent plukker den opp.
    let postDecisionStatus = created.status;
    try {
      const { evaluateAndPersist } = await import("../services/return-auto-decision");
      const r = await evaluateAndPersist(created.id, { triggeredBy: "submit" });
      if (r) {
        const [reread] = await db.select({ status: withdrawalRequests.status })
          .from(withdrawalRequests)
          .where(eq(withdrawalRequests.id, created.id))
          .limit(1);
        if (reread) postDecisionStatus = reread.status;
      }
    } catch (err) {
      logger.warn("CustomerPortal", "RR-2 auto-decision feilet — sak forblir pending", {
        withdrawalRequestId: created.id, error: String(err),
      });
    }

    return res.json({
      id: created.id,
      status: postDecisionStatus,
      requestedAt: created.requestedAt,
      trackingNumber,
      trackingUrl,
      proposedRefundAmount: proposedRefund,
      labelError,
    });
  });

  // ---------- GDPR / Mine data ----------

  // List kundens egne DSAR-saker.
  app.get("/api/customer-portal/dsar", requireCustomerSession, async (req, res) => {
    const { dsarRequests } = await import("@shared/schema");
    const rows = await db.select().from(dsarRequests)
      .where(eq(dsarRequests.customerId, req.session.customerId!))
      .orderBy(desc(dsarRequests.requestedAt))
      .limit(50);
    return res.json({
      requests: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        status: r.status,
        requestedAt: r.requestedAt,
        slaDeadline: r.slaDeadline,
        scheduledDeleteAt: r.scheduledDeleteAt,
        completedAt: r.completedAt,
        exportDocumentId: r.exportDocumentId,
        rejectReason: r.rejectReason,
      })),
    });
  });

  // Opprett ny DSAR — type 'export' eller 'delete'.
  const createDsarSchema = z.object({
    kind: z.enum(["export", "delete"]),
  });
  app.post("/api/customer-portal/dsar", requireCustomerSession, async (req, res) => {
    const parsed = createDsarSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "Ugyldig forespørsel" });

    const [customer] = await db.select().from(customers).where(eq(customers.id, req.session.customerId!)).limit(1);
    if (!customer) return res.status(401).json({ error: "Konto finnes ikke" });

    const { dsarRequests } = await import("@shared/schema");

    // Idempotent — kunden kan ha kun én pending sak per type om gangen.
    const [existing] = await db.select().from(dsarRequests)
      .where(and(
        eq(dsarRequests.customerId, customer.id),
        eq(dsarRequests.kind, parsed.data.kind),
        inArray(dsarRequests.status, ["pending", "in_progress"]),
      ))
      .limit(1);
    if (existing) {
      return res.status(409).json({ error: "Du har allerede en aktiv forespørsel av denne typen", id: existing.id });
    }

    const now = Date.now();
    const slaDeadline = new Date(now + 30 * 24 * 60 * 60 * 1000);
    const [created] = await db.insert(dsarRequests).values({
      customerId: customer.id,
      email: customer.email,
      phone: customer.phone,
      kind: parsed.data.kind,
      status: "pending",
      slaDeadline,
      scheduledDeleteAt: parsed.data.kind === "delete" ? slaDeadline : null,
    }).returning();

    // Bekreftelse til kunden.
    try {
      if (customer.email) {
        await sendCustomerPortalEmail({
          to: customer.email,
          subject: parsed.data.kind === "export"
            ? "Vi har mottatt din forespørsel om data-eksport"
            : "Vi har mottatt din forespørsel om sletting",
          html: parsed.data.kind === "export"
            ? `<p>Hei!</p><p>Vi har registrert din forespørsel om eksport av personopplysninger. Du får filen klar innen 30 dager, normalt mye raskere.</p><p>Hilsen Ditt Produkt</p>`
            : `<p>Hei!</p><p>Vi har registrert din forespørsel om å slette kontoen din. Etter 30 dager (${slaDeadline.toLocaleDateString("nb-NO")}) anonymiseres alle dine personopplysninger. Du kan trekke tilbake forespørselen når som helst i denne perioden ved å logge inn på Min side.</p><p>Hilsen Ditt Produkt</p>`,
        });
      }
    } catch (err) {
      logger.error("CustomerPortal", "DSAR confirmation email failed", { dsarId: created.id, error: String(err) });
    }

    return res.json({
      id: created.id,
      kind: created.kind,
      status: created.status,
      requestedAt: created.requestedAt,
      slaDeadline: created.slaDeadline,
    });
  });

  // Trekk tilbake DSAR (kunden ombestemmer seg, f.eks. innen 30-dagers
  // angre-vinduet for sletting).
  app.delete("/api/customer-portal/dsar/:id", requireCustomerSession, async (req, res) => {
    const { dsarRequests } = await import("@shared/schema");
    const [row] = await db.select().from(dsarRequests).where(eq(dsarRequests.id, req.params.id)).limit(1);
    if (!row || row.customerId !== req.session.customerId) {
      return res.status(404).json({ error: "Forespørselen finnes ikke" });
    }
    if (row.status === "completed") {
      return res.status(400).json({ error: "Forespørselen er allerede ferdigbehandlet og kan ikke trekkes tilbake" });
    }
    const [updated] = await db.update(dsarRequests)
      .set({ status: "cancelled", updatedAt: new Date(), processedBy: "customer" })
      .where(eq(dsarRequests.id, row.id))
      .returning();
    return res.json({ id: updated.id, status: updated.status });
  });

  // Task #2865 — Last ned ferdig generert eksport-pakke (ZIP). Kunden
  // får en 7-dagers signed URL mot object-storage, generert on-demand så
  // den ikke ligger og slenger i DB. Hvis selve objektet er utløpt
  // (>30 d) returnerer vi 410 Gone — kunden må sende ny eksport-request.
  app.get("/api/customer-portal/dsar/:id/download", requireCustomerSession, async (req, res) => {
    const { dsarRequests } = await import("@shared/schema");
    const [row] = await db.select().from(dsarRequests).where(eq(dsarRequests.id, req.params.id)).limit(1);
    if (!row || row.customerId !== req.session.customerId) {
      return res.status(404).json({ error: "Forespørselen finnes ikke" });
    }
    if (row.kind !== "export" || row.status !== "completed" || !row.exportObjectPath) {
      return res.status(400).json({ error: "Eksport ikke klar" });
    }
    if (row.exportExpiresAt && new Date(row.exportExpiresAt).getTime() < Date.now()) {
      return res.status(410).json({ error: "Eksport-pakken er utløpt. Send en ny forespørsel." });
    }
    const { signDownloadUrl } = await import("../services/gdpr/export-worker");
    const url = await signDownloadUrl(row.exportObjectPath);
    if (!url) return res.status(503).json({ error: "Klarte ikke å generere nedlastings-lenke. Prøv igjen om et øyeblikk." });
    return res.json({
      downloadUrl: url,
      expiresAt: row.exportExpiresAt,
      kind: "zip",
    });
  });

  // Task #449 — kunde-side opplasting av bilde til retur (defekt-bevis).
  // Returnerer en signert PUT-URL kunden kan laste opp filen direkte til,
  // sammen med objektstien som senere sendes med POST /returns
  // (`customerPhotoPath`). Lasting opp via signed URL gjør at vi ikke
  // proxer binær-data gjennom Express.
  app.post("/api/customer-portal/uploads/return-photo", requireCustomerSession, async (req, res) => {
    try {
      const { ObjectStorageService, uploadRequiredHeadersFor } = await import(
        "../replit_integrations/object_storage/objectStorage"
      );
      const svc = new ObjectStorageService();
      const uploadURL = await svc.getObjectEntityUploadURL("returns_portal");
      const objectPath = svc.normalizeObjectEntityPath(uploadURL);
      // Task #2230 — Klienten må sende `x-goog-meta-source` ved PUT for
      // at GCS skal lagre kilden i `metadata.source` (signed extension
      // headers binder verdien til signaturen).
      res.json({
        uploadURL,
        objectPath,
        requiredHeaders: uploadRequiredHeadersFor("returns_portal"),
      });
    } catch (err) {
      logger.error("CustomerPortal", "return photo upload-url failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke generere opplastings-URL" });
    }
  });
}

function firstNameFor(customer: typeof customers.$inferSelect): string {
  return customer.firstName || "kunde";
}

function sendActionConfirmations(
  customer: typeof customers.$inferSelect,
  templateType:
    | "subscription_date_changed"
    | "subscription_skip_next"
    | "subscription_paused"
    | "subscription_resumed"
    | "subscription_cancelled"
    | "subscription_swapped"
    | "customer_address_changed",
  variables: Record<string, string>,
) {
  if (customer.email) {
    sendCustomerPortalEmail({
      to: customer.email,
      templateType,
      variables,
    }).catch((err) =>
      logger.error("CustomerPortal", "Confirmation email failed", {
        type: templateType,
        error: String(err),
      }),
    );
  }
  if (customer.phone) {
    const smsMessage = buildSmsMessageFor(templateType, variables);
    if (smsMessage) {
      sendCustomerPortalActionSMS(customer.phone, smsMessage, templateType).catch((err) =>
        logger.error("CustomerPortal", "Confirmation SMS failed", {
          type: templateType,
          error: String(err),
        }),
      );
    }
  }
}

function buildSmsMessageFor(
  type:
    | "subscription_date_changed"
    | "subscription_skip_next"
    | "subscription_paused"
    | "subscription_resumed"
    | "subscription_cancelled"
    | "subscription_swapped"
    | "customer_address_changed",
  v: Record<string, string>,
): string | null {
  const firstName = v.firstName || "kunde";
  switch (type) {
    case "subscription_date_changed":
      return `Hei ${firstName}! Neste leveranse er flyttet til ${v.newDate}. — Ditt Produkt`;
    case "subscription_skip_next":
      return `Hei ${firstName}! Vi hopper over neste leveranse. Neste blir ${v.newDate}. — Ditt Produkt`;
    case "subscription_paused":
      return `Hei ${firstName}! Abonnementet ditt er pauset. ${v.untilLine} — Ditt Produkt`;
    case "subscription_resumed":
      return `Hei ${firstName}! Abonnementet ditt er aktivt igjen. Neste leveranse: ${v.newDate}. — Ditt Produkt`;
    case "subscription_cancelled":
      return `Hei ${firstName}! Vi har registrert din oppsigelse. ${v.endingLine} — Ditt Produkt`;
    case "subscription_swapped":
      return `Hei ${firstName}! Du har byttet til ${v.newPlanName}. Neste leveranse: ${v.newDate}. — Ditt Produkt`;
    case "customer_address_changed":
      return `Hei ${firstName}! Vi har oppdatert leveringsadressen din til ${v.fullAddress}. — Ditt Produkt`;
    default:
      return null;
  }
}
