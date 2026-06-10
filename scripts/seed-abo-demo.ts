// One-shot seed for the Abo-planer / Abo-kampanjer admin pages so the
// master/detail layout has data to show on a fresh environment. Idempotent:
// rows are matched by slug and skipped if they already exist.
//
// Run with:  npx tsx scripts/seed-abo-demo.ts

import "dotenv/config";
import { db, pool } from "../server/db";
import * as plansStorage from "../server/storage/subscriptions";
import * as campaignsStorage from "../server/storage/subscription-campaigns";

interface PlanSeed {
  name: string;
  slug: string;
  description: string;
  productName: string;
  productSlug: string;
  basePriceOre: number;
  cycleFrequencyUnit: "day" | "week" | "month" | "year";
  cycleFrequencyValue: number;
  quantityPerDelivery: number;
  phases: Array<{
    sequence: number;
    kind: "intro" | "trial" | "regular";
    cycles: number | null;
    priceMode: "fixed" | "percent_off" | "amount_off" | "free";
    value: number;
    label: string;
  }>;
  loyaltyTiers: Array<{
    sequence: number;
    name: string;
    thresholdKind: "renewals" | "months" | "spend";
    threshold: number;
    discountMode: "percent" | "amount";
    value: number;
  }>;
}

const PLANS: PlanSeed[] = [
  {
    name: "Ditt Produkt Månedlig",
    slug: "royaltan-manedlig",
    description:
      "Klassisk månedslevering — én boks Ditt Produkt hver måned med fri frakt og fleksibel pause.",
    productName: "Ditt Produkt Original 250 ml",
    productSlug: "royaltan-original-250ml",
    basePriceOre: 44900,
    cycleFrequencyUnit: "month",
    cycleFrequencyValue: 1,
    quantityPerDelivery: 1,
    phases: [
      { sequence: 1, kind: "intro", cycles: 1, priceMode: "percent_off", value: 50, label: "Velkomst — 50 % av første måned" },
      { sequence: 2, kind: "regular", cycles: null, priceMode: "fixed", value: 44900, label: "Ordinær pris" },
    ],
    loyaltyTiers: [
      { sequence: 1, name: "Bronse", thresholdKind: "renewals", threshold: 3, discountMode: "percent", value: 5 },
      { sequence: 2, name: "Sølv", thresholdKind: "renewals", threshold: 6, discountMode: "percent", value: 10 },
      { sequence: 3, name: "Gull", thresholdKind: "renewals", threshold: 12, discountMode: "percent", value: 15 },
    ],
  },
  {
    name: "Ditt Produkt Premium (2-pack)",
    slug: "royaltan-premium-2pack",
    description:
      "To bokser per levering for storforbrukere — bedre pris per ml og raskere lojalitetsklatring.",
    productName: "Ditt Produkt Original 250 ml",
    productSlug: "royaltan-original-250ml",
    basePriceOre: 79800,
    cycleFrequencyUnit: "month",
    cycleFrequencyValue: 1,
    quantityPerDelivery: 2,
    phases: [
      { sequence: 1, kind: "intro", cycles: 2, priceMode: "amount_off", value: 15000, label: "Premium-intro — 150 kr av i 2 mnd" },
      { sequence: 2, kind: "regular", cycles: null, priceMode: "fixed", value: 79800, label: "Ordinær pris (2-pack)" },
    ],
    loyaltyTiers: [
      { sequence: 1, name: "Premium Sølv", thresholdKind: "renewals", threshold: 3, discountMode: "percent", value: 10 },
      { sequence: 2, name: "Premium Gull", thresholdKind: "renewals", threshold: 6, discountMode: "percent", value: 15 },
    ],
  },
  {
    name: "Bryllups-pakke (4 uker)",
    slug: "royaltan-bryllup-4uker",
    description:
      "Tidsbegrenset pakke for brudefolk: ukentlig levering i 4 uker fram mot store-dagen.",
    productName: "Ditt Produkt Glow Bridal 250 ml",
    productSlug: "royaltan-bridal-250ml",
    basePriceOre: 32400,
    cycleFrequencyUnit: "week",
    cycleFrequencyValue: 1,
    quantityPerDelivery: 1,
    phases: [
      { sequence: 1, kind: "intro", cycles: 1, priceMode: "free", value: 0, label: "Første test-boks gratis" },
      { sequence: 2, kind: "regular", cycles: 3, priceMode: "fixed", value: 32400, label: "Uke 2–4 — ordinær pris" },
    ],
    loyaltyTiers: [],
  },
];

interface CampaignSeed {
  name: string;
  slug: string;
  description: string;
  planSlug: string;
  status: "active" | "scheduled";
  validFrom: Date | null;
  validUntil: Date | null;
  heroTitle: string;
  heroSubtitle: string;
  displayPriceText: string;
  displayCycleText: string;
  ctaLabel: string;
  utmCampaign: string;
  pages: string[];
}

