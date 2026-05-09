// Task #1864 — Lagrede visninger (saved views) for admin-lister.
//
// Lagring i `system_settings` under nøkkel `admin_saved_views:<scope>`
// (f.eks. `admin_saved_views:orders`). Verdi er JSONB array med objekter:
//   { id, name, scope, query, createdAt, createdBy }
// Hvor `query` er en URL-encoded query-streng (uten leading `?`) som
// frontenden kan dytte rett inn i URLen for å gjenopprette filter-state.
//
// Globalt delt mellom admin-brukere — listene er ikke per-bruker (alle
// admins ser/redigerer samme sett), tilsvarende mønster som andre
// system_settings-baserte konfigurasjonsobjekter.
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { systemSettings } from "@shared/schema/fronts";
import { eq } from "drizzle-orm";
import { z } from "zod";

const ALLOWED_SCOPES = new Set(["orders", "products"]);

interface SavedView {
  id: string;
  name: string;
  scope: string;
  query: string;
  createdAt: string;
  createdBy: string | null;
}

const upsertSchema = z.object({
  name: z.string().min(1).max(80),
  query: z.string().max(4000),
});

function settingKey(scope: string): string {
  return `admin_saved_views:${scope}`;
}

async function readViews(scope: string): Promise<SavedView[]> {
  const rows = await db.select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, settingKey(scope)))
    .limit(1);
  const raw = rows[0]?.value as unknown;
  if (!raw || !Array.isArray((raw as { views?: unknown }).views)) return [];
  return (raw as { views: SavedView[] }).views;
}

async function writeViews(scope: string, views: SavedView[]): Promise<void> {
  const key = settingKey(scope);
  await db.execute(sql`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (${key}, ${JSON.stringify({ views })}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `);
}

function adminUser(req: Request): string | null {
  const u = (req as Request & { user?: { username?: string; email?: string } }).user;
  return u?.username ?? u?.email ?? null;
}

export function registerAdminSavedViewsRoutes(app: Express): void {
  // GET /api/admin/saved-views/:scope — liste alle lagrede views for scope.
  app.get("/api/admin/saved-views/:scope", requireAdmin, async (req: Request, res: Response) => {
    try {
      const scope = req.params.scope;
      if (!ALLOWED_SCOPES.has(scope)) {
        res.status(400).json({ error: "Ugyldig scope" });
        return;
      }
      const views = await readViews(scope);
      res.json({ views });
    } catch (err) {
      console.error("Saved views GET error:", err);
      res.status(500).json({ error: "Kunne ikke hente lagrede visninger" });
    }
  });

  // POST /api/admin/saved-views/:scope — lagre ny view (eller erstatte
  // hvis navnet allerede finnes).
  app.post("/api/admin/saved-views/:scope", requireAdmin, async (req: Request, res: Response) => {
    try {
      const scope = req.params.scope;
      if (!ALLOWED_SCOPES.has(scope)) {
        res.status(400).json({ error: "Ugyldig scope" });
        return;
      }
      const parsed = upsertSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const views = await readViews(scope);
      // Erstatt existing m/ samme navn for å holde listen ryddig.
      const filtered = views.filter((v) => v.name.toLowerCase() !== parsed.data.name.toLowerCase());
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const next: SavedView = {
        id,
        name: parsed.data.name,
        scope,
        query: parsed.data.query,
        createdAt: new Date().toISOString(),
        createdBy: adminUser(req),
      };
      filtered.push(next);
      // Beskytt mot uvettig vekst — maks 50 lagrede views per scope.
      const trimmed = filtered.slice(-50);
      await writeViews(scope, trimmed);
      res.json({ view: next, views: trimmed });
    } catch (err) {
      console.error("Saved views POST error:", err);
      res.status(500).json({ error: "Kunne ikke lagre visning" });
    }
  });

  // DELETE /api/admin/saved-views/:scope/:id — slett en view via id.
  app.delete("/api/admin/saved-views/:scope/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const scope = req.params.scope;
      if (!ALLOWED_SCOPES.has(scope)) {
        res.status(400).json({ error: "Ugyldig scope" });
        return;
      }
      const views = await readViews(scope);
      const next = views.filter((v) => v.id !== req.params.id);
      await writeViews(scope, next);
      res.json({ views: next });
    } catch (err) {
      console.error("Saved views DELETE error:", err);
      res.status(500).json({ error: "Kunne ikke slette visning" });
    }
  });
}
