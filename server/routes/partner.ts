import type { Express, Request, Response, NextFunction } from "express";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { partners, sessions, pageViews, conversions, orders, funnelEvents, adCampaigns, adSets, adCreativeVariants, adCreatives, campaignLandingPages, brandGalleryAssets, partnerVariantRequests, fronts } from "@shared/schema";
import { eq, and, desc, gte, sql, count, inArray } from "drizzle-orm";
import * as brandResearch from "../engines/brand-research-engine";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { loginLimiter } from "./shared";

const TIMING_SAFE_DUMMY_HASH = bcrypt.hashSync("timing_safe_dummy_partner", 12);

// Task #711 — Idempotent kolonne-sjekk så `partners.front_id` finnes selv
// før neste `drizzle-kit push`. Drives én gang ved server-oppstart fra
// `registerPartnerRoutes`. Vi bruker `IF NOT EXISTS` slik at det er trygt
// å kalle gjentatte ganger og i dev/prod uten migrasjons-koreografi.
let frontIdColumnEnsured: Promise<void> | null = null;
async function ensurePartnersFrontIdColumn(): Promise<void> {
  if (frontIdColumnEnsured) return frontIdColumnEnsured;
  frontIdColumnEnsured = (async () => {
    try {
      await db.execute(sql`ALTER TABLE partners ADD COLUMN IF NOT EXISTS front_id VARCHAR`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS partners_front_idx ON partners (front_id)`);
    } catch (err) {
      console.warn("[Partner] Kunne ikke sikre front_id-kolonne (kjører videre):", err);
      frontIdColumnEnsured = null; // Tillat retry senere.
    }
  })();
  return frontIdColumnEnsured;
}

// Task #1041 — Engangs-backfill av `partners.frontId` for partnere som
// fortsatt har null etter Task #711-migrasjonen. Vi gjetter ut fra UTM-
// kildene partneren allerede er knyttet til: hvis alle ad-kampanjer som
// matcher partnerens `utm_sources` peker på samme `frontId`, kan vi trygt
// sette det. Hvis kampanjene spriker (flere fronts) eller mangler front
// tilhørighet, lar vi det stå tomt og logger som "manuelt-overstyr" så
// admin kan rydde det opp via UI-en.
//
// Idempotent på flere måter:
//   1. Vi velger kun partnere med `front_id IS NULL`, så allerede satte
//      verdier overstyres aldri.
//   2. UPDATE-en setter samme verdi ved gjenkjøring (ingen sideeffekter).
//   3. Hooken ved oppstart kjører kun én gang per prosess, men selve
//      `runPartnerFrontIdBackfill` er trygg å kalle gjentatte ganger
//      (også via admin-endepunktet under).
export type PartnerFrontIdBackfillResult = {
  scanned: number;
  updated: number;
  ambiguous: Array<{ partnerId: string; partnerName: string; utmSources: string[]; candidateFrontIds: string[] }>;
  noMatch: Array<{ partnerId: string; partnerName: string; utmSources: string[] }>;
};

export async function runPartnerFrontIdBackfill(): Promise<PartnerFrontIdBackfillResult> {
  await ensurePartnersFrontIdColumn();
  const candidates = await db.select({
    id: partners.id,
    name: partners.name,
    utmSources: partners.utmSources,
  }).from(partners)
    .where(and(sql`${partners.frontId} IS NULL`, sql`COALESCE(array_length(${partners.utmSources}, 1), 0) > 0`));

  const result: PartnerFrontIdBackfillResult = {
    scanned: candidates.length,
    updated: 0,
    ambiguous: [],
    noMatch: [],
  };

  for (const partner of candidates) {
    const sources = (partner.utmSources || []).filter((s): s is string => typeof s === "string" && s.length > 0);
    if (sources.length === 0) continue;

    // Slå opp distinkte front-tilhørigheter blant ad-kampanjer som matcher
    // disse UTM-kildene. Vi ekskluderer rader uten frontId så de ikke
    // forstyrrer entydigheten — ingen frontId betyr "default-front" og er
    // ikke pålitelig nok til å backfille på.
    const rows = await db.selectDistinct({ frontId: adCampaigns.frontId }).from(adCampaigns)
      .where(and(
        inArray(adCampaigns.utmSource, sources),
        sql`${adCampaigns.frontId} IS NOT NULL`,
      ));
    const candidateFrontIds = rows.map(r => r.frontId).filter((v): v is string => typeof v === "string");

    if (candidateFrontIds.length === 0) {
      result.noMatch.push({ partnerId: partner.id, partnerName: partner.name, utmSources: sources });
      continue;
    }
    if (candidateFrontIds.length > 1) {
      result.ambiguous.push({ partnerId: partner.id, partnerName: partner.name, utmSources: sources, candidateFrontIds });
      console.warn(
        `[Partner] frontId-backfill: partner "${partner.name}" (${partner.id}) treffer flere fronts ` +
        `(${candidateFrontIds.join(", ")}) via UTM-kilder ${sources.join(", ")} — manuelt-overstyr kreves.`
      );
      continue;
    }

    const [unique] = candidateFrontIds;
    // Dobbeltsjekk at fronten faktisk eksisterer før vi skriver — beskytter
    // mot dangling FK om en front nylig ble slettet.
    const [front] = await db.select({ id: fronts.id }).from(fronts).where(eq(fronts.id, unique)).limit(1);
    if (!front) {
      result.noMatch.push({ partnerId: partner.id, partnerName: partner.name, utmSources: sources });
      continue;
    }

    // `WHERE front_id IS NULL` gjør at samtidige kjøringer ikke kan
    // overstyre en verdi admin nettopp har satt manuelt.
    const updated = await db.update(partners)
      .set({ frontId: unique })
      .where(and(eq(partners.id, partner.id), sql`${partners.frontId} IS NULL`))
      .returning({ id: partners.id });
    if (updated.length > 0) result.updated += 1;
  }

  if (result.updated > 0 || result.ambiguous.length > 0) {
    console.log(
      `[Partner] frontId-backfill ferdig: skannet=${result.scanned} ` +
      `oppdatert=${result.updated} tvetydig=${result.ambiguous.length} ingen-treff=${result.noMatch.length}`
    );
  }
  return result;
}

let frontIdBackfillStarted = false;
function startPartnerFrontIdBackfillOnce(): void {
  if (frontIdBackfillStarted) return;
  frontIdBackfillStarted = true;
  // Forsink litt så kolonne-sikringen og evt. drizzle-push rekker først.
  setTimeout(() => {
    runPartnerFrontIdBackfill().catch(err => {
      console.warn("[Partner] frontId-backfill feilet (kjører videre):", err);
      frontIdBackfillStarted = false; // Tillat retry via admin-endepunktet.
    });
  }, 5000).unref?.();
}

// Task #711 — Bygger en "riktig" portal-URL for partneren basert på den
// fronten de tilhører. Brukes kun i `/api/partner/me`-svaret slik at UI
// kan vise én klar lenke i stedet for å gjette på subdomene-mønster i
// frontend-bundlen. Logikken speiler portal-tenant-resolveren:
//   1. Hvis fronten har et eksplisitt `domain`, bruk det.
//   2. Ellers swap første label i request-host med front-slug
//      (`royal-tan.partner.matrixcore.no` → `vita-pura.partner.matrixcore.no`).
//   3. Som siste utvei: ?tenant-query mot samme host.
function buildPartnerPortalUrl(req: Request, front: { slug: string; domain: string | null }): string {
  if (front.domain) {
    const trimmed = front.domain.replace(/^https?:\/\//i, "").replace(/\/$/, "");
    return `https://${trimmed}/`;
  }
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim() || req.protocol || "https";
  const hostHeader = (req.headers["x-forwarded-host"] as string | undefined) || req.get("host") || "";
  const host = hostHeader.split(",")[0]?.trim() || "";
  if (!host) return `/?tenant=${encodeURIComponent(front.slug)}`;
  // Swap første label hvis det ser ut som en subdomene-tenant. Ellers
  // legg til ?tenant= så brukeren havner riktig på single-host-deploy.
  const parts = host.split(".");
  if (parts.length >= 3 && /^[a-z0-9-]+$/i.test(parts[0] || "")) {
    parts[0] = front.slug;
    return `${proto}://${parts.join(".")}/`;
  }
  return `${proto}://${host}/?tenant=${encodeURIComponent(front.slug)}`;
}

async function requirePartnerAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.partnerId) {
    return res.status(401).json({ error: "Ikke autentisert" });
  }
  try {
    const [partner] = await db.select({
      id: partners.id,
      isActive: partners.isActive,
      utmSources: partners.utmSources,
    }).from(partners)
      .where(and(eq(partners.id, req.session.partnerId), eq(partners.isActive, true)))
      .limit(1);
    if (!partner) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: "Partner deaktivert eller slettet" });
    }
    req.session.partnerUtmSources = partner.utmSources || [];
    return next();
  } catch {
    return res.status(500).json({ error: "Autentiseringsfeil" });
  }
}

