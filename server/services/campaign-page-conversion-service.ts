// Task #1534 — Tell konverteringer pr segment automatisk fra checkout.
//
// `campaign_pages.conversions` og `conversions_by_segment` blir aldri
// inkrementert noe sted i kodebasen — bare `views`/`viewsBySegment` skrives
// fra `/api/lp/:slug`. Resultatet er at CVR-tallet i segment-rapporten
// alltid står i 0. Denne tjenesten kobler ordre-fullføring fra
// `checkout-pipeline` tilbake til riktig landings-side via UTM eller
// `landingPage`-feltet, og inkrementerer både totalt og per segment
// atomisk i samme UPDATE.
//
// Task #1543 — Indirekte attribusjon via touchpoints.
// Ordrer der kunden besøkte landings-siden, klikket seg videre til
// produkt-siden og fullførte derfra hadde verken `utmContent` eller
// `/lp/<slug>` på selve checkout-requesten, og ble dermed aldri talt.
// Vi faller nå tilbake til `touchpoints`-tabellen og slår opp
// `/lp/<slug>`-besøk for samme `visitorId`/`sessionId` innenfor et
// attribusjons-vindu (default 7 dager). Modellen kan konfigureres via
// `CAMPAIGN_PAGE_ATTRIBUTION_MODEL` (`first_touch` | `last_touch`,
// default `last_touch`) og `CAMPAIGN_PAGE_ATTRIBUTION_WINDOW_DAYS`
// (default 7). Direkte attribusjon prioriteres alltid foran indirekte,
// og hver checkout bumper konverteringen for kun én side, så det er
// ingen risiko for dobbel-telling når begge kildene matcher samme
// kampanje-side.
import { db } from "../db";
import { sql } from "drizzle-orm";
import type { SegmentKey } from "@shared/contracts/storefront-v1";
import { logger } from "../logger";

const VALID_SEGMENTS: ReadonlyArray<SegmentKey> = ["anonymous", "returning", "subscriber"];
const SLUG_FROM_PATH_RE = /\/lp\/([a-z0-9][a-z0-9-]*)/i;

export type AttributionModel = "first_touch" | "last_touch";

export interface AttributionConfig {
  model: AttributionModel;
  windowDays: number;
}

const DEFAULT_ATTRIBUTION_MODEL: AttributionModel = "last_touch";
const DEFAULT_ATTRIBUTION_WINDOW_DAYS = 7;

export function resolveAttributionConfig(env: NodeJS.ProcessEnv = process.env): AttributionConfig {
  const rawModel = (env.CAMPAIGN_PAGE_ATTRIBUTION_MODEL ?? "").trim().toLowerCase();
  const model: AttributionModel =
    rawModel === "first_touch" || rawModel === "last_touch"
      ? (rawModel as AttributionModel)
      : DEFAULT_ATTRIBUTION_MODEL;
  const rawDays = Number(env.CAMPAIGN_PAGE_ATTRIBUTION_WINDOW_DAYS);
  const windowDays =
    Number.isFinite(rawDays) && rawDays > 0 && rawDays <= 90
      ? Math.floor(rawDays)
      : DEFAULT_ATTRIBUTION_WINDOW_DAYS;
  return { model, windowDays };
}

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

