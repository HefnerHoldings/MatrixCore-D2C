import "dotenv/config";
import { db } from "../server/db";
import { tenants, organizations, brands } from "@shared/schema";
import { randomUUID } from "crypto";

async function main() {
  console.log("Seeding Hefner Holdings AS structure...");

  // 1. Create the top-level Tenant: Hefner Holdings AS
  const tenantId = `tenant_${randomUUID().slice(0, 8)}`;
  await db.insert(tenants).values({
    id: tenantId,
    name: "Hefner Holdings AS",
    slug: "hefner-holdings",
  });
  console.log(`Created Tenant: Hefner Holdings AS (${tenantId})`);

  // 2. Create Organizations (Subsidiaries)
  const vitaPuraOrgId = `org_${randomUUID().slice(0, 8)}`;
  const virenaOrgId = `org_${randomUUID().slice(0, 8)}`;

  await db.insert(organizations).values([
    {
      id: vitaPuraOrgId,
      tenantId: tenantId,
      name: "Ditt Selskap",
      slug: "vita-pura",
      isActive: true,
    },
    {
      id: virenaOrgId,
      tenantId: tenantId,
      name: "Virena AS",
      slug: "virena",
      isActive: true,
    }
  ]);
  console.log(`Created Organizations: Ditt Selskap (${vitaPuraOrgId}), Virena AS (${virenaOrgId})`);

  // 3. Create Brands for Ditt Selskap
  const vitaPuraBrands = [
    { name: "Ditt Produkt", slug: "royal-tan" },
    { name: "Alpha Man", slug: "alpha-man" },
    { name: "Nova Dea", slug: "nova-dea" },
    { name: "Royal Burner", slug: "royal-burner" },
    { name: "OptiSleep", slug: "opti-sleep" },
  ];

  for (const b of vitaPuraBrands) {
    await db.insert(brands).values({
      id: `brand_${randomUUID().slice(0, 8)}`,
      organizationId: vitaPuraOrgId,
      name: b.name,
      slug: b.slug,
      isActive: true,
    });
    console.log(`Created Brand: ${b.name} (Ditt Selskap)`);
  }

  // 4. Create Brands for Virena AS
  await db.insert(brands).values({
    id: `brand_${randomUUID().slice(0, 8)}`,
    organizationId: virenaOrgId,
    name: "Virena",
    slug: "virena",
    isActive: true,
  });
  console.log(`Created Brand: Virena (Virena AS)`);

  console.log("Seeding completed successfully.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Error seeding database:", err);
  process.exit(1);
});
