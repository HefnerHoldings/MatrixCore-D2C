// Task #638 — Hello Front: selv-dokumenterende admin-mal med trygg demo-data.
//
// Idempotent oppstart-seed som garanterer at det alltid finnes én "Hello"-front
// med representativ — og merkbar — demo-data, slik at:
//   - admin-flatene viser ekte data fra første sekund
//   - storefront-kontrakten kan smoke-testes mot en levende front
//   - en agent kan trygt slette demo-data uten å treffe ekte innhold
//
// Demo-konvensjon: alt som seedes herfra merkes med en av disse strategiene
// (rekkefølge etter hva tabellen støtter):
//   1. JSON-felt: `{ "demo": true, "source": "hello-front" }` lagt i meta/
//      filters/designJson o.l.
//   2. Slug-prefiks `hello-` for tabeller uten meta-kolonne
//      (products, categories, articles, fronts).
//   3. Notes-prefiks `[hello-front demo]` for tabeller som kun har et
//      tekst-notat-felt (sms_flows.description, ad_campaigns.notes,
//      content_plans.notes).
//   4. Telefon-prefiks `+4790000xxx` for kunder + ordre, slik at vi kan
//      slette ordre via kunde-id uten å treffe ekte salg.
//
// CleanupHelloFrontDemoData() respekterer alle fire strategier.

import { db } from "./db";
import { invalidateStorefrontProductsCache } from "./storage/storefront";
import { eq, sql, like, or, inArray } from "drizzle-orm";
import {
  fronts,
  frontFeatureFlags,
  products,
  categories,
  articles,
  customers,
  orders,
  orderItems,
  smsFlows,
  smsFlowSteps,
  reportDefinitions,
  emailTemplates,
  contentPlans,
  adCampaigns,
} from "@shared/schema";
import { logger } from "./logger";

export const HELLO_FRONT_SLUG = "hello-front";
const DEMO_TAG = { demo: true, source: "hello-front" } as const;
const DEMO_NOTE = "[hello-front demo]";
const DEMO_PHONE_PREFIX = "+4790000";

interface SeedSummary {
  frontId: string;
  inserted: Record<string, number>;
  skipped: Record<string, number>;
}

/**
 * Sjekker om Hello-Front allerede har et minimum av demo-data, slik at vi
 * ikke fyller på dobbelt opp ved hver oppstart. Heuristikken er bevisst
 * grovkornet — hvis Produkter, Artikler og Kunder alle har minst én "hello-"
 * markert rad, anser vi seeden som komplett.
 */
async function helloDemoDataExists(): Promise<boolean> {
  const [pRow] = await db.select({ c: sql<number>`count(*)::int` })
    .from(products).where(like(products.slug, "hello-%"));
  const [aRow] = await db.select({ c: sql<number>`count(*)::int` })
    .from(articles).where(like(articles.slug, "hello-%"));
  const [cRow] = await db.select({ c: sql<number>`count(*)::int` })
    .from(customers).where(like(customers.phone, `${DEMO_PHONE_PREFIX}%`));
  return (pRow?.c ?? 0) > 0 && (aRow?.c ?? 0) > 0 && (cRow?.c ?? 0) > 0;
}

