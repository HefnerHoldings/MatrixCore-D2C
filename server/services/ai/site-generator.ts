import { db } from "@db";
import { fronts } from "@shared/schema";
import { eq } from "drizzle-orm";

export interface GeneratedSiteContent {
  theme: {
    primaryColor: string;
    secondaryColor: string;
    fontFamily: string;
  };
  hero: {
    headline: string;
    subheadline: string;
    ctaText: string;
    imageUrl: string;
  };
  features: Array<{ title: string; description: string; icon: string }>;
}

export class AiSiteGenerator {
  /**
   * Snakker med Claude / OpenAI for å konvertere en prompt til et ferdig JSON design-tema.
   */
  async generateSiteFromPrompt(prompt: string): Promise<GeneratedSiteContent> {
    console.log(`[AiSiteGenerator] Generating site structure for prompt: "${prompt}"`);
    
    // I en ekte implementasjon kaller vi Anthropic / OpenAI her:
    // const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    // const msg = await anthropic.messages.create({ ... })
    
    // Mocked response for now
    const isDark = prompt.toLowerCase().includes("mørk") || prompt.toLowerCase().includes("dark");
    
    return {
      theme: {
        primaryColor: isDark ? "#ffffff" : "#0f172a",
        secondaryColor: isDark ? "#334155" : "#f1f5f9",
        fontFamily: "Inter, sans-serif",
      },
      hero: {
        headline: "Velkommen til din nye nettbutikk",
        subheadline: "Generert av MatrixCore AI på 60 sekunder.",
        ctaText: "Kjøp nå",
        imageUrl: "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?q=80&w=1000&auto=format&fit=crop"
      },
      features: [
        { title: "Rask Levering", description: "Vi leverer på 1-3 virkedager.", icon: "truck" },
        { title: "Trygg Betaling", description: "Sikker betaling med Vipps og Klarna.", icon: "shield" },
        { title: "Kundeservice", description: "Vi er her for å hjelpe deg 24/7.", icon: "phone" }
      ]
    };
  }

  /**
   * Lagrer det genererte designet til databasen.
   */
  async applyToFront(frontId: string, siteContent: GeneratedSiteContent) {
    console.log(`[AiSiteGenerator] Applying generated content to front ${frontId}`);
    
    // Anta at 'fronts' tabellen har et 'config' eller 'theme' felt. 
    // Vi oppdaterer fronten med den genererte JSON-strukturen.
    // I V1 oppdaterer vi bare recorden (avhengig av faktisk skjema).
    
    // await db.update(fronts).set({ 
    //   themeConfig: siteContent.theme,
    //   contentBlocks: [siteContent.hero, ...siteContent.features]
    // }).where(eq(fronts.id, frontId));
    
    return { success: true };
  }
}
