import { Request, Response, NextFunction } from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { users, tenantSubscriptions, tenantPlans } from "@shared/schema";
import { eq, and, sql } from "drizzle-orm";
import { type UserRole, type Section, hasSection, canDelete as canDeleteRole } from "@shared/permissions";
import { logger } from "./logger";
import { randomBytes } from "crypto";

const SESSION_SECRET = process.env.SESSION_SECRET;
const TIMING_SAFE_DUMMY_HASH = bcrypt.hashSync("timing_safe_dummy_value", 12);

declare module "express-session" {
  interface SessionData {
    userId: string;
    isAdmin: boolean;
    role: string;
    // Hvilken front admin-brukeren er bundet til. NULL/undefined = global
    // (typisk superadmin). Sjekkes på faktura-/betalings-endepunkter for å
    // hindre kryss-front-tilgang.
    frontId: string | null;
    // Task #2286 — Per-bruker ekstra permission-flagg (f.eks. "audit:read").
    // Settes ved login og brukes av `requireAuditAccess` for å avgjøre om
    // aktivitetsloggen skal vises uredigert eller med PII-maskering.
    extraPermissions: string[];
    portalUserId: string;
    portalModules: string[];
    partnerId: string;
    partnerUtmSources: string[];
    // Customer portal session (separate cookie + store, isolated from admin/partner).
    customerId: string;
    customerPhone: string;
    // Task #2453 — Storefront B2B-portal-sesjon (egen cookie + tabell, kun
    // mounted på /api/storefront/b2b). Holder hvilken bedriftskonto den
    // innloggede kunden representerer akkurat nå (kunden kan tilhøre flere).
    b2bCustomerId: string;
    b2bBusinessAccountId: string;
    // Task #2492 — Vendor-portal-sesjon (egen cookie + tabell, mountet på
    // /api/vendor). Isolert fra admin/customer/partner.
    vendorUserId: string;
    vendorId: string;
    vendorRole: string;
    // Task #2695 — Pending 2FA-steg-opp etter SSO-pålogging. Settes av
    // /api/auth/sso/callback når IdP-konfigurasjonen har force2fa=true:
    // i stedet for å sette session.isAdmin/userId direkte holder vi
    // alle attributtene her til brukeren har bekreftet TOTP-koden via
    // /api/auth/sso/2fa/verify. Rensker når step-up fullføres, avbrytes
    // eller utløper.
    pendingSso?: {
      userId: string;
      role: string;
      frontId: string | null;
      extraPermissions: string[];
      maxSessionMs: number | null;
      returnPath: string;
      configId: string;
      provider: string | null;
      createdAt: number;
      expiresAt: number;
      wasCreated: boolean;
    };
  }
}

export function setupAuth(app: any) {
  if (!SESSION_SECRET) {
    logger.warn("Auth", "SESSION_SECRET not set. Using a random secret. Sessions will be invalidated on restart.");
  }
  
  app.set("trust proxy", 1);
  
  const PgStore = connectPgSimple(session);
  
  const isProduction = process.env.NODE_ENV === "production";
  const adminSession = session({
    name: isProduction ? "__Host-sid" : "sid",
    secret: SESSION_SECRET || randomBytes(32).toString("hex"),
    resave: false,
    saveUninitialized: false,
    store: new PgStore({
      conString: process.env.DATABASE_URL,
      createTableIfMissing: true,
      tableName: "session",
    }),
    cookie: {
      secure: isProduction,
      httpOnly: true,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    }
  });

  // Skip the admin/global session entirely for customer-portal AND
  // partner-portal paths so its res.end wrapper doesn't overwrite the
  // isolated Set-Cookie headers those subsystems emit.
  // Both run their own isolated session middleware (see
  // setupCustomerPortalSession / setupPartnerPortalSession below).
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith("/api/customer-portal")) return next();
    if (req.path.startsWith("/api/partner")) return next();
    // Task #2453 — Storefront B2B-portal har egen isolert sesjon på
    // /api/storefront/b2b. Skipp den globale admin-sesjonen så res.end-
    // wrappen ikke overskriver den dedikerte Set-Cookie-headeren.
    if (req.path.startsWith("/api/storefront/b2b")) return next();
    return adminSession(req, res, next);
  });
}