// Slår opp historiske `/lp/<slug>`-touchpoints for besøkeren innenfor
// attribusjons-vinduet. Returnerer slug-kandidater i den rekkefølgen
// attribusjons-modellen tilsier (last_touch = nyeste først, first_touch
// = eldste først). Vi henter rader uten å aggregere så vi kan velge
// første kjente kampanje-side i samme rekkefølge.
async function resolveTouchpointSlugCandidates(args: {
  visitorId?: string | null;
  sessionId?: string | null;
  config: AttributionConfig;
}): Promise<string[]> {
  const visitorId = args.visitorId?.trim() || null;
  const sessionId = args.sessionId?.trim() || null;
  if (!visitorId && !sessionId) return [];

  const orderDir = args.config.model === "first_touch" ? sql`ASC` : sql`DESC`;
  const windowDays = args.config.windowDays;

  try {
    const result = await db.execute<{ page: string }>(sql`
      SELECT page
        FROM touchpoints
       WHERE created_at >= NOW() - (${windowDays}::int * INTERVAL '1 day')
         AND page ~* '/lp/[a-z0-9][a-z0-9-]*'
         AND (
           (${visitorId}::text IS NOT NULL AND visitor_id = ${visitorId})
           OR (${sessionId}::text IS NOT NULL AND session_id = ${sessionId})
         )
       ORDER BY created_at ${orderDir}
       LIMIT 50
    `);
    const rows =
      (result as unknown as { rows?: Array<{ page: string }> }).rows ?? [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const m = SLUG_FROM_PATH_RE.exec(r.page);
      if (!m || !m[1]) continue;
      const slug = m[1].toLowerCase();
      if (seen.has(slug)) continue;
      seen.add(slug);
      out.push(slug);
    }
    return out;
  } catch (err) {
    logger.warn("CampaignPageConversion", "Touchpoint fallback lookup failed", {
      err: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

export async function recordCampaignPageConversion(args: {
  utmContent?: string | null;
  landingPage?: string | null;
  segment: SegmentKey | string | null | undefined;
  visitorId?: string | null;
  sessionId?: string | null;
  attribution?: AttributionConfig;
}): Promise<{ matched: boolean; pageId?: string; slug?: string; source?: "direct" | "touchpoint" }> {
  const config = args.attribution ?? resolveAttributionConfig();
  const directCandidates = resolveCampaignSlugCandidates({
    utmContent: args.utmContent ?? null,
    landingPage: args.landingPage ?? null,
  });

  const segment: SegmentKey = (
    typeof args.segment === "string" && (VALID_SEGMENTS as ReadonlyArray<string>).includes(args.segment)
      ? args.segment
      : "anonymous"
  ) as SegmentKey;

  try {
    let source: "direct" | "touchpoint" = "direct";
    let found: { id: string; slug: string } | undefined;

    if (directCandidates.length > 0) {
      // Plukk den raden som matcher først i prioritert rekkefølge — slik
      // unngår vi at et kortere prefiks-treff (variant-fallback) overstyrer
      // det eksakte utmContent-treffet hvis begge eksisterer.
      const sel = await db.execute(sql`
        SELECT id, slug FROM campaign_pages
         WHERE slug = ANY(${directCandidates}::text[])
         ORDER BY array_position(${directCandidates}::text[], slug) ASC
         LIMIT 1
      `);
      found = (sel.rows as Array<{ id: string; slug: string }>)[0];
    }

    if (!found) {
      // Indirekte attribusjon: kunden klikket seg fra landings-side til
      // produkt-side før checkout. Slå opp `/lp/<slug>` i touchpoints for
      // samme besøker i vinduet.
      const tpCandidates = await resolveTouchpointSlugCandidates({
        visitorId: args.visitorId ?? null,
        sessionId: args.sessionId ?? null,
        config,
      });
      if (tpCandidates.length > 0) {
        const sel = await db.execute(sql`
          SELECT id, slug FROM campaign_pages
           WHERE slug = ANY(${tpCandidates}::text[])
           ORDER BY array_position(${tpCandidates}::text[], slug) ASC
           LIMIT 1
        `);
        found = (sel.rows as Array<{ id: string; slug: string }>)[0];
        if (found) source = "touchpoint";
      }
    }

    if (!found) return { matched: false };

    // Atomisk: bump totalt + per segment i én UPDATE. `jsonb_set` med
    // create_missing=true initialiserer feltet hvis kolonnen kun har {}.
    // Hver checkout bumper kun én side (denne raden), så direkte+indirekte
    // kan aldri dobbel-telle samme ordre.
    // Task #1544 — Bump i tillegg `direct_conversions` eller
    // `indirect_conversions` etter hvilken kilde matcheren valgte, slik at
    // segment-rapporten kan vise begge tallene side om side. Vi bruker
    // CASE i samme UPDATE for å holde det atomisk og unngå race-conditions.
    const isDirect = source === "direct";
    // Task #1585 — Bump i tillegg `conversions_by_segment_attribution`
    // på riktig (segment × kilde)-bøtte i samme UPDATE. Vi sikrer først
    // at segment-objektet finnes (`|| jsonb_build_object(...)`) før vi
    // kjører `jsonb_set` på leaf-pathen, fordi `jsonb_set` med
    // create_missing=true bare oppretter sluttnoden hvis foreldre-
    // objektet allerede er et objekt.
    const attrField = isDirect ? "direct" : "indirect";
    await db.execute(sql`
      UPDATE campaign_pages
         SET conversions = COALESCE(conversions, 0) + 1,
             direct_conversions = COALESCE(direct_conversions, 0) + ${isDirect ? 1 : 0},
             indirect_conversions = COALESCE(indirect_conversions, 0) + ${isDirect ? 0 : 1},
             conversions_by_segment = jsonb_set(
               COALESCE(conversions_by_segment, '{}'::jsonb),
               ARRAY[${segment}],
               to_jsonb(COALESCE((conversions_by_segment->>${segment})::int, 0) + 1),
               true
             ),
             conversions_by_segment_attribution = jsonb_set(
               COALESCE(conversions_by_segment_attribution, '{}'::jsonb)
                 || jsonb_build_object(
                      ${segment}::text,
                      COALESCE(conversions_by_segment_attribution->${segment}, '{}'::jsonb)
                    ),
               ARRAY[${segment}, ${attrField}],
               to_jsonb(
                 COALESCE(
                   (conversions_by_segment_attribution->${segment}->>${attrField})::int,
                   0
                 ) + 1
               ),
               true
             )
       WHERE id = ${found.id}
    `);

    // Task #1540 — Bump også daglig tidsserie-rad pr (page, segment) slik
    // at LandingsBygger kan tegne CVR-trend, ikke bare visnings-trend.
    // Bruker UTC-dato (samme som visnings-bumpen i `/api/lp/:slug`) for
    // å holde seg konsistent med resten av rapport-jobbene. Feil her må
    // ikke velte selve konverterings-tellingen — vi logger og går videre.
    try {
      const today = new Date().toISOString().slice(0, 10);
      await db.execute(sql`
        INSERT INTO campaign_page_segment_views_daily (page_id, segment, day, views, conversions)
        VALUES (${found.id}, ${segment}, ${today}::date, 0, 1)
        ON CONFLICT (page_id, segment, day)
        DO UPDATE SET conversions = campaign_page_segment_views_daily.conversions + 1
      `);
    } catch (err) {
      logger.warn("CampaignPageConversion", "daglig segment-konverteringer logging feilet", {
        err: err instanceof Error ? err.message : String(err),
        pageId: found.id,
        segment,
      });
    }

    return { matched: true, pageId: found.id, slug: found.slug, source };
  } catch (err) {
    logger.warn("CampaignPageConversion", "Failed to bump conversions", {
      err: err instanceof Error ? err.message : String(err),
      directCandidates,
      segment,
    });
    return { matched: false };
  }
}