async function ensureHelloFrontRow(): Promise<string> {
  const [existing] = await db.select().from(fronts).where(eq(fronts.slug, HELLO_FRONT_SLUG));
  if (existing) return existing.id;
  // Per oppgaven: Hello-Front skal være `default=true` ved første-oppstart
  // (slik at storefronten vises automatisk for en helt ny installasjon).
  // Vi gjør den default kun hvis ingen annen front allerede er default —
  // ellers respekterer vi operatørens valg og legger den inn som ekstra
  // ikke-default front.
  const [defaultRow] = await db.select({ c: sql<number>`count(*)::int` })
    .from(fronts).where(eq(fronts.isDefault, true));
  const shouldBeDefault = (defaultRow?.c ?? 0) === 0;
  const [created] = await db.insert(fronts).values({
    slug: HELLO_FRONT_SLUG,
    name: "Hello Front",
    domain: null,
    hostAliases: [],
    primaryColor: "#1F1F1F",
    logoUrl: null,
    brandingExtra: { ...DEMO_TAG, hello: true },
    defaultCheckoutType: "standard",
    isDefault: shouldBeDefault,
    isActive: true,
  }).returning();
  // Skru på alle storefront-features så admin-flatene har noe å vise.
  try {
    await db.insert(frontFeatureFlags).values([
      { frontId: created.id, featureKey: "subscriptions",   isEnabled: true },
      { frontId: created.id, featureKey: "reviews",         isEnabled: true },
      { frontId: created.id, featureKey: "customer_portal", isEnabled: true },
      { frontId: created.id, featureKey: "cookie_banner",   isEnabled: true },
      { frontId: created.id, featureKey: "tracking_pixels", isEnabled: true },
    ]).onConflictDoNothing();
  } catch (err) {
    logger.warn("HelloFrontSeed", "Kunne ikke sette feature-flags", { error: String(err) });
  }
  return created.id;
}

async function seedDemoCategory(): Promise<string> {
  const [existing] = await db.select().from(categories).where(eq(categories.slug, "hello-velkomstkategori"));
  if (existing) return existing.id;
  const [row] = await db.insert(categories).values({
    name: "Hello — Velkomstkategori",
    slug: "hello-velkomstkategori",
    description: "Demo-kategori fra Hello-Front-seeden. Trygt å slette.",
    showInNav: true,
    template: "default",
  }).returning();
  return row.id;
}

async function seedDemoProducts(): Promise<number> {
  const wanted: Array<{ slug: string; name: string; description: string }> = [
    { slug: "hello-startpakke",       name: "Hello startpakke",
      description: "Demo-produkt 1 — vis fram katalog-flaten." },
    { slug: "hello-mellomstor-pakke", name: "Hello mellomstor pakke",
      description: "Demo-produkt 2 — illustrér prising og bilde." },
    { slug: "hello-flaggskip",        name: "Hello flaggskip",
      description: "Demo-produkt 3 — øverste hyllen i katalogen." },
  ];
  let inserted = 0;
  for (const w of wanted) {
    const [exists] = await db.select().from(products).where(eq(products.slug, w.slug));
    if (exists) continue;
    await db.insert(products).values({
      name: w.name,
      slug: w.slug,
      description: w.description,
      status: "active",
    });
    inserted += 1;
  }
  // Task #1901 — Hello-Front kan re-seedes via admin-endpoint
  // (`POST /api/admin/temaer/hello-seed`, force=true) og av
  // restore-loop-vakten. Bump storefront-list-cachen så de nye
  // demo-produktene blir synlige innen TTL-vinduet.
  if (inserted > 0) invalidateStorefrontProductsCache();
  return inserted;
}

async function seedDemoArticles(categoryId: string): Promise<number> {
  const wanted: Array<{ slug: string; title: string; excerpt: string; content: string }> = [
    {
      slug: "hello-velkommen",
      title: "Velkommen til Hello-Front",
      excerpt: "Slik ser admin-flatene ut når de har ekte innhold å vise.",
      content: "Denne artikkelen er demo-data fra Hello-Front. Bruk den for å se hvordan listevisninger, søk og publiseringsplaner ter seg.",
    },
    {
      slug: "hello-kom-i-gang",
      title: "Kom i gang som butikkeier",
      excerpt: "Tre trinn for å gå fra demo-data til ekte drift.",
      content: "1. Bytt logo og farger i Tema. 2. Tøm demo-data fra Hello-Front-fanen. 3. Importér eller opprett dine egne produkter, kunder og innhold.",
    },
  ];
  let inserted = 0;
  for (const w of wanted) {
    const [exists] = await db.select().from(articles).where(eq(articles.slug, w.slug));
    if (exists) continue;
    await db.insert(articles).values({
      title: w.title,
      slug: w.slug,
      excerpt: w.excerpt,
      content: w.content,
      categoryId,
      status: "published",
      publishedAt: new Date(),
    });
    inserted += 1;
  }
  return inserted;
}