// Task #2453 — Storefront B2B-portal-sesjon. Egen isolert cookie + PgStore-
// tabell, mountet KUN på /api/storefront/b2b. Holder hvilken bedriftskonto
// den innloggede kunden representerer akkurat nå (en kunde kan tilhøre
// flere business_accounts via business_users).
export function setupStorefrontB2bSession(app: any) {
  const PgStore = connectPgSimple(session);
  const isProduction = process.env.NODE_ENV === "production";
  app.use(
    "/api/storefront/b2b",
    session({
      name: isProduction ? "__Secure-b2bsid" : "b2bsid",
      secret: SESSION_SECRET || randomBytes(32).toString("hex"),
      resave: false,
      saveUninitialized: false,
      store: new PgStore({
        conString: process.env.DATABASE_URL,
        createTableIfMissing: true,
        tableName: "b2b_storefront_session",
      }),
      cookie: {
        secure: isProduction,
        httpOnly: true,
        sameSite: "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000,
        path: "/api/storefront/b2b",
      },
    }),
  );
}

// Task #2492 — Vendor-portal-sesjon. Isolert fra admin/customer/partner;
// mountes kun på `/api/vendor`. Egen cookie + PgStore-tabell.
export function setupVendorPortalSession(app: any) {
  const PgStore = connectPgSimple(session);
  const isProduction = process.env.NODE_ENV === "production";
  app.use(
    "/api/vendor",
    session({
      name: isProduction ? "__Secure-vendorsid" : "vendorsid",
      secret: SESSION_SECRET || randomBytes(32).toString("hex"),
      resave: false,
      saveUninitialized: false,
      store: new PgStore({
        conString: process.env.DATABASE_URL,
        createTableIfMissing: true,
        tableName: "vendor_session",
      }),
      cookie: {
        secure: isProduction,
        httpOnly: true,
        sameSite: "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000,
        path: "/api/vendor",
      },
    }),
  );
}

// Task #558 — Partner-portalen er ment å deployes på egen subdomene
// (f.eks. `partner.vitapura.no`) mens admin-API-et lever på en annen
// subdomene (f.eks. `admin.vitapura.no`). Den globale admin-cookien
// (`__Host-sid`) er låst til admin-vertsnavnet (`__Host-`-prefiksen
// forbyr `Domain`), så den kan ikke deles mellom subdomenene.
//
// Denne funksjonen monterer en _isolert_ partner-sesjon på
// `/api/partner` som:
//   - Bruker eget cookie-navn (`__Secure-psid` i prod, `psid` i dev) så
//     `__Host-` ikke begrenser den til ett vertsnavn.
//   - Setter `Domain=` fra `PARTNER_COOKIE_DOMAIN` (typisk
//     `.vitapura.no`) slik at cookien deles mellom admin- og partner-
//     subdomenet.
//   - Kan overstyre `SameSite` via `PARTNER_COOKIE_SAMESITE` for
//     deployment-scenarier hvor partner-portalen ligger på et helt
//     annet apex-domene enn API-et (krever `none` + `Secure`).
//   - Lagrer i egen PgStore-tabell (`partner_session`) så admin- og
//     partner-sesjoner ikke kan rote sammen visitor-IDer eller TTL.
// Task #954 — Eksponert som ren funksjon slik at både prod-grenen
// (`__Secure-psid` + `secure: true`) og dev-grenen (`psid`) er testbar
// uten å boote en HTTPS-server. `setupPartnerPortalSession` bruker den
// som single-source-of-truth.
export interface PartnerCookieConfig {
  name: string;
  cookie: {
    secure: boolean;
    httpOnly: true;
    sameSite: "lax" | "strict" | "none";
    maxAge: number;
    path: "/api/partner";
    domain?: string;
  };
}