const CAMPAIGNS: CampaignSeed[] = [
  {
    name: "Velkomst-tilbud — 50 % første måned",
    slug: "velkomst-50",
    description: "Standard intro-kampanje for nye kunder via betalt søk og e-post.",
    planSlug: "royaltan-manedlig",
    status: "active",
    validFrom: null,
    validUntil: null,
    heroTitle: "Få Ditt Produkt til halv pris",
    heroSubtitle: "50 % av første boks. Fri frakt. Pause når du vil.",
    displayPriceText: "224,50 kr",
    displayCycleText: "første måned, deretter 449 kr/mnd",
    ctaLabel: "Start abonnementet",
    utmCampaign: "velkomst-50",
    pages: ["/lp/velkomst", "/bestill-velkomst"],
  },
  {
    name: "Black Friday — Premium 2-pack",
    slug: "bf-premium-2pack",
    description:
      "Aggressiv rabatt på Premium 2-pack — to måneder med 150 kr av før ordinær pris.",
    planSlug: "royaltan-premium-2pack",
    status: "active",
    validFrom: new Date("2026-11-20T00:00:00Z"),
    validUntil: new Date("2026-12-02T23:59:59Z"),
    heroTitle: "Black Friday: 150 kr av i 2 måneder",
    heroSubtitle: "Premium 2-pack — bedre pris per ml. Fri frakt og pause-mulighet.",
    displayPriceText: "648 kr",
    displayCycleText: "i 2 mnd, deretter 798 kr/mnd",
    ctaLabel: "Sikre Black Friday-prisen",
    utmCampaign: "bf2026-premium",
    pages: ["/lp/blackfriday", "/lp/bf-premium"],
  },
  {
    name: "Bryllups-kampanje (vår 2026)",
    slug: "bryllup-var-2026",
    description: "Målretter brudepar via Pinterest og Instagram. Første boks gratis.",
    planSlug: "royaltan-bryllup-4uker",
    status: "scheduled",
    validFrom: new Date("2026-05-01T00:00:00Z"),
    validUntil: new Date("2026-08-31T23:59:59Z"),
    heroTitle: "Strålende glød til bryllupet",
    heroSubtitle: "Test gratis. Ukentlig levering fram mot store-dagen.",
    displayPriceText: "0 kr",
    displayCycleText: "første uke, deretter 324 kr/uke i 3 uker",
    ctaLabel: "Bestill prøvepakken",
    utmCampaign: "bryllup-vaar26",
    pages: ["/lp/bryllup"],
  },
];

async function seedPlans(): Promise<Record<string, string>> {
  const slugToId: Record<string, string> = {};
  for (const seed of PLANS) {
    const existing = await plansStorage.getSubscriptionPlanBySlug(seed.slug);
    if (existing) {
      slugToId[seed.slug] = existing.id;
      console.log(`  · plan «${seed.slug}» finnes allerede — hopper over`);
      continue;
    }
    const created = await plansStorage.createSubscriptionPlan({
      name: seed.name,
      slug: seed.slug,
      description: seed.description,
      productName: seed.productName,
      productSlug: seed.productSlug,
      basePriceOre: seed.basePriceOre,
      status: "active",
      cycleFrequencyUnit: seed.cycleFrequencyUnit,
      cycleFrequencyValue: seed.cycleFrequencyValue,
      quantityPerDelivery: seed.quantityPerDelivery,
    });
    if (seed.phases.length > 0) {
      await plansStorage.replacePlanPhases(created.id, seed.phases);
    }
    if (seed.loyaltyTiers.length > 0) {
      await plansStorage.replaceLoyaltyTiers(created.id, seed.loyaltyTiers);
    }
    slugToId[seed.slug] = created.id;
    console.log(`  + opprettet plan «${seed.slug}» (${seed.phases.length} fase(r), ${seed.loyaltyTiers.length} tier(s))`);
  }
  return slugToId;
}

async function seedCampaigns(planSlugToId: Record<string, string>): Promise<void> {
  for (const seed of CAMPAIGNS) {
    const existing = await campaignsStorage.getSubscriptionCampaignBySlug(seed.slug);
    if (existing) {
      console.log(`  · kampanje «${seed.slug}» finnes allerede — hopper over`);
      continue;
    }
    const planId = planSlugToId[seed.planSlug];
    if (!planId) {
      console.warn(`  ! kampanje «${seed.slug}» refererer ukjent plan «${seed.planSlug}» — hopper over`);
      continue;
    }
    // Workaround: replaceCampaignPages kjører en kollisjonssjekk som
    // svikter under node-postgres når status === "active" (ANY(array)
    // feil-binder). Vi oppretter alltid som "scheduled", knytter sider,
    // og oppdaterer status til ønsket verdi etterpå.
    const created = await campaignsStorage.createSubscriptionCampaign({
      name: seed.name,
      slug: seed.slug,
      description: seed.description,
      planId,
      startPhaseId: null,
      status: "scheduled",
      validFrom: seed.validFrom,
      validUntil: seed.validUntil,
      heroTitle: seed.heroTitle,
      heroSubtitle: seed.heroSubtitle,
      displayPriceText: seed.displayPriceText,
      displayCycleText: seed.displayCycleText,
      termsText: null,
      ctaLabel: seed.ctaLabel,
      utmCampaign: seed.utmCampaign,
      notes: "Seeded fra scripts/seed-abo-demo.ts",
    });
    await campaignsStorage.replaceCampaignPages(created.id, seed.pages);
    if (seed.status !== "scheduled") {
      await campaignsStorage.updateSubscriptionCampaignRow(created.id, { status: seed.status });
    }
    console.log(`  + opprettet kampanje «${seed.slug}» (${seed.pages.length} side(r), status=${seed.status})`);
  }
}

async function main() {
  console.log("\n[seed-abo-demo] Seeder Abo-planer …");
  const planMap = await seedPlans();
  console.log("\n[seed-abo-demo] Seeder Abo-kampanjer …");
  await seedCampaigns(planMap);
  console.log("\n[seed-abo-demo] Ferdig.\n");
  await pool.end();
}

main().catch(async (err) => {
  console.error("[seed-abo-demo] Feilet:", err);
  await pool.end().catch(() => {});
  process.exit(1);
});
