import { storage } from "../storage";
import { generateAdCopy } from "../anthropic/ad-generation";
import { callAI, DEFAULT_MODEL_STR } from "../anthropic/client";
import { createAdminNotification } from "../notifications";
import { logger } from "../logger";

interface ArticleData {
  id: string;
  title: string;
  keywords: string | null;
  excerpt: string | null;
  content: string;
  slug: string;
  // Task #733 — Front-tilhørighet for auto-genererte kampanjeutkast.
  // Når artikkelen er publisert på en partner-front, skal kampanje-
  // utkastet arve samme `frontId` slik at det havner i partnerens
  // rapporter i stedet for default-fronten. NULL = global/default.
  frontId?: string | null;
}

interface SuggestedAngle {
  type: string;
  hook: string;
  platform: string;
}

/**
 * Task #733 — Avgjør hvilken `frontId` et auto-generert kampanjeutkast skal
 * arve. Eksplisitt `options.frontId` (også `null`) vinner over artikkelens
 * egen `frontId`. Når ingen er satt, returneres `null` (= default-front).
 *
 * Eksportert som ren helper slik at logikken kan unit-testes uten å
 * trenge AI-stubs eller hele storage-laget.
 */
export function resolveCampaignDraftFrontId(
  article: Pick<ArticleData, "frontId">,
  options?: { frontId?: string | null },
): string | null {
  if (options && Object.prototype.hasOwnProperty.call(options, "frontId")) {
    return options.frontId ?? null;
  }
  return article.frontId ?? null;
}