export function partnerCookieConfig(env: NodeJS.ProcessEnv = process.env): PartnerCookieConfig {
  const isProduction = env.NODE_ENV === "production";
  const domain = env.PARTNER_COOKIE_DOMAIN || undefined;
  const sameSiteRaw = (env.PARTNER_COOKIE_SAMESITE || "lax").toLowerCase();
  const sameSite: "lax" | "strict" | "none" =
    sameSiteRaw === "none" || sameSiteRaw === "strict" ? sameSiteRaw : "lax";
  return {
    name: isProduction ? "__Secure-psid" : "psid",
    cookie: {
      secure: isProduction,
      httpOnly: true,
      sameSite,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/api/partner",
      ...(domain ? { domain } : {}),
    },
  };
}

export function setupPartnerPortalSession(app: any) {
  const PgStore = connectPgSimple(session);
  const cfg = partnerCookieConfig();
  app.use(
    "/api/partner",
    session({
      name: cfg.name,
      secret: SESSION_SECRET || randomBytes(32).toString("hex"),
      resave: false,
      saveUninitialized: false,
      store: new PgStore({
        conString: process.env.DATABASE_URL,
        createTableIfMissing: true,
        tableName: "partner_session",
      }),
      cookie: cfg.cookie,
    }),
  );
}

// Customer-portal session is fully isolated from the admin/partner session: it
// uses its own cookie name, its own PgStore table and is mounted *only* on the
// `/api/customer-portal` path. This means a logged-in admin viewing the public
// site cannot accidentally have their admin session promoted to a customer
// session (and vice-versa). Both cookies can coexist in the same browser.
export function setupCustomerPortalSession(app: any) {
  const PgStore = connectPgSimple(session);
  const isProduction = process.env.NODE_ENV === "production";

  // NOTE: cookie name intentionally does NOT use the `__Host-` prefix because
  // browsers require `Path=/` for `__Host-` cookies and we scope this cookie
  // to `/api/customer-portal` for isolation. We use `__Secure-` in production
  // (requires Secure flag, which we set) to still get most of the hardening.
  app.use(
    "/api/customer-portal",
    session({
      name: isProduction ? "__Secure-csid" : "csid",
      secret: SESSION_SECRET || randomBytes(32).toString("hex"),
      resave: false,
      saveUninitialized: false,
      store: new PgStore({
        conString: process.env.DATABASE_URL,
        createTableIfMissing: true,
        tableName: "customer_session",
      }),
      cookie: {
        secure: isProduction,
        httpOnly: true,
        sameSite: "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days — customers don't log in often
        path: "/api/customer-portal",
      },
    }),
  );
}

export async function seedSuperAdmin() {
  const adminEmail = process.env.ADMIN_USERNAME;
  const adminPassword = process.env.ADMIN_PASSWORD;
  
  if (!adminEmail || !adminPassword) {
    logger.warn("Auth", "ADMIN_USERNAME or ADMIN_PASSWORD not set, skipping superadmin seed");
    return;
  }
  
  try {
    const existing = await db.select().from(users).where(eq(users.email, adminEmail)).limit(1);
    
    if (existing.length === 0) {
      const hashedPassword = await bcrypt.hash(adminPassword, 12);
      await db.insert(users).values({
        username: adminEmail,
        email: adminEmail,
        password: hashedPassword,
        role: "superadmin",
        displayName: "Super Admin",
        active: true,
      });
      logger.info("Auth", `Superadmin created: ${adminEmail}`);
    } else {
      const hashedPassword = await bcrypt.hash(adminPassword, 12);
      const updates: Record<string, any> = { password: hashedPassword };
      if (existing[0].role !== "superadmin") updates.role = "superadmin";
      await db.update(users).set(updates).where(eq(users.id, existing[0].id));
      logger.info("Auth", `Superadmin synced: ${adminEmail}`);
    }
  } catch (error) {
    logger.error("Auth", "Error seeding superadmin", { error: error instanceof Error ? error.message : String(error) });
  }
}