function clampDays(val: string | undefined, def: number): number {
  const n = parseInt(val || String(def), 10);
  if (isNaN(n) || n < 1) return def;
  if (n > 365) return 365;
  return n;
}

export function registerPartnerRoutes(app: Express) {
  // Sørg for at front_id-kolonnen finnes så snart partner-rutene er
  // registrert. Asynkront — vi blokkerer ikke server-oppstart på det.
  void ensurePartnersFrontIdColumn();
  // Task #1041 — Backfill `partners.frontId` for eksisterende partnere
  // ut fra deres UTM-kilder, slik at mismatch-vakten beskytter alle.
  startPartnerFrontIdBackfillOnce();

  // Task #1041 — Manuell trigger så admin kan kjøre backfillen igjen
  // etter at nye partnere/kampanjer har kommet til, og se hvem som ikke
  // kunne avgjøres entydig (krever manuelt overstyr).
  app.post("/api/admin/partners/backfill-front-id", requireAdmin, async (_req, res) => {
    try {
      const result = await runPartnerFrontIdBackfill();
      res.json(result);
    } catch (err) {
      console.error("[Admin] frontId-backfill feilet:", err);
      res.status(500).json({ error: "Backfill feilet" });
    }
  });

  app.post("/api/partner/login", loginLimiter, async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "E-post og passord er påkrevd" });
    }
    try {
      const [partner] = await db.select().from(partners)
        .where(and(eq(partners.email, email.toLowerCase().trim()), eq(partners.isActive, true)))
        .limit(1);

      if (!partner) {
        await bcrypt.compare(password, TIMING_SAFE_DUMMY_HASH);
        return res.status(401).json({ error: "Feil e-post eller passord" });
      }

      const valid = await bcrypt.compare(password, partner.passwordHash);
      if (!valid) {
        return res.status(401).json({ error: "Feil e-post eller passord" });
      }

      // Task #1042 — Sjekk tenant-mismatch FØR vi oppretter en sesjon.
      // Hvis partneren tilhører en annen front enn den request-et kommer
      // fra, returnerer vi `wrong_tenant`-svar med URL til riktig portal,
      // slik at frontend kan vise samme blokkerende skjerm uten å først
      // logge brukeren inn (og uten å lekke "feil passord"-feilen).
      const requestFrontId = req.front?.front?.id ?? null;
      const partnerFrontId = partner.frontId ?? null;
      if (partnerFrontId && requestFrontId && partnerFrontId !== requestFrontId) {
        let homeFront: { id: string; slug: string; name: string; portalUrl: string } | null = null;
        const [front] = await db.select({
          id: fronts.id,
          slug: fronts.slug,
          name: fronts.name,
          domain: fronts.domain,
        }).from(fronts).where(eq(fronts.id, partnerFrontId)).limit(1);
        if (front) {
          homeFront = {
            id: front.id,
            slug: front.slug,
            name: front.name,
            portalUrl: buildPartnerPortalUrl(req, { slug: front.slug, domain: front.domain }),
          };
        }
        return res.status(409).json({
          error: "wrong_tenant",
          wrongTenant: true,
          email: partner.email,
          homeFront,
        });
      }

      req.session.regenerate((err) => {
        if (err) return res.status(500).json({ error: "Innloggingsfeil" });
        req.session.partnerId = partner.id;
        req.session.partnerUtmSources = partner.utmSources || [];
        return res.json({
          success: true,
          partner: {
            id: partner.id,
            name: partner.name,
            email: partner.email,
            frontId: partner.frontId ?? null,
          },
        });
      });
    } catch (error) {
      console.error("[Partner] Login error:", error);
      return res.status(500).json({ error: "Innloggingsfeil" });
    }
  });

  app.post("/api/partner/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) return res.status(500).json({ error: "Kunne ikke logge ut" });
      res.json({ success: true });
    });
  });

  app.get("/api/partner/me", async (req, res) => {
    if (!req.session.partnerId) {
      return res.json({ authenticated: false });
    }
    try {
      const [partner] = await db.select({
        id: partners.id,
        name: partners.name,
        email: partners.email,
        utmSources: partners.utmSources,
        campaignIds: partners.campaignIds,
        campaignAccess: partners.campaignAccess,
        frontId: partners.frontId,
      }).from(partners).where(and(eq(partners.id, req.session.partnerId), eq(partners.isActive, true))).limit(1);
      if (!partner) {
        req.session.destroy(() => {});
        return res.json({ authenticated: false });
      }

      // Task #711 — Slå opp partnerens "hjemme-front" så portalen kan vise
      // tydelig feilmelding ved tenant-mismatch (og bygge en klikkbar
      // returner-til-riktig-portal-lenke). Vi inkluderer alltid feltene,
      // også når frontId er null — slik at frontend slipper å fingerlege
      // gjette på undefined vs. null.
      let homeFront: { id: string; slug: string; name: string; portalUrl: string } | null = null;
      if (partner.frontId) {
        const [front] = await db.select({
          id: fronts.id,
          slug: fronts.slug,
          name: fronts.name,
          domain: fronts.domain,
        }).from(fronts).where(eq(fronts.id, partner.frontId)).limit(1);
        if (front) {
          homeFront = {
            id: front.id,
            slug: front.slug,
            name: front.name,
            portalUrl: buildPartnerPortalUrl(req, { slug: front.slug, domain: front.domain }),
          };
        }
      }

      return res.json({
        authenticated: true,
        partner: {
          ...partner,
          frontId: partner.frontId ?? null,
          homeFront,
        },
      });
    } catch {
      return res.json({ authenticated: false });
    }
  });

  app.get("/api/partner/overview", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) {
        return res.json({
          visitors: 0, uniqueVisitors: 0, pageViews: 0, conversions: 0,
          conversionRate: 0, revenue: 0, pagesPerSession: 0,
          avgTimeOnPage: 0, bounceRate: 0,
        });
      }

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const [
        sessionData,
        pvData,
        convData,
        revenueData,
        avgDuration,
        sessionPageCounts,
      ] = await Promise.all([
        db.select({
          total: count(),
          unique: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
        }).from(sessions)
          .where(and(
            gte(sessions.firstSeen, startDate),
            inArray(sessions.utmSource, utmSources)
          )),

        db.select({ count: count() }).from(pageViews)
          .where(and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE utm_source = ANY(${utmSources}) AND first_seen >= ${startDate})`
          )),

        db.select({ count: count() }).from(conversions)
          .where(and(
            gte(conversions.createdAt, startDate),
            inArray(conversions.utmSource, utmSources)
          )),

        db.select({
          total: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
        }).from(orders)
          .where(and(
            gte(orders.createdAt, startDate),
            inArray(orders.utmSource, utmSources),
            sql`${orders.status} IN ('completed', 'processing')`
          )),

        db.select({
          avg: sql<number>`COALESCE(AVG(NULLIF(${pageViews.duration}, 0)), 0)`,
        }).from(pageViews)
          .where(and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE utm_source = ANY(${utmSources}) AND first_seen >= ${startDate})`
          )),

        db.select({
          sessionId: pageViews.sessionId,
          pageCount: count(),
        }).from(pageViews)
          .where(and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE utm_source = ANY(${utmSources}) AND first_seen >= ${startDate})`
          ))
          .groupBy(pageViews.sessionId),
      ]);

      const totalSessions = Number(sessionData[0]?.total ?? 0);
      const uniqueVisitors = Number(sessionData[0]?.unique ?? 0);
      const totalPvs = Number(pvData[0]?.count ?? 0);
      const totalConvs = Number(convData[0]?.count ?? 0);
      const totalRevenue = Number(revenueData[0]?.total ?? 0);
      const avgTime = Math.round(Number(avgDuration[0]?.avg ?? 0));

      const pagesPerSession = totalSessions > 0
        ? Math.round((totalPvs / totalSessions) * 10) / 10
        : 0;

      const bounceSessions = sessionPageCounts.filter(s => Number(s.pageCount) === 1).length;
      const bounceRate = totalSessions > 0
        ? Math.round((bounceSessions / totalSessions) * 10000) / 100
        : 0;

      const conversionRate = uniqueVisitors > 0
        ? Math.round((totalConvs / uniqueVisitors) * 10000) / 100
        : 0;

      res.json({
        visitors: totalSessions,
        uniqueVisitors,
        pageViews: totalPvs,
        conversions: totalConvs,
        conversionRate,
        revenue: totalRevenue,
        pagesPerSession,
        avgTimeOnPage: avgTime,
        bounceRate,
      });
    } catch (error) {
      console.error("[Partner] Overview error:", error);
      res.status(500).json({ error: "Kunne ikke hente oversikt" });
    }
  });

  app.get("/api/partner/daily-trends", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) return res.json([]);

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const [sessByDate, convByDate] = await Promise.all([
        db.select({
          date: sql<string>`DATE(${sessions.firstSeen})`,
          count: count(),
        }).from(sessions)
          .where(and(
            gte(sessions.firstSeen, startDate),
            inArray(sessions.utmSource, utmSources)
          ))
          .groupBy(sql`DATE(${sessions.firstSeen})`)
          .orderBy(sql`DATE(${sessions.firstSeen})`),

        db.select({
          date: sql<string>`DATE(${conversions.createdAt})`,
          count: count(),
        }).from(conversions)
          .where(and(
            gte(conversions.createdAt, startDate),
            inArray(conversions.utmSource, utmSources)
          ))
          .groupBy(sql`DATE(${conversions.createdAt})`)
          .orderBy(sql`DATE(${conversions.createdAt})`),
      ]);

      const dateMap = new Map<string, { date: string; sessions: number; conversions: number }>();
      for (const row of sessByDate) {
        const d = String(row.date);
        dateMap.set(d, { date: d, sessions: Number(row.count), conversions: 0 });
      }
      for (const row of convByDate) {
        const d = String(row.date);
        if (!dateMap.has(d)) dateMap.set(d, { date: d, sessions: 0, conversions: 0 });
        dateMap.get(d)!.conversions = Number(row.count);
      }

      const result = Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      res.json(result);
    } catch (error) {
      console.error("[Partner] Daily trends error:", error);
      res.status(500).json({ error: "Kunne ikke hente daglige trender" });
    }
  });

  app.get("/api/partner/funnel", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) {
        return res.json({ landing: 0, productView: 0, checkoutStart: 0, checkoutComplete: 0 });
      }

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const funnelData = await db.select({
        step: funnelEvents.step,
        cnt: count(),
      }).from(funnelEvents)
        .where(and(
          gte(funnelEvents.createdAt, startDate),
          inArray(funnelEvents.utmSource, utmSources)
        ))
        .groupBy(funnelEvents.step);

      const gc = (step: string) => Number(funnelData.find(r => r.step === step)?.cnt || 0);

      res.json({
        landing: gc("landing"),
        productView: gc("product_view"),
        checkoutStart: gc("checkout_start"),
        checkoutComplete: gc("checkout_complete"),
      });
    } catch (error) {
      console.error("[Partner] Funnel error:", error);
      res.status(500).json({ error: "Kunne ikke hente traktdata" });
    }
  });

  app.get("/api/partner/top-pages", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) return res.json({ landing: [], content: [] });

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const [landingPages, contentPages] = await Promise.all([
        db.select({
          page: sessions.landingPage,
          count: count(),
        }).from(sessions)
          .where(and(
            gte(sessions.firstSeen, startDate),
            inArray(sessions.utmSource, utmSources),
            sql`${sessions.landingPage} IS NOT NULL`
          ))
          .groupBy(sessions.landingPage)
          .orderBy(desc(count()))
          .limit(10),

        db.select({
          url: pageViews.url,
          views: count(),
        }).from(pageViews)
          .where(and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE utm_source = ANY(${utmSources}) AND first_seen >= ${startDate})`,
            sql`${pageViews.url} NOT LIKE '/admin%'`
          ))
          .groupBy(pageViews.url)
          .orderBy(desc(count()))
          .limit(10),
      ]);

      res.json({
        landing: landingPages.map(p => ({ page: p.page, count: Number(p.count) })),
        content: contentPages.map(p => ({ url: p.url, views: Number(p.views) })),
      });
    } catch (error) {
      console.error("[Partner] Top pages error:", error);
      res.status(500).json({ error: "Kunne ikke hente toppsider" });
    }
  });

  app.get("/api/partner/campaigns", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const utmSources = partner.utmSources || [];
      const campaignIds = partner.campaignIds || [];

      if (utmSources.length === 0 && campaignIds.length === 0) {
        return res.json({ adCampaigns: [], utmCampaigns: [] });
      }

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      let campaignList: (typeof adCampaigns.$inferSelect)[] = [];
      if (campaignIds.length > 0) {
        campaignList = await db.select().from(adCampaigns)
          .where(inArray(adCampaigns.id, campaignIds))
          .orderBy(desc(adCampaigns.createdAt));
      }

      const ordersBySource = utmSources.length > 0 ? await db.select({
        utmSource: orders.utmSource,
        utmCampaign: orders.utmCampaign,
        orderCount: count(),
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      }).from(orders)
        .where(and(
          gte(orders.createdAt, startDate),
          inArray(orders.utmSource, utmSources),
        ))
        .groupBy(orders.utmSource, orders.utmCampaign) : [];

      const sessionsBySource = utmSources.length > 0 ? await db.select({
        utmSource: sessions.utmSource,
        utmCampaign: sessions.utmCampaign,
        sessionCount: count(),
      }).from(sessions)
        .where(and(
          gte(sessions.firstSeen, startDate),
          inArray(sessions.utmSource, utmSources),
        ))
        .groupBy(sessions.utmSource, sessions.utmCampaign) : [];

      const campaignResult = campaignList.map(c => ({
        id: c.id,
        name: c.name,
        platform: c.platform,
        status: c.status,
      }));

      const utmCampaigns = new Map<string, {
        campaign: string; source: string; sessions: number; orders: number; revenue: number;
      }>();

      for (const s of sessionsBySource) {
        const key = `${s.utmSource}__${s.utmCampaign || "direct"}`;
        if (!utmCampaigns.has(key)) {
          utmCampaigns.set(key, {
            campaign: s.utmCampaign || "Direkte",
            source: s.utmSource || "",
            sessions: 0, orders: 0, revenue: 0,
          });
        }
        utmCampaigns.get(key)!.sessions += Number(s.sessionCount);
      }

      for (const o of ordersBySource) {
        const key = `${o.utmSource}__${o.utmCampaign || "direct"}`;
        if (!utmCampaigns.has(key)) {
          utmCampaigns.set(key, {
            campaign: o.utmCampaign || "Direkte",
            source: o.utmSource || "",
            sessions: 0, orders: 0, revenue: 0,
          });
        }
        const entry = utmCampaigns.get(key)!;
        entry.orders += Number(o.orderCount);
        entry.revenue += Number(o.revenue);
      }

      res.json({
        adCampaigns: campaignResult,
        utmCampaigns: Array.from(utmCampaigns.values()),
      });
    } catch (error) {
      console.error("[Partner] Campaigns error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjer" });
    }
  });

  app.get("/api/partner/portal/campaigns", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const campaignIds = partner.campaignIds || [];
      if (campaignIds.length === 0) return res.json([]);

      const campaignList = await db.select().from(adCampaigns)
        .where(inArray(adCampaigns.id, campaignIds))
        .orderBy(desc(adCampaigns.createdAt));

      const accessMap = new Map<string, string>();
      const ca = partner.campaignAccess as Array<{ campaignId: string; accessLevel: string }> || [];
      for (const a of ca) accessMap.set(a.campaignId, a.accessLevel);

      const result = campaignList.map(c => ({
        id: c.id,
        name: c.name,
        status: c.status,
        platform: c.platform,
        pricingModel: c.pricingModel,
        budget: c.budget,
        totalSpend: c.totalSpend,
        totalConversions: c.totalConversions,
        totalRevenue: c.totalRevenue,
        startDate: c.startDate,
        endDate: c.endDate,
        utmSource: c.utmSource,
        utmMedium: c.utmMedium,
        accessLevel: accessMap.get(c.id) || "read",
      }));
      res.json(result);
    } catch (error) {
      console.error("[Partner] Portal campaigns error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjer" });
    }
  });

  app.get("/api/partner/portal/campaigns/:campaignId", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const { campaignId } = req.params;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const campaignIds = partner.campaignIds || [];
      if (!campaignIds.includes(campaignId)) return res.status(403).json({ error: "Ingen tilgang" });

      const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const sets = await db.select().from(adSets).where(eq(adSets.campaignId, campaignId)).orderBy(adSets.name);
      const landingPages = await db.select().from(campaignLandingPages).where(eq(campaignLandingPages.campaignId, campaignId));

      const ca = partner.campaignAccess as Array<{ campaignId: string; accessLevel: string }> || [];
      const accessLevel = ca.find(a => a.campaignId === campaignId)?.accessLevel || "read";

      res.json({ campaign, adSets: sets, landingPages, accessLevel });
    } catch (error) {
      console.error("[Partner] Campaign detail error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjedetaljer" });
    }
  });

  app.get("/api/partner/portal/adsets/:adSetId", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const { adSetId } = req.params;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const [adSet] = await db.select().from(adSets).where(eq(adSets.id, adSetId)).limit(1);
      if (!adSet) return res.status(404).json({ error: "Adset ikke funnet" });

      const campaignIds = partner.campaignIds || [];
      if (!campaignIds.includes(adSet.campaignId)) return res.status(403).json({ error: "Ingen tilgang" });

      const variants = await db.select().from(adCreativeVariants)
        .where(eq(adCreativeVariants.adSetId, adSetId))
        .orderBy(adCreativeVariants.variantLabel);

      const landingPages = await db.select().from(campaignLandingPages)
        .where(eq(campaignLandingPages.campaignId, adSet.campaignId));

      res.json({ adSet, variants, landingPages });
    } catch (error) {
      console.error("[Partner] Adset detail error:", error);
      res.status(500).json({ error: "Kunne ikke hente adset-detaljer" });
    }
  });

  app.get("/api/partner/portal/all-variants", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const campaignIds = partner.campaignIds || [];
      if (campaignIds.length === 0) return res.json({ variants: [], campaigns: [], adSets: [] });

      const [variants, campaigns, sets] = await Promise.all([
        db.select().from(adCreativeVariants)
          .where(inArray(adCreativeVariants.campaignId, campaignIds))
          .orderBy(desc(adCreativeVariants.createdAt)),
        db.select({ id: adCampaigns.id, name: adCampaigns.name }).from(adCampaigns)
          .where(inArray(adCampaigns.id, campaignIds)),
        db.select({ id: adSets.id, name: adSets.name, campaignId: adSets.campaignId }).from(adSets)
          .where(inArray(adSets.campaignId, campaignIds)),
      ]);

      res.json({ variants, campaigns, adSets: sets });
    } catch (error) {
      console.error("[Partner] All variants error:", error);
      res.status(500).json({ error: "Kunne ikke hente varianter" });
    }
  });

  app.post("/api/partner/portal/variants", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const schema = z.object({
        campaignId: z.string(),
        adSetId: z.string(),
        headline: z.string().optional(),
        primaryText: z.string().optional(),
        description: z.string().optional(),
        callToAction: z.string().optional(),
        imageUrl: z.string().optional(),
        landingPageId: z.string().optional(),
        adFormat: z.string().optional(),
        bannerSize: z.string().optional(),
        placementType: z.string().optional(),
      });
      const parsed = schema.parse(req.body);

      const ca = partner.campaignAccess as Array<{ campaignId: string; accessLevel: string }> || [];
      const access = ca.find(a => a.campaignId === parsed.campaignId);
      if (!access || access.accessLevel !== "write") {
        return res.status(403).json({ error: "Ingen skrivetilgang til denne kampanjen" });
      }

      const campaignIds = partner.campaignIds || [];
      if (!campaignIds.includes(parsed.campaignId)) return res.status(403).json({ error: "Ingen tilgang" });

      const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, parsed.campaignId)).limit(1);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const [adSet] = await db.select().from(adSets).where(eq(adSets.id, parsed.adSetId)).limit(1);
      if (!adSet || adSet.campaignId !== parsed.campaignId) {
        return res.status(400).json({ error: "Adset tilhorer ikke denne kampanjen" });
      }

      const existingCreatives = await db.select().from(adCreatives)
        .where(eq(adCreatives.campaignId, parsed.campaignId)).limit(1);
      let creativeId: string;
      if (existingCreatives.length > 0) {
        creativeId = existingCreatives[0].id;
      } else {
        const [newCreative] = await db.insert(adCreatives).values({
          campaignId: parsed.campaignId,
          name: `${campaign.name} - Creative`,
        }).returning();
        creativeId = newCreative.id;
      }

      const existingCount = await db.select({ count: count() }).from(adCreativeVariants)
        .where(eq(adCreativeVariants.adSetId, parsed.adSetId));
      const variantNum = Number(existingCount[0]?.count || 0) + 1;
      const variantLabel = String.fromCharCode(64 + variantNum);

      const utmContent = `${parsed.adSetId}-${variantLabel}-${Date.now()}`.slice(0, 50);
      const baseUrl = campaign.utmSource ? `https://vitapura.no` : `https://vitapura.no`;
      const trackingUrl = `${baseUrl}?utm_source=${campaign.utmSource || "partner"}&utm_medium=${campaign.utmMedium || "cpc"}&utm_campaign=${encodeURIComponent(campaign.name)}&utm_content=${utmContent}`;

      const [variant] = await db.insert(adCreativeVariants).values({
        creativeId,
        campaignId: parsed.campaignId,
        adSetId: parsed.adSetId,
        variantLabel,
        utmContent,
        utmSource: campaign.utmSource,
        utmMedium: campaign.utmMedium,
        headline: parsed.headline,
        primaryText: parsed.primaryText,
        description: parsed.description,
        callToAction: parsed.callToAction,
        imageUrl: parsed.imageUrl,
        trackingUrl,
        landingPageId: parsed.landingPageId,
        adFormat: parsed.adFormat,
        bannerSize: parsed.bannerSize,
        placementType: parsed.placementType,
        status: "active",
      }).returning();

      res.status(201).json(variant);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Partner] Create variant error:", error);
      res.status(500).json({ error: "Kunne ikke opprette variant" });
    }
  });

  app.get("/api/partner/portal/ai-analysis", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const campaignIds = partner.campaignIds || [];
      if (campaignIds.length === 0) return res.json({ campaigns: [], recommendations: [] });

      const [campaigns, sets, variants] = await Promise.all([
        db.select().from(adCampaigns).where(inArray(adCampaigns.id, campaignIds)),
        db.select().from(adSets).where(inArray(adSets.campaignId, campaignIds)),
        db.select().from(adCreativeVariants).where(inArray(adCreativeVariants.campaignId, campaignIds)),
      ]);

      const analysis = campaigns.map(c => {
        const cVariants = variants.filter(v => v.campaignId === c.id);
        const cSets = sets.filter(s => s.campaignId === c.id);

        const totalImpressions = cVariants.reduce((s, v) => s + (v.impressions || 0), 0);
        const totalClicks = cVariants.reduce((s, v) => s + (v.clicks || 0), 0);
        const totalConversions = cVariants.reduce((s, v) => s + (v.conversions || 0), 0);
        const totalSpend = cVariants.reduce((s, v) => s + (v.spend || 0), 0);
        const totalRevenue = cVariants.reduce((s, v) => s + (v.revenue || 0), 0);
        const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
        const convRate = totalClicks > 0 ? (totalConversions / totalClicks) * 100 : 0;
        const roas = totalSpend > 0 ? totalRevenue / totalSpend : 0;

        let score = 50;
        if (ctr > 2) score += 15;
        else if (ctr > 1) score += 8;
        else if (ctr < 0.5 && totalImpressions > 100) score -= 10;
        if (convRate > 5) score += 15;
        else if (convRate > 2) score += 8;
        else if (convRate < 1 && totalClicks > 50) score -= 10;
        if (roas > 3) score += 20;
        else if (roas > 1) score += 10;
        else if (roas < 1 && totalSpend > 0) score -= 15;
        score = Math.max(0, Math.min(100, score));

        const recommendations: string[] = [];
        if (ctr < 1 && totalImpressions > 100) recommendations.push("CTR er lav — vurder å teste nye overskrifter og bilder");
        if (convRate < 2 && totalClicks > 50) recommendations.push("Konverteringsraten er lav — optimaliser landingssider");
        if (roas < 1 && totalSpend > 0) recommendations.push("ROAS er under 1 — vurder å justere målgruppe eller bud");
        if (cVariants.length < 2) recommendations.push("Opprett flere varianter for A/B-testing");
        if (cVariants.length > 0 && ctr > 2) recommendations.push("God CTR — vurder å skalere budsjettet");
        if (roas > 3) recommendations.push("Utmerket ROAS — kampanjen presterer bra");

        const variantScores = cVariants.map(v => {
          const vCtr = (v.impressions || 0) > 0 ? ((v.clicks || 0) / (v.impressions || 1)) * 100 : 0;
          const vConvRate = (v.clicks || 0) > 0 ? ((v.conversions || 0) / (v.clicks || 1)) * 100 : 0;
          const vRoas = (v.spend || 0) > 0 ? (v.revenue || 0) / (v.spend || 1) : 0;
          let vScore = 50;
          if (vCtr > 2) vScore += 15; else if (vCtr < 0.5) vScore -= 10;
          if (vConvRate > 5) vScore += 15; else if (vConvRate < 1) vScore -= 10;
          if (vRoas > 3) vScore += 20; else if (vRoas < 1 && (v.spend || 0) > 0) vScore -= 15;
          vScore = Math.max(0, Math.min(100, vScore));
          return { id: v.id, label: v.variantLabel, score: vScore, ctr: vCtr, convRate: vConvRate, roas: vRoas };
        }).sort((a, b) => b.score - a.score);

        const adSetScores = cSets.map(s => {
          const sVariants = cVariants.filter(v => v.adSetId === s.id);
          const sImpressions = sVariants.reduce((sum, v) => sum + (v.impressions || 0), 0);
          const sClicks = sVariants.reduce((sum, v) => sum + (v.clicks || 0), 0);
          const sConversions = sVariants.reduce((sum, v) => sum + (v.conversions || 0), 0);
          const sCtr = sImpressions > 0 ? (sClicks / sImpressions) * 100 : 0;
          let sScore = 50;
          if (sCtr > 2) sScore += 15;
          if (sConversions > 0) sScore += 10;
          sScore = Math.max(0, Math.min(100, sScore));
          return { id: s.id, name: s.name, score: sScore, format: s.format };
        }).sort((a, b) => b.score - a.score);

        const lpMap = new Map<string, { pageId: string; clicks: number; conversions: number }>();
        for (const v of cVariants) {
          const lpKey = v.landingPageId || "default";
          if (!lpMap.has(lpKey)) lpMap.set(lpKey, { pageId: lpKey, clicks: 0, conversions: 0 });
          const entry = lpMap.get(lpKey)!;
          entry.clicks += v.clicks || 0;
          entry.conversions += v.conversions || 0;
        }

        const landingPageAnalysis = Array.from(lpMap.values()).map(lp => {
          const lpConvRate = lp.clicks > 0 ? (lp.conversions / lp.clicks) * 100 : 0;
          let recommendation = "";
          if (lpConvRate > 5) recommendation = "God konverteringsrate — behold denne landingssiden";
          else if (lpConvRate > 2) recommendation = "Akseptabel konverteringsrate — test forbedringer";
          else if (lp.clicks > 20) recommendation = "Lav konverteringsrate — vurder redesign eller bytte av landingsside";
          else recommendation = "For lite data til a gi en anbefaling";
          return { pageId: lp.pageId, clicks: lp.clicks, conversions: lp.conversions, convRate: lpConvRate, recommendation };
        });

        return {
          campaignId: c.id,
          campaignName: c.name,
          score,
          ctr: Math.round(ctr * 100) / 100,
          convRate: Math.round(convRate * 100) / 100,
          roas: Math.round(roas * 100) / 100,
          totalImpressions,
          totalClicks,
          totalConversions,
          totalSpend,
          totalRevenue,
          recommendations,
          variantScores,
          adSetScores,
          landingPageAnalysis,
          pricingModel: c.pricingModel || "cpm",
        };
      }).sort((a, b) => b.score - a.score);

      res.json({ campaigns: analysis });
    } catch (error) {
      console.error("[Partner] AI analysis error:", error);
      res.status(500).json({ error: "Kunne ikke generere AI-analyse" });
    }
  });

  // === Admin endpoints for managing partners ===
  app.get("/api/admin/partners", requireAdmin, async (_req, res) => {
    try {
      const allPartners = await db.select({
        id: partners.id,
        name: partners.name,
        email: partners.email,
        utmSources: partners.utmSources,
        campaignIds: partners.campaignIds,
        campaignAccess: partners.campaignAccess,
        isActive: partners.isActive,
        frontId: partners.frontId,
        createdAt: partners.createdAt,
      }).from(partners).orderBy(desc(partners.createdAt));
      res.json(allPartners);
    } catch (error) {
      console.error("[Partner] List error:", error);
      res.status(500).json({ error: "Kunne ikke hente partnere" });
    }
  });

  app.post("/api/admin/partners", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(1, "Navn er påkrevd"),
        email: z.string().email("Ugyldig e-post"),
        password: z.string().min(6, "Passord må være minst 6 tegn"),
        utmSources: z.array(z.string()).default([]),
        campaignIds: z.array(z.string()).default([]),
        campaignAccess: z.array(z.object({
          campaignId: z.string(),
          accessLevel: z.enum(["read", "write"]),
        })).default([]),
        isActive: z.boolean().default(true),
        // Task #711 — Hvilken front partneren tilhører. Valgfri for å
        // ikke bryte eksisterende admin-skjemaer som ennå ikke sender
        // feltet, men anbefalt å sette så portal-mismatch kan oppdages.
        frontId: z.string().nullable().optional(),
      });
      const parsed = schema.parse(req.body);
      const passwordHash = await bcrypt.hash(parsed.password, 12);

      const [created] = await db.insert(partners).values({
        name: parsed.name,
        email: parsed.email.toLowerCase().trim(),
        passwordHash,
        utmSources: parsed.utmSources,
        campaignIds: parsed.campaignIds,
        campaignAccess: parsed.campaignAccess,
        isActive: parsed.isActive,
        frontId: parsed.frontId ?? null,
      }).returning({
        id: partners.id,
        name: partners.name,
        email: partners.email,
        utmSources: partners.utmSources,
        campaignIds: partners.campaignIds,
        campaignAccess: partners.campaignAccess,
        isActive: partners.isActive,
        frontId: partners.frontId,
        createdAt: partners.createdAt,
      });

      res.status(201).json(created);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      if (error instanceof Error && 'code' in error && (error as Record<string, unknown>).code === "23505") {
        return res.status(400).json({ error: "En partner med denne e-posten finnes allerede" });
      }
      console.error("[Partner] Create error:", error);
      res.status(500).json({ error: "Kunne ikke opprette partner" });
    }
  });

  app.put("/api/admin/partners/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const schema = z.object({
        name: z.string().min(1).optional(),
        email: z.string().email().optional(),
        password: z.string().min(6).optional(),
        utmSources: z.array(z.string()).optional(),
        campaignIds: z.array(z.string()).optional(),
        campaignAccess: z.array(z.object({
          campaignId: z.string(),
          accessLevel: z.enum(["read", "write"]),
        })).optional(),
        isActive: z.boolean().optional(),
        // Task #711 — Tillat at admin justerer eller fjerner frontId
        // (null tillates eksplisitt for å nullstille tilhørigheten).
        frontId: z.string().nullable().optional(),
      });
      const parsed = schema.parse(req.body);

      const updateData: Record<string, any> = {};
      if (parsed.name !== undefined) updateData.name = parsed.name;
      if (parsed.email !== undefined) updateData.email = parsed.email.toLowerCase().trim();
      if (parsed.utmSources !== undefined) updateData.utmSources = parsed.utmSources;
      if (parsed.campaignIds !== undefined) updateData.campaignIds = parsed.campaignIds;
      if (parsed.campaignAccess !== undefined) updateData.campaignAccess = parsed.campaignAccess;
      if (parsed.isActive !== undefined) updateData.isActive = parsed.isActive;
      if (parsed.frontId !== undefined) updateData.frontId = parsed.frontId;
      if (parsed.password) {
        updateData.passwordHash = await bcrypt.hash(parsed.password, 12);
      }

      const [updated] = await db.update(partners).set(updateData).where(eq(partners.id, id)).returning({
        id: partners.id,
        name: partners.name,
        email: partners.email,
        utmSources: partners.utmSources,
        campaignIds: partners.campaignIds,
        campaignAccess: partners.campaignAccess,
        isActive: partners.isActive,
        frontId: partners.frontId,
        createdAt: partners.createdAt,
      });

      if (!updated) return res.status(404).json({ error: "Partner ikke funnet" });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Partner] Update error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere partner" });
    }
  });

  app.delete("/api/admin/partners/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      await db.delete(partners).where(eq(partners.id, id));
      res.json({ success: true });
    } catch (error) {
      console.error("[Partner] Delete error:", error);
      res.status(500).json({ error: "Kunne ikke slette partner" });
    }
  });

  app.get("/api/partner/gallery", requirePartnerAuth, async (req, res) => {
    try {
      const productId = req.query.productId as string | undefined;
      const assets = await brandResearch.getApprovedGalleryAssets(productId);
      res.json(assets);
    } catch (error) {
      console.error("[Partner] Gallery error:", error);
      res.status(500).json({ error: "Kunne ikke hente galleri" });
    }
  });

  app.get("/api/partner/performance-analytics/demographics", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      const { getPartnerDemographicData } = await import("../services/performance-analytics-service");
      const data = await getPartnerDemographicData(utmSources, {
        startDate: req.query.startDate ? new Date(req.query.startDate as string) : undefined,
        endDate: req.query.endDate ? new Date(req.query.endDate as string) : undefined,
        dimension: req.query.dimension as string | undefined,
      });
      res.json(data);
    } catch (error) {
      console.error("[Partner] Demographics error:", error);
      res.status(500).json({ error: "Kunne ikke hente demografiske data" });
    }
  });

  app.get("/api/partner/performance-analytics/landing-pages", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) return res.json([]);
      const { adCampaigns: adCampaignsTable } = await import("@shared/schema");
      const campaigns = await db.select({ id: adCampaignsTable.id }).from(adCampaignsTable)
        .where(inArray(adCampaignsTable.utmSource, utmSources));
      if (campaigns.length === 0) return res.json([]);
      const { getLandingPageAttribution } = await import("../services/performance-analytics-service");
      const allResults: any[] = [];
      for (const c of campaigns) {
        const data = await getLandingPageAttribution({
          campaignId: c.id,
          startDate: req.query.startDate ? new Date(req.query.startDate as string) : undefined,
          endDate: req.query.endDate ? new Date(req.query.endDate as string) : undefined,
        });
        allResults.push(...data);
      }
      res.json(allResults);
    } catch (error) {
      console.error("[Partner] Landing pages error:", error);
      res.status(500).json({ error: "Kunne ikke hente landingssidedata" });
    }
  });

  app.get("/api/partner/performance-analytics/reports", requirePartnerAuth, async (req, res) => {
    try {
      const { getCampaignReports } = await import("../services/performance-analytics-service");
      const partnerId = req.session.partnerId;
      const data = await getCampaignReports({
        reportType: "weekly",
        partnerId: partnerId || undefined,
        limit: parseInt(req.query.limit as string) || 5,
      });
      res.json(data);
    } catch (error) {
      console.error("[Partner] Reports error:", error);
      res.status(500).json({ error: "Kunne ikke hente rapporter" });
    }
  });

  app.get("/api/partner/portal/creative-assets", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const campaignIds = partner.campaignIds || [];
      if (campaignIds.length === 0) return res.json({ variants: [], campaigns: [] });

      const campaignFilter = req.query.campaignId as string | undefined;
      const targetCampaignIds = campaignFilter && campaignIds.includes(campaignFilter) ? [campaignFilter] : campaignIds;

      const [variants, campaigns] = await Promise.all([
        db.select().from(adCreativeVariants)
          .where(and(
            inArray(adCreativeVariants.campaignId, targetCampaignIds),
            eq(adCreativeVariants.partnerVisible, true)
          ))
          .orderBy(desc(adCreativeVariants.createdAt)),
        db.select({
          id: adCampaigns.id,
          name: adCampaigns.name,
          platform: adCampaigns.platform,
          utmSource: adCampaigns.utmSource,
          utmMedium: adCampaigns.utmMedium,
        }).from(adCampaigns)
          .where(inArray(adCampaigns.id, targetCampaignIds)),
      ]);

      res.json({ variants, campaigns });
    } catch (error) {
      console.error("[Partner] Creative assets error:", error);
      res.status(500).json({ error: "Kunne ikke hente kreative assets" });
    }
  });

  app.get("/api/partner/portal/creative-assets/download-all", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const campaignId = req.query.campaignId as string;
      if (!campaignId) return res.status(400).json({ error: "campaignId er påkrevd" });

      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const campaignIds = partner.campaignIds || [];
      if (!campaignIds.includes(campaignId)) return res.status(403).json({ error: "Ingen tilgang" });

      const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const variants = await db.select().from(adCreativeVariants)
        .where(and(
          eq(adCreativeVariants.campaignId, campaignId),
          eq(adCreativeVariants.partnerVisible, true)
        ))
        .orderBy(adCreativeVariants.variantLabel);

      if (variants.length === 0) return res.status(404).json({ error: "Ingen godkjente assets" });

      const archiver = (await import("archiver")).default;
      const archive = archiver("zip", { zlib: { level: 5 } });

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${campaign.name.replace(/[^a-zA-Z0-9æøåÆØÅ_-]/g, "_")}-assets.zip"`);
      archive.pipe(res);

      let copySheet = `Kampanje: ${campaign.name}\nPlattform: ${campaign.platform || "custom"}\nDato: ${new Date().toLocaleDateString("nb-NO")}\n\n`;
      copySheet += "=== UTM & Tracking ===\n";
      copySheet += `UTM Source: ${campaign.utmSource || "partner"}\n`;
      copySheet += `UTM Medium: ${campaign.utmMedium || "cpc"}\n\n`;
      copySheet += "=== Kopitekst per variant ===\n\n";

      const sanitizeName = (s: string) => s.replace(/[^a-zA-Z0-9æøåÆØÅ_-]/g, "_").substring(0, 64);

      for (const v of variants) {
        const folder = sanitizeName(v.adFormat || v.placementType || "general");
        const label = sanitizeName(v.variantLabel);
        copySheet += `--- Variant ${v.variantLabel} (${folder}) ---\n`;
        if (v.headline) copySheet += `Overskrift: ${v.headline}\n`;
        if (v.primaryText) copySheet += `Primærtekst: ${v.primaryText}\n`;
        if (v.description) copySheet += `Beskrivelse: ${v.description}\n`;
        if (v.callToAction) copySheet += `CTA: ${v.callToAction}\n`;
        if (v.trackingUrl) copySheet += `Tracking URL: ${v.trackingUrl}\n`;
        copySheet += "\n";

        if (v.imageUrl) {
          try {
            const url = new URL(v.imageUrl);
            if (!["https:", "http:"].includes(url.protocol)) throw new Error("Invalid protocol");
            const { fetchImageBuffer } = await import("../services/ads-creative-service");
            const buffer = await fetchImageBuffer(v.imageUrl, req);
            const ext = sanitizeName(v.imageUrl.split(".").pop()?.split("?")[0] || "png").substring(0, 5);
            archive.append(buffer, { name: `${folder}/variant-${label}.${ext}` });
          } catch (e) {
            console.warn(`[Partner] Could not fetch image for variant ${v.id}:`, e);
          }
        }
      }

      archive.append(Buffer.from(copySheet, "utf-8"), { name: "copy-sheet.txt" });
      await archive.finalize();
    } catch (error) {
      console.error("[Partner] Download all error:", error);
      if (!res.headersSent) {
        res.status(500).json({ error: "Kunne ikke generere zip" });
      }
    }
  });

  app.get("/api/partner/portal/variant-requests", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const requests = await db.select().from(partnerVariantRequests)
        .where(eq(partnerVariantRequests.partnerId, partnerId))
        .orderBy(desc(partnerVariantRequests.createdAt));

      const campaignIds = [...new Set(requests.map(r => r.campaignId))];
      const campaigns = campaignIds.length > 0
        ? await db.select({ id: adCampaigns.id, name: adCampaigns.name }).from(adCampaigns).where(inArray(adCampaigns.id, campaignIds))
        : [];

      const campaignMap = new Map(campaigns.map(c => [c.id, c.name]));
      const result = requests.map(r => ({
        ...r,
        campaignName: campaignMap.get(r.campaignId) || "Ukjent kampanje",
      }));

      res.json(result);
    } catch (error) {
      console.error("[Partner] Variant requests error:", error);
      res.status(500).json({ error: "Kunne ikke hente forespørsler" });
    }
  });

  app.post("/api/partner/portal/variant-requests", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const schema = z.object({
        campaignId: z.string().min(1),
        description: z.string().min(3, "Beskrivelse må være minst 3 tegn"),
      });
      const parsed = schema.parse(req.body);

      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const campaignIds = partner.campaignIds || [];
      if (!campaignIds.includes(parsed.campaignId)) return res.status(403).json({ error: "Ingen tilgang til kampanjen" });

      const [request] = await db.insert(partnerVariantRequests).values({
        partnerId,
        campaignId: parsed.campaignId,
        description: parsed.description,
        status: "requested",
      }).returning();

      const [campaign] = await db.select({ name: adCampaigns.name }).from(adCampaigns).where(eq(adCampaigns.id, parsed.campaignId)).limit(1);

      try {
        const { createAdminNotification } = await import("../notifications");
        await createAdminNotification(
          "variant_request",
          `Ny variant-forespørsel fra ${partner.name}`,
          `Partner ${partner.name} ber om nye varianter for kampanje "${campaign?.name || parsed.campaignId}": ${parsed.description}`,
          "/admin/ads-partners"
        );
      } catch (e) {
        console.warn("[Partner] Failed to create admin notification:", e);
      }

      res.status(201).json(request);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Partner] Create variant request error:", error);
      res.status(500).json({ error: "Kunne ikke opprette forespørsel" });
    }
  });

  app.get("/api/admin/ads/campaigns/:campaignId/variants", requireAdmin, async (req, res) => {
    try {
      const { campaignId } = req.params;
      const variants = await db.select({
        id: adCreativeVariants.id,
        variantLabel: adCreativeVariants.variantLabel,
        headline: adCreativeVariants.headline,
        adFormat: adCreativeVariants.adFormat,
        partnerVisible: adCreativeVariants.partnerVisible,
        imageUrl: adCreativeVariants.imageUrl,
      }).from(adCreativeVariants)
        .where(eq(adCreativeVariants.campaignId, campaignId))
        .orderBy(adCreativeVariants.variantLabel);

      res.json(variants);
    } catch (error) {
      console.error("[Admin] Campaign variants error:", error);
      res.status(500).json({ error: "Kunne ikke hente varianter" });
    }
  });

  app.patch("/api/admin/variants/:id/partner-visible", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { partnerVisible } = req.body;
      if (typeof partnerVisible !== "boolean") {
        return res.status(400).json({ error: "partnerVisible må være true eller false" });
      }

      const [updated] = await db.update(adCreativeVariants)
        .set({ partnerVisible, updatedAt: new Date() })
        .where(eq(adCreativeVariants.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: "Variant ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("[Admin] Toggle partner visible error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere synlighet" });
    }
  });

  app.get("/api/admin/variant-requests", requireAdmin, async (req, res) => {
    try {
      const requests = await db.select().from(partnerVariantRequests)
        .orderBy(desc(partnerVariantRequests.createdAt));

      const partnerIds = [...new Set(requests.map(r => r.partnerId))];
      const campaignIds = [...new Set(requests.map(r => r.campaignId))];

      const [partnerList, campaignList] = await Promise.all([
        partnerIds.length > 0
          ? db.select({ id: partners.id, name: partners.name }).from(partners).where(inArray(partners.id, partnerIds))
          : [],
        campaignIds.length > 0
          ? db.select({ id: adCampaigns.id, name: adCampaigns.name }).from(adCampaigns).where(inArray(adCampaigns.id, campaignIds))
          : [],
      ]);

      const partnerMap = new Map(partnerList.map(p => [p.id, p.name]));
      const campaignMap = new Map(campaignList.map(c => [c.id, c.name]));

      const result = requests.map(r => ({
        ...r,
        partnerName: partnerMap.get(r.partnerId) || "Ukjent partner",
        campaignName: campaignMap.get(r.campaignId) || "Ukjent kampanje",
      }));

      res.json(result);
    } catch (error) {
      console.error("[Admin] Variant requests error:", error);
      res.status(500).json({ error: "Kunne ikke hente forespørsler" });
    }
  });

  app.patch("/api/admin/variant-requests/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const schema = z.object({
        status: z.enum(["requested", "in_progress", "completed", "rejected"]),
        adminNotes: z.string().optional(),
      });
      const parsed = schema.parse(req.body);

      const [updated] = await db.update(partnerVariantRequests)
        .set({ ...parsed, updatedAt: new Date() })
        .where(eq(partnerVariantRequests.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: "Forespørsel ikke funnet" });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Admin] Update variant request error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere forespørsel" });
    }
  });

  // ---------- Partner-portal: kommisjon- og utbetalings-speil (Task #453) ----------
  // Speiler det admin ser i Marked → Affiliates, men avgrenset til partneren
  // som er logget inn. Dataen er read-only her — endringer skjer admin-side.
  app.get("/api/partner/commissions/summary", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = (req as any).partner.id as string;
      const months = Number.parseInt(String(req.query.months ?? "6"), 10);
      const { summarizeForPartner } = await import("../services/affiliate-commission-service");
      const summary = await summarizeForPartner(partnerId, Number.isFinite(months) ? months : 6);
      res.json({ rows: summary });
    } catch (err) {
      console.error("[Partner] commissions summary error:", err);
      res.status(500).json({ error: "Kunne ikke hente kommisjons-oversikt" });
    }
  });

  app.get("/api/partner/commissions", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = (req as any).partner.id as string;
      const { listCommissions } = await import("../services/affiliate-commission-service");
      const rows = await listCommissions({
        partnerId,
        period: (req.query.period as string) || undefined,
        status: (req.query.status as string) || undefined,
        limit: Number.parseInt((req.query.limit as string) || "100", 10),
      });
      res.json({ rows });
    } catch (err) {
      console.error("[Partner] commissions list error:", err);
      res.status(500).json({ error: "Kunne ikke hente kommisjoner" });
    }
  });

  app.get("/api/partner/payouts", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = (req as any).partner.id as string;
      const { listPayouts } = await import("../services/affiliate-commission-service");
      const rows = await listPayouts({ partnerId });
      res.json({ rows });
    } catch (err) {
      console.error("[Partner] payouts list error:", err);
      res.status(500).json({ error: "Kunne ikke hente utbetalinger" });
    }
  });
}
