// Task #2457 — Integrasjons-test for `/feeds/google-shopping/:tenantSlug.xml`.
//
// Dekker:
//   1. Pure XML-renderer: `renderGoogleShoppingXml` produserer riktig
//      g:price (ØRE → kr.øre), g:availability, g:condition og escaper
//      spesial-tegn i navn/beskrivelse.
//   2. Route-laget: tenant-slug-oppslag → channel-pick → feed-build.
//      Verifiserer 200 + application/xml + Cache-Control + at det
//      seedede produktet faktisk kommer ut i XML-en.
//   3. Negativ-stier: ukjent tenant → 404, tenant uten Google
//      Shopping-kanal → 404.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { tenants, channels, productChannelAssignments } from "@shared/schema";
import { products } from "@shared/schema/intelligence";
import { registerAdminChannelRoutes } from "./admin-channels";
import { renderGoogleShoppingXml } from "../services/channels/google-shopping-adapter";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  // registerAdminChannelRoutes registrerer både `/api/admin/channels/*`
  // (med requireAdmin) og det public-feed-endepunktet vi tester her.
  // Vi treffer kun det public-endepunktet, så vi trenger ingen session.
  registerAdminChannelRoutes(app);
  return app;
}

function get(app: express.Express, path: string): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request({ host: "127.0.0.1", port, path, method: "GET" }, (res) => {
        let buf = "";
        res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
        res.on("end", () => {
          server.close();
          resolve({ status: res.statusCode ?? 0, body: buf, headers: res.headers });
        });
      });
      req.end();
    });
  });
}

// =====================================================================
// 1. Pure XML-renderer (ingen DB).
// =====================================================================

describe("renderGoogleShoppingXml — Google Shopping RSS-feed (Task #2457)", () => {
  it("genererer gyldig RSS 2.0 + g: namespace og inkluderer alle items", () => {
    const xml = renderGoogleShoppingXml(
      [
        {
          id: "royal-tan",
          title: "Ditt Produkt Self-Tan",
          description: "Selvbruning fra Ditt Produkt",
          link: "https://royaltan.no/produkter/royal-tan",
          imageLink: "https://royaltan.no/img/royal-tan.jpg",
          availability: "in stock",
          priceMinor: 24900, // 249,00 NOK
          currency: "NOK",
          brand: "Ditt Produkt",
          condition: "new",
          gtin: "1234567890123",
        },
        {
          id: "vita-c",
          title: "Ditt Selskap C-vitamin",
          description: "Med <b>høy</b> styrke & 100% naturlig",
          link: "https://vitapura.no/produkter/vita-c",
          availability: "out of stock",
          priceMinor: 19950, // 199,50 NOK
          currency: "NOK",
          condition: "new",
        },
      ],
      { title: "MatrixCORE — produktfeed", link: "https://matrixcore.app", description: "Test" },
    );

    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(xml, /<rss version="2\.0" xmlns:g="http:\/\/base\.google\.com\/ns\/1\.0">/);
    assert.match(xml, /<channel>/);

    // Item 1 — verifiser ØRE → kr-formattering, brand, gtin, availability.
    assert.match(xml, /<g:id>royal-tan<\/g:id>/);
    assert.match(xml, /<g:title>Ditt Produkt Self-Tan<\/g:title>/);
    assert.match(xml, /<g:price>249\.00 NOK<\/g:price>/);
    assert.match(xml, /<g:availability>in stock<\/g:availability>/);
    assert.match(xml, /<g:condition>new<\/g:condition>/);
    assert.match(xml, /<g:brand>Ditt Produkt<\/g:brand>/);
    assert.match(xml, /<g:gtin>1234567890123<\/g:gtin>/);
    assert.match(xml, /<g:image_link>https:\/\/royaltan\.no\/img\/royal-tan\.jpg<\/g:image_link>/);

    // Item 2 — out-of-stock + 199,50 NOK + escaping av <b> og &.
    assert.match(xml, /<g:id>vita-c<\/g:id>/);
    assert.match(xml, /<g:price>199\.50 NOK<\/g:price>/);
    assert.match(xml, /<g:availability>out of stock<\/g:availability>/);
    assert.match(xml, /Med &lt;b&gt;høy&lt;\/b&gt; styrke &amp; 100% naturlig/);
    // Item 2 har ikke imageLink/brand/gtin — skal ikke bløse ut tomme tagger.
    const item2 = xml.split("<g:id>vita-c</g:id>")[1] ?? "";
    assert.doesNotMatch(item2, /<g:image_link>/);
    assert.doesNotMatch(item2, /<g:brand>/);
    assert.doesNotMatch(item2, /<g:gtin>/);
  });

  it("escaper alle XML-spesialtegn i title/description", () => {
    const xml = renderGoogleShoppingXml(
      [{
        id: "x",
        title: `A&B "C" <D> 'E'`,
        description: "x",
        link: "https://x.no",
        availability: "in stock",
        priceMinor: 100,
        currency: "NOK",
        condition: "new",
      }],
      { title: "t", link: "https://x.no", description: "d" },
    );
    assert.match(xml, /<g:title>A&amp;B &quot;C&quot; &lt;D&gt; &apos;E&apos;<\/g:title>/);
  });
});

