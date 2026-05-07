// Task #1534 — Tell konverteringer pr segment automatisk fra checkout.
//
// `campaign_pages.conversions` og `conversions_by_segment` blir aldri
// inkrementert noe sted i kodebasen — bare `views`/`viewsBySegment` skrives
// fra `/api/lp/:slug`. Resultatet er at CVR-tallet i segment-rapporten
// alltid står i 0. Denne tjenesten kobler ordre-fullføring fra
// `checkout-pipeline` tilbake til riktig landings-side via UTM eller
// `landingPage`-feltet, og inkrementerer både totalt og per segment
// atomisk i samme UPDATE.
import { db } from "../db";
import { sql } from "drizzle-orm";
import type { SegmentKey } from "@shared/contracts/storefront-v1";
import { logger } from "../logger";

const VALID_SEGMENTS: ReadonlyArray<SegmentKey> = ["anonymous", "returning", "subscriber"];
const SLUG_FROM_PATH_RE = /\/lp\/([a-z0-9][a-z0-9-]*)/i;

function normalizeSlug(s: string): string {
  return s.trim().toLowerCase();
}

// Resolverer hvilken landings-side-slug en ordre kan tilbakeføres til.
// Prioritet: utmContent (settes av `generateUtmParams` til selve sluggen
// — eller `<slug>-<variantLabel>` for A/B-varianter), deretter første
// `/lp/<slug>` i `landingPage`. Returnerer 1–2 kandidater i prioritert
// rekkefølge slik at oppslaget kan strippe variant-suffixen som fallback.
export function resolveCampaignSlugCandidates(args: {
  utmContent?: string | null;
  landingPage?: string | null;
}): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (s: string | null | undefined) => {
    if (!s) return;
    const n = normalizeSlug(s);
    if (n.length === 0 || seen.has(n)) return;
    seen.add(n);
    out.push(n);
  };

  if (args.utmContent) {
    const utm = normalizeSlug(args.utmContent);
    push(utm);
    // A/B-varianter: utmContent = `<slug>-<label>` (typisk `-b`/`-c`).
    // Hvis en sti finnes med kortere prefiks fanger vi den som fallback.
    const lastDash = utm.lastIndexOf("-");
    if (lastDash > 0) push(utm.slice(0, lastDash));
  }
  if (args.landingPage) {
    const m = SLUG_FROM_PATH_RE.exec(args.landingPage);
    if (m && m[1]) push(m[1]);
  }
  return out;
}

export async function recordCampaignPageConversion(args: {
  utmContent?: string | null;
  landingPage?: string | null;
  segment: SegmentKey | string | null | undefined;
}): Promise<{ matched: boolean; pageId?: string; slug?: string }> {
  const candidates = resolveCampaignSlugCandidates({
    utmContent: args.utmContent ?? null,
    landingPage: args.landingPage ?? null,
  });
  if (candidates.length === 0) return { matched: false };

  const segment: SegmentKey = (
    typeof args.segment === "string" && (VALID_SEGMENTS as ReadonlyArray<string>).includes(args.segment)
      ? args.segment
      : "anonymous"
  ) as SegmentKey;

  try {
    // Plukk den raden som matcher først i prioritert rekkefølge — slik
    // unngår vi at et kortere prefiks-treff (variant-fallback) overstyrer
    // det eksakte utmContent-treffet hvis begge eksisterer.
    const sel = await db.execute(sql`
      SELECT id, slug FROM campaign_pages
       WHERE slug = ANY(${candidates}::text[])
       ORDER BY array_position(${candidates}::text[], slug) ASC
       LIMIT 1
    `);
    const found = (sel.rows as Array<{ id: string; slug: string }>)[0];
    if (!found) return { matched: false };

    // Atomisk: bump totalt + per segment i én UPDATE. `jsonb_set` med
    // create_missing=true initialiserer feltet hvis kolonnen kun har {}.
    await db.execute(sql`
      UPDATE campaign_pages
         SET conversions = COALESCE(conversions, 0) + 1,
             conversions_by_segment = jsonb_set(
               COALESCE(conversions_by_segment, '{}'::jsonb),
               ARRAY[${segment}],
               to_jsonb(COALESCE((conversions_by_segment->>${segment})::int, 0) + 1),
               true
             )
       WHERE id = ${found.id}
    `);
    return { matched: true, pageId: found.id, slug: found.slug };
  } catch (err) {
    logger.warn("CampaignPageConversion", "Failed to bump conversions", {
      err: err instanceof Error ? err.message : String(err),
      candidates,
      segment,
    });
    return { matched: false };
  }
}
