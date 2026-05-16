// Task #2491 — /api/v1/devices — mobile device registry.
//
// Native-app kaller `POST /api/v1/devices` hver gang appen starter for å
// registrere/oppdatere device + push-token. Idempotency er på (tenantId,
// deviceId) — samme device-id gir UPDATE, ikke INSERT, så token-rotasjon
// ved app-restart er trygt.
//
// `DELETE /api/v1/devices/:id` brukes når brukeren slår av push eller
// avinstallerer appen (best-effort: app sender beacon før uninstall).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { idempotencyMiddleware } from "../middleware/idempotency";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { ApiProblem, sendProblem, problemFromError } from "../middleware/problem-details";
import { requireApiContext } from "../helpers";
import { MOBILE_OS_VALUES } from "@shared/schema";

const registerDeviceSchema = z.object({
  deviceId: z.string().min(8).max(128),
  pushToken: z.string().min(1).max(512).nullable().optional(),
  os: z.enum(MOBILE_OS_VALUES),
  osVersion: z.string().max(64).optional(),
  appVersion: z.string().min(1).max(64),
  appBundleId: z.string().max(128).optional(),
  locale: z.string().max(16).optional(),
  timezone: z.string().max(64).optional(),
  userId: z.string().max(64).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

interface DeviceRow {
  id: string;
  tenant_id: string;
  device_id: string;
  push_token: string | null;
  os: string;
  app_version: string;
  user_id: string | null;
  last_seen_at: string | Date;
  created_at: string | Date;
}

function shape(row: DeviceRow) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    device_id: row.device_id,
    push_token: row.push_token,
    os: row.os,
    app_version: row.app_version,
    user_id: row.user_id,
    last_seen_at: row.last_seen_at,
    created_at: row.created_at,
  };
}

export function registerDevicesV1(app: Express): void {
  app.post(
    "/api/v1/devices",
    requireBaasKey, rateLimitMiddleware, requireScope("devices:write"), idempotencyMiddleware,
    async (req: Request, res: Response) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = registerDeviceSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422, code: "validation_error", title: "Invalid device payload",
            errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          });
        }
        const d = parsed.data;
        const metadata = JSON.stringify(d.metadata ?? {});
        // Upsert pr (tenant_id, device_id). Token-rotasjon overskriver
        // forrige token; unregistered_at nullstilles ved re-aktivering.
        const upserted = await db.execute(sql`
          INSERT INTO mobile_devices (
            tenant_id, device_id, push_token, os, os_version,
            app_version, app_bundle_id, locale, timezone, user_id,
            metadata, last_seen_at
          ) VALUES (
            ${ctx.tenantId}, ${d.deviceId}, ${d.pushToken ?? null}, ${d.os}, ${d.osVersion ?? null},
            ${d.appVersion}, ${d.appBundleId ?? null}, ${d.locale ?? null}, ${d.timezone ?? null}, ${d.userId ?? null},
            ${metadata}::jsonb, NOW()
          )
          ON CONFLICT (tenant_id, device_id) DO UPDATE SET
            push_token = EXCLUDED.push_token,
            os = EXCLUDED.os,
            os_version = EXCLUDED.os_version,
            app_version = EXCLUDED.app_version,
            app_bundle_id = EXCLUDED.app_bundle_id,
            locale = EXCLUDED.locale,
            timezone = EXCLUDED.timezone,
            user_id = COALESCE(EXCLUDED.user_id, mobile_devices.user_id),
            metadata = EXCLUDED.metadata,
            last_seen_at = NOW(),
            unregistered_at = NULL,
            updated_at = NOW()
          RETURNING *
        `);
        const row = ((upserted as unknown as { rows?: DeviceRow[] }).rows ?? [])[0];
        if (!row) throw new ApiProblem({ status: 500, code: "upsert_failed", title: "Device upsert failed" });
        res.status(200).json({ data: shape(row) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.delete(
    "/api/v1/devices/:id",
    requireBaasKey, rateLimitMiddleware, requireScope("devices:write"),
    async (req: Request, res: Response) => {
      try {
        const ctx = requireApiContext(req);
        // Akseptér både intern UUID og device_id (app vet bare sitt eget
        // device_id, ikke server-generert UUID).
        const r = await db.execute(sql`
          UPDATE mobile_devices
          SET unregistered_at = NOW(), push_token = NULL, updated_at = NOW()
          WHERE tenant_id = ${ctx.tenantId}
            AND (id = ${req.params.id} OR device_id = ${req.params.id})
            AND unregistered_at IS NULL
          RETURNING id
        `);
        const rows = ((r as unknown as { rows?: Array<{ id: string }> }).rows) ?? [];
        if (rows.length === 0) {
          throw new ApiProblem({ status: 404, code: "device_not_found", title: "Device not found" });
        }
        res.status(204).send();
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
