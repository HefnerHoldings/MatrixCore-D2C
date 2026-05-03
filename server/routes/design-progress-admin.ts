// Task #774 — Admin-API for Designer-Oversikt-flaten.
//
// Tre endepunkt:
//   GET  /api/admin/design-progress           → liste pr front (med
//                                               aggregert ferdig-andel)
//   GET  /api/admin/design-progress/:frontId  → detaljert sjekkliste
//                                               for én front
//   POST /api/admin/design-progress/scan      → trigger skann nå
//
// Per-front-tilgang: front-scoped admin (req.session.frontId !== null)
// får kun se sine egne fronter. Superadmin uten frontId ser alt.
import type { Express, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db";
import {
  fronts,
  frontDesignProgress,
  type FrontDesignProgressStatus,
} from "@shared/schema";
import { requireAdmin, currentSessionFrontId } from "../auth";
import { logger } from "../logger";
import {
  scanDesignProgress,
  summarizeFrontProgress,
  aggregateOverallPercent,
  type FrontProgressSummary,
} from "../services/design-progress-scanner";

const TAG = "DesignProgressAdmin";

interface FrontRow {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  isActive: boolean | null;
}

interface ProgressRow {
  surface: string;
  slotId: string;
  status: FrontDesignProgressStatus;
  updatedAt: Date;
}

// Slot-konfig for "Åpne i designer"-lenken. Når surface starter med
// `landing:` peker vi på LandingsBygger; alt annet på ConversionConfigEditor.
// Eksportert for tester.
export function buildDesignerUrl(surface: string, slotId: string, frontSlug: string): string {
  if (surface.startsWith("landing:")) {
    const landingSlug = surface.slice("landing:".length);
    return `/__mockup/admin/marked/landinger/${encodeURIComponent(landingSlug)}?front=${encodeURIComponent(frontSlug)}&slot=${encodeURIComponent(slotId)}`;
  }
  return `/__mockup/admin/nettbutikk/konvertering?front=${encodeURIComponent(frontSlug)}&surface=${encodeURIComponent(surface)}&slot=${encodeURIComponent(slotId)}`;
}

// Eksportert for tester: håndhever per-front-tilgangskontroll. Front-
// scoped admin (sessionFrontId !== null) får aldri se andre fronter,
// uavhengig av hva de spør om i URL-en.
export function pickFrontsForSession<T extends { id: string }>(
  rows: T[],
  sessionFrontId: string | null,
): T[] {
  if (!sessionFrontId) return rows;
  return rows.filter((f) => f.id === sessionFrontId);
}

export function registerDesignProgressAdminRoutes(app: Express): void {
  // -----------------------------------------------------------------
  // GET /api/admin/design-progress
  // -----------------------------------------------------------------
  app.get("/api/admin/design-progress", requireAdmin, async (req: Request, res: Response) => {
    try {
      const sessionFrontId = currentSessionFrontId(req);
      const allFronts = (await db
        .select({
          id: fronts.id,
          slug: fronts.slug,
          name: fronts.name,
          domain: fronts.domain,
          isActive: fronts.isActive,
        })
        .from(fronts)) as FrontRow[];
      const visible = pickFrontsForSession(allFronts, sessionFrontId);

      const rows = visible.length
        ? ((await db
            .select({
              frontId: frontDesignProgress.frontId,
              surface: frontDesignProgress.surface,
              slotId: frontDesignProgress.slotId,
              status: frontDesignProgress.status,
            })
            .from(frontDesignProgress)
            .where(
              inArray(
                frontDesignProgress.frontId,
                visible.map((f) => f.id),
              ),
            )) as {
            frontId: string;
            surface: string;
            slotId: string;
            status: FrontDesignProgressStatus;
          }[])
        : [];

      const byFront = new Map<string, { surface: string; slotId: string; status: FrontDesignProgressStatus }[]>();
      for (const r of rows) {
        const arr = byFront.get(r.frontId) ?? [];
        arr.push({ surface: r.surface, slotId: r.slotId, status: r.status });
        byFront.set(r.frontId, arr);
      }

      const summaries = visible.map((f): FrontProgressSummary & {
        slug: string; name: string; domain: string | null; isActive: boolean;
      } => {
        const s = summarizeFrontProgress(f.id, byFront.get(f.id) ?? []);
        return {
          ...s,
          slug: f.slug,
          name: f.name,
          domain: f.domain,
          isActive: Boolean(f.isActive),
        };
      });

      const overallPercent = aggregateOverallPercent(summaries);
      res.json({
        overallPercent,
        totalFronts: summaries.length,
        fronts: summaries,
      });
    } catch (err: unknown) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente design-fremdrift" });
    }
  });

  // -----------------------------------------------------------------
  // GET /api/admin/design-progress/:frontId
  // -----------------------------------------------------------------
  app.get(
    "/api/admin/design-progress/:frontId",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const sessionFrontId = currentSessionFrontId(req);
        const { frontId } = req.params;
        if (sessionFrontId && sessionFrontId !== frontId) {
          return res.status(403).json({ error: "Ikke tilgang til denne fronten" });
        }
        const [front] = (await db
          .select({
            id: fronts.id,
            slug: fronts.slug,
            name: fronts.name,
            domain: fronts.domain,
            isActive: fronts.isActive,
          })
          .from(fronts)
          .where(eq(fronts.id, frontId))) as FrontRow[];
        if (!front) {
          return res.status(404).json({ error: "Fronten finnes ikke" });
        }
        const rows = (await db
          .select({
            surface: frontDesignProgress.surface,
            slotId: frontDesignProgress.slotId,
            status: frontDesignProgress.status,
            updatedAt: frontDesignProgress.updatedAt,
          })
          .from(frontDesignProgress)
          .where(eq(frontDesignProgress.frontId, frontId))) as ProgressRow[];

        const summary = summarizeFrontProgress(
          frontId,
          rows.map((r) => ({ surface: r.surface, slotId: r.slotId, status: r.status })),
        );

        // Gruppér slots per surface for "sjekkliste"-visning. Landings-
        // sider får sin egen blokk (en per `landing:<slug>`).
        const groups = new Map<string, ProgressRow[]>();
        for (const r of rows) {
          const arr = groups.get(r.surface) ?? [];
          arr.push(r);
          groups.set(r.surface, arr);
        }
        const surfaces = Array.from(groups.entries()).map(([surface, items]) => ({
          surface,
          kind: surface.startsWith("landing:") ? "landing" : surface.startsWith("page:") ? "page" : "block",
          items: items
            .sort((a, b) => a.slotId.localeCompare(b.slotId))
            .map((it) => ({
              slotId: it.slotId,
              status: it.status,
              updatedAt: it.updatedAt.toISOString(),
              designerUrl: buildDesignerUrl(surface, it.slotId, front.slug),
            })),
        }));

        res.json({
          front: {
            id: front.id,
            slug: front.slug,
            name: front.name,
            domain: front.domain,
            isActive: Boolean(front.isActive),
          },
          summary,
          surfaces,
        });
      } catch (err: unknown) {
        logger.error(TAG, "detail failed", { error: String(err) });
        res.status(500).json({ error: "Kunne ikke hente sjekklisten" });
      }
    },
  );

  // -----------------------------------------------------------------
  // POST /api/admin/design-progress/scan
  // -----------------------------------------------------------------
  app.post(
    "/api/admin/design-progress/scan",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const sessionFrontId = currentSessionFrontId(req);
        const userId = req.session.userId ?? null;
        const requested = Array.isArray(req.body?.frontIds)
          ? (req.body.frontIds as string[])
          : undefined;
        const frontIds = sessionFrontId
          ? [sessionFrontId]
          : requested && requested.length
            ? requested
            : undefined;
        const results = await scanDesignProgress({ frontIds, updatedBy: userId });
        res.json({ ok: true, results });
      } catch (err: unknown) {
        logger.error(TAG, "scan failed", { error: String(err) });
        res.status(500).json({ error: "Skann feilet" });
      }
    },
  );
}
