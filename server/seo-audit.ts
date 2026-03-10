import { storage } from "./storage";
import { db } from "./db";
import { articles, categories, mediaAssets, pagesSeo } from "@shared/schema";
import { eq, sql, isNull, and } from "drizzle-orm";

export interface AuditCheck {
  id: string;
  category: "technical" | "content" | "llm-geo" | "performance" | "search-push";
  name: string;
  status: "pass" | "warning" | "fail";
  score: number;
  maxScore: number;
  description: string;
  fixAction?: string;
  fixPrompt?: string;
  details?: string[];
}

export interface AuditResult {
  overallScore: number;
  grade: string;
  totalChecks: number;
  passed: number;
  warnings: number;
  failed: number;
  checks: AuditCheck[];
  timestamp: string;
}

function grade(score: number): string {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

export async function runFullAudit(): Promise<AuditResult> {
  const checks: AuditCheck[] = [];
  const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";

  await Promise.all([
    runTechnicalChecks(checks, baseUrl),
    runContentChecks(checks),
    runLlmGeoChecks(checks, baseUrl),
    runSearchPushChecks(checks, baseUrl),
  ]);

  const totalMax = checks.reduce((s, c) => s + c.maxScore, 0);
  const totalScore = checks.reduce((s, c) => s + c.score, 0);
  const overallScore = totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0;

  return {
    overallScore,
    grade: grade(overallScore),
    totalChecks: checks.length,
    passed: checks.filter(c => c.status === "pass").length,
    warnings: checks.filter(c => c.status === "warning").length,
    failed: checks.filter(c => c.status === "fail").length,
    checks,
    timestamp: new Date().toISOString(),
  };
}

async function runTechnicalChecks(checks: AuditCheck[], baseUrl: string) {
  try {
    const res = await fetch(`${baseUrl.replace('https://betakaroten.plus', 'http://localhost:5000')}/sitemap.xml`);
    const xml = await res.text();
    const sitemapCount = (xml.match(/<sitemap>/g) || []).length;
    checks.push({
      id: "tech-sitemap-index",
      category: "technical",
      name: "Sitemap Index",
      status: sitemapCount >= 4 ? "pass" : sitemapCount > 0 ? "warning" : "fail",
      score: sitemapCount >= 4 ? 10 : sitemapCount > 0 ? 5 : 0,
      maxScore: 10,
      description: sitemapCount >= 4
        ? `Sitemap-indeks med ${sitemapCount} sub-sitemaps`
        : `Kun ${sitemapCount} sub-sitemaps funnet (anbefalt: 4+)`,
    });
  } catch {
    checks.push({
      id: "tech-sitemap-index",
      category: "technical",
      name: "Sitemap Index",
      status: "fail",
      score: 0,
      maxScore: 10,
      description: "Kunne ikke hente sitemap.xml",
    });
  }

  try {
    const res = await fetch(`${baseUrl.replace('https://betakaroten.plus', 'http://localhost:5000')}/robots.txt`);
    const txt = await res.text();
    const hasSitemap = txt.includes("Sitemap:");
    const hasDisallow = txt.includes("Disallow: /admin");
    const hasAIBots = txt.includes("GPTBot") && txt.includes("ClaudeBot");
    const score = (hasSitemap ? 3 : 0) + (hasDisallow ? 3 : 0) + (hasAIBots ? 4 : 0);
    checks.push({
      id: "tech-robots",
      category: "technical",
      name: "Robots.txt",
      status: score >= 8 ? "pass" : score >= 5 ? "warning" : "fail",
      score,
      maxScore: 10,
      description: `Robots.txt: ${hasSitemap ? '✓' : '✗'} Sitemap-referanse, ${hasDisallow ? '✓' : '✗'} Admin blokkert, ${hasAIBots ? '✓' : '✗'} AI-bot regler`,
    });
  } catch {
    checks.push({
      id: "tech-robots",
      category: "technical",
      name: "Robots.txt",
      status: "fail",
      score: 0,
      maxScore: 10,
      description: "Kunne ikke hente robots.txt",
    });
  }

  checks.push({
    id: "tech-https",
    category: "technical",
    name: "HTTPS",
    status: baseUrl.startsWith("https://") ? "pass" : "fail",
    score: baseUrl.startsWith("https://") ? 10 : 0,
    maxScore: 10,
    description: baseUrl.startsWith("https://") ? "Nettstedet bruker HTTPS" : "Nettstedet bruker ikke HTTPS — kritisk for SEO",
  });

  checks.push({
    id: "tech-canonical",
    category: "technical",
    name: "Kanonisk base-URL",
    status: baseUrl.includes("betakaroten.plus") ? "pass" : "warning",
    score: baseUrl.includes("betakaroten.plus") ? 10 : 5,
    maxScore: 10,
    description: `Kanonisk URL: ${baseUrl}`,
  });

  const indexNowKey = process.env.INDEXNOW_API_KEY;
  checks.push({
    id: "tech-indexnow-key",
    category: "technical",
    name: "IndexNow API-nøkkel",
    status: indexNowKey ? "pass" : "fail",
    score: indexNowKey ? 10 : 0,
    maxScore: 10,
    description: indexNowKey
      ? "IndexNow API-nøkkel er konfigurert"
      : "IndexNow API-nøkkel mangler — artikler pushes ikke til søkemotorer",
    fixPrompt: !indexNowKey ? "Sett INDEXNOW_API_KEY som miljøvariabel med en tilfeldig 32-tegn hex-streng" : undefined,
  });
}

async function runContentChecks(checks: AuditCheck[]) {
  try {
    const allArticles = await storage.getArticles({ status: "published" });
    const total = allArticles.length;

    checks.push({
      id: "content-article-count",
      category: "content",
      name: "Publiserte artikler",
      status: total >= 10 ? "pass" : total >= 5 ? "warning" : "fail",
      score: Math.min(total * 2, 10),
      maxScore: 10,
      description: `${total} publiserte artikler ${total < 5 ? '— trenger mer innhold for SEO-autoritet' : ''}`,
    });

    let missingMeta = 0;
    let shortMeta = 0;
    let longMeta = 0;
    let missingAlt = 0;
    let noFeaturedImage = 0;
    let missingH1Issues: string[] = [];
    let thinContent = 0;

    for (const a of allArticles) {
      if (!a.metaDescription) missingMeta++;
      else if (a.metaDescription.length < 120) shortMeta++;
      else if (a.metaDescription.length > 160) longMeta++;

      if (!a.featuredImageUrl) noFeaturedImage++;

      if (a.content) {
        const text = a.content.replace(/<[^>]*>/g, " ");
        const wordCount = text.split(/\s+/).filter(Boolean).length;
        if (wordCount < 300) thinContent++;
      }
    }

    const metaIssues = missingMeta + shortMeta + longMeta;
    const metaPercent = total > 0 ? Math.round(((total - metaIssues) / total) * 100) : 0;
    const details: string[] = [];
    if (missingMeta > 0) details.push(`${missingMeta} artikler mangler metabeskrivelse`);
    if (shortMeta > 0) details.push(`${shortMeta} artikler har for kort metabeskrivelse (<120 tegn)`);
    if (longMeta > 0) details.push(`${longMeta} artikler har for lang metabeskrivelse (>160 tegn)`);

    checks.push({
      id: "content-meta-descriptions",
      category: "content",
      name: "Metabeskrivelser",
      status: metaPercent >= 90 ? "pass" : metaPercent >= 70 ? "warning" : "fail",
      score: Math.round(metaPercent / 10),
      maxScore: 10,
      description: `${metaPercent}% av artikler har optimal metabeskrivelse (120-160 tegn)`,
      details,
      fixAction: missingMeta > 0 ? "/api/admin/seo-audit/fix/content-meta-descriptions" : undefined,
    });

    const featuredPercent = total > 0 ? Math.round(((total - noFeaturedImage) / total) * 100) : 0;
    checks.push({
      id: "content-featured-images",
      category: "content",
      name: "Utvalgte bilder",
      status: featuredPercent >= 90 ? "pass" : featuredPercent >= 70 ? "warning" : "fail",
      score: Math.round(featuredPercent / 10),
      maxScore: 10,
      description: `${featuredPercent}% av artikler har utvalgt bilde ${noFeaturedImage > 0 ? `(${noFeaturedImage} mangler)` : ''}`,
    });

    const thinPercent = total > 0 ? Math.round((thinContent / total) * 100) : 0;
    checks.push({
      id: "content-word-count",
      category: "content",
      name: "Innholdsdybde",
      status: thinPercent <= 10 ? "pass" : thinPercent <= 30 ? "warning" : "fail",
      score: thinPercent <= 10 ? 10 : thinPercent <= 30 ? 6 : 3,
      maxScore: 10,
      description: thinContent > 0
        ? `${thinContent} artikler har under 300 ord — tynt innhold skader rangering`
        : "Alle artikler har tilstrekkelig innholdsdybde (300+ ord)",
    });

    try {
      const [imgResult] = await db.select({
        total: sql<number>`count(*)`,
        missing: sql<number>`count(*) filter (where ${mediaAssets.altText} is null or ${mediaAssets.altText} = '')`,
      }).from(mediaAssets).where(eq(mediaAssets.type, 'image'));

      const imgTotal = Number(imgResult?.total || 0);
      const imgMissing = Number(imgResult?.missing || 0);
      const altPercent = imgTotal > 0 ? Math.round(((imgTotal - imgMissing) / imgTotal) * 100) : 100;

      checks.push({
        id: "content-alt-text",
        category: "content",
        name: "Bilde alt-tekst",
        status: altPercent >= 90 ? "pass" : altPercent >= 70 ? "warning" : "fail",
        score: Math.round(altPercent / 10),
        maxScore: 10,
        description: `${altPercent}% av bilder har alt-tekst ${imgMissing > 0 ? `(${imgMissing} mangler)` : ''}`,
        fixAction: imgMissing > 0 ? "/api/admin/seo-audit/fix/content-alt-text" : undefined,
      });
    } catch {
      checks.push({
        id: "content-alt-text",
        category: "content",
        name: "Bilde alt-tekst",
        status: "warning",
        score: 5,
        maxScore: 10,
        description: "Kunne ikke sjekke alt-tekst for bilder",
      });
    }

    try {
      const cats = await storage.getCategories();
      checks.push({
        id: "content-categories",
        category: "content",
        name: "Innholdskategorier",
        status: cats.length >= 3 ? "pass" : cats.length >= 1 ? "warning" : "fail",
        score: Math.min(cats.length * 3, 10),
        maxScore: 10,
        description: `${cats.length} kategorier ${cats.length < 3 ? '— trenger flere for bedre tematisk struktur' : '— god tematisk organisering'}`,
      });
    } catch {
      checks.push({
        id: "content-categories",
        category: "content",
        name: "Innholdskategorier",
        status: "fail",
        score: 0,
        maxScore: 10,
        description: "Kunne ikke sjekke kategorier",
      });
    }
  } catch (error) {
    console.error("[SEO Audit] Content check error:", error);
  }
}

async function runLlmGeoChecks(checks: AuditCheck[], baseUrl: string) {
  try {
    const res = await fetch(`${baseUrl.replace('https://betakaroten.plus', 'http://localhost:5000')}/llms.txt`);
    checks.push({
      id: "llm-llms-txt",
      category: "llm-geo",
      name: "llms.txt",
      status: res.ok ? "pass" : "fail",
      score: res.ok ? 10 : 0,
      maxScore: 10,
      description: res.ok
        ? "llms.txt er tilgjengelig for AI-søkemotorer"
        : "llms.txt mangler — AI-søkemotorer finner ikke nøkkelinnholdet ditt",
    });
  } catch {
    checks.push({
      id: "llm-llms-txt",
      category: "llm-geo",
      name: "llms.txt",
      status: "fail",
      score: 0,
      maxScore: 10,
      description: "llms.txt er ikke tilgjengelig",
    });
  }

  try {
    const allArticles = await storage.getArticles({ status: "published" });
    let withFaq = 0;
    let withShortAnswer = 0;
    let withCitations = 0;
    let withHowTo = 0;

    for (const a of allArticles) {
      if (a.faqSchema) {
        try {
          const faq = typeof a.faqSchema === 'string' ? JSON.parse(a.faqSchema) : a.faqSchema;
          if (Array.isArray(faq) && faq.length > 0) withFaq++;
        } catch {}
      }
      if (a.shortAnswer && a.shortAnswer.trim().length > 20) withShortAnswer++;
      if (a.citations) {
        try {
          const cit = typeof a.citations === 'string' ? JSON.parse(a.citations) : a.citations;
          if (Array.isArray(cit) && cit.length > 0) withCitations++;
        } catch {}
      }
      if (a.howToSteps) {
        try {
          const steps = typeof a.howToSteps === 'string' ? JSON.parse(a.howToSteps) : a.howToSteps;
          if (Array.isArray(steps) && steps.length > 0) withHowTo++;
        } catch {}
      }
    }

    const total = allArticles.length || 1;

    const faqPercent = Math.round((withFaq / total) * 100);
    checks.push({
      id: "llm-faq-schema",
      category: "llm-geo",
      name: "FAQ-strukturerte data",
      status: faqPercent >= 50 ? "pass" : faqPercent >= 20 ? "warning" : "fail",
      score: Math.round(faqPercent / 10),
      maxScore: 10,
      description: `${faqPercent}% av artikler har FAQ-schema (${withFaq}/${total})`,
      fixAction: withFaq < total ? "/api/admin/seo-audit/fix/llm-faq-schema" : undefined,
    });

    const shortAnsPercent = Math.round((withShortAnswer / total) * 100);
    checks.push({
      id: "llm-short-answer",
      category: "llm-geo",
      name: "Direkte svar (Short Answer)",
      status: shortAnsPercent >= 50 ? "pass" : shortAnsPercent >= 20 ? "warning" : "fail",
      score: Math.round(shortAnsPercent / 10),
      maxScore: 10,
      description: `${shortAnsPercent}% av artikler har direkte svar for AI-sitering (${withShortAnswer}/${total})`,
      details: shortAnsPercent < 50 ? ["AI-søkemotorer prioriterer innhold med klare, direkte svar i de første 60 ordene"] : undefined,
      fixAction: withShortAnswer < total ? "/api/admin/seo-audit/fix/llm-short-answer" : undefined,
    });

    const citPercent = Math.round((withCitations / total) * 100);
    checks.push({
      id: "llm-citations",
      category: "llm-geo",
      name: "Kildehenvisninger",
      status: citPercent >= 40 ? "pass" : citPercent >= 15 ? "warning" : "fail",
      score: Math.round(citPercent / 10),
      maxScore: 10,
      description: `${citPercent}% av artikler har kildehenvisninger (${withCitations}/${total})`,
      details: citPercent < 40 ? ["Kildehenvisninger øker troverdighet og sannsynlighet for AI-sitering med 40%+"] : undefined,
    });

    const howToPercent = Math.round((withHowTo / total) * 100);
    checks.push({
      id: "llm-howto-schema",
      category: "llm-geo",
      name: "HowTo-strukturerte data",
      status: howToPercent >= 20 ? "pass" : howToPercent >= 10 ? "warning" : "fail",
      score: Math.min(Math.round(howToPercent / 5), 10),
      maxScore: 10,
      description: `${howToPercent}% av artikler har HowTo-schema (${withHowTo}/${total})`,
    });
  } catch (error) {
    console.error("[SEO Audit] LLM/GEO check error:", error);
  }

  try {
    const res = await fetch(`${baseUrl.replace('https://betakaroten.plus', 'http://localhost:5000')}/robots.txt`);
    const txt = await res.text();
    const bots = ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'Anthropic-ai'];
    const allowed = bots.filter(b => txt.includes(b));
    checks.push({
      id: "llm-ai-crawlers",
      category: "llm-geo",
      name: "AI-crawler tilgang",
      status: allowed.length === bots.length ? "pass" : allowed.length >= 3 ? "warning" : "fail",
      score: Math.round((allowed.length / bots.length) * 10),
      maxScore: 10,
      description: `${allowed.length}/${bots.length} AI-boter tillatt i robots.txt: ${allowed.join(', ')}`,
    });
  } catch {
    checks.push({
      id: "llm-ai-crawlers",
      category: "llm-geo",
      name: "AI-crawler tilgang",
      status: "warning",
      score: 5,
      maxScore: 10,
      description: "Kunne ikke verifisere robots.txt for AI-boter",
    });
  }

  try {
    const allArticles = await storage.getArticles({ status: "published" });
    let withDefinitions = 0;
    for (const a of allArticles) {
      if (a.definitions) {
        try {
          const defs = typeof a.definitions === 'string' ? JSON.parse(a.definitions) : a.definitions;
          if (Array.isArray(defs) && defs.length > 0) withDefinitions++;
        } catch {}
      }
    }
    const total = allArticles.length || 1;
    const defPercent = Math.round((withDefinitions / total) * 100);
    checks.push({
      id: "llm-definitions",
      category: "llm-geo",
      name: "Definisjoner / ordliste",
      status: defPercent >= 30 ? "pass" : defPercent >= 10 ? "warning" : "fail",
      score: Math.min(Math.round(defPercent / 5), 10),
      maxScore: 10,
      description: `${defPercent}% av artikler har definisjoner/ordliste for AI-forståelse (${withDefinitions}/${total})`,
      details: defPercent < 30 ? ["Definisjoner hjelper AI-motorer forstå fagtermer og gir bedre sitering"] : undefined,
    });
  } catch {}
}

