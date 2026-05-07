// Task #1087 — Integrasjonstester for cross-front-publisering.
//
// Dekker det som ble oppgitt i task-beskrivelsen:
//   1. Tilgangskontroll: superadmin (users.frontId IS NULL) kan publisere
//      til andre fronter; en front-bundet admin kan ALDRI publisere inn i
//      en annen partners front (returnerer 403).
//   2. Duplikater hoppes over: re-publisering av samme kilde til en front
//      som allerede har en kopi havner i `skipped` i stedet for å lage en
//      ny rad.
//   3. Re-push bevarer per-front overrides på `title`, `slug` og
//      `featuredImageUrl` mens øvrige innholds-felter oppdateres fra kilden.
//   4. Self-FK med ON DELETE SET NULL fungerer — sletting av kilden setter
//      `source_article_id` / `source_campaign_id` på kopiene til NULL i
//      stedet for å feile eller etterlate dangling FKs.
//   5. `source_article_id` og `source_campaign_id` settes korrekt på
//      nyopprettede kopier (sporbarhet til kilden).
//
// Kjøreflyten følger samme oppskrift som server/routes/admin-discount-codes.test.ts:
// vi bygger en frittstående Express-app, injiserer en fake session per kall
// (slik at requireAdmin slipper igjennom riktige roller), og slår
// loopback over `http`. Alt sees via Drizzle direkte mot test-DB-en.
//
// Krever DATABASE_URL — hopper ellers (samme mønster som de øvrige
// integrasjonstestene under server/routes/).

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express, { type Request, type Response, type NextFunction } from "express";
import { eq, inArray, sql } from "drizzle-orm";

import { db } from "../../db";
import {
  adCampaigns,
  articles,
  auditLogs,
  fronts,
  users,
} from "@shared/schema";
import { registerCrossFrontPublishingRoutes } from "../cross-front-publishing";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---- Fake-session injeksjon -------------------------------------------------
// requireAdmin ser kun på req.session.isAdmin; logAudit leser
// req.session?.userId. Vi setter session pr. request via en mutbar referanse
// så hver test kan veksle mellom superadmin / front-bundet admin uten å rive
// ned Express-appen mellom hvert kall.
type FakeSession = {
  userId: string;
  isAdmin: boolean;
  role: string;
  frontId: string | null;
};
const sessionRef: { current: FakeSession | null } = { current: null };

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (sessionRef.current) {
      // express-session forventer et objekt med metoder, men requireAdmin og
      // logAudit bruker kun felt-tilgang — så et plain object holder.
      (req as unknown as { session: FakeSession }).session = { ...sessionRef.current };
    }
    next();
  });
  registerCrossFrontPublishingRoutes(app);
  return app;
}

