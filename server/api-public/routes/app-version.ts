// Task #2871 — /api/v1/app-version-check — app-versjon-policy.
//
// Native-app kaller dette ved oppstart (og periodisk i bakgrunnen) med
// sin egen `app_version`, `os` og `app_bundle_id`. Server svarer med
// `action`:
//   - "ok"      → fortsett som vanlig
//   - "upgrade" → vis myk oppgraderings-banner (kunden kan lukke)
//   - "block"   → vis tving-oppgradering-skjerm (kunden kan IKKE lukke)
// Svaret inkluderer også `upgradeUrl` (App Store / Play Store dyplink)
// og `message` (norsk hverdags-tekst som vises i skjermen).

import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { sendProblem, problemFromError } from "../middleware/problem-details";
import { requireApiContext } from "../helpers";

interface PolicyRow {
  min_supported_version: string;
  latest_version: string | null;
  upgrade_url: string | null;
  message: string | null;
}

// Semver-sammenligning. Returnerer true hvis a >= b. Stripper pre-release-
// suffiks ("1.2.3-beta.1" → "1.2.3") fordi App Store / Play Store ikke
// publiserer pre-release-versjoner til vanlige kunder uansett.
function semverGte(a: string, b: string): boolean {
  const norm = (v: string) => v.split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
  const pa = norm(a);
  const pb = norm(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return true;
}

export function registerAppVersionV1(app: Express): void {
  app.get(
    "/api/v1/app-version-check",
    requireBaasKey, rateLimitMiddleware, requireScope("devices:read"),
    async (req: Request, res: Response) => {
      try {
        const ctx = requireApiContext(req);
        const appVersion = String(req.query.app_version ?? "").trim();
        const osRaw = String(req.query.os ?? "").trim();
        const os = osRaw === "ios" || osRaw === "android" || osRaw === "web" ? osRaw : null;
        const bundleId = req.query.app_bundle_id ? String(req.query.app_bundle_id) : null;

        if (!appVersion || !os) {
          return res.status(400).json({
            error: "missing_params",
            message: "app_version og os er påkrevd",
          });
        }

        // Hent policy: foretrekk bundle-spesifikk over null-bundle.
        const r = await db.execute(sql`
          SELECT min_supported_version, latest_version, upgrade_url, message
          FROM app_version_policies
          WHERE tenant_id = ${ctx.tenantId}
            AND is_active = true
            AND os = ${os}
            AND (app_bundle_id IS NULL OR app_bundle_id = ${bundleId})
          ORDER BY app_bundle_id NULLS LAST
          LIMIT 1
        `);
        const row = ((r as unknown as { rows?: PolicyRow[] }).rows ?? [])[0];

        if (!row) {
          // Ingen policy registrert ⇒ fri bane.
          return res.json({
            action: "ok",
            app_version: appVersion,
            checked_at: new Date().toISOString(),
          });
        }

        let action: "ok" | "upgrade" | "block" = "ok";
        if (!semverGte(appVersion, row.min_supported_version)) {
          action = "block";
        } else if (row.latest_version && !semverGte(appVersion, row.latest_version)) {
          action = "upgrade";
        }

        res.setHeader("Cache-Control", "public, max-age=300");
        res.json({
          action,
          app_version: appVersion,
          min_supported_version: row.min_supported_version,
          latest_version: row.latest_version,
          upgrade_url: row.upgrade_url,
          message: row.message,
          checked_at: new Date().toISOString(),
        });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