// =====================================================================
// 2. + 3. Route-integrasjon mot ekte DB (skip uten DATABASE_URL).
// =====================================================================

describe("/feeds/google-shopping/:tenantSlug.xml — public Google Shopping feed (Task #2457)", { skip: SKIP }, () => {
  const app = makeApp();
  const suffix = `t2457-${Date.now()}`;
  const tenantSlug = `tenant-${suffix}`;
  const tenantSlugWithoutChannel = `tenant-empty-${suffix}`;

  let tenantId = "";
  let tenantWithoutChannelId = "";
  let channelId = "";
  let productId = "";
  let assignmentId = "";

  before(async () => {
    const [t] = await db.insert(tenants).values({
      slug: tenantSlug,
      name: `Test tenant ${suffix}`,
      plan: "internal",
      status: "active",
    }).returning();
    tenantId = t.id;

    const [t2] = await db.insert(tenants).values({
      slug: tenantSlugWithoutChannel,
      name: `Test tenant uten kanal ${suffix}`,
      plan: "internal",
      status: "active",
    }).returning();
    tenantWithoutChannelId = t2.id;

    const [ch] = await db.insert(channels).values({
      tenantId: tenantId,
      type: "google_shopping",
      name: `Google Shopping ${suffix}`,
      status: "active",
      settings: {
        storefront_base_url: "https://test-tenant.example.com",
        currency: "NOK",
        condition: "new",
      },
      feedSlug: `gs-${suffix}`,
    }).returning();
    channelId = ch.id;

    const [p] = await db.insert(products).values({
      name: `Test-produkt ${suffix}`,
      slug: `test-produkt-${suffix}`,
      description: "En testbeskrivelse",
      basePriceOre: 19900, // 199,00 NOK
      currency: "NOK",
      status: "active",
    }).returning();
    productId = p.id;

    const [a] = await db.insert(productChannelAssignments).values({
      channelId: channelId,
      productId: productId,
      channelStatus: "active",
      // Ingen channelSku → bruker product.slug som g:id.
    }).returning();
    assignmentId = a.id;
  });

  after(async () => {
    if (assignmentId) await db.delete(productChannelAssignments).where(eq(productChannelAssignments.id, assignmentId));
    if (productId) await db.delete(products).where(eq(products.id, productId));
    if (channelId) await db.delete(channels).where(eq(channels.id, channelId));
    if (tenantId || tenantWithoutChannelId) {
      await db.delete(tenants).where(inArray(tenants.id, [tenantId, tenantWithoutChannelId].filter(Boolean)));
    }
  });

  it("returnerer 200 + application/xml + Cache-Control + seedet produkt i feed", async () => {
    const res = await get(app, `/feeds/google-shopping/${tenantSlug}.xml`);
    assert.equal(res.status, 200);
    assert.match(String(res.headers["content-type"] ?? ""), /xml/);
    assert.match(String(res.headers["cache-control"] ?? ""), /max-age=600/);

    // Verifiser at det seedede produktet faktisk kommer ut.
    assert.match(res.body, /<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(res.body, /<rss version="2\.0"/);
    assert.match(res.body, new RegExp(`<g:id>test-produkt-${suffix}<\\/g:id>`));
    assert.match(res.body, new RegExp(`<g:title>Test-produkt ${suffix}<\\/g:title>`));
    assert.match(res.body, /<g:price>199\.00 NOK<\/g:price>/);
    assert.match(res.body, /<g:availability>in stock<\/g:availability>/);
    assert.match(res.body, new RegExp(`<g:link>https:\\/\\/test-tenant\\.example\\.com\\/produkter\\/test-produkt-${suffix}<\\/g:link>`));
  });

  it("returnerer 404 for ukjent tenant-slug", async () => {
    const res = await get(app, `/feeds/google-shopping/finnes-ikke-${suffix}.xml`);
    assert.equal(res.status, 404);
    assert.match(res.body, /Tenant ikke funnet/);
  });

  it("returnerer 404 når tenant ikke har en Google Shopping-kanal", async () => {
    const res = await get(app, `/feeds/google-shopping/${tenantSlugWithoutChannel}.xml`);
    assert.equal(res.status, 404);
    assert.match(res.body, /Ingen Google Shopping-kanal/);
  });
});
