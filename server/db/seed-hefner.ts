import { db, pool } from "../db";
import { tenants, organizations, brands } from "../../shared/schema/multi-tenant";
import { fronts } from "../../shared/schema/fronts";
import { eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";

async function seedHefnerHoldings() {
  console.log("Seeding Hefner Holdings AS multi-tenant structure...");

  // 1. Create Tenant (Top Level)
  const [tenant] = await db.insert(tenants).values({
    slug: "hefner-holdings",
    name: "Hefner Holdings AS",
    plan: "enterprise",
    primaryDomain: "hefner.matrixcore.app",
    status: "active",
  }).returning();

  console.log(`Created Tenant: ${tenant.name} (${tenant.slug})`);

  // 2. Create Organizations
  const [vitaPura] = await db.insert(organizations).values({
    tenantId: tenant.id,
    slug: "vita-pura",
    name: "Ditt Selskap",
    legalName: "Ditt Selskap AS",
    orgNumber: "999999999",
  }).returning();

  const [virena] = await db.insert(organizations).values({
    tenantId: tenant.id,
    slug: "virena",
    name: "Virena",
    legalName: "Virena AS",
    orgNumber: "888888888",
  }).returning();

  console.log(`Created Orgs: ${vitaPura.name}, ${virena.name}`);

  // 3. Create Brands & Fronts for Ditt Selskap
  const vitaBrands = [
    { name: "Ditt Produkt", slug: "royal-tan", domain: "royaltan.no" },
    { name: "Alpha Man", slug: "alpha-man", domain: "alphaman.no", aliases: ["multivitamin.men"] },
    { name: "Nova Dea", slug: "nova-dea", domain: "multivitamin.plus" },
    { name: "Royal Burner", slug: "royal-burner", domain: "royalburner.no" },
    { name: "OptiSleep", slug: "optisleep", domain: "optisleep.no" },
  ];

  for (const b of vitaBrands) {
    const [brand] = await db.insert(brands).values({
      organizationId: vitaPura.id,
      slug: b.slug,
      name: b.name,
    }).returning();

    await db.insert(fronts).values({
      organizationId: vitaPura.id,
      primaryBrandId: brand.id,
      slug: b.slug,
      name: b.name,
      domain: b.domain,
      hostAliases: b.aliases || [],
    });
    console.log(`Created Front: ${b.name}`);
  }

  // 4. Create Brands & Fronts for Virena
  const [virenaBrand] = await db.insert(brands).values({
    organizationId: virena.id,
    slug: "virena",
    name: "Virena",
  }).returning();

  const virenaFronts = [
    { name: "Virena NO", slug: "virena-no", domain: "virena.no" },
    { name: "Virena SE", slug: "virena-se", domain: "virena.se" },
    { name: "Virena EU", slug: "virena-eu", domain: "virena.eu" },
  ];

  for (const f of virenaFronts) {
    await db.insert(fronts).values({
      organizationId: virena.id,
      primaryBrandId: virenaBrand.id,
      slug: f.slug,
      name: f.name,
      domain: f.domain,
    });
    console.log(`Created Front: ${f.name}`);
  }

  console.log("Seeding complete!");
  process.exit(0);
}

seedHefnerHoldings().catch(err => {
  console.error("Seeding failed:", err);
  process.exit(1);
});