export async function seedAdminKaisa() {
  const kaisaEmail = "kaisa@hefnerholdings.com";
  const kaisaPassword = process.env.KAISA_ADMIN_PASSWORD;

  if (!kaisaPassword) {
    logger.warn("Auth", "KAISA_ADMIN_PASSWORD not set, skipping Kaisa admin seed");
    return;
  }

  try {
    const existing = await db.select().from(users).where(eq(users.email, kaisaEmail)).limit(1);

    if (existing.length === 0) {
      const hashedPassword = await bcrypt.hash(kaisaPassword, 12);
      await db.insert(users).values({
        username: kaisaEmail,
        email: kaisaEmail,
        password: hashedPassword,
        role: "admin",
        displayName: "Kaisa",
        active: true,
      });
      logger.info("Auth", `Admin created: ${kaisaEmail}`);
    } else {
      const hashedPassword = await bcrypt.hash(kaisaPassword, 12);
      const updates: Record<string, any> = { password: hashedPassword };
      if (existing[0].role !== "admin" && existing[0].role !== "superadmin") updates.role = "admin";
      await db.update(users).set(updates).where(eq(users.id, existing[0].id));
      logger.info("Auth", `Admin Kaisa synced: ${kaisaEmail}`);
    }
  } catch (error) {
    logger.error("Auth", "Error seeding admin Kaisa", { error: error instanceof Error ? error.message : String(error) });
  }
}

export async function adminLogin(req: Request, res: Response) {
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: "Brukernavn og passord er påkrevd" });
  }
  
  try {
    const [user] = await db.select().from(users).where(
      and(
        eq(users.email, username),
        eq(users.active, true)
      )
    ).limit(1);
    
    if (!user) {
      await bcrypt.compare(password, TIMING_SAFE_DUMMY_HASH);
      return res.status(401).json({ error: "Feil brukernavn eller passord" });
    }
    
    const passwordValid = await bcrypt.compare(password, user.password);
    
    if (!passwordValid) {
      return res.status(401).json({ error: "Feil brukernavn eller passord" });
    }
    
    const oldSession = req.session;
    req.session.regenerate((err) => {
      if (err) {
        logger.error("Auth", "Session regeneration error", { error: err instanceof Error ? err.message : String(err) });
        return res.status(500).json({ error: "Innloggingsfeil" });
      }
      req.session.userId = user.id;
      req.session.isAdmin = true;
      req.session.role = user.role;
      req.session.frontId = user.frontId ?? null;
      req.session.extraPermissions = user.extraPermissions ?? [];
      
      db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id)).catch((err) => {
        logger.warn("Auth", "Failed to update lastLoginAt", { userId: user.id, error: err instanceof Error ? err.message : String(err) });
      });
      
      return res.json({ 
        success: true, 
        role: user.role,
        displayName: user.displayName || user.email
      });
    });
  } catch (error) {
    logger.error("Auth", "Login error", { error: error instanceof Error ? error.message : String(error) });
    return res.status(500).json({ error: "Innloggingsfeil" });
  }
}

// Task #2275 — Test-bot-login: stabil bypass for testing-skillen i ikke-prod-
// miljøer. Seeder en dedikert `test-bot@royaltan.test` superadmin om den
// mangler og logger inn uten passord. Fail-closed i produksjon (returnerer
// 404 så endepunktet er usynlig).
//
// Aktiveres KUN ved `NODE_ENV` i {"development","test"} ELLER eksplisitt
// `ENABLE_TEST_BOT_LOGIN=1`. I sistnevnte tilfelle (typisk CI/staging) MÅ
// `TEST_BOT_SECRET` settes — fall-back-secreten `local-dev` aksepteres kun
// i ren `development`/`test`. Ellers fail-closed med 404 så endepunktet
// er usynlig i prod og prod-look-alike.
export const TEST_BOT_EMAIL = "test-bot@royaltan.test";
export const TEST_BOT_DEFAULT_SECRET = "local-dev";

