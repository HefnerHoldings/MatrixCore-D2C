// Task #780 — Admin-API for per-front design-slot innhold.
//
// GET  /api/admin/design-slots?frontId=...
//   → returnerer hele katalogen (alle surfaces + slots) flettet med
//     lagret innhold for fronten. Slot-er uten lagret innhold står som
//     `null` slik at admin-UI-et kan skille "tom" fra "konfigurert".
// PUT  /api/admin/design-slots/:frontId/:surface/:slotId  body: { content }
//   → upsert + markSlotConfigured() (idempotent).
// DELETE /api/admin/design-slots/:frontId/:surface/:slotId
//   → fjerner override så fronten faller tilbake til tom-skinnet.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import {
  frontDesignSlots,
  designSlotContentSchema,
  DESIGN_SLOT_CATALOG,
  type DesignSlotContent,
} from "@shared/schema";
import { ensureDesignSlotsTable } from "../services/design-slots-ensure";
import { markSlotConfigured } from "../services/design-progress-scanner";

const TAG = "DesignSlotsAdmin";

function isKnownSurface(surface: string): boolean {
  return DESIGN_SLOT_CATALOG.some((s) => s.surface === surface);
}
function isKnownSlot(surface: string, slotId: string): boolean {
  const cat = DESIGN_SLOT_CATALOG.find((s) => s.surface === surface);
  return !!cat && cat.slots.some((it) => it.slotId === slotId);
}

function hasContent(c: unknown): boolean {
  if (!c || typeof c !== "object") return false;
  const o = c as Record<string, unknown>;
  return Boolean(
    (typeof o.title === "string" && o.title.trim()) ||
    (typeof o.body === "string" && o.body.trim()) ||
    (typeof o.ctaLabel === "string" && o.ctaLabel.trim()),
  );
}

export function registerDesignSlotsAdminRoutes(app: Express): void {
  // GET /api/admin/design-slots?frontId=...
  app.get("/api/admin/design-slots", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = (req.query.frontId as string | undefined) || "";
      if (!frontId) {
        res.status(400).json({ error: "bad_request", message: "frontId mangler" });
        return;
      }
      await ensureDesignSlotsTable();
      const rows = await db.select().from(frontDesignSlots).where(eq(frontDesignSlots.frontId, frontId));
      const map = new Map<string, { content: DesignSlotContent; updatedAt: Date | null }>();
      for (const r of rows) {
        map.set(`${r.surface}::${r.slotId}`, {
          content: r.content as DesignSlotContent,
          updatedAt: r.updatedAt ?? null,
        });
      }
      const surfaces = DESIGN_SLOT_CATALOG.map((surf) => ({
        surface: surf.surface,
        pageLabel: surf.pageLabel,
        slots: surf.slots.map((s) => {
          const hit = map.get(`${surf.surface}::${s.slotId}`);
          return {
            slotId: s.slotId,
            label: s.label,
            hint: s.hint ?? null,
            content: hit?.content ?? null,
            updatedAt: hit?.updatedAt ?? null,
            configured: !!hit && hasContent(hit.content),
          };
        }),
      }));
      const totals = surfaces.reduce(
        (acc, s) => {
          for (const slot of s.slots) {
            acc.total += 1;
            if (slot.configured) acc.configured += 1;
          }
          return acc;
        },
        { total: 0, configured: 0 },
      );
      res.json({ frontId, totals, surfaces });
    } catch (err) {
      logger.error(TAG, "GET /api/admin/design-slots failed", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // PUT /api/admin/design-slots/:frontId/:surface/:slotId
  app.put(
    "/api/admin/design-slots/:frontId/:surface/:slotId",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const { frontId, surface, slotId } = req.params;
        if (!isKnownSurface(surface)) {
          res.status(400).json({ error: "bad_request", message: `Ukjent surface: ${surface}` });
          return;
        }
        if (!isKnownSlot(surface, slotId)) {
          res.status(400).json({ error: "bad_request", message: `Ukjent slotId: ${slotId} (surface=${surface})` });
          return;
        }
        const body = z.object({ content: designSlotContentSchema }).parse(req.body);
        const content = body.content;
        await ensureDesignSlotsTable();
        const actor = (req as { user?: { id?: string } }).user?.id ?? null;

        const existing = await db
          .select()
          .from(frontDesignSlots)
          .where(
            and(
              eq(frontDesignSlots.frontId, frontId),
              eq(frontDesignSlots.surface, surface),
              eq(frontDesignSlots.slotId, slotId),
            ),
          )
          .limit(1);
        if (existing.length > 0) {
          await db
            .update(frontDesignSlots)
            .set({ content, updatedBy: actor, updatedAt: new Date() })
            .where(
              and(
                eq(frontDesignSlots.frontId, frontId),
                eq(frontDesignSlots.surface, surface),
                eq(frontDesignSlots.slotId, slotId),
              ),
            );
        } else {
          await db.insert(frontDesignSlots).values({
            frontId,
            surface,
            slotId,
            content,
            updatedBy: actor,
          });
        }

        // Marker som "configured" i Designer-Oversikten med en gang —
        // bare når innholdet faktisk har noe (ellers fall tilbake til
        // "placeholder" via DELETE).
        if (hasContent(content)) {
          try {
            await markSlotConfigured({ frontId, surface, slotId, updatedBy: actor });
          } catch (e) {
            logger.warn(TAG, "markSlotConfigured failed", { err: String(e), surface, slotId });
          }
        }
        res.json({ ok: true, frontId, surface, slotId, content });
      } catch (err) {
        if (err instanceof z.ZodError) {
          res.status(400).json({ error: "bad_request", details: err.issues });
          return;
        }
        logger.error(TAG, "PUT design-slot failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // DELETE /api/admin/design-slots/:frontId/:surface/:slotId
  app.delete(
    "/api/admin/design-slots/:frontId/:surface/:slotId",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const { frontId, surface, slotId } = req.params;
        await ensureDesignSlotsTable();
        await db
          .delete(frontDesignSlots)
          .where(
            and(
              eq(frontDesignSlots.frontId, frontId),
              eq(frontDesignSlots.surface, surface),
              eq(frontDesignSlots.slotId, slotId),
            ),
          );
        res.json({ ok: true, frontId, surface, slotId });
      } catch (err) {
        logger.error(TAG, "DELETE design-slot failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );
}
