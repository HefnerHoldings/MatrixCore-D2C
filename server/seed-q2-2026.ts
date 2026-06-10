import { db } from "./db";
import { pipelineSettings, contentPlans, contentPlanItems, categories } from "@shared/schema";
import { eq, and, sql } from "drizzle-orm";

const Q2_FOCUS_KEYWORDS = [
  "betakaroten mot blek hud på vinteren",
  "hvordan få gylden hudfarge naturlig uten solarium",
  "beste kosttilskudd for fin hud og glød",
  "naturlig hudpleie innenfra kosttilskudd",
  "anti-aging tilskudd for huden Norge",
  "vitamin A for huden dosering og effekt",
  "betakaroten kosttilskudd hvor lang tid før effekt",
  "beste betakaroten tabletter for brunfarge Norge",
  "betakaroten tilskudd kjøp Norge nettbutikk",
  "naturlig brunfarge tilskudd pris",
  "betakaroten vs astaxanthin hvilken er best",
  "betakaroten dosering mg per dag anbefalt",
  "solbrun uten sol kosttilskudd erfaringer",
  "betakaroten vs selvbruning fordeler ulemper",
  "naturlig brunfarge uten UV-stråling tips",
  "betakaroten vitenskapelig forskning effekt hud",
  "EFSA helsepåstander betakaroten vitamin A",
  "karotenoider antioksidant effekt kroppen",
  "betakaroten absorpsjon biotilgjengelighet studie",
  "vitamin A retinol vs betakaroten forskjell",
  "skjønnhet innenfra kosttilskudd guide",
  "kollagen vs betakaroten hud effekt sammenligning",
  "hår hud negler tilskudd som faktisk virker",
  "superfoods for vakker hud liste",
  "clean beauty tilskudd naturlige ingredienser",
  "sommerhud forberedelse tips naturlig",
  "ernæring for bedre hud og utstråling",
  "antioksidanter i kosten hvilke er viktigst",
  "biohacking hud og utseende naturlig",
  "tarmhelse og hud sammenheng forskning",
  "stresshud hvordan fikse naturlig",
  "beste matvarer for fin hud og glød",
  "naturlig glød uten sminke tips",
];

const CATEGORY_DISTRIBUTION = {
  hudpleie: 20,
  kosttilskudd: 20,
  "solbrun-uten-sol": 15,
  forskning: 15,
  "skjonnhet-fra-innsiden": 15,
  livsstil: 15,
};

const PUBLISH_DAYS = ["monday", "tuesday", "thursday", "friday"];

interface PlanItem {
  keyword: string;
  cat: string;
  day: number;
  template: string;
}

const APRIL_ITEMS: PlanItem[] = [
  { keyword: "vårhud tips naturlig glød etter vinteren", cat: "hudpleie", day: 1, template: "seasonal_topical" },
  { keyword: "betakaroten kosttilskudd dosering vår", cat: "kosttilskudd", day: 3, template: "informational_deep_guide" },
  { keyword: "naturlig brunfarge uten solarium vårguide", cat: "solbrun-uten-sol", day: 7, template: "problem_solution" },
  { keyword: "antioksidanter i kosten komplett guide", cat: "forskning", day: 8, template: "eeat_trust" },
  { keyword: "skjønnhetsrutine vår innenfra og utenfra", cat: "skjonnhet-fra-innsiden", day: 10, template: "informational_deep_guide" },
  { keyword: "slik forbereder du huden til sommeren", cat: "livsstil", day: 13, template: "seasonal_topical" },
  { keyword: "betakaroten vs retinol hvilken er best for huden", cat: "forskning", day: 14, template: "commercial_comparison" },
  { keyword: "beste kosttilskudd for hud hår negler 2026", cat: "kosttilskudd", day: 16, template: "commercial_comparison" },
  { keyword: "vitamin A matvarer liste norsk kosthold", cat: "livsstil", day: 17, template: "informational_deep_guide" },
  { keyword: "tørr vinterhud slik gjenoppretter du fuktbalansen", cat: "hudpleie", day: 20, template: "problem_solution" },
  { keyword: "karotenoider og hudfargen vitenskapelig forklaring", cat: "forskning", day: 21, template: "eeat_trust" },
  { keyword: "clean beauty kosttilskudd naturlige ingredienser", cat: "skjonnhet-fra-innsiden", day: 23, template: "informational_deep_guide" },
  { keyword: "betakaroten erfaringer norske kvinner resultater", cat: "solbrun-uten-sol", day: 24, template: "conversion_landing" },
  { keyword: "superfoods for vakker hud topp 10 liste", cat: "hudpleie", day: 27, template: "informational_deep_guide" },
  { keyword: "kollagen tilskudd vs betakaroten sammenligning", cat: "kosttilskudd", day: 28, template: "commercial_comparison" },
  { keyword: "stresshud årsaker og naturlige løsninger", cat: "livsstil", day: 30, template: "problem_solution" },
];

