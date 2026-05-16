// Task #2491 — Public well-known-routes for universal links / app links.
//
// Apple og Google krever at disse filene serveres på roten av domenet
// uten redirect og med Content-Type application/json. Vi resolver
// front-en basert på Host-header (samme mekanisme som storefront-
// resolveren) og henter mobile-app-konfig fra `fronts.settings.mobileApp`.

import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { buildAppleAppSiteAssociation, buildAssetLinks } from "../services/push/deep-links";

interface FrontSettings {
  mobileApp?: {
    appleAppIds?: string[];
    androidApps?: Array<{ packageName: string; sha256Fingerprints: string[] }>;
    paths?: string[];
  };
}

async function resolveFrontByHost(host: string | undefined): Promise<{ id: string; settings: FrontSettings | null } | null> {
  if (!host) return null;
  const cleanHost = host.split(":")[0].toLowerCase();
  const r = await db.execute(sql`
    SELECT id, settings FROM fronts
    WHERE LOWER(domain) = ${cleanHost}
       OR ${cleanHost} = ANY(SELECT LOWER(unnest(host_aliases)))
    LIMIT 1
  `).catch(() => ({ rows: [] as Array<{ id: string; settings: FrontSettings | null }> }));
  return ((r as unknown as { rows?: Array<{ id: string; settings: FrontSettings | null }> }).rows ?? [])[0] ?? null;
}

export function registerWellKnownAppLinksRoutes(app: Express): void {
  app.get("/.well-known/apple-app-site-association", async (req: Request, res: Response) => {
    const front = await resolveFrontByHost(req.headers.host);
    const cfg = front?.settings?.mobileApp ?? {};
    const payload = buildAppleAppSiteAssociation({
      appleAppIds: cfg.appleAppIds ?? [],
      androidApps: [],
      paths: cfg.paths,
    });
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.json(payload);
  });

  app.get("/.well-known/assetlinks.json", async (req: Request, res: Response) => {
    const front = await resolveFrontByHost(req.headers.host);
    const cfg = front?.settings?.mobileApp ?? {};
    const payload = buildAssetLinks({
      appleAppIds: [],
      androidApps: cfg.androidApps ?? [],
      paths: cfg.paths,
    });
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.json(payload);
  });
}