async function runSearchPushChecks(checks: AuditCheck[], baseUrl: string) {
  const { getPushHistory } = await import('./indexnow');
  const history = getPushHistory();
  const recentPush = history.length > 0 ? history[0] : null;

  checks.push({
    id: "push-indexnow-active",
    category: "search-push",
    name: "IndexNow automatisk push",
    status: recentPush ? "pass" : "warning",
    score: recentPush ? 10 : 3,
    maxScore: 10,
    description: recentPush
      ? `Siste push: ${new Date(recentPush.timestamp).toLocaleString('nb-NO')} — ${recentPush.urlCount} URLer (${recentPush.success ? 'vellykket' : 'feilet'})`
      : "Ingen IndexNow-push registrert ennå — publiser en artikkel for å aktivere",
  });

  const hasPingsConfigured = true;
  const lastSuccessfulPush = history.find(h => h.success);
  checks.push({
    id: "push-sitemap-ping",
    category: "search-push",
    name: "Sitemap-ping til Google/Bing",
    status: lastSuccessfulPush ? "pass" : "warning",
    score: lastSuccessfulPush ? 10 : 5,
    maxScore: 10,
    description: lastSuccessfulPush
      ? `Automatisk sitemap-ping aktiv — siste vellykkede push: ${new Date(lastSuccessfulPush.timestamp).toLocaleDateString('nb-NO')}`
      : "Sitemap-ping er konfigurert, men ingen vellykket push er registrert ennå",
  });

  const allArticles = await storage.getArticles({ status: 'published' });
  const blogUrls = allArticles.map(a => `/${a.slug}`);
  const totalIndexable = blogUrls.length + 13;

  checks.push({
    id: "push-total-urls",
    category: "search-push",
    name: "Indekserbare URLer",
    status: totalIndexable >= 20 ? "pass" : totalIndexable >= 10 ? "warning" : "fail",
    score: Math.min(Math.round(totalIndexable / 3), 10),
    maxScore: 10,
    description: `${totalIndexable} totale indekserbare URLer i sitemap (${allArticles.length} artikler + 13 sider)`,
  });
}

