import { db } from "../db";
import { brandbooks, brandRules } from "@shared/schema";
import { eq } from "drizzle-orm";
import type { InsertBrandbook, InsertBrandRule, Brandbook, BrandRule } from "@shared/schema";

type DbContext = typeof db;

export async function getAllBrandbooks(): Promise<Brandbook[]> {
  return db.select().from(brandbooks);
}

export async function getBrandbookById(id: string): Promise<Brandbook | undefined> {
  const [book] = await db.select().from(brandbooks).where(eq(brandbooks.id, id));
  return book;
}

export async function createBrandbook(data: InsertBrandbook): Promise<Brandbook> {
  const [book] = await db.insert(brandbooks).values(data).returning();
  return book;
}

export async function updateBrandbook(id: string, data: Partial<InsertBrandbook>): Promise<Brandbook | undefined> {
  const [book] = await db.update(brandbooks)
    .set({ ...data, updatedAt: new Date() } as any)
    .where(eq(brandbooks.id, id))
    .returning();
  return book;
}

export async function getRulesByBrandbookId(brandbookId: string): Promise<BrandRule[]> {
  return db.select().from(brandRules).where(eq(brandRules.brandbookId, brandbookId));
}

export async function createBrandRule(data: InsertBrandRule): Promise<BrandRule> {
  const [rule] = await db.insert(brandRules).values(data).returning();
  return rule;
}

export async function updateBrandRule(id: string, data: Partial<InsertBrandRule>): Promise<BrandRule | undefined> {
  const [rule] = await db.update(brandRules)
    .set(data as any)
    .where(eq(brandRules.id, id))
    .returning();
  return rule;
}

export async function deleteBrandRule(id: string): Promise<void> {
  await db.delete(brandRules).where(eq(brandRules.id, id));
}

export interface ParsedBrandbook {
  toneRules: Array<{ type: string; words: string[] }>;
  visualRules: Array<{ type: string; value: unknown }>;
  layoutRules: Array<{ type: string; value: unknown }>;
  logoRules: Array<{ type: string; value: unknown }>;
}

export function parseBrandbook(rules: BrandRule[]): ParsedBrandbook {
  const result: ParsedBrandbook = {
    toneRules: [],
    visualRules: [],
    layoutRules: [],
    logoRules: [],
  };

  for (const rule of rules) {
    switch (rule.category) {
      case "tone":
        result.toneRules.push({ type: rule.ruleType, words: Array.isArray(rule.value) ? rule.value as string[] : [String(rule.value)] });
        break;
      case "visual":
        result.visualRules.push({ type: rule.ruleType, value: rule.value });
        break;
      case "layout":
        result.layoutRules.push({ type: rule.ruleType, value: rule.value });
        break;
      case "logo":
        result.logoRules.push({ type: rule.ruleType, value: rule.value });
        break;
    }
  }

  return result;
}

export function extractToneRules(rules: BrandRule[]): Array<{ type: string; words: string[] }> {
  return rules
    .filter(r => r.category === "tone")
    .map(r => ({ type: r.ruleType, words: Array.isArray(r.value) ? r.value as string[] : [String(r.value)] }));
}

export function extractLayoutRules(rules: BrandRule[]): Array<{ type: string; value: unknown }> {
  return rules
    .filter(r => r.category === "layout")
    .map(r => ({ type: r.ruleType, value: r.value }));
}

export function extractVisualRules(rules: BrandRule[]): Array<{ type: string; value: unknown }> {
  return rules
    .filter(r => r.category === "visual")
    .map(r => ({ type: r.ruleType, value: r.value }));
}

export async function seedRoyalTanBrandbook(productId: string, txCtx?: DbContext): Promise<{ brandbook: Brandbook; rules: BrandRule[] }> {
  const ctx = txCtx || db;
  const existing = await ctx.select().from(brandbooks).where(eq(brandbooks.productId, productId));
  let book: Brandbook;

  if (existing.length > 0) {
    book = existing[0];
    const existingRules = await ctx.select().from(brandRules).where(eq(brandRules.brandbookId, book.id));
    if (existingRules.length > 0) {
      return { brandbook: book, rules: existingRules };
    }
  } else {
    [book] = await ctx.insert(brandbooks).values({
      productId,
      name: "Ditt Produkt Brandbook",
    }).returning();
  }

  const seedRules: Omit<InsertBrandRule, "brandbookId">[] = [
    { category: "tone", ruleType: "tone_words", value: ["premium", "naturlig", "gylden", "stråle", "innenfra", "skandinavisk"], priority: 10 },
    { category: "tone", ruleType: "avoid_words", value: ["billig", "kunstig", "kjemisk", "garantert resultat", "medisinsk"], priority: 10 },
    { category: "tone", ruleType: "voice", value: { style: "Casual men troverdig, premium men tilgjengelig", language: "Norsk bokmål" }, priority: 5 },
    { category: "visual", ruleType: "color_palette", value: { primary: "#D4AF37", secondary: "#1C1C1C", accent: "#F5F0E8", background: "#FAFAF8" }, priority: 10 },
    { category: "visual", ruleType: "image_style", value: { style: "Nordisk estetikk", lighting: "Naturlig lys", mood: "Rent, minimalistisk" }, priority: 8 },
    { category: "visual", ruleType: "model_directive", value: "Nordisk utseende: lyst hår, lys hud, naturlige trekk. Skandinavisk estetikk.", priority: 8 },
    { category: "layout", ruleType: "card_style", value: { corners: "sharp", shadow: "none", border: "1px solid stone-200" }, priority: 5 },
    { category: "layout", ruleType: "typography", value: { heading: "serif", body: "sans-serif", size: "compact" }, priority: 5 },
    { category: "logo", ruleType: "placement", value: { position: "top-left", minSize: "24px", clearSpace: "8px" }, priority: 10 },
    { category: "logo", ruleType: "color_rules", value: { onLight: "#1C1C1C", onDark: "#D4AF37", forbidden: ["gradient", "shadow"] }, priority: 10 },
  ];

  const createdRules: BrandRule[] = [];
  for (const rule of seedRules) {
    const [created] = await ctx.insert(brandRules).values({ ...rule, brandbookId: book.id }).returning();
    createdRules.push(created);
  }

  return { brandbook: book, rules: createdRules };
}