export async function generateCampaignDraftFromArticle(
  article: ArticleData,
  options?: { frontId?: string | null },
): Promise<void> {
  try {
    const settings = await storage.getSiteSettings();
    const enabled = settings["campaignAutoSuggest"];
    if (enabled === "false") return;

    const existingCampaigns = await storage.getAdCampaigns();
    const alreadyExists = existingCampaigns.some(
      (c) => c.articleId === article.id && c.source === "auto_article"
    );
    if (alreadyExists) {
      logger.info("CampaignDraft", `Draft already exists for article ${article.id}, skipping`);
      return;
    }

    const platformsSetting = settings["campaignDefaultPlatforms"];
    const platforms: string[] = platformsSetting
      ? platformsSetting.split(",").map((p) => p.trim()).filter(Boolean)
      : ["facebook", "vg_native"];

    const articleContext = [
      `Tittel: ${article.title}`,
      article.keywords ? `Nøkkelord: ${article.keywords}` : "",
      article.excerpt ? `Ingress: ${article.excerpt}` : "",
      `Innhold (utdrag): ${article.content.replace(/<[^>]*>/g, "").slice(0, 1500)}`,
    ]
      .filter(Boolean)
      .join("\n");

    const anglesPrompt = `Du er en kreativ strateg for Ditt Produkt, et norsk premium betakarotentilskudd.

En ny artikkel er publisert og vi trenger annonservinklinger basert på innholdet.

**ARTIKKEL:**
${articleContext}

Generer 3 strategiske annonservinklinger som er direkte inspirert av artikkelen. Hver vinkling skal koble artikkelen til produktet Ditt Produkt.

VIKTIG: Ingen medisinske påstander. Følg EFSA-regler.

Returner kun JSON-array (ingen markdown):
[{
  "type": "Vitenskapelig|Sosial bevis|Problem-løsning|Livsstil|Emosjonell|Nyhet",
  "hook": "2-3 setninger som konkret hook basert på artikkelen",
  "platform": "Facebook|VG Native"
}]`;

    const anglesResult = await callAI({
      model: DEFAULT_MODEL_STR,
      maxTokens: 1500,
      messages: [{ role: "user", content: anglesPrompt }],
    });

    let angles: SuggestedAngle[] = [];
    try {
      const anglesJson = anglesResult.text.match(/\[[\s\S]*\]/);
      if (anglesJson) {
        const parsed = JSON.parse(anglesJson[0]);
        if (Array.isArray(parsed)) {
          angles = parsed.map((item: Record<string, unknown>) => ({
            type: String(item.type || "Ukjent"),
            hook: String(item.hook || ""),
            platform: String(item.platform || "Facebook"),
          })).filter((a) => a.hook.length > 0);
        }
      }
    } catch (parseErr) {
      logger.warn("CampaignDraft", "Failed to parse AI angles, using fallback", { error: String(parseErr) });
    }
    if (angles.length === 0) {
      angles = [
        { type: "Nyhet", hook: `Ny artikkel: ${article.title}`, platform: "Facebook" },
        { type: "Problem-løsning", hook: `Les mer om ${article.keywords || article.title}`, platform: "VG Native" },
        { type: "Emosjonell", hook: `Oppdag hemmeligheten bak naturlig glød — inspirert av ${article.keywords || article.title}`, platform: "Facebook" },
      ];
    }

    // Task #733 — eksplisitt `options.frontId` vinner; fall tilbake på
    // artikkelen sin frontId. `undefined` = ikke spesifisert (bruk
    // artikkelens), `null` = bevisst global/default.
    const resolvedFrontId = resolveCampaignDraftFrontId(article, options);

    const campaign = await storage.createAdCampaign({
      name: `Artikkel: ${article.title.slice(0, 80)}`,
      objective: "traffic",
      status: "draft",
      platform: "custom",
      notes: `Automatisk kampanjeutkast basert på artikkelen "${article.title}". Godkjenn, rediger eller forkast dette utkastet.`,
      articleId: article.id,
      source: "auto_article",
      suggestedAngles: angles,
      frontId: resolvedFrontId,
    });

    for (const platform of platforms) {
      const platformLabel = platform === "vg_native" ? "VG Native" : platform === "facebook" ? "Facebook" : platform;
      const relevantAngles = angles.filter((a) => {
        const aPlatform = a.platform.toLowerCase().replace(/\s+/g, "_");
        return aPlatform === platform || aPlatform.includes(platform.split("_")[0]);
      });
      const angleContext = (relevantAngles.length > 0 ? relevantAngles : angles.slice(0, 2))
        .map((a) => `${a.type}: ${a.hook}`)
        .join("\n");

      try {
        const variants = await generateAdCopy({
          campaignObjective: "Trafikk til artikkel og produktside",
          platform,
          copyFramework: "benefit_focused",
          numVariants: 2,
          targetAudience: "Norske kvinner 25-55 år interessert i hud, skjønnhet og naturlige tilskudd",
          tone: "Engasjerende og informativ",
          angleContext,
          articleContext,
        });

        const creative = await storage.createAdCreative({
          campaignId: campaign.id,
          name: `${platformLabel} — ${article.title.slice(0, 50)}`,
          headline: variants[0]?.headline || null,
          primaryText: variants[0]?.primaryText || null,
          description: variants[0]?.description || null,
          callToAction: variants[0]?.callToAction || "LEARN_MORE",
          imageUrl: null,
          imagePath: null,
          landingPageUrl: `/blogg/${article.slug}`,
          aiGenerated: true,
          generationContext: { articleId: article.id, platform, angles: relevantAngles },
          copyFramework: "benefit_focused",
          status: "draft",
        });

        for (let i = 0; i < variants.length; i++) {
          const v = variants[i];
          const label = String.fromCharCode(65 + i);
          await storage.createAdVariant({
            creativeId: creative.id,
            campaignId: campaign.id,
            variantLabel: label,
            utmContent: `article-${article.id}-${platform}-${label.toLowerCase()}`,
            primaryText: v.primaryText || null,
            headline: v.headline || null,
            description: v.description || null,
            callToAction: v.callToAction || "LEARN_MORE",
            trackingUrl: `/blogg/${article.slug}?utm_source=${platform}&utm_medium=paid&utm_campaign=article-${article.id}&utm_content=variant-${label.toLowerCase()}`,
            status: "draft",
          });
        }
      } catch (copyErr) {
        logger.error("CampaignDraft", `Failed to generate copy for ${platformLabel}`, { error: String(copyErr) });
      }
    }

    await createAdminNotification(
      "campaign_draft_ready",
      "Kampanjeutkast klart",
      `Ny artikkel publisert: "${article.title}" — kampanjeutkast med annonservinklinger er klart for gjennomgang.`,
      `?tab=kampanjer`
    );

    logger.info("CampaignDraft", `Campaign draft created for article "${article.title}" (${campaign.id})`);
  } catch (error) {
    logger.error("CampaignDraft", `Failed to generate campaign draft for article ${article.id}`, { error: String(error) });
  }
}