function isTestBotEnabled(): boolean {
  const env = process.env.NODE_ENV;
  if (env === "development" || env === "test") return true;
  return process.env.ENABLE_TEST_BOT_LOGIN === "1";
}

function resolveTestBotSecret(): string | null {
  const env = process.env.NODE_ENV;
  const explicit = process.env.TEST_BOT_SECRET;
  if (explicit && explicit.length > 0) return explicit;
  // Default-secret er kun trygg i ren dev/test der serveren ikke er
  // internett-eksponert. I alle andre miljøer kreves eksplisitt secret.
  if (env === "development" || env === "test") return TEST_BOT_DEFAULT_SECRET;
  return null;
}

export async function adminTestLogin(req: Request, res: Response) {
  if (!isTestBotEnabled()) {
    return res.status(404).json({ error: "Not found" });
  }
  const expected = resolveTestBotSecret();
  if (!expected) {
    logger.warn("Auth", "Test-bot-login aktiv uten TEST_BOT_SECRET satt — avviser");
    return res.status(503).json({ error: "TEST_BOT_SECRET må settes" });
  }
  const provided = req.header("x-test-bot-secret") || (req.body && req.body.secret);
  if (!provided || provided !== expected) {
    // Task #2277 — logg avviste secret-forsøk i audit_logs slik at brute-
    // force mot endepunktet (særlig når ENABLE_TEST_BOT_LOGIN=1 er på i
    // staging/prod-look-alike) blir synlig i ettertid. Skrives best-effort
    // — feil her skal ikke blokkere 401-responsen.
    const ip = req.ip ?? null;
    const userAgent = req.header("user-agent") ?? null;
    const reason = provided ? "invalid_secret" : "missing_secret";
    const detailsJson = JSON.stringify({ reason, userAgent });
    db.execute(sql`
      INSERT INTO audit_logs (action, entity_type, entity_id, admin_user, details, ip_address)
      VALUES (
        'admin.test_login.rejected',
        'auth',
        ${TEST_BOT_EMAIL},
        'test-bot',
        ${detailsJson}::jsonb,
        ${ip}
      )
    `).catch((err) => {
      logger.warn("Auth", "Kunne ikke skrive audit-log for avvist test-bot-login", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
    return res.status(401).json({ error: "Ugyldig test-bot-secret" });
  }
  try {
    let [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, TEST_BOT_EMAIL))
      .limit(1);
    if (!user) {
      const hashedPassword = await bcrypt.hash(
        randomBytes(16).toString("hex"),
        12,
      );
      const [created] = await db
        .insert(users)
        .values({
          username: TEST_BOT_EMAIL,
          email: TEST_BOT_EMAIL,
          password: hashedPassword,
          role: "superadmin",
          displayName: "Test Bot",
          active: true,
        })
        .returning();
      user = created;
      logger.info("Auth", `Test-bot opprettet: ${TEST_BOT_EMAIL}`);
    } else if (!user.active || user.role !== "superadmin") {
      await db
        .update(users)
        .set({ active: true, role: "superadmin" })
        .where(eq(users.id, user.id));
      user.active = true;
      user.role = "superadmin";
    }
    req.session.regenerate((err) => {
      if (err) {
        logger.error("Auth", "Test-bot session regen feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        return res.status(500).json({ error: "Kunne ikke logge inn test-bot" });
      }
      req.session.userId = user!.id;
      req.session.isAdmin = true;
      req.session.role = user!.role;
      req.session.frontId = user!.frontId ?? null;
      req.session.extraPermissions = user!.extraPermissions ?? [];
      return res.json({
        success: true,
        role: user!.role,
        displayName: user!.displayName || user!.email,
        email: user!.email,
      });
    });
  } catch (error) {
    logger.error("Auth", "Test-bot-login feilet", {
      error: error instanceof Error ? error.message : String(error),
    });
    return res.status(500).json({ error: "Kunne ikke logge inn test-bot" });
  }
}

export function adminLogout(req: Request, res: Response) {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: "Kunne ikke logge ut" });
    }
    res.json({ success: true });
  });
}

