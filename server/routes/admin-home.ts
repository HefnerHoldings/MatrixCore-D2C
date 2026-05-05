import type { Express, Request, Response } from "express";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  adminHomeLayouts,
  adminUserPrefs,
  orders,
  articles,
  customers,
  products,
  subscriptions,
  inboxSignals,
} from "@shared/schema";
import {
  ADMIN_HOME_WIDGETS,
  defaultLayoutForRole,
  widgetsForRole,
  type AdminHomeWidgetKey,
} from "@shared/feature-catalogs/admin-home-widgets";
import type { UserRole } from "@shared/permissions";

const VALID_ROLES: ReadonlyArray<UserRole> = ["superadmin", "admin", "editor", "marketer", "viewer"];
const RECENT_LIMIT = 12;
const FAVORITES_LIMIT = 24;

async function ensureHomeTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS admin_home_layouts (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      front_id varchar,
      role text NOT NULL,
      widgets text[] NOT NULL DEFAULT ARRAY[]::text[],
      hidden text[] NOT NULL DEFAULT ARRAY[]::text[],
      updated_at timestamp NOT NULL DEFAULT NOW(),
      updated_by varchar
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS admin_home_layouts_front_role_idx ON admin_home_layouts(front_id, role);`);
  // Task #819 — unik (front_id, role) for å hindre duplikat-rader. NULL-frontId
  // teller som lik i Postgres' default unique-index ikke, så vi bruker to
  // partial-indekser: én for satt frontId, én for NULL.
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS admin_home_layouts_front_role_uniq ON admin_home_layouts(front_id, role) WHERE front_id IS NOT NULL;`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS admin_home_layouts_global_role_uniq ON admin_home_layouts(role) WHERE front_id IS NULL;`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS admin_user_prefs (
      user_id varchar PRIMARY KEY,
      recent_routes text[] NOT NULL DEFAULT ARRAY[]::text[],
      favorites text[] NOT NULL DEFAULT ARRAY[]::text[],
      updated_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  // Task #1135 — per-bruker rekkefølge/skjul av seksjoner i Nettbutikk-dashbordet.
  await db.execute(sql`
    ALTER TABLE admin_user_prefs
    ADD COLUMN IF NOT EXISTS nettbutikk_layout jsonb
  `);
}

let bootstrapPromise: Promise<void> | null = null;
function ensureReady(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = ensureHomeTables().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}

function frontIdOf(req: Request): string | null {
  return req.front?.front?.id ?? null;
}

function isValidRole(s: unknown): s is UserRole {
  return typeof s === "string" && (VALID_ROLES as readonly string[]).includes(s);
}

/**
 * Task #819 — kun admin/superadmin kan endre eller nullstille
 * organisasjons-bredde hjemskjerm-oppsett (rad gjelder alle brukere
 * med samme rolle, så uautorisert mutasjon ville påvirket andre).
 */
export function canEditHomeLayout(role: unknown): boolean {
  return role === "superadmin" || role === "admin";
}

function isLayoutEditor(req: Request): boolean {
  return canEditHomeLayout(req.session.role);
}

export function sanitizeWidgets(role: UserRole, raw: unknown): AdminHomeWidgetKey[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set(widgetsForRole(role).map((w) => w.key));
  const seen = new Set<string>();
  const out: AdminHomeWidgetKey[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    if (!allowed.has(item as AdminHomeWidgetKey)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item as AdminHomeWidgetKey);
  }
  return out;
}

async function getLayout(frontId: string | null, role: UserRole) {
  const where = frontId
    ? and(eq(adminHomeLayouts.frontId, frontId), eq(adminHomeLayouts.role, role))
    : and(isNull(adminHomeLayouts.frontId), eq(adminHomeLayouts.role, role));
  const [row] = await db.select().from(adminHomeLayouts).where(where).limit(1);
  return row ?? null;
}

export function registerAdminHomeRoutes(app: Express) {
  // -------------------------------------------------------------------
  // Widget-katalog (statisk, men gjør det enklere å bygge editor uten å
  // duplisere katalogen i klienten).
  // -------------------------------------------------------------------
  app.get("/api/admin/home/widget-catalog", requireAdmin, (_req, res) => {
    res.json({ widgets: ADMIN_HOME_WIDGETS });
  });

  // -------------------------------------------------------------------
  // Hent layout for en gitt rolle. Faller tilbake til default dersom
  // ingen rad er lagret.
  // -------------------------------------------------------------------
  app.get("/api/admin/home/layout/:role", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const role = req.params.role;
      if (!isValidRole(role)) return res.status(400).json({ error: "Ukjent rolle" });
      const frontId = frontIdOf(req);
      const row = await getLayout(frontId, role);
      const fallback = defaultLayoutForRole(role);
      const widgets = row ? sanitizeWidgets(role, row.widgets) : (fallback as AdminHomeWidgetKey[]);
      const finalWidgets = widgets.length === 0 ? (fallback as AdminHomeWidgetKey[]) : widgets;
      res.json({
        role,
        frontId,
        widgets: finalWidgets,
        hidden: row?.hidden ?? [],
        isDefault: !row || widgets.length === 0,
        updatedAt: row?.updatedAt ?? null,
      });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke hente layout", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente layout" });
    }
  });

  // -------------------------------------------------------------------
  // Lagre layout for en gitt rolle. Krever admin-rolle eller høyere.
  // Editor/marketer/viewer kan kun lagre sin egen rolle. Admin/super
  // kan lagre på vegne av enhver rolle.
  // -------------------------------------------------------------------
  app.put("/api/admin/home/layout/:role", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const role = req.params.role;
      if (!isValidRole(role)) return res.status(400).json({ error: "Ukjent rolle" });
      if (!isLayoutEditor(req)) return res.status(403).json({ error: "Krever admin-rolle" });
      const frontId = frontIdOf(req);
      const widgets = sanitizeWidgets(role, req.body?.widgets);
      const hidden = sanitizeWidgets(role, req.body?.hidden);
      const userId = req.session.userId ?? null;

      const existing = await getLayout(frontId, role);
      if (existing) {
        await db.update(adminHomeLayouts)
          .set({ widgets, hidden, updatedAt: new Date(), updatedBy: userId })
          .where(eq(adminHomeLayouts.id, existing.id));
      } else {
        await db.insert(adminHomeLayouts).values({
          frontId,
          role,
          widgets,
          hidden,
          updatedBy: userId,
        });
      }
      res.json({ ok: true, role, frontId, widgets, hidden });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke lagre layout", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre layout" });
    }
  });

  app.post("/api/admin/home/layout/:role/reset", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const role = req.params.role;
      if (!isValidRole(role)) return res.status(400).json({ error: "Ukjent rolle" });
      if (!isLayoutEditor(req)) return res.status(403).json({ error: "Krever admin-rolle" });
      const frontId = frontIdOf(req);
      const where = frontId
        ? and(eq(adminHomeLayouts.frontId, frontId), eq(adminHomeLayouts.role, role))
        : and(isNull(adminHomeLayouts.frontId), eq(adminHomeLayouts.role, role));
      await db.delete(adminHomeLayouts).where(where);
      res.json({ ok: true, role, widgets: defaultLayoutForRole(role) });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke nullstille layout", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke nullstille layout" });
    }
  });

  // -------------------------------------------------------------------
  // Bruker-preferanser: nylige ruter + favoritter.
  // -------------------------------------------------------------------
  app.get("/api/admin/user-prefs", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      res.json({
        recentRoutes: row?.recentRoutes ?? [],
        favorites: row?.favorites ?? [],
        nettbutikkLayout: row?.nettbutikkLayout ?? null,
      });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke hente preferanser", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente preferanser" });
    }
  });

  app.post("/api/admin/user-prefs/recent", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const route = typeof req.body?.route === "string" ? req.body.route.slice(0, 200) : "";
      if (!route || !route.startsWith("/admin")) return res.status(400).json({ error: "Ugyldig rute" });
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      const current = row?.recentRoutes ?? [];
      const next = [route, ...current.filter((r) => r !== route)].slice(0, RECENT_LIMIT);
      if (row) {
        await db.update(adminUserPrefs)
          .set({ recentRoutes: next, updatedAt: new Date() })
          .where(eq(adminUserPrefs.userId, userId));
      } else {
        await db.insert(adminUserPrefs).values({ userId, recentRoutes: next, favorites: [] });
      }
      res.json({ ok: true, recentRoutes: next });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke lagre nylig rute", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre nylig rute" });
    }
  });

  app.post("/api/admin/user-prefs/favorite", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const route = typeof req.body?.route === "string" ? req.body.route.slice(0, 200) : "";
      const action = req.body?.action === "remove" ? "remove" : "add";
      if (!route || !route.startsWith("/admin")) return res.status(400).json({ error: "Ugyldig rute" });
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      const current = row?.favorites ?? [];
      let next: string[];
      if (action === "remove") {
        next = current.filter((r) => r !== route);
      } else {
        next = current.includes(route) ? current : [...current, route].slice(0, FAVORITES_LIMIT);
      }
      if (row) {
        await db.update(adminUserPrefs)
          .set({ favorites: next, updatedAt: new Date() })
          .where(eq(adminUserPrefs.userId, userId));
      } else {
        await db.insert(adminUserPrefs).values({ userId, favorites: next, recentRoutes: [] });
      }
      res.json({ ok: true, favorites: next });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke oppdatere favoritter", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere favoritter" });
    }
  });

  // Task #1135 — per-bruker rekkefølge/skjul av seksjoner i Nettbutikk-dashbordet.
  app.post("/api/admin/user-prefs/nettbutikk-layout", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const raw = req.body?.layout;
      if (!raw || typeof raw !== "object") return res.status(400).json({ error: "Ugyldig layout" });
      const order = Array.isArray(raw.order)
        ? raw.order.filter((v: unknown): v is string => typeof v === "string").slice(0, 50)
        : [];
      const hidden = Array.isArray(raw.hidden)
        ? raw.hidden.filter((v: unknown): v is string => typeof v === "string").slice(0, 50)
        : [];
      const layout = { order, hidden };
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      if (row) {
        await db.update(adminUserPrefs)
          .set({ nettbutikkLayout: layout, updatedAt: new Date() })
          .where(eq(adminUserPrefs.userId, userId));
      } else {
        await db.insert(adminUserPrefs).values({ userId, nettbutikkLayout: layout, recentRoutes: [], favorites: [] });
      }
      res.json({ ok: true, nettbutikkLayout: layout });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke lagre Nettbutikk-layout", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre layout" });
    }
  });

  // -------------------------------------------------------------------
  // Utvidet globalt søk: ordre, kunder, artikler, produkter, abonnement,
  // smart-inbox-signaler. Brukes av Cmd+K-paletten.
  // -------------------------------------------------------------------
  app.get("/api/admin/global-search", requireAdmin, async (req, res) => {
    try {
      const q = ((req.query.q as string) || "").trim();
      if (!q || q.length < 2) {
        return res.json({
          orders: [], customers: [], articles: [],
          products: [], subscriptions: [], signals: [],
        });
      }
      const pattern = `%${q}%`;
      const frontId = frontIdOf(req);

      // Task #819 — Front-scoping: orders, articles, subscriptions og
      // inbox-signaler har frontId-kolonne. For customers (som ikke har
      // frontId) avgrenser vi via inner-join på `orders.front_id`, dvs.
      // kun kunder som har handlet på denne fronten. Products har per
      // i dag verken frontId eller en sikker scoping-modell mot fronter,
      // og er derfor utelatt fra resultatet (returnerer alltid []).
      // Dersom request mangler frontId returnerer vi tomme lister for
      // alle entiteter som krever scoping — dette hindrer cross-front
      // PII-lekkasje når palett kalles uten en aktiv front.

      // Uten aktiv front: returner tom respons. Forhindrer at en
      // tilkoblet admin uten valgt front får cross-front-treff.
      if (!frontId) {
        return res.json({
          orders: [], customers: [], articles: [],
          products: [], subscriptions: [], signals: [],
        });
      }

      const ordersWhere = and(
        eq(orders.frontId, frontId),
        or(
          ilike(orders.phone, pattern),
          ilike(orders.email, pattern),
          ilike(orders.id, pattern),
          ilike(orders.firstName, pattern),
          ilike(orders.lastName, pattern),
        ),
      );

      const articlesWhere = and(
        eq(articles.frontId, frontId),
        or(ilike(articles.title, pattern), ilike(articles.slug, pattern)),
      );

      const subWhere = and(
        eq(subscriptions.frontId, frontId),
        or(
          ilike(subscriptions.id, pattern),
          ilike(subscriptions.phone, pattern),
          ilike(subscriptions.wooSubscriptionId, pattern),
        ),
      );

      const inboxWhere = and(
        eq(inboxSignals.frontId, frontId),
        or(ilike(inboxSignals.title, pattern), ilike(inboxSignals.body, pattern)),
      );

      // Customers: scoper via orders.front_id — bare kunder som har
      // ordre på denne fronten er synlige i søket. Plukker telefon-
      // verdiene først (orders.phone er den naturlige join-nøkkelen),
      // og henter så customer-radene basert på det settet.
      const frontCustomerPhones = await db
        .selectDistinct({ phone: orders.phone })
        .from(orders)
        .where(eq(orders.frontId, frontId))
        .limit(5000);
      const phoneSet = frontCustomerPhones
        .map((r) => r.phone)
        .filter((p): p is string => typeof p === "string" && p.length > 0);
      const customersWhere = phoneSet.length > 0
        ? and(
            inArray(customers.phone, phoneSet),
            or(
              ilike(customers.phone, pattern),
              ilike(customers.email, pattern),
              ilike(customers.firstName, pattern),
              ilike(customers.lastName, pattern),
            ),
          )
        : null;

      const [orderResults, customerResults, articleResults, productResults, subscriptionResults, signalResults] = await Promise.all([
        db.select({
          id: orders.id,
          wooOrderId: orders.wooOrderId,
          firstName: orders.firstName,
          lastName: orders.lastName,
          email: orders.email,
          phone: orders.phone,
          orderValue: orders.orderValue,
          status: orders.status,
          createdAt: orders.createdAt,
        }).from(orders).where(ordersWhere).limit(5),

        customersWhere
          ? db.select({
              id: customers.id,
              firstName: customers.firstName,
              lastName: customers.lastName,
              email: customers.email,
              phone: customers.phone,
              totalOrders: customers.totalOrders,
              totalRevenue: customers.totalRevenue,
              rfmSegment: customers.rfmSegment,
            }).from(customers).where(customersWhere).limit(5)
          : Promise.resolve([] as unknown[]),

        db.select({
          id: articles.id,
          title: articles.title,
          slug: articles.slug,
          status: articles.status,
          publishedAt: articles.publishedAt,
          categoryId: articles.categoryId,
        }).from(articles).where(articlesWhere).limit(5),

        // Products mangler frontId og en sikker scoping-modell; returnerer
        // alltid tom liste til vi har en safe join (f.eks. via storefront-
        // produkt-mapping per front).
        Promise.resolve([] as unknown[]),

        db.select({
          id: subscriptions.id,
          phone: subscriptions.phone,
          status: subscriptions.status,
          recurringAmount: subscriptions.recurringAmount,
          wooSubscriptionId: subscriptions.wooSubscriptionId,
        }).from(subscriptions).where(subWhere).limit(5),

        db.select({
          id: inboxSignals.id,
          title: inboxSignals.title,
          body: inboxSignals.body,
          severity: inboxSignals.severity,
          createdAt: inboxSignals.createdAt,
        }).from(inboxSignals).where(inboxWhere).orderBy(desc(inboxSignals.createdAt)).limit(5),
      ]);

      res.json({
        orders: orderResults,
        customers: customerResults,
        articles: articleResults,
        products: productResults,
        subscriptions: subscriptionResults,
        signals: signalResults,
      });
    } catch (error) {
      logger.error("AdminHome", "Globalt søk feilet", { error: String(error) });
      res.status(500).json({ error: "Søk feilet" });
    }
  });
}