const MAY_ITEMS: PlanItem[] = [
  { keyword: "sommerkropp forberedelse naturlig glød tips", cat: "livsstil", day: 1, template: "seasonal_topical" },
  { keyword: "UV-beskyttelse innenfra betakaroten og sol", cat: "forskning", day: 4, template: "eeat_trust" },
  { keyword: "betakaroten tabletter beste merker Norge 2026", cat: "kosttilskudd", day: 5, template: "geo_hub" },
  { keyword: "hudpleie før sommeren komplett sjekkliste", cat: "hudpleie", day: 7, template: "informational_deep_guide" },
  { keyword: "selvbruning vs betakaroten fordeler og ulemper", cat: "solbrun-uten-sol", day: 8, template: "commercial_comparison" },
  { keyword: "skjønnhet innenfra guide for sommeren", cat: "skjonnhet-fra-innsiden", day: 11, template: "seasonal_topical" },
  { keyword: "betakaroten absorpsjon fett og biotilgjengelighet", cat: "forskning", day: 12, template: "eeat_trust" },
  { keyword: "naturlig solbeskyttelse kosthold og tilskudd", cat: "kosttilskudd", day: 14, template: "informational_deep_guide" },
  { keyword: "hvordan få sommerbrun hud naturlig uten sol", cat: "solbrun-uten-sol", day: 15, template: "problem_solution" },
  { keyword: "tarmhelse og hud sammenheng forskning", cat: "livsstil", day: 18, template: "eeat_trust" },
  { keyword: "anti-aging tilskudd som virker forskning 2026", cat: "hudpleie", day: 19, template: "commercial_comparison" },
  { keyword: "betakaroten sikkerhet bivirkninger og dosering", cat: "forskning", day: 21, template: "informational_deep_guide" },
  { keyword: "naturlig glød uten sminke hudpleietips", cat: "skjonnhet-fra-innsiden", day: 22, template: "problem_solution" },
  { keyword: "betakaroten før ferie start tidlig nok", cat: "solbrun-uten-sol", day: 25, template: "seasonal_topical" },
  { keyword: "ernæring for solbrun hud matvarer og tilskudd", cat: "kosttilskudd", day: 26, template: "informational_deep_guide" },
  { keyword: "biohacking hud og utseende trender 2026", cat: "livsstil", day: 28, template: "informational_deep_guide" },
];

const JUNE_ITEMS: PlanItem[] = [
  { keyword: "sommerhud pleie og beskyttelse guide", cat: "hudpleie", day: 1, template: "seasonal_topical" },
  { keyword: "betakaroten på ferie slik bruker du tilskuddet", cat: "kosttilskudd", day: 2, template: "informational_deep_guide" },
  { keyword: "solbrun glød hele sommeren naturlige tips", cat: "solbrun-uten-sol", day: 4, template: "seasonal_topical" },
  { keyword: "D-vitamin og betakaroten samspill i sommersolen", cat: "forskning", day: 5, template: "eeat_trust" },
  { keyword: "feriehud slik holder du huden sunn på reise", cat: "livsstil", day: 8, template: "problem_solution" },
  { keyword: "skjønnhet fra innsiden sommerens beste tilskudd", cat: "skjonnhet-fra-innsiden", day: 9, template: "commercial_comparison" },
  { keyword: "betakaroten resultater hvor raskt ser du effekt", cat: "kosttilskudd", day: 11, template: "conversion_landing" },
  { keyword: "solskader forebygging kosthold og antioksidanter", cat: "forskning", day: 12, template: "eeat_trust" },
  { keyword: "sommer hudrutine morgen og kveld steg for steg", cat: "hudpleie", day: 15, template: "informational_deep_guide" },
  { keyword: "betakaroten vs DHA selvbruning sammenligning", cat: "solbrun-uten-sol", day: 16, template: "commercial_comparison" },
  { keyword: "hyaluronsyre og betakaroten kombinasjon for huden", cat: "skjonnhet-fra-innsiden", day: 18, template: "informational_deep_guide" },
  { keyword: "sommermat for vakker hud oppskrifter og tips", cat: "livsstil", day: 19, template: "seasonal_topical" },
  { keyword: "lykopeninnhold tomat vs betakaroten gulrot", cat: "forskning", day: 22, template: "eeat_trust" },
  { keyword: "Ditt Produkt betakaroten tilskudd komplett guide", cat: "kosttilskudd", day: 23, template: "geo_hub" },
  { keyword: "solbrun hud etter ferien slik beholder du fargen", cat: "solbrun-uten-sol", day: 25, template: "problem_solution" },
  { keyword: "hormoner og hud hvordan påvirker de utseendet", cat: "hudpleie", day: 29, template: "informational_deep_guide" },
];