async function seedDemoCampaign(frontId: string): Promise<number> {
  const name = "Hello — Velkomst-kampanje";
  const [existing] = await db.select().from(adCampaigns).where(eq(adCampaigns.name, name));
  if (existing) return 0;
  await db.insert(adCampaigns).values({
    name,
    objective: "awareness",
    status: "draft",
    platform: "custom",
    notes: `${DEMO_NOTE} Front: ${frontId}. Vis fram annonse-listen i admin.`,
    budget: 5000,
    budgetType: "daily",
  });
  return 1;
}

async function seedDemoSmsFlow(frontId: string): Promise<number> {
  const name = "Hello — Velkomst-SMS";
  const [existing] = await db.select().from(smsFlows).where(eq(smsFlows.name, name));
  if (existing) return 0;
  const [flow] = await db.insert(smsFlows).values({
    frontId,
    name,
    trigger: "customer_signup",
    description: `${DEMO_NOTE} Velkomst-SMS som viser fram SMS-flow-flaten.`,
    isActive: true,
  }).returning();
  await db.insert(smsFlowSteps).values([
    { flowId: flow.id, stepOrder: 0, delayMinutes: 0,    message: "Hei! Velkommen til Hello-Front. Svar STOPP for å melde deg av." },
    { flowId: flow.id, stepOrder: 1, delayMinutes: 1440, message: "En liten påminnelse — ta gjerne en titt innom igjen i morgen." },
  ]).onConflictDoNothing();
  return 1;
}

async function seedDemoContentPlan(): Promise<number> {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const [existing] = await db.select().from(contentPlans)
    .where(sql`${contentPlans.month} = ${month} AND ${contentPlans.year} = ${year} AND ${contentPlans.notes} LIKE ${`${DEMO_NOTE}%`}`);
  if (existing) return 0;
  await db.insert(contentPlans).values({
    month,
    year,
    status: "draft",
    totalArticles: 4,
    notes: `${DEMO_NOTE} Plan for ${month}/${year} — vis fram innholds-pipeline-flaten.`,
  });
  return 1;
}

async function seedDemoReport(frontId: string): Promise<number> {
  const name = "Hello — Daglig oversikt";
  const [existing] = await db.select().from(reportDefinitions).where(eq(reportDefinitions.name, name));
  if (existing) return 0;
  await db.insert(reportDefinitions).values({
    frontId,
    name,
    dataSource: "orders",
    visualization: "line",
    filters: { ...DEMO_TAG, range: "last_7_days" },
    schedule: "daily",
    recipients: ["demo@hello-front.local"],
    format: "pdf",
  });
  return 1;
}

async function seedDemoEmailTemplate(): Promise<number> {
  const type = "hello_front_welcome";
  const [existing] = await db.select().from(emailTemplates).where(eq(emailTemplates.type, type));
  if (existing) return 0;
  await db.insert(emailTemplates).values({
    type,
    name: "Hello — Velkomst-e-post",
    subject: "Velkommen til Hello-Front",
    htmlContent: "<p>Hei {{first_name}},</p><p>Takk for at du tester Hello-Front!</p>",
    designJson: { ...DEMO_TAG, blocks: [] },
    variables: ["first_name"],
    isActive: true,
  });
  return 1;
}

async function seedDemoCustomers(): Promise<{ inserted: number; ids: string[] }> {
  const wanted: Array<{ phone: string; firstName: string; lastName: string; email: string }> = [
    { phone: `${DEMO_PHONE_PREFIX}001`, firstName: "Hello",  lastName: "Demokunde", email: "demo1@hello-front.local" },
    { phone: `${DEMO_PHONE_PREFIX}002`, firstName: "Hilsen", lastName: "Testbruker", email: "demo2@hello-front.local" },
  ];
  let inserted = 0;
  const ids: string[] = [];
  for (const w of wanted) {
    const [exists] = await db.select().from(customers).where(eq(customers.phone, w.phone));
    if (exists) { ids.push(exists.id); continue; }
    const [row] = await db.insert(customers).values({
      phone: w.phone,
      firstName: w.firstName,
      lastName: w.lastName,
      email: w.email,
      totalOrders: 0,
      totalRevenue: 0,
    }).returning();
    inserted += 1;
    ids.push(row.id);
  }
  return { inserted, ids };
}