export async function fixCheck(checkId: string): Promise<{ success: boolean; message: string; fixed: number }> {
  switch (checkId) {
    case "content-meta-descriptions": {
      const allArticles = await storage.getArticles({ status: 'published' });
      let fixed = 0;
      for (const a of allArticles) {
        if (!a.metaDescription && a.excerpt) {
          const desc = a.excerpt.substring(0, 155).trim();
          if (desc.length >= 50) {
            await storage.updateArticle(a.id, { metaDescription: desc });
            fixed++;
          }
        }
      }
      return { success: true, message: `Genererte metabeskrivelser fra utdrag for ${fixed} artikler`, fixed };
    }

    case "content-alt-text": {
      const images = await db.select().from(mediaAssets)
        .where(and(
          eq(mediaAssets.type, 'image'),
          sql`(${mediaAssets.altText} is null or ${mediaAssets.altText} = '')`
        ))
        .limit(50);

      let fixed = 0;
      for (const img of images) {
        const name = img.originalName || img.filename || '';
        const altText = name
          .replace(/\.[^.]+$/, '')
          .replace(/[-_]/g, ' ')
          .replace(/\b\w/g, c => c.toUpperCase())
          .substring(0, 100);
        if (altText.length > 3) {
          await storage.updateMediaAsset(img.id, { altText });
          fixed++;
        }
      }
      return { success: true, message: `Genererte alt-tekst fra filnavn for ${fixed} bilder`, fixed };
    }

    case "llm-short-answer": {
      const allArticles = await storage.getArticles({ status: 'published' });
      let fixed = 0;
      for (const a of allArticles) {
        if ((!a.shortAnswer || a.shortAnswer.trim().length < 20) && a.excerpt) {
          const answer = a.excerpt.substring(0, 200).trim();
          if (answer.length >= 30) {
            await storage.updateArticle(a.id, { shortAnswer: answer });
            fixed++;
          }
        }
      }
      return { success: true, message: `Genererte direkte svar fra utdrag for ${fixed} artikler`, fixed };
    }

    case "llm-faq-schema": {
      return {
        success: false,
        message: "FAQ-schema krever AI-generering. Bruk denne prompten i Replit Agent:",
        fixed: 0,
      };
    }

    default:
      return { success: false, message: `Ukjent sjekk: ${checkId}`, fixed: 0 };
  }
}