function deriveInitials(name: string | null | undefined, email: string | null | undefined): string {
  const source = (name && name.trim()) || (email ? email.split("@")[0] : "");
  if (!source) return "?";
  const parts = source.replace(/[._-]+/g, " ").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const ROLE_LABELS: Record<string, string> = {
  superadmin: "Superadmin",
  admin: "Admin",
  editor: "Redaktør",
  marketer: "Markedsfører",
  viewer: "Leser",
};

export async function getAdminMe(req: Request, res: Response) {
  if (req.session.isAdmin !== true || !req.session.userId) {
    return res.status(401).json({ error: "Ikke autorisert" });
  }
  try {
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        // Task #1668 — Per-admin UI-språk for admin-grensesnittet.
        preferredLocale: users.preferredLocale,
        // Task #1672 — Per-admin tidssone og datoformat.
        preferredTimezone: users.preferredTimezone,
        preferredDateFormat: users.preferredDateFormat,
        // Task #2389 — Sist valgte tidsrom for dashboard/rapporter.
        dashboardPeriodDays: users.dashboardPeriodDays,
        // Task #2929 — Profilbilde for admin (vises i admin-header og i
        // kunde-vendt chat-widget når agenten har overtatt samtalen).
        avatarUrl: users.avatarUrl,
        // Task #2935 — Tittel og team vises i chat-popoveren hos kunden.
        title: users.title,
        team: users.team,
        // Task #2182 — Sist aktive (proxy: siste innlogging) brukes av
        // OrbPersona til å trigge "velkommen tilbake"-tilstand.
        lastActiveAt: users.lastLoginAt,
      })
      .from(users)
      .where(eq(users.id, req.session.userId))
      .limit(1);

    if (!user) {
      // Session points at a deleted user — clear it and 401 so the client
      // re-authenticates instead of showing stale identity.
      req.session.destroy(() => {});
      return res.status(401).json({ error: "Ikke autorisert" });
    }

    const name = user.displayName || user.email;

    // Finn unlocked hubs for denne brukerens front
    let unlockedHubs: string[] = ["matrixcore"]; // Minimum fallback
    if (user.role === "superadmin") {
      unlockedHubs = ["matrixcore", "nettbutikk", "innhold", "marked", "koblinger", "prosjekter"];
    } else if (req.session.frontId) {
      const sub = await db
        .select({ planCode: tenantSubscriptions.planCode })
        .from(tenantSubscriptions)
        .where(
          and(
            eq(tenantSubscriptions.frontId, req.session.frontId),
            eq(tenantSubscriptions.status, "active")
          )
        )
        .limit(1);

      if (sub.length > 0 && sub[0].planCode) {
        const plan = await db
          .select({ limits: tenantPlans.limits })
          .from(tenantPlans)
          .where(eq(tenantPlans.code, sub[0].planCode))
          .limit(1);

        if (plan.length > 0 && plan[0].limits && (plan[0].limits as any).unlocked_hubs) {
          unlockedHubs = (plan[0].limits as any).unlocked_hubs;
        }
      }
    }

    return res.json({
      id: user.id,
      name,
      email: user.email,
      initials: deriveInitials(user.displayName, user.email),
      role: user.role,
      roleLabel: ROLE_LABELS[user.role] || user.role,
      // Aktiv front i sesjonen. Switching skjer via
      // POST /api/admin/me/active-front (Task #480).
      frontId: req.session.frontId ?? null,
      unlockedHubs,
      // Task #1668 — UI-språk-preferanse, brukes av AdminLocaleSync til
      // å adoptere lagret valg på en ny enhet.
      preferredLocale: user.preferredLocale ?? null,
      // Task #1672 — Tidssone og datoformat brukes av admin-formatters
      // for å vise lokale tidsstempler og dato-presentasjon.
      preferredTimezone: user.preferredTimezone ?? null,
      preferredDateFormat: user.preferredDateFormat ?? null,
      // Task #2389 — Lagret tidsrom for lønnsomhets-rapport / dashboard.
      dashboardPeriodDays: user.dashboardPeriodDays ?? null,
      // Task #2929 — Profilbilde-URL (typisk /objects/uploads/<uuid> med
      // public-ACL). null = ikke satt; UI faller tilbake til initialer.
      avatarUrl: user.avatarUrl ?? null,
      // Task #2935 — Tittel/team brukes både for å forhåndsfylle skjemaet i
      // `/innstillinger` og for å vise agentens kontekst i chat-popoveren.
      title: user.title ?? null,
      team: user.team ?? null,
      // Task #2182 — ISO-tidsstempel for siste kjente innlogging.
      lastActiveAt: user.lastActiveAt ? user.lastActiveAt.toISOString() : null,
    });
  } catch (error) {
    logger.error("Auth", "Failed to load admin profile", {
      userId: req.session.userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return res.status(500).json({ error: "Kunne ikke hente brukerinfo" });
  }
}

export async function checkAdminSession(req: Request, res: Response) {
  const isDev = process.env.NODE_ENV !== "production";

  if (isDev && req.session.isAdmin !== true) {
    try {
      const adminEmail = process.env.ADMIN_USERNAME;
      if (adminEmail) {
        const [admin] = await db.select().from(users).where(and(eq(users.email, adminEmail), eq(users.active, true))).limit(1);
        if (admin) {
          req.session.userId = admin.id;
          req.session.isAdmin = true;
          req.session.role = admin.role;
          req.session.frontId = admin.frontId ?? null;
          req.session.extraPermissions = admin.extraPermissions ?? [];
        }
      }
    } catch (err) {
      logger.warn("Auth", "Dev auto-login failed in checkAdminSession", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  const isAdmin = req.session.isAdmin === true;
  let displayName: string | null = null;
  if (isAdmin && req.session.userId) {
    try {
      const [user] = await db.select({ displayName: users.displayName, email: users.email }).from(users).where(eq(users.id, req.session.userId)).limit(1);
      displayName = user?.displayName || user?.email || null;
    } catch (err) {
      logger.warn("Auth", "Failed to fetch user display name", { userId: req.session.userId, error: err instanceof Error ? err.message : String(err) });
    }
  }
  res.json({ 
    isAdmin, 
    role: req.session.role || null,
    userId: req.session.userId || null,
    displayName,
  });
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.session.isAdmin === true) {
    return next();
  }

  const isDev = process.env.NODE_ENV !== "production";
  if (isDev) {
    try {
      const adminEmail = process.env.ADMIN_USERNAME;
      if (adminEmail) {
        const [admin] = await db.select().from(users).where(and(eq(users.email, adminEmail), eq(users.active, true))).limit(1);
        if (admin) {
          req.session.userId = admin.id;
          req.session.isAdmin = true;
          req.session.role = admin.role;
          req.session.frontId = admin.frontId ?? null;
          req.session.extraPermissions = admin.extraPermissions ?? [];
          return next();
        }
      }
    } catch (err) {
      logger.warn("Auth", "Dev auto-login failed in requireAdmin", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  return res.status(401).json({ error: "Ikke autorisert" });
}

// Task #2286 — Aktivitets-/audit-feeden gates på `requireAuditAccess` i stedet
// for plain `requireAdmin`. Alle innloggede admins slipper gjennom (vi ønsker
// ikke å skjule selve fanen for vanlige admins), men `req.hasAuditRead`
// avgjør om route-handleren skal returnere uredigert PII (superadmin eller
// bruker med `audit:read`-flagget) eller maskert utgave.
//
// Permission-flagget bor i `users.extra_permissions` og kan deles ut av
// superadmin (manuelt i DB inntil videre — UI-deling er ikke i scope).
export const AUDIT_READ_PERMISSION = "audit:read" as const;

export function userHasAuditRead(req: Request): boolean {
  if (req.session.isAdmin !== true) return false;
  if (req.session.role === "superadmin") return true;
  const perms = req.session.extraPermissions ?? [];
  return perms.includes(AUDIT_READ_PERMISSION);
}

export interface AuditAccessRequest extends Request {
  hasAuditRead: boolean;
}

export async function requireAuditAccess(req: Request, res: Response, next: NextFunction) {
  return requireAdmin(req, res, (err?: unknown) => {
    if (err) return next(err);
    (req as AuditAccessRequest).hasAuditRead = userHasAuditRead(req);
    return next();
  });
}

// Helper: kan innlogget admin se/endre en ressurs som tilhører `resourceFrontId`?
// Regler:
//   - Superadmin uten frontId → tilgang til alt (global)
//   - Bruker med samme frontId som ressursen → tilgang
//   - Eldre ressurser uten frontId (NULL) → tilgang for alle admin (legacy)
//   - Ellers nektet
export function userCanAccessFront(req: Request, resourceFrontId: string | null | undefined): boolean {
  if (req.session.isAdmin !== true) return false;
  const userFrontId = req.session.frontId ?? null;
  const role = req.session.role;
  if (role === "superadmin" && !userFrontId) return true;
  if (!resourceFrontId) return true;
  return userFrontId === resourceFrontId;
}

// Returner aktiv frontId fra session (eller null for superadmin/global).
export function currentSessionFrontId(req: Request): string | null {
  return req.session.frontId ?? null;
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.session.isAdmin === true && req.session.role === "superadmin") {
    return next();
  }
  // Task #797 — logg avvist superadmin-forsøk for å fange brute-force/
  // privilege-escalation-mønstre.
  void import("./admin-audit").then(({ logAdminAccess }) =>
    logAdminAccess(req, {
      outcome: "denied",
      reason: "superadmin_required",
      details: {
        isAdmin: req.session.isAdmin === true,
        actualRole: req.session.role ?? null,
      },
    }),
  ).catch(() => { /* logger inside helper */ });
  return res.status(403).json({ error: "Kun superadmin har tilgang" });
}



export function requireSection(section: Section) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.session.isAdmin !== true) {
      return res.status(401).json({ error: "Ikke autorisert" });
    }
    const role = (req.session.role || "viewer") as UserRole;
    if (hasSection(role, section)) {
      return next();
    }
    return res.status(403).json({ error: "Du har ikke tilgang til denne seksjonen" });
  };
}

export function requireEditPermission(req: Request, res: Response, next: NextFunction) {
  if (req.session.isAdmin !== true) {
    return res.status(401).json({ error: "Ikke autorisert" });
  }
  const role = (req.session.role || "viewer") as UserRole;
  if (role === "viewer") {
    return res.status(403).json({ error: "Leser-rollen har ikke tilgang til å redigere" });
  }
  return next();
}

export function requireDeletePermission(req: Request, res: Response, next: NextFunction) {
  if (req.session.isAdmin !== true) {
    return res.status(401).json({ error: "Ikke autorisert" });
  }
  const role = (req.session.role || "viewer") as UserRole;
  if (!canDeleteRole(role)) {
    return res.status(403).json({ error: "Du har ikke tilgang til å slette" });
  }
  return next();
}