async function seedDemoOrder(customerIds: string[]): Promise<number> {
  if (customerIds.length === 0) return 0;
  // En ordre er nok — sjekk om vi allerede har en demo-ordre for første kunden.
  const demoPhone = `${DEMO_PHONE_PREFIX}001`;
  const [existing] = await db.select().from(orders).where(eq(orders.phone, demoPhone));
  if (existing) return 0;
  const [order] = await db.insert(orders).values({
    firstName: "Hello",
    lastName: "Demokunde",
    email: "demo1@hello-front.local",
    phone: demoPhone,
    address: "Demogata 1",
    zipCode: "0150",
    city: "Oslo",
    orderValue: 49900,
    currency: "NOK",
    status: "completed",
    wooNotes: `${DEMO_NOTE} ordre for å fylle ordre-listen i admin.`,
  }).returning();
  await db.insert(orderItems).values({
    orderId: order.id,
    productName: "Hello startpakke",
    productSlug: "hello-startpakke",
    quantity: 1,
    unitPrice: 49900,
  });
  return 1;
}

export interface EnsureHelloFrontOptions {
  /**
   * Hvis `true` seedes Hello-Front uavhengig av om en annen front allerede
   * er markert default. Brukes fra "Lag kopi"-knappen i Temaer (re-seede
   * demo-data eksplisitt) og fra restore-loop-vakten (sikre at admin
   * aldri står tomt).
   *
   * Hvis `false` (default ved oppstart) hopper vi over seedingen når det
   * allerede finnes en front markert `isDefault=true`. Spec sier:
   *   "Kjøres på første server-oppstart hvis ingen front er markert default."
   * Dette gjør seeden trygg å kalle ved hver oppstart: den kommer aldri
   * inn og overskriver en operatørs valgte default-front, men den fyller
   * inn Hello-Front første gang og hver gang ingen default finnes.
   */
  force?: boolean;
}

/**
 * Idempotent toppfunksjon. Sjekker først om Hello-Front-radten finnes (lager
 * den hvis ikke), lager deretter all demo-data hvis det mangler.
 *
 * Default-oppførsel (force=false): bare seed hvis det IKKE finnes noen
 * front markert default. Dette respekterer operatørens valg av en annen
 * default-front, men sikrer at Hello-Front kommer på plass på en helt ny
 * installasjon.
 */
export async function ensureHelloFront(opts: EnsureHelloFrontOptions = {}): Promise<SeedSummary | null> {
  try {
    if (!opts.force) {
      const [row] = await db.select({ c: sql<number>`count(*)::int` })
        .from(fronts).where(eq(fronts.isDefault, true));
      if ((row?.c ?? 0) > 0) {
        logger.info("HelloFrontSeed", "Default-front finnes — hopper over seed", { defaultCount: row?.c });
        return null;
      }
    }
    const frontId = await ensureHelloFrontRow();
    if (await helloDemoDataExists()) {
      logger.info("HelloFrontSeed", "Demo-data finnes allerede", { frontId });
      return { frontId, inserted: {}, skipped: { all: 1 } };
    }
    const categoryId = await seedDemoCategory();
    const summary: SeedSummary = {
      frontId,
      inserted: {
        categories: 1,
        products:        await seedDemoProducts(),
        articles:        await seedDemoArticles(categoryId),
        campaigns:       await seedDemoCampaign(frontId),
        smsFlows:        await seedDemoSmsFlow(frontId),
        contentPlans:    await seedDemoContentPlan(),
        reports:         await seedDemoReport(frontId),
        emailTemplates:  await seedDemoEmailTemplate(),
        customers:       0,
        orders:          0,
      },
      skipped: {},
    };
    const cust = await seedDemoCustomers();
    summary.inserted.customers = cust.inserted;
    summary.inserted.orders = await seedDemoOrder(cust.ids);
    logger.info("HelloFrontSeed", "Hello-Front seedet", summary);
    return summary;
  } catch (err) {
    logger.warn("HelloFrontSeed", "Kunne ikke seede Hello-Front", { error: String(err) });
    return null;
  }
}

