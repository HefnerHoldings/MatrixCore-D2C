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
  // Task #869 — Personlig overstyring per bruker. user_id IS NULL betyr
  // rolle-default (delt på tvers av brukere med samme rolle), mens en satt
  // user_id betyr personlig layout som overstyrer rolle-defaulten.
  await db.execute(sql`ALTER TABLE admin_home_layouts ADD COLUMN IF NOT EXISTS user_id varchar;`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS admin_home_layouts_front_role_idx ON admin_home_layouts(front_id, role);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS admin_home_layouts_user_idx ON admin_home_layouts(user_id);`);
  // Task #819 / #869 — unik (front_id, role, user_id) for å hindre duplikat-
  // rader. NULL-verdier teller ikke som like i et standard unique-index, så vi
  // bruker fire partielle indekser for å dekke alle kombinasjoner. Først
  // dropper vi de gamle indeksene som ikke inkluderer user_id.
  await db.execute(sql`DROP INDEX IF EXISTS admin_home_layouts_front_role_uniq;`);
  await db.execute(sql`DROP INDEX IF EXISTS admin_home_layouts_global_role_uniq;`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS admin_home_layouts_front_role_user_uniq ON admin_home_layouts(front_id, role, user_id) WHERE front_id IS NOT NULL AND user_id IS NOT NULL;`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS admin_home_layouts_front_role_default_uniq ON admin_home_layouts(front_id, role) WHERE front_id IS NOT NULL AND user_id IS NULL;`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS admin_home_layouts_global_role_user_uniq ON admin_home_layouts(role, user_id) WHERE front_id IS NULL AND user_id IS NOT NULL;`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS admin_home_layouts_global_role_default_uniq ON admin_home_layouts(role) WHERE front_id IS NULL AND user_id IS NULL;`);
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
  // Task #1653 — per-bruker hjemskjerm-preferanser (f.eks. «bekreft før
  // fjerning via søppelkasse-dra») som skal følge brukeren på tvers av
  // nettlesere/enheter.
  await db.execute(sql`
    ALTER TABLE admin_user_prefs
    ADD COLUMN IF NOT EXISTS home_prefs jsonb
  `);
  // Task #2957 — per-bruker pinnede moduler + rekkefølge fra
  // Modul-katalog-siden, slik at favoritter følger brukeren mellom
  // nettlesere/enheter.
  await db.execute(sql`
    ALTER TABLE admin_user_prefs
    ADD COLUMN IF NOT EXISTS moduler_pinned text[] NOT NULL DEFAULT ARRAY[]::text[]
  `);
  // Task #2962 — per-bruker valg av kompakt rad-tetthet på modul-listen,
  // slik at valget følger brukeren mellom nettlesere/enheter (localStorage
  // brukes som offline-fallback i klienten).
  await db.execute(sql`
    ALTER TABLE admin_user_prefs
    ADD COLUMN IF NOT EXISTS moduler_liste_kompakt boolean NOT NULL DEFAULT false
  `);
  // Task #2963 — per-bruker valg av sortering (kolonne+retning) og
  // visnings-modus (kort/liste) på modul-listen, slik at valget følger
  // brukeren mellom nettlesere/enheter. URL-state beholdes som
  // delbar-lenke-fallback. NULL = ikke satt enda.
  await db.execute(sql`
    ALTER TABLE admin_user_prefs
    ADD COLUMN IF NOT EXISTS moduler_liste_sort text
  `);
  await db.execute(sql`
    ALTER TABLE admin_user_prefs
    ADD COLUMN IF NOT EXISTS moduler_vis_modus text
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

async function getLayoutRow(frontId: string | null, role: UserRole, userId: string | null) {
  const frontWhere = frontId
    ? eq(adminHomeLayouts.frontId, frontId)
    : isNull(adminHomeLayouts.frontId);
  const userWhere = userId
    ? eq(adminHomeLayouts.userId, userId)
    : isNull(adminHomeLayouts.userId);
  const [row] = await db
    .select()
    .from(adminHomeLayouts)
    .where(and(frontWhere, eq(adminHomeLayouts.role, role), userWhere))
    .limit(1);
  return row ?? null;
}

/**
 * Task #869 — Henter rolle-default-raden (userId IS NULL). Brukes både
 * når man eksplisitt ber om rolle-scoped layout og som fallback når
 * brukeren ikke har en personlig overstyring.
 */
async function getRoleDefault(frontId: string | null, role: UserRole) {
  return getLayoutRow(frontId, role, null);
}

/**
 * Task #869 — Henter personlig layout for brukeren. Returnerer null
 * hvis ikke satt; kalleren faller da tilbake til rolle-defaulten.
 */
async function getUserLayout(frontId: string | null, role: UserRole, userId: string) {
  return getLayoutRow(frontId, role, userId);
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
      const userId = req.session.userId ?? null;

      // Task #869 — fallback-rekkefølge: personlig layout → rolle-default →
      // statisk default fra widget-katalogen. `source` indikerer hvilken
      // som ble brukt så klienten kan vise riktig hint i UI.
      const userRow = userId ? await getUserLayout(frontId, role, userId) : null;
      const roleRow = await getRoleDefault(frontId, role);
      const row = userRow ?? roleRow;
      const source: "personal" | "role" | "default" = userRow
        ? "personal"
        : roleRow
          ? "role"
          : "default";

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
        // Task #869 — informer klienten om hvilken kilde som ble brukt.
        source,
        hasPersonal: !!userRow,
        hasRoleDefault: !!roleRow,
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
      const frontId = frontIdOf(req);
      const widgets = sanitizeWidgets(role, req.body?.widgets);
      const hidden = sanitizeWidgets(role, req.body?.hidden);
      const userId = req.session.userId ?? null;

      // Task #869 — `scope` styrer hvor layouten lagres. Default er
      // "personal" (per bruker) — ingen rolle-tilgang kreves siden brukeren
      // kun overstyrer for seg selv. "role" lagrer rolle-default for alle
      // brukere med samme rolle og krever derfor admin/superadmin.
      const rawScope = typeof req.body?.scope === "string" ? req.body.scope : "personal";
      const scope: "personal" | "role" = rawScope === "role" ? "role" : "personal";

      if (scope === "role" && !isLayoutEditor(req)) {
        return res.status(403).json({ error: "Krever admin-rolle for rolle-default" });
      }
      if (scope === "personal" && !userId) {
        return res.status(401).json({ error: "Ikke autorisert" });
      }
      // Task #869 — Least-privilege: ikke-admins kan kun lagre personlig
      // layout for sin egen rolle (de har likevel ingen meningsfull bruk
      // av andre roller).
      if (scope === "personal" && !isLayoutEditor(req) && role !== req.session.role) {
        return res.status(403).json({ error: "Kan kun lagre personlig layout for egen rolle" });
      }

      const targetUserId = scope === "personal" ? userId : null;
      const existing = await getLayoutRow(frontId, role, targetUserId);
      if (existing) {
        await db.update(adminHomeLayouts)
          .set({ widgets, hidden, updatedAt: new Date(), updatedBy: userId })
          .where(eq(adminHomeLayouts.id, existing.id));
      } else {
        await db.insert(adminHomeLayouts).values({
          frontId,
          role,
          userId: targetUserId,
          widgets,
          hidden,
          updatedBy: userId,
        });
      }
      res.json({ ok: true, role, frontId, widgets, hidden, scope });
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
      const frontId = frontIdOf(req);
      const userId = req.session.userId ?? null;

      // Task #869 — Reset følger samme scope-modell som PUT. "personal"
      // (default) sletter kun brukerens egen overstyring; "role" sletter
      // rolle-defaulten og krever admin/superadmin.
      const rawScope = typeof req.body?.scope === "string" ? req.body.scope : "personal";
      const scope: "personal" | "role" = rawScope === "role" ? "role" : "personal";

      if (scope === "role" && !isLayoutEditor(req)) {
        return res.status(403).json({ error: "Krever admin-rolle for rolle-default" });
      }
      if (scope === "personal" && !userId) {
        return res.status(401).json({ error: "Ikke autorisert" });
      }

      const frontWhere = frontId
        ? eq(adminHomeLayouts.frontId, frontId)
        : isNull(adminHomeLayouts.frontId);
      const userWhere = scope === "personal" && userId
        ? eq(adminHomeLayouts.userId, userId)
        : isNull(adminHomeLayouts.userId);
      await db.delete(adminHomeLayouts).where(and(frontWhere, eq(adminHomeLayouts.role, role), userWhere));
      res.json({ ok: true, role, scope, widgets: defaultLayoutForRole(role) });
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
        // Task #1653 — hjemskjerm-preferanser som skal synke på tvers av
        // nettlesere/enheter (klient-koden er kilde til form-tolkning).
        homePrefs: row?.homePrefs ?? null,
        // Task #2957 — pinnede moduler + rekkefølge fra Modul-katalogen.
        modulerPinned: row?.modulerPinned ?? [],
        // Task #2962 — kompakt rad-tetthet på modul-listen, synket på tvers
        // av enheter via prefs i tillegg til localStorage-fallback.
        modulerListeKompakt: row?.modulerListeKompakt ?? false,
        // Task #2963 — sortering + visnings-modus på modul-listen, synket
        // på tvers av enheter. URL-state beholdes som delbar-lenke-fallback.
        modulerListeSort: row?.modulerListeSort ?? null,
        modulerVisModus: row?.modulerVisModus ?? null,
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

  // Task #1181 — per-bruker rekkefølge på favoritter i ⌘K-paletten.
  // Tar imot en eksplisitt rekkefølge over rutene som allerede ligger i
  // favoritter; ukjente eller dupliserte ruter ignoreres, og manglende ruter
  // fra dagens liste legges på slutten så vi aldri taper eksisterende
  // favoritter ved en partial reorder fra klienten.
  app.post("/api/admin/user-prefs/favorite-order", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const raw = req.body?.order;
      if (!Array.isArray(raw)) return res.status(400).json({ error: "Ugyldig rekkefølge" });
      const desired = raw
        .filter((v: unknown): v is string => typeof v === "string")
        .map((v) => v.slice(0, 200))
        .filter((v) => v.startsWith("/admin"));
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      const current = row?.favorites ?? [];
      const currentSet = new Set(current);
      const seen = new Set<string>();
      const reordered: string[] = [];
      for (const path of desired) {
        if (!currentSet.has(path)) continue;
        if (seen.has(path)) continue;
        seen.add(path);
        reordered.push(path);
      }
      // Behold favoritter som klient ikke nevnte (f.eks. lagt til på en annen
      // fane) — plasser dem på slutten i opprinnelig rekkefølge.
      for (const path of current) {
        if (!seen.has(path)) {
          seen.add(path);
          reordered.push(path);
        }
      }
      const next = reordered.slice(0, FAVORITES_LIMIT);
      if (row) {
        await db.update(adminUserPrefs)
          .set({ favorites: next, updatedAt: new Date() })
          .where(eq(adminUserPrefs.userId, userId));
      } else {
        await db.insert(adminUserPrefs).values({ userId, favorites: next, recentRoutes: [] });
      }
      res.json({ ok: true, favorites: next });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke oppdatere rekkefølge på favoritter", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere rekkefølge" });
    }
  });

  // Task #2957 — Per-bruker pinnede moduler + rekkefølge fra
  // Modul-katalog-siden (`/admin/matrixcore/moduler`). Body:
  // { pinned: string[] }. Vi tar imot hele lista (debounced fra klienten)
  // — duplikater fjernes, ikke-strenger forkastes, og lista trimmes til
  // et fornuftig tak slik at en buggy klient ikke kan fylle radens
  // text[] med flere tusen entries.
  app.post("/api/admin/user-prefs/moduler-pinned", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const raw = req.body?.pinned;
      if (!Array.isArray(raw)) return res.status(400).json({ error: "Ugyldig liste" });
      const seen = new Set<string>();
      const next: string[] = [];
      for (const v of raw) {
        if (typeof v !== "string") continue;
        const trimmed = v.trim().slice(0, 200);
        if (!trimmed) continue;
        if (seen.has(trimmed)) continue;
        seen.add(trimmed);
        next.push(trimmed);
        if (next.length >= 200) break;
      }
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      if (row) {
        await db.update(adminUserPrefs)
          .set({ modulerPinned: next, updatedAt: new Date() })
          .where(eq(adminUserPrefs.userId, userId));
      } else {
        await db.insert(adminUserPrefs).values({
          userId,
          modulerPinned: next,
          recentRoutes: [],
          favorites: [],
        });
      }
      res.json({ ok: true, modulerPinned: next });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke lagre moduler-pinned", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre pinnede moduler" });
    }
  });

  // Task #2962 — Per-bruker valg av kompakt rad-tetthet i modul-listen
  // (`/admin/matrixcore/moduler`). Body: { kompakt: boolean }. localStorage
  // beholdes som offline-fallback før innlogging / ved hentefeil.
  app.post("/api/admin/user-prefs/moduler-liste-kompakt", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const raw = req.body?.kompakt;
      if (typeof raw !== "boolean") return res.status(400).json({ error: "Ugyldig verdi" });
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      if (row) {
        await db.update(adminUserPrefs)
          .set({ modulerListeKompakt: raw, updatedAt: new Date() })
          .where(eq(adminUserPrefs.userId, userId));
      } else {
        await db.insert(adminUserPrefs).values({
          userId,
          modulerListeKompakt: raw,
          recentRoutes: [],
          favorites: [],
        });
      }
      res.json({ ok: true, modulerListeKompakt: raw });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke lagre moduler-liste-kompakt", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre kompakt-valg" });
    }
  });

  // Task #2963 — Per-bruker valg av sortering (kolonne+retning) og
  // visnings-modus (kort/liste) i modul-listen
  // (`/admin/matrixcore/moduler`). Body:
  //   { sort?: string | null, vis?: "kort" | "liste" | null }
  // Begge feltene er valgfrie men minst ett må være satt. URL-state
  // beholdes som delbar-lenke-fallback i klienten.
  app.post("/api/admin/user-prefs/moduler-liste-visning", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const body = (req.body ?? {}) as Record<string, unknown>;
      const update: { modulerListeSort?: string | null; modulerVisModus?: string | null } = {};
      if ("sort" in body) {
        const v = body.sort;
        if (v === null) {
          update.modulerListeSort = null;
        } else if (typeof v === "string" && /^(navn|kategori|type|status|sistKjort):(asc|desc)$/.test(v)) {
          update.modulerListeSort = v;
        } else {
          return res.status(400).json({ error: "Ugyldig sort" });
        }
      }
      if ("vis" in body) {
        const v = body.vis;
        if (v === null) {
          update.modulerVisModus = null;
        } else if (v === "kort" || v === "liste") {
          update.modulerVisModus = v;
        } else {
          return res.status(400).json({ error: "Ugyldig vis" });
        }
      }
      if (Object.keys(update).length === 0) {
        return res.status(400).json({ error: "Ingen verdier oppgitt" });
      }
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      if (row) {
        await db.update(adminUserPrefs)
          .set({ ...update, updatedAt: new Date() })
          .where(eq(adminUserPrefs.userId, userId));
      } else {
        await db.insert(adminUserPrefs).values({
          userId,
          recentRoutes: [],
          favorites: [],
          ...update,
        });
      }
      res.json({
        ok: true,
        modulerListeSort: update.modulerListeSort ?? row?.modulerListeSort ?? null,
        modulerVisModus: update.modulerVisModus ?? row?.modulerVisModus ?? null,
      });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke lagre moduler-liste-visning", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre visnings-valg" });
    }
  });

  // Task #1653 — Hjemskjerm-preferanser persistert per bruker (følger
  // brukeren på tvers av nettlesere/enheter). Body: { prefs: { confirmTrashRemoval?: boolean } }.
  // Vi merger med eksisterende verdi slik at klienten kan oppdatere én
  // nøkkel om gangen uten å miste andre preferanser.
  app.post("/api/admin/user-prefs/home-prefs", requireAdmin, async (req, res) => {
    try {
      await ensureReady();
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ error: "Ikke autorisert" });
      const raw = req.body?.prefs;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return res.status(400).json({ error: "Ugyldig prefs" });
      }
      const incoming: Record<string, unknown> = {};
      if (typeof (raw as Record<string, unknown>).confirmTrashRemoval === "boolean") {
        incoming.confirmTrashRemoval = (raw as Record<string, boolean>).confirmTrashRemoval;
      }
      const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, userId)).limit(1);
      const prevRaw = row?.homePrefs;
      const prev: Record<string, unknown> = prevRaw && typeof prevRaw === "object" && !Array.isArray(prevRaw)
        ? (prevRaw as Record<string, unknown>)
        : {};
      const next = { ...prev, ...incoming };
      if (row) {
        await db.update(adminUserPrefs)
          .set({ homePrefs: next, updatedAt: new Date() })
          .where(eq(adminUserPrefs.userId, userId));
      } else {
        await db.insert(adminUserPrefs).values({ userId, homePrefs: next, recentRoutes: [], favorites: [] });
      }
      res.json({ ok: true, homePrefs: next });
    } catch (error) {
      logger.error("AdminHome", "Kunne ikke lagre home-prefs", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre home-prefs" });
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
