import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { brandbooks, brandRules, type InsertBrandRule } from "@shared/schema";
import * as brandbookEngine from "../engines/brandbook-engine";
import { callAI } from "../ai-provider";
import { logger } from "../logger";
import { themeConfig } from "@shared/theme-config";

interface ScrapedPageData {
  url: string;
  title: string;
  headings: string[];
  bodyText: string[];
  ctaTexts: string[];
  metaDescription: string;
  colors: string[];
  fontFamilies: string[];
  imageAlts: string[];
  links: string[];
}

async function scrapePageHTML(url: string): Promise<string> {
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; RoyalTanBrandBot/1.0)",
        Accept: "text/html",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } catch (err) {
    logger.warn("Brandbook", `Failed to scrape ${url}`, { error: String(err) });
    return "";
  }
}

function extractPageData(html: string, url: string): ScrapedPageData {
  const data: ScrapedPageData = {
    url,
    title: "",
    headings: [],
    bodyText: [],
    ctaTexts: [],
    metaDescription: "",
    colors: [],
    fontFamilies: [],
    imageAlts: [],
    links: [],
  };

  const titleMatch = html.match(/<title[^>]*>(.*?)<\/title>/is);
  if (titleMatch) data.title = titleMatch[1].trim();

  const metaMatch = html.match(/<meta\s+name="description"\s+content="([^"]*?)"/is)
    || html.match(/<meta\s+content="([^"]*?)"\s+name="description"/is);
  if (metaMatch) data.metaDescription = metaMatch[1].trim();

  const headingRegex = /<h[1-6][^>]*>(.*?)<\/h[1-6]>/gis;
  let m;
  while ((m = headingRegex.exec(html)) !== null) {
    const text = m[1].replace(/<[^>]*>/g, "").trim();
    if (text) data.headings.push(text);
  }

  const buttonRegex = /<(?:button|a)[^>]*class="[^"]*(?:btn|cta|bestill|order)[^"]*"[^>]*>(.*?)<\/(?:button|a)>/gis;
  while ((m = buttonRegex.exec(html)) !== null) {
    const text = m[1].replace(/<[^>]*>/g, "").trim();
    if (text) data.ctaTexts.push(text);
  }

  const linkTexts = html.match(/<a[^>]*>(.*?)<\/a>/gis) || [];
  for (const link of linkTexts) {
    const text = link.replace(/<[^>]*>/g, "").trim();
    if (text && text.length > 2 && text.length < 60) data.links.push(text);
  }

  const altRegex = /alt="([^"]+)"/gi;
  while ((m = altRegex.exec(html)) !== null) {
    data.imageAlts.push(m[1].trim());
  }

  const colorRegex = /#(?:[0-9a-fA-F]{3}){1,2}\b/g;
  const colorMatches = html.match(colorRegex) || [];
  data.colors = [...new Set(colorMatches)];

  const fontRegex = /font-family:\s*['"]?([^;'"}\)]+)/gi;
  while ((m = fontRegex.exec(html)) !== null) {
    data.fontFamilies.push(m[1].trim());
  }
  const gFontRegex = /fonts\.googleapis\.com\/css2?\?family=([^&"]+)/gi;
  while ((m = gFontRegex.exec(html)) !== null) {
    data.fontFamilies.push(decodeURIComponent(m[1]).replace(/\+/g, " ").split(":")[0]);
  }
  data.fontFamilies = [...new Set(data.fontFamilies)];

  const paragraphRegex = /<p[^>]*>(.*?)<\/p>/gis;
  while ((m = paragraphRegex.exec(html)) !== null) {
    const text = m[1].replace(/<[^>]*>/g, "").trim();
    if (text && text.length > 20) data.bodyText.push(text);
  }

  const spanRegex = /<span[^>]*>(.*?)<\/span>/gis;
  while ((m = spanRegex.exec(html)) !== null) {
    const text = m[1].replace(/<[^>]*>/g, "").trim();
    if (text && text.length > 10 && text.length < 200) data.bodyText.push(text);
  }

  return data;
}

const PAGES_TO_SCRAPE = [
  "https://betakaroten.plus",
  "https://betakaroten.plus/bestill",
  "https://betakaroten.plus/slik-fungerer-det",
  "https://betakaroten.plus/virkestoffer",
  "https://betakaroten.plus/blogg",
  "https://betakaroten.plus/support",
  "https://betakaroten.plus/erfaringer",
];

export function registerBrandbookRoutes(app: Express) {
  app.post("/api/brandbook/scrape", requireAdmin, async (_req, res) => {
    try {
      const results: ScrapedPageData[] = [];
      for (const url of PAGES_TO_SCRAPE) {
        const html = await scrapePageHTML(url);
        if (html) {
          results.push(extractPageData(html, url));
        }
      }

      const allColors = [...new Set(results.flatMap(r => r.colors))];
      const allFonts = [...new Set(results.flatMap(r => r.fontFamilies))];
      const allHeadings = results.flatMap(r => r.headings);
      const allCTAs = [...new Set(results.flatMap(r => r.ctaTexts))];
      const allBodySamples = results.flatMap(r => r.bodyText).slice(0, 30);
      const allLinks = [...new Set(results.flatMap(r => r.links))];

      res.json({
        pagesScraped: results.length,
        pages: results.map(r => ({ url: r.url, title: r.title, metaDescription: r.metaDescription })),
        extractedData: {
          colors: allColors,
          fonts: allFonts,
          headings: allHeadings,
          ctaTexts: allCTAs,
          bodyTextSamples: allBodySamples,
          linkTexts: allLinks,
          imageAlts: [...new Set(results.flatMap(r => r.imageAlts))],
        },
        themeConfig: {
          colors: themeConfig.colors,
          fonts: themeConfig.fonts,
          brand: themeConfig.brand,
          social: themeConfig.social,
          contact: themeConfig.contact,
        },
      });
    } catch (err) {
      logger.error("Brandbook", "Scrape failed", { error: String(err) });
      res.status(500).json({ error: "Scraping failed" });
    }
  });

  app.post("/api/brandbook/generate", requireAdmin, async (req, res) => {
    try {
      const { brandbookId, scrapedData } = req.body;
      if (!brandbookId || typeof brandbookId !== "string") {
        return res.status(400).json({ error: "Missing or invalid brandbookId" });
      }
      if (!scrapedData || typeof scrapedData !== "object") {
        return res.status(400).json({ error: "Missing or invalid scrapedData" });
      }

      const prompt = `Du er en senior merkevare-strateg som skal lage en fullstendig merkevarebok (brandbook) for Ditt Produkt / Ditt Selskap.

Basert på følgende data scraped fra betakaroten.plus og eksisterende brand-konfigurajon:

SCRAPED DATA:
${JSON.stringify(scrapedData, null, 2)}

EKSISTERENDE THEME-CONFIG:
${JSON.stringify({
  colors: themeConfig.colors,
  fonts: themeConfig.fonts,
  brand: themeConfig.brand,
}, null, 2)}

Generer en komplett brandbook med ALLE følgende 11 seksjoner. Returner som JSON med nøyaktig denne strukturen:

{
  "identity": {
    "mission": "...",
    "vision": "...",
    "values": ["verdi1", "verdi2", ...],
    "positioning": "Kategori + differensiering + bevis formel",
    "archetype": "...",
    "tagline": "...",
    "elevator_pitch": "..."
  },
  "distinctive_assets": {
    "logo_description": "...",
    "primary_assets": [{"asset": "...", "fame_score": 1-5, "uniqueness_score": 1-5}],
    "sonic_assets": "...",
    "patterns_textures": "..."
  },
  "color_system": {
    "brand_colors": [{"name": "...", "hex": "...", "usage": "..."}],
    "conversion_colors": [{"name": "...", "hex": "...", "contrast_ratio": "...", "wcag_level": "AA|AAA"}],
    "forbidden_colors": ["..."],
    "gradient_rules": "..."
  },
  "typography": {
    "heading_font": {"family": "...", "weights": [...], "usage": "..."},
    "body_font": {"family": "...", "weights": [...], "usage": "..."},
    "cta_font": {"family": "...", "weight": "...", "size_rules": "..."},
    "hierarchy": [{"level": "H1", "size": "...", "weight": "...", "font": "..."}]
  },
  "visual_style": {
    "photo_guidelines": "...",
    "illustration_style": "...",
    "icon_style": "...",
    "model_directive": "...",
    "mood_keywords": ["..."],
    "lighting": "...",
    "composition_rules": ["..."]
  },
  "brand_voice": {
    "personality_traits": ["..."],
    "tone_spectrum": {"formal_casual": 1-10, "serious_playful": 1-10, "respectful_irreverent": 1-10, "matter_of_fact_enthusiastic": 1-10},
    "tone_cards": [{"channel": "...", "tone": "...", "example": "..."}],
    "vocabulary": {"preferred_words": ["..."], "forbidden_words": ["..."]},
    "grammar_rules": ["..."]
  },
  "content_framework": {
    "value_proposition": "...",
    "key_messages": ["..."],
    "proof_points": ["..."],
    "slogans": ["..."],
    "hashtags": ["..."],
    "messaging_hierarchy": [{"priority": 1, "message": "...", "supporting_evidence": "..."}]
  },
  "creative_matrix": {
    "hooks": [{"category": "...", "examples": ["..."]}],
    "angles": [{"type": "...", "description": "...", "example": "..."}],
    "formats": [{"type": "...", "platforms": ["..."], "specs": "..."}],
    "persona_matrix": [{"persona": "...", "best_hooks": ["..."], "best_angles": ["..."], "best_formats": ["..."]}]
  },
  "fatigue_prevention": {
    "refresh_cadence_days": 14,
    "max_frequency_per_user": 2.5,
    "variation_minimum": 3,
    "rotation_rules": ["..."],
    "diversity_requirements": ["..."]
  },
  "platform_guidelines": [
    {
      "platform": "Meta/Facebook",
      "formats": [{"type": "...", "dimensions": "...", "max_text": "..."}],
      "safe_zones": "...",
      "cta_placement": "...",
      "best_practices": ["..."]
    }
  ],
  "audience_definitions": [
    {
      "name": "...",
      "demographics": "...",
      "psychographics": "...",
      "pain_points": ["..."],
      "purchase_triggers": ["..."],
      "preferred_channels": ["..."],
      "messaging_approach": "..."
    }
  ]
}

VIKTIG:
- Alt innhold skal være på norsk (bokmål)
- Bruk innsikt fra den faktiske nettsiden (farger, tekst, tone, CTA-er)
- Fargesystemet skal inkludere eksakte hex-koder fra nettsiden
- Konverteringsfarger skal ha WCAG-kontrastberegning mot den mørke bakgrunnen
- Inkluder konkrete eksempler på hooks, vinkler, og copy
- Målgrupper skal ha detaljerte kjøpstriggere og smertepunkter
- Kreativ-matrisen skal kunne brukes direkte av AI-systemer for innholdsproduksjon
- Plattformretningslinjer for Meta, Google, TikTok, og VG Native

Returner KUN JSON, ingen annen tekst.`;

      const result = await callAI({
        maxTokens: 8000,
        temperature: 0.3,
        system: "Du er en ekspert på merkevarebygging og digital markedsføring i det norske markedet. Du returnerer alltid ren JSON uten markdown-formattering.",
        messages: [{ role: "user", content: prompt }],
      });

      let brandbook: Record<string, unknown>;
      try {
        let text = result.text.trim();
        if (text.startsWith("```")) {
          text = text.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
        }
        brandbook = JSON.parse(text);
      } catch {
        logger.error("Brandbook", "Failed to parse AI response as JSON");
        return res.status(500).json({ error: "AI returned invalid JSON" });
      }

      const requiredSections = [
        "identity", "distinctive_assets", "color_system", "typography",
        "visual_style", "brand_voice", "content_framework", "creative_matrix",
        "fatigue_prevention", "platform_guidelines", "audience_definitions",
      ];
      const missingSections = requiredSections.filter(s => !(s in brandbook));
      if (missingSections.length > 0) {
        logger.warn("Brandbook", "AI response missing sections", { missing: missingSections });
        return res.status(422).json({
          error: "AI-generated brandbook missing required sections",
          missingSections,
        });
      }

      const categoryMapping: Record<string, string> = {
        identity: "identity",
        distinctive_assets: "distinctive_assets",
        color_system: "colors",
        typography: "typography",
        visual_style: "visual",
        brand_voice: "voice",
        content_framework: "content",
        creative_matrix: "creative_matrix",
        fatigue_prevention: "fatigue",
        platform_guidelines: "platform",
        audience_definitions: "audience",
      };

      const rulesCreated = await db.transaction(async (tx) => {
        await tx.delete(brandRules).where(eq(brandRules.brandbookId, brandbookId));

        const created: typeof brandRules.$inferSelect[] = [];
        for (const [key, value] of Object.entries(brandbook)) {
          const category = categoryMapping[key] || key;
          const ruleData: InsertBrandRule = {
            brandbookId,
            category,
            ruleType: key,
            value: value as any,
            priority: 10,
          };
          const [rule] = await tx.insert(brandRules).values(ruleData).returning();
          created.push(rule);
        }

        await tx.update(brandbooks)
          .set({ updatedAt: new Date() })
          .where(eq(brandbooks.id, brandbookId));

        return created;
      });

      res.json({
        success: true,
        rulesCreated: rulesCreated.length,
        sections: Object.keys(brandbook),
        provider: result.provider,
        tokens: result.inputTokens + result.outputTokens,
      });
    } catch (err) {
      logger.error("Brandbook", "Generate failed", { error: String(err) });
      res.status(500).json({ error: "Brandbook generation failed" });
    }
  });

  // Task #624 — Vis hvor merkevare-stemme/brandbook-feltene faktisk brukes.
  //
  // Returnerer en kuratert liste av admin-flater + AI-pipeline-steg som
  // konsumerer brandbook-data, med live tellinger fra databasen der det er
  // mulig (e-post-maler, produkter med beskrivelse, ad-varianter osv.).
  // Brukes av Brandbook-flata for å gjøre det konkret hvor en endring i
  // brandbook-stemmen får effekt.
  app.get("/api/brandbook/usage-surfaces", requireAdmin, async (_req, res) => {
    try {
      const counts = (await db.execute(sql`
        SELECT
          (SELECT COUNT(*)::int FROM email_templates WHERE is_active = true) AS active_email_templates,
          (SELECT COUNT(*)::int FROM products
            WHERE status = 'active'
              AND description IS NOT NULL
              AND length(trim(description)) > 0) AS products_with_copy,
          (SELECT COUNT(*)::int FROM ad_creative_variants WHERE status = 'active') AS active_ad_variants,
          (SELECT COUNT(*)::int FROM creative_dna) AS dna_entries,
          (SELECT COUNT(*)::int FROM strategy_briefs) AS strategy_briefs,
          (SELECT COUNT(*)::int FROM ai_conversations
            WHERE session_id LIKE 'kaptein-%' AND role = 'assistant') AS kaptein_responses
      `)).rows[0] as {
        active_email_templates: number;
        products_with_copy: number;
        active_ad_variants: number;
        dna_entries: number;
        strategy_briefs: number;
        kaptein_responses: number;
      };

      const surfaces = [
        {
          slug: "ad-creative-studio",
          label: "Ad creative-studio",
          description:
            "Hver annonse-variant genereres med brandbook-tone, godkjente påstander og forbudte påstander fra brand-rules.",
          href: "/admin/marked/studio",
          field: "Tone, godkjente/forbudte påstander, primær/sekundærfarge",
          count: counts.active_ad_variants,
          countLabel: "aktive annonse-varianter",
        },
        {
          slug: "creative-dna",
          label: "Annonse-DNA-katalog",
          description:
            "Pipeline-genererte DNA-mønstre arver tone og merkevarestemme fra strategibrief + brandbook.",
          href: "/admin/matrixcore/annonse-dna",
          field: "Tone-spekter, kreativ-matrise (hook × vinkel × format)",
          count: counts.dna_entries,
          countLabel: "DNA-oppføringer",
        },
        {
          slug: "strategy-briefs",
          label: "Strategibriefs",
          description:
            "Hver brief som genereres bruker brandbook-tone og brand-rules for å sette retningslinjer for kampanjen.",
          href: "/admin/matrixcore/ai-prompts",
          field: "Tone, posisjonering, godkjente påstander",
          count: counts.strategy_briefs,
          countLabel: "briefs",
        },
        {
          slug: "email-templates",
          label: "E-post-maler",
          description:
            "Aktive e-post-maler følger merkevarestemmen for emnefelt og brødtekst når Kaptein eller AI-flows genererer nye varianter.",
          href: "/admin/matrixcore/epostmaler",
          field: "Tone-kort for e-post, ordbruk, signatur",
          count: counts.active_email_templates,
          countLabel: "aktive maler",
        },
        {
          slug: "product-copy",
          label: "Produkttekster",
          description:
            "Produktbeskrivelser og USP-er genereres og polishes med tone-spekter og merkevarestemme fra brandbook.",
          href: "/admin/nettbutikk/prod",
          field: "Tone, USP-formuleringer, godkjente påstander",
          count: counts.products_with_copy,
          countLabel: "produkter med tekst",
        },
        {
          slug: "kaptein-chat",
          label: "Kaptein-chat (AI-assistent)",
          description:
            "Kaptein bruker merkevarestemme-overstyringen sammen med base-prompten i hvert svar.",
          href: "/admin/matrixcore/ai-stemme",
          field: "Merkevarestemme-overstyring (rolle, tone, retningslinjer)",
          count: counts.kaptein_responses,
          countLabel: "AI-svar generert",
        },
      ];

      res.json({ surfaces });
    } catch (err) {
      logger.error("Brandbook", "Failed to fetch usage surfaces", { error: String(err) });
      res.status(500).json({ error: "Failed to fetch usage surfaces" });
    }
  });

  app.get("/api/brandbook/full/:brandbookId", requireAdmin, async (req, res) => {
    try {
      const book = await brandbookEngine.getBrandbookById(req.params.brandbookId);
      if (!book) return res.status(404).json({ error: "Brandbook not found" });

      const rules = await brandbookEngine.getRulesByBrandbookId(req.params.brandbookId);

      const sections: Record<string, unknown> = {};
      for (const rule of rules) {
        sections[rule.ruleType] = {
          id: rule.id,
          category: rule.category,
          value: rule.value,
          priority: rule.priority,
          platformException: rule.platformException,
        };
      }

      res.json({
        brandbook: book,
        sections,
        totalRules: rules.length,
      });
    } catch (err) {
      logger.error("Brandbook", "Failed to fetch full brandbook", { error: String(err) });
      res.status(500).json({ error: "Failed to fetch brandbook" });
    }
  });
}