function call(
  app: express.Express,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : "";
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(data)),
          },
        },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: buf });
            }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("cross-front-publishing — integrasjon (Task #1087)", { skip: SKIP }, () => {
  const app = makeApp();
  const tag = `t1087-${Date.now()}`;

  // Seed-IDer (alfanumerisk så de passerer isValidId-regex og er enkle å kjenne igjen).
  const defaultFrontId = `front-default-${tag}`;
  const frontAId = `front-A-${tag}`;
  const frontBId = `front-B-${tag}`;
  const superAdminId = `user-super-${tag}`;
  const partnerAdminId = `user-partA-${tag}`;
  const articleAId = `art-A-${tag}`;
  const campaignAId = `camp-A-${tag}`;
  // Slug-kollisjons-test: en egen kilde + en pre-seedet kollisjons-rad på frontB.
  const articleCId = `art-C-${tag}`;
  const collidingArticleId = `art-collide-${tag}`;
  const articleCBaseSlug = `slug-c-${tag}`;
  // Slug-en som ensureUniqueArticleSlug vil prøve først (base + frontens slug):
  const collidingSlug = `${articleCBaseSlug}-front-b-${tag}`;

  before(async () => {
    // Selv-helbredende: sørg for at self-FK med ON DELETE SET NULL eksisterer.
    // Migrasjonen 0022_cross_front_publishing.sql legger på disse, men
    // run-tests.sh kjører bare drizzle push (schema-only) — så på en frisk
    // test-DB der migrasjonen aldri har vært kjørt manglet FK-en, og test
    // (4) for "ON DELETE SET NULL" ville feile ikke pga regresjon i koden,
    // men pga manglende constraint. Vi legger den på her hvis den mangler.
    await db.execute(sql`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'articles_source_article_id_articles_id_fk'
        ) THEN
          ALTER TABLE articles
            ADD CONSTRAINT articles_source_article_id_articles_id_fk
            FOREIGN KEY (source_article_id) REFERENCES articles(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'ad_campaigns_source_campaign_id_ad_campaigns_id_fk'
        ) THEN
          ALTER TABLE ad_campaigns
            ADD CONSTRAINT ad_campaigns_source_campaign_id_ad_campaigns_id_fk
            FOREIGN KEY (source_campaign_id) REFERENCES ad_campaigns(id) ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    // Rydd opp evt. rester fra tidligere kjøringer (idempotent).
    await db.delete(articles).where(inArray(articles.id, [articleAId, articleCId, collidingArticleId]));
    await db.delete(adCampaigns).where(inArray(adCampaigns.id, [campaignAId]));
    await db.delete(users).where(inArray(users.id, [superAdminId, partnerAdminId]));
    await db.delete(fronts).where(inArray(fronts.id, [defaultFrontId, frontAId, frontBId]));

    await db.insert(fronts).values([
      { id: defaultFrontId, slug: `default-${tag}`, name: "Default", isDefault: true, isActive: true },
      { id: frontAId, slug: `front-a-${tag}`, name: "Front A", isDefault: false, isActive: true },
      { id: frontBId, slug: `front-b-${tag}`, name: "Front B", isDefault: false, isActive: true },
    ]);

    await db.insert(users).values([
      {
        id: superAdminId,
        username: `super-${tag}`,
        email: `super-${tag}@example.com`,
        password: "x",
        role: "superadmin",
        frontId: null,
        active: true,
      },
      {
        id: partnerAdminId,
        username: `parta-${tag}`,
        email: `parta-${tag}@example.com`,
        password: "x",
        role: "admin",
        frontId: frontAId,
        active: true,
      },
    ]);

    await db.insert(articles).values({
      id: articleAId,
      title: "Original A",
      slug: `original-a-${tag}`,
      content: "Original innhold",
      excerpt: "Original excerpt",
      status: "published",
      frontId: frontAId,
      featuredImageUrl: "https://example.com/source.jpg",
    } as never);

    // Slug-kollisjons-oppsett:
    //   - Kilde "C" på frontA med base-slug `slug-c-${tag}`. Når denne
    //     publiseres til frontB vil ensureUniqueArticleSlug først prøve
    //     `${base}-${frontSlug}` = `slug-c-${tag}-front-b-${tag}`.
    //   - Vi pre-seeder en eksisterende artikkel på frontB med NETTOPP den
    //     slug-en, slik at koden tvinges til fallback-grenen
    //     (`<candidate>-<base36-timestamp>`) i stedet for å returnere
    //     candidate-en. articles.slug har en global UNIQUE-constraint, så
    //     uten fallback ville insert-en feile.
    await db.insert(articles).values([
      {
        id: articleCId,
        title: "Original C",
        slug: articleCBaseSlug,
        content: "Innhold C",
        status: "published",
        frontId: frontAId,
      },
      {
        id: collidingArticleId,
        title: "Pre-seedet kollisjons-rad",
        slug: collidingSlug,
        content: "Eksisterende artikkel som okkuperer kandidat-slug-en",
        status: "published",
        frontId: frontBId,
      },
    ] as never);

    await db.insert(adCampaigns).values({
      id: campaignAId,
      name: "Original Kampanje A",
      status: "active",
      frontId: frontAId,
      budget: 1000,
      notes: "Original kampanje-notater",
    } as never);
  });

  after(async () => {
    // Rydd opp i riktig rekkefølge: kopier først (FK), deretter kilder + brukere + fronter.
    // NB: vi kan IKKE bruke sourceArticleId/sourceCampaignId som filter alene, fordi
    // test 4 («ON DELETE SET NULL») sletter kilden før after() kjører — da blir
    // sourceArticleId/sourceCampaignId på klonene NULL, og filteret treffer ingenting.
    // Sluttresultatet ble «Override-tittel for B»-utkast som lekket ut for hver testkjøring.
    // Fix: slett ALLE rader som peker på testens fronter (frontId-suffix er unikt per `tag`).
    await db.delete(articles).where(inArray(articles.frontId, [frontAId, frontBId]));
    await db.delete(articles).where(inArray(articles.id, [articleAId, articleCId, collidingArticleId]));
    await db.delete(adCampaigns).where(inArray(adCampaigns.frontId, [frontAId, frontBId]));
    await db.delete(adCampaigns).where(inArray(adCampaigns.id, [campaignAId]));
    await db.delete(auditLogs).where(eq(auditLogs.adminUser, superAdminId));
    await db.delete(auditLogs).where(eq(auditLogs.adminUser, partnerAdminId));
    await db.delete(users).where(inArray(users.id, [superAdminId, partnerAdminId]));
    await db.delete(fronts).where(inArray(fronts.id, [defaultFrontId, frontAId, frontBId]));
  });

  function asSuperadmin() {
    sessionRef.current = { userId: superAdminId, isAdmin: true, role: "superadmin", frontId: null };
  }
  function asPartnerA() {
    sessionRef.current = { userId: partnerAdminId, isAdmin: true, role: "admin", frontId: frontAId };
  }

  // ----------------------------------------------------------------------------
  // 1) Tilgangskontroll
  // ----------------------------------------------------------------------------

  it("front-bundet admin ser KUN egen front + default i /fronts (ikke fremmede partner-fronter)", async () => {
    asPartnerA();
    const res = await call(app, "GET", "/api/admin/cross-front/fronts");
    assert.equal(res.status, 200);
    const ids = (res.body as Array<{ id: string }>).map((f) => f.id);
    assert.ok(ids.includes(frontAId), "skal se egen front");
    assert.ok(ids.includes(defaultFrontId), "skal se default-fronten");
    assert.equal(ids.includes(frontBId), false, "skal IKKE se fremmed partner-front");
  });

  it("superadmin ser alle fronter i /fronts", async () => {
    asSuperadmin();
    const res = await call(app, "GET", "/api/admin/cross-front/fronts");
    assert.equal(res.status, 200);
    const ids = (res.body as Array<{ id: string }>).map((f) => f.id);
    for (const id of [defaultFrontId, frontAId, frontBId]) {
      assert.ok(ids.includes(id), `superadmin skal se ${id}`);
    }
  });

  it("front-bundet admin kan IKKE publisere artikkel til fremmed partner-front (403)", async () => {
    asPartnerA();
    const res = await call(app, "POST", `/api/admin/cross-front/articles/${articleAId}/publish-to-fronts`, {
      targets: [{ frontId: frontBId }],
    });
    assert.equal(res.status, 403);
    assert.match(String(res.body.error), /tilgang/i);

    // Verifiser at ingen kopi ble laget på frontB.
    const leaked = await db
      .select({ id: articles.id })
      .from(articles)
      .where(eq(articles.sourceArticleId, articleAId));
    assert.equal(leaked.length, 0, "ingen kopi skal være opprettet etter 403");
  });

  it("front-bundet admin kan IKKE publisere kampanje til fremmed partner-front (403)", async () => {
    asPartnerA();
    const res = await call(app, "POST", `/api/admin/cross-front/campaigns/${campaignAId}/publish-to-fronts`, {
      targets: [{ frontId: frontBId }],
    });
    assert.equal(res.status, 403);
    const leaked = await db
      .select({ id: adCampaigns.id })
      .from(adCampaigns)
      .where(eq(adCampaigns.sourceCampaignId, campaignAId));
    assert.equal(leaked.length, 0, "ingen kampanje-kopi skal være opprettet etter 403");
  });

  // ----------------------------------------------------------------------------
  // 2) Superadmin-publisering: source_article_id settes, slug-kollisjon håndteres,
  //    duplikater hoppes over på re-publisering.
  // ----------------------------------------------------------------------------

  it("superadmin publiserer artikkel til frontB → kopi opprettes med source_article_id satt og front-suffikset slug", async () => {
    asSuperadmin();
    const res = await call(app, "POST", `/api/admin/cross-front/articles/${articleAId}/publish-to-fronts`, {
      targets: [{ frontId: frontBId, title: "Override-tittel for B" }],
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.created.length, 1);
    assert.equal(res.body.skipped.length, 0);

    const cloneId = res.body.created[0].id as string;
    const [clone] = await db.select().from(articles).where(eq(articles.id, cloneId));
    assert.ok(clone, "kopi skal eksistere");
    assert.equal(clone.sourceArticleId, articleAId, "source_article_id skal peke på kilden");
    assert.equal(clone.frontId, frontBId);
    assert.equal(clone.title, "Override-tittel for B");
    assert.equal(clone.status, "draft", "kopier skal alltid starte som draft");
    // ensureUniqueArticleSlug suffikser med frontens slug.
    assert.match(clone.slug, new RegExp(`-front-b-${tag}$`));
  });

  it("re-publisering av samme kilde til samme front returnerer 'skipped: already_published'", async () => {
    asSuperadmin();
    const res = await call(app, "POST", `/api/admin/cross-front/articles/${articleAId}/publish-to-fronts`, {
      targets: [{ frontId: frontBId }],
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.created.length, 0, "ingen ny kopi skal opprettes");
    assert.equal(res.body.skipped.length, 1);
    assert.equal(res.body.skipped[0].reason, "already_published");
    assert.ok(res.body.skipped[0].existingId, "skal returnere ID-en til eksisterende kopi");

    // Verifiser DB: fortsatt bare én kopi for (kilde, frontB).
    const all = await db
      .select({ id: articles.id })
      .from(articles)
      .where(eq(articles.sourceArticleId, articleAId));
    assert.equal(all.length, 1, "fortsatt bare én kopi");
  });

  it("publisering til kildens egen front returnerer 400", async () => {
    asSuperadmin();
    const res = await call(app, "POST", `/api/admin/cross-front/articles/${articleAId}/publish-to-fronts`, {
      targets: [{ frontId: frontAId }],
    });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /tilhører allerede/i);
  });

  // ----------------------------------------------------------------------------
  // 3) Re-push bevarer per-front overrides på title/slug/featuredImageUrl
  // ----------------------------------------------------------------------------

  it("repush oppdaterer innhold men bevarer override-felter title/slug/featuredImageUrl", async () => {
    asSuperadmin();

    // Hent dagens (overridede) kopi av artikkel A.
    const [cloneBefore] = await db
      .select()
      .from(articles)
      .where(eq(articles.sourceArticleId, articleAId));
    assert.ok(cloneBefore, "kopi skal finnes fra forrige test");
    const overriddenTitle = cloneBefore.title;
    const overriddenSlug = cloneBefore.slug;
    const overriddenImage = cloneBefore.featuredImageUrl;

    // Endre kilden: nytt innhold + nytt featuredImageUrl + ny tittel/slug.
    // Tittel/slug/bilde skal IKKE forplante seg ved repush.
    await db.update(articles).set({
      title: "ENDRET KILDE-TITTEL",
      slug: `endret-kilde-slug-${tag}`,
      content: "OPPDATERT INNHOLD",
      excerpt: "Oppdatert excerpt",
      featuredImageUrl: "https://example.com/UPDATED.jpg",
    } as never).where(eq(articles.id, articleAId));

    const res = await call(app, "POST", `/api/admin/cross-front/articles/${articleAId}/repush`, {});
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.updatedIds.length, 1);

    const [cloneAfter] = await db
      .select()
      .from(articles)
      .where(eq(articles.id, cloneBefore.id));

    // Innhold/excerpt skal være re-pushet fra kilden.
    assert.equal(cloneAfter.content, "OPPDATERT INNHOLD", "content skal være repushet");
    assert.equal(cloneAfter.excerpt, "Oppdatert excerpt", "excerpt skal være repushet");

    // Override-felter skal være urørt.
    assert.equal(cloneAfter.title, overriddenTitle, "title-override skal bevares");
    assert.equal(cloneAfter.slug, overriddenSlug, "slug-override skal bevares");
    assert.equal(
      cloneAfter.featuredImageUrl,
      overriddenImage,
      "featuredImageUrl-override skal bevares",
    );
  });

  // ----------------------------------------------------------------------------
  // 3b) Slug-kollisjon-håndtering — fallback til timestamp-suffix
  // ----------------------------------------------------------------------------

  it("publish-to-fronts faller tilbake til unik slug når kandidat-slug allerede er tatt", async () => {
    asSuperadmin();
    const res = await call(app, "POST", `/api/admin/cross-front/articles/${articleCId}/publish-to-fronts`, {
      targets: [{ frontId: frontBId }],
    });
    assert.equal(res.status, 200, `forventet 200, fikk ${res.status}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.success, true);
    assert.equal(res.body.created.length, 1, "én kopi skal lages tross slug-kollisjon");
    assert.equal(res.body.skipped.length, 0);

    const cloneId = res.body.created[0].id as string;
    const [clone] = await db.select().from(articles).where(eq(articles.id, cloneId));
    assert.ok(clone, "kopien skal eksistere");
    assert.equal(clone.sourceArticleId, articleCId);
    assert.equal(clone.frontId, frontBId);

    // Slug-en skal IKKE være kandidat-slug-en (som er okkupert), men skal
    // starte med kandidat-en og ha et timestamp-suffix på (base36-timestamp).
    assert.notEqual(
      clone.slug,
      collidingSlug,
      "kopiens slug skal ikke kollidere med pre-seedet rad",
    );
    assert.ok(
      clone.slug.startsWith(`${collidingSlug}-`),
      `kopiens slug «${clone.slug}» skal ha kandidat-slug-en som prefix`,
    );

    // Verifiser at den pre-seedete kollisjons-raden fortsatt har sin slug
    // (vi har ikke skrevet over noen andre rader).
    const [collider] = await db.select({ slug: articles.slug }).from(articles).where(eq(articles.id, collidingArticleId));
    assert.equal(collider.slug, collidingSlug);

    // Sanity-sjekk på UNIQUE-constraint: hver slug skal være globalt unik.
    const dupes = await db.execute(sql`
      SELECT slug, COUNT(*)::int AS n FROM articles
      WHERE slug IN (${collidingSlug}, ${clone.slug})
      GROUP BY slug HAVING COUNT(*) > 1
    `);
    const rows = (dupes as unknown as { rows?: unknown[] }).rows ?? (dupes as unknown as unknown[]);
    assert.equal(
      Array.isArray(rows) ? rows.length : 0,
      0,
      "ingen slug skal være duplikert etter kollisjons-fallback",
    );
  });

  // ----------------------------------------------------------------------------
  // 4) Kampanje: source_campaign_id settes, og self-FK ON DELETE SET NULL
  // ----------------------------------------------------------------------------

  it("superadmin publiserer kampanje til frontB → source_campaign_id settes korrekt", async () => {
    asSuperadmin();
    const res = await call(app, "POST", `/api/admin/cross-front/campaigns/${campaignAId}/publish-to-fronts`, {
      targets: [{ frontId: frontBId }],
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.created.length, 1);
    const cloneId = res.body.created[0].id as string;

    const [clone] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, cloneId));
    assert.equal(clone.sourceCampaignId, campaignAId, "source_campaign_id skal peke på kilden");
    assert.equal(clone.frontId, frontBId);
    assert.equal(clone.status, "draft");
    // Akkumulerte tall skal nullstilles på kopier (kilden har 0 her, men logikken setter dem eksplisitt).
    assert.equal(clone.totalSpend, 0);
    assert.equal(clone.totalConversions, 0);
    assert.equal(clone.totalRevenue, 0);
  });

  it("self-FK ON DELETE SET NULL: sletting av kilde-kampanjen nullstiller source_campaign_id på kopier", async () => {
    asSuperadmin();
    const before = await db
      .select({ id: adCampaigns.id, src: adCampaigns.sourceCampaignId })
      .from(adCampaigns)
      .where(eq(adCampaigns.sourceCampaignId, campaignAId));
    assert.ok(before.length > 0, "skal ha minst én kampanje-kopi før sletting");

    await db.delete(adCampaigns).where(eq(adCampaigns.id, campaignAId));

    const after = await db
      .select({ id: adCampaigns.id, src: adCampaigns.sourceCampaignId })
      .from(adCampaigns)
      .where(inArray(adCampaigns.id, before.map((b) => b.id)));
    assert.equal(after.length, before.length, "kopier skal IKKE slettes med kilden");
    for (const row of after) {
      assert.equal(row.src, null, "source_campaign_id skal være satt til NULL etter sletting av kilden");
    }
  });

  it("self-FK ON DELETE SET NULL: sletting av kilde-artikkelen nullstiller source_article_id på kopier", async () => {
    asSuperadmin();
    const before = await db
      .select({ id: articles.id, src: articles.sourceArticleId })
      .from(articles)
      .where(eq(articles.sourceArticleId, articleAId));
    assert.ok(before.length > 0, "skal ha minst én artikkel-kopi før sletting");

    await db.delete(articles).where(eq(articles.id, articleAId));

    const after = await db
      .select({ id: articles.id, src: articles.sourceArticleId })
      .from(articles)
      .where(inArray(articles.id, before.map((b) => b.id)));
    assert.equal(after.length, before.length, "kopier skal IKKE slettes med kilden");
    for (const row of after) {
      assert.equal(row.src, null, "source_article_id skal være satt til NULL etter sletting av kilden");
    }
  });
});