/**
 * Sletter all demo-data merket av Hello-Front-seeden. Brukes fra admin-fanen
 * "Tøm demo-data" i Temaer.tsx.
 */
export async function cleanupHelloFrontDemoData(): Promise<{ removed: Record<string, number> }> {
  const removed: Record<string, number> = {};

  // Ordre + ordre-items via demo-telefon.
  const demoOrders = await db.select({ id: orders.id })
    .from(orders).where(like(orders.phone, `${DEMO_PHONE_PREFIX}%`));
  if (demoOrders.length) {
    await db.delete(orderItems).where(inArray(orderItems.orderId, demoOrders.map(o => o.id)));
    removed.orderItems = demoOrders.length;
    const r = await db.delete(orders).where(like(orders.phone, `${DEMO_PHONE_PREFIX}%`)).returning();
    removed.orders = r.length;
  }
  // Kunder.
  {
    const r = await db.delete(customers).where(like(customers.phone, `${DEMO_PHONE_PREFIX}%`)).returning();
    if (r.length) removed.customers = r.length;
  }
  // Slug-baserte tabeller.
  for (const [label, fn] of [
    ["products",  async () => db.delete(products).where(like(products.slug, "hello-%")).returning()],
    ["articles",  async () => db.delete(articles).where(like(articles.slug, "hello-%")).returning()],
    ["categories", async () => db.delete(categories).where(like(categories.slug, "hello-%")).returning()],
  ] as const) {
    const r = await fn();
    if (r.length) removed[label] = r.length;
  }
  // Task #1901 — sletting av hello-produkter fjerner rader som
  // storefront-list-cachen kan ha pekt på. Bump cachen så fronten
  // ikke fortsetter å vise demo-rader etter en rydde-operasjon.
  if (removed.products) invalidateStorefrontProductsCache();
  // Notes-baserte tabeller.
  {
    const r = await db.delete(adCampaigns).where(like(adCampaigns.notes, `${DEMO_NOTE}%`)).returning();
    if (r.length) removed.campaigns = r.length;
  }
  {
    const flowsToRemove = await db.select({ id: smsFlows.id })
      .from(smsFlows).where(like(smsFlows.description, `${DEMO_NOTE}%`));
    if (flowsToRemove.length) {
      await db.delete(smsFlowSteps).where(inArray(smsFlowSteps.flowId, flowsToRemove.map(f => f.id)));
      const r = await db.delete(smsFlows).where(inArray(smsFlows.id, flowsToRemove.map(f => f.id))).returning();
      removed.smsFlows = r.length;
    }
  }
  {
    const r = await db.delete(contentPlans).where(like(contentPlans.notes, `${DEMO_NOTE}%`)).returning();
    if (r.length) removed.contentPlans = r.length;
  }
  // Meta-baserte tabeller.
  {
    const r = await db.delete(reportDefinitions)
      .where(sql`${reportDefinitions.filters}->>'demo' = 'true'`).returning();
    if (r.length) removed.reportDefinitions = r.length;
  }
  {
    const r = await db.delete(emailTemplates)
      .where(sql`${emailTemplates.designJson}->>'demo' = 'true'`).returning();
    if (r.length) removed.emailTemplates = r.length;
  }
  logger.info("HelloFrontCleanup", "Demo-data slettet", removed);
  return { removed };
}

/**
 * Restore-loop-vakt: hvis det IKKE finnes noen aktiv front i det hele tatt,
 * re-seed Hello-Front. Slik kan en agent slette alle fronter uten å miste
 * et minimum-eksempel — admin-UI vil aldri stå tomt.
 */
export async function ensureAtLeastOneActiveFront(): Promise<void> {
  try {
    const [row] = await db.select({ c: sql<number>`count(*)::int` })
      .from(fronts).where(eq(fronts.isActive, true));
    if ((row?.c ?? 0) > 0) return;
    logger.info("HelloFrontGuard", "Ingen aktiv front — re-seeder Hello-Front");
    await ensureHelloFront({ force: true });
  } catch (err) {
    logger.warn("HelloFrontGuard", "Restore-loop-vakt feilet", { error: String(err) });
  }
}