const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

async function createMonthPlan(month: number, year: number, items: PlanItem[], catMap: Map<string, string>): Promise<number> {
  let [plan] = await db
    .select()
    .from(contentPlans)
    .where(and(eq(contentPlans.month, month), eq(contentPlans.year, year)))
    .limit(1);

  if (!plan) {
    [plan] = await db.insert(contentPlans).values({ month, year, status: "active", totalArticles: 0 }).returning();
  }

  const existingItems = await db
    .select({ searchPhrase: contentPlanItems.searchPhrase })
    .from(contentPlanItems)
    .where(eq(contentPlanItems.planId, plan.id));
  const existingPhrases = new Set(existingItems.map(i => i.searchPhrase.toLowerCase()));

  let created = 0;
  for (const item of items) {
    if (existingPhrases.has(item.keyword.toLowerCase())) continue;

    const categoryId = catMap.get(item.cat) ?? null;
    const pubDate = new Date(year, month - 1, item.day, 9, 0, 0);
    const dow = dayNames[pubDate.getDay()];
    const intent = ["commercial_comparison", "conversion_landing", "geo_hub"].includes(item.template)
      ? "commercial"
      : "informational";

    await db.insert(contentPlanItems).values({
      planId: plan.id,
      searchPhrase: item.keyword,
      categoryId,
      publishDate: pubDate,
      dayOfWeek: dow,
      status: "planned",
      track: "pillar",
      articleTemplate: item.template,
      searchIntent: intent,
    });
    created++;
  }

  await db
    .update(contentPlans)
    .set({ totalArticles: sql`(SELECT count(*) FROM content_plan_items WHERE plan_id = ${plan.id})` })
    .where(eq(contentPlans.id, plan.id));

  return created;
}

export async function seedQ2Strategy(): Promise<{ settingsUpdated: boolean; plansCreated: Record<string, number> }> {
  const allCats = await db.select({ id: categories.id, slug: categories.slug }).from(categories);
  const catMap = new Map(allCats.map(c => [c.slug, c.id]));

  const [settings] = await db.select().from(pipelineSettings).limit(1);
  if (!settings) {
    console.log("[seed-q2] No pipeline settings found");
    return { settingsUpdated: false, plansCreated: {} };
  }

  const existingKeywords = settings.focusKeywords
    ? settings.focusKeywords.split(",").map(k => k.trim()).filter(Boolean)
    : [];
  const hasExpectedKeywords = existingKeywords.length >= 30;
  const hasExpectedRate = settings.articlesPerWeek === 4;

  let hasExpectedDistribution = false;
  try {
    const dist = typeof settings.categoryDistribution === "string"
      ? JSON.parse(settings.categoryDistribution)
      : settings.categoryDistribution;
    if (dist && typeof dist === "object") {
      const vals = Object.values(dist) as number[];
      hasExpectedDistribution = vals.length === 6 && vals.some(v => v === 20) && vals.some(v => v === 15);
    }
  } catch {}

  const hasSignatureKeyword = existingKeywords.some(k => k.includes("betakaroten"));

  const alreadySeeded = hasExpectedKeywords && hasExpectedRate && hasExpectedDistribution && hasSignatureKeyword;

  let settingsUpdated = false;
  if (!alreadySeeded) {
    await db
      .update(pipelineSettings)
      .set({
        articlesPerWeek: 4,
        focusKeywords: Q2_FOCUS_KEYWORDS.join(", "),
        categoryDistribution: JSON.stringify(CATEGORY_DISTRIBUTION),
        publishDays: JSON.stringify(PUBLISH_DAYS),
        pillarFrequency: 3,
        researchFrequency: 1,
        researchEnabled: true,
        updatedAt: new Date(),
      })
      .where(eq(pipelineSettings.id, settings.id));

    settingsUpdated = true;
    console.log(`[seed-q2] Pipeline settings updated: 4 articles/week, ${Q2_FOCUS_KEYWORDS.length} keywords, balanced distribution`);
  } else {
    console.log("[seed-q2] Pipeline settings already configured, skipping");
  }

  const april = await createMonthPlan(4, 2026, APRIL_ITEMS, catMap);
  const may = await createMonthPlan(5, 2026, MAY_ITEMS, catMap);
  const june = await createMonthPlan(6, 2026, JUNE_ITEMS, catMap);

  console.log(`[seed-q2] Content plans: April=${april}, May=${may}, June=${june} new items`);

  return {
    settingsUpdated,
    plansCreated: { april, may, june },
  };
}
