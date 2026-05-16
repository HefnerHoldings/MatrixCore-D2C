// Task #2491 — /api/v1/app-config — remote app-konfig for native-apper.
//
// Appen kaller GET /api/v1/app-config?app_version=X.Y&os=ios med BaaS-key.
// Server slår opp aktive `app_remote_config`-rader, filtrerer pr os +
// versjon-range + segment, og returnerer flat key/value-map med 5 min
// TTL hint. Klient cacher lokalt og refresher i bakgrunnen.

import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { sendProblem, problemFromError } from "../middleware/problem-details";
import { requireApiContext } from "../helpers";

interface ConfigRow {
  key: string;
  value: unknown;
  app_version_min: string | null;
  app_version_max: string | null;
  os_filter: string | null;
  segment_id: string | null;
  ttl_seconds: number;
}

function semverGte(a: string, b: string): boolean {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return true;
}

function semverLte(a: string, b: string): boolean {
  return semverGte(b, a);
}

export function registerAppConfigV1(app: Express): void {
  app.get(
    "/api/v1/app-config",
    requireBaasKey, rateLimitMiddleware, requireScope("devices:read"),
    async (req: Request, res: Response) => {
      try {
        const ctx = requireApiContext(req);
        const appVersion = String(req.query.app_version ?? "").trim();
        const osRaw = String(req.query.os ?? "").trim();
        const os = osRaw === "ios" || osRaw === "android" || osRaw === "web" ? osRaw : null;
        const bundleId = req.query.app_bundle_id ? String(req.query.app_bundle_id) : null;

        const r = await db.execute(sql`
          SELECT key, value, app_version_min, app_version_max,
                 os_filter, segment_id, ttl_seconds
          FROM app_remote_config
          WHERE tenant_id = ${ctx.tenantId}
            AND is_active = true
            AND (app_bundle_id IS NULL OR app_bundle_id = ${bundleId})
            AND (os_filter IS NULL OR os_filter = ${os})
        `);
        const rows = ((r as unknown as { rows?: ConfigRow[] }).rows) ?? [];

        // Filtrer pr semver-range, og prioriter spesifikk segment > null.
        const candidates = rows.filter((row) => {
          if (row.app_version_min && appVersion && !semverGte(appVersion, row.app_version_min)) return false;
          if (row.app_version_max && appVersion && !semverLte(appVersion, row.app_version_max)) return false;
          // Segment-filter: i MVP returnerer vi bare ikke-segmenterte
          // rader. Segment-targeting krever kobling mellom app-bruker og
          // CDP-profil — håndteres via /api/v1/app-config/personal når
          // user_id er kjent (kommer i MVP-2).
          if (row.segment_id) return false;
          return true;
        });

        // Bygg flat map. Ved konflikt vinner raden med høyest app_version_min
        // (mest spesifikk targeting).
        const sorted = candidates.sort((a, b) => {
          const am = a.app_version_min ?? "0.0.0";
          const bm = b.app_version_min ?? "0.0.0";
          return semverGte(am, bm) ? -1 : 1;
        });
        const out: Record<string, unknown> = {};
        let minTtl = 300;
        for (const row of sorted) {
          if (!(row.key in out)) out[row.key] = row.value;
          if (row.ttl_seconds < minTtl) minTtl = row.ttl_seconds;
        }
        res.setHeader("Cache-Control", `public, max-age=${minTtl}`);
        res.json({
          data: out,
          ttl_seconds: minTtl,
          fetched_at: new Date().toISOString(),
        });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
