// Task #2301 — Admin-API for per-front capability-mix.
//
// Lar admin-UI:
//   - Liste capability-katalogen (statisk).
//   - Liste preset-katalogen (statisk).
//   - Liste effektiv capability-mix for en gitt front.
//   - Bulk-skrive en delta (skru av/på, oppdater config).
//   - Anvende et preset (oppretter/sletter rader for å matche presetet).

import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  listFrontCapabilities,
  setFrontCapabilitiesBulk,
  applyPresetToFront,
  getFrontCapabilityCatalog,
  getFrontCapabilityPresetCatalog,
} from "../services/front-capabilities";
import { getFrontById } from "../storage/fronts";
import {
  FRONT_CAPABILITY_KEYS,
  FRONT_CAPABILITY_PRESETS,
  type FrontCapabilityKey,
  type FrontCapabilityPreset,
} from "@shared/schema";

const capabilityKeyEnum = z.enum(
  FRONT_CAPABILITY_KEYS as unknown as [FrontCapabilityKey, ...FrontCapabilityKey[]],
);
const presetEnum = z.enum(
  FRONT_CAPABILITY_PRESETS as unknown as [FrontCapabilityPreset, ...FrontCapabilityPreset[]],
);

const bulkUpdateSchema = z.object({
  updates: z.array(z.object({
    key: capabilityKeyEnum,
    isEnabled: z.boolean(),
    config: z.record(z.unknown()).optional(),
  })),
});

const applyPresetSchema = z.object({ preset: presetEnum });

export function registerFrontCapabilitiesAdminRoutes(app: Express): void {
  // GET /api/admin/front-capabilities/catalog — liste over alle capabilities
  app.get("/api/admin/front-capabilities/catalog", requireAdmin, asyncHandler(async (_req, res) => {
    res.json({
      capabilities: getFrontCapabilityCatalog(),
      presets: getFrontCapabilityPresetCatalog(),
    });
  }));

  // GET /api/admin/front-capabilities/:frontId — effektiv mix for en front
  app.get("/api/admin/front-capabilities/:frontId", requireAdmin, asyncHandler(async (req, res) => {
    const front = await getFrontById(req.params.frontId);
    if (!front) { res.status(404).json({ error: "front_not_found" }); return; }
    const rows = await listFrontCapabilities(front.id);
    res.json({
      front: { id: front.id, slug: front.slug, name: front.name },
      rows,
    });
  }));

  // PATCH /api/admin/front-capabilities/:frontId — bulk-skriv
  app.patch("/api/admin/front-capabilities/:frontId", requireAdmin, asyncHandler(async (req, res) => {
    const front = await getFrontById(req.params.frontId);
    if (!front) { res.status(404).json({ error: "front_not_found" }); return; }
    const parsed = bulkUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    const updatedBy = (req.user as { id?: string } | undefined)?.id ?? null;
    await setFrontCapabilitiesBulk(front.id, parsed.data.updates, updatedBy);
    const rows = await listFrontCapabilities(front.id);
    res.json({
      front: { id: front.id, slug: front.slug, name: front.name },
      rows,
    });
  }));

  // POST /api/admin/front-capabilities/:frontId/apply-preset
  app.post("/api/admin/front-capabilities/:frontId/apply-preset", requireAdmin, asyncHandler(async (req, res) => {
    const front = await getFrontById(req.params.frontId);
    if (!front) { res.status(404).json({ error: "front_not_found" }); return; }
    const parsed = applyPresetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    const updatedBy = (req.user as { id?: string } | undefined)?.id ?? null;
    await applyPresetToFront(front.id, parsed.data.preset, updatedBy);
    const rows = await listFrontCapabilities(front.id);
    res.json({
      front: { id: front.id, slug: front.slug, name: front.name },
      preset: parsed.data.preset,
      rows,
    });
  }));
}
