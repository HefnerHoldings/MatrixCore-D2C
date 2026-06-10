# Content Production Engine — Complete System Blueprint

> This document describes the full automated content production system for betakaroten.plus.
> It is written as a reusable blueprint for building equivalent systems for other services, products, and websites.

---

## Table of Contents

1. [System Architecture — Overview](#1-system-architecture--overview)
2. [Scheduler — The Brain](#2-scheduler--the-brain)
3. [Keyword Engine](#3-keyword-engine)
4. [Content Planning](#4-content-planning)
5. [Cold-Start Strategy & Phases](#5-cold-start-strategy--phases)
6. [Article Templates](#6-article-templates)
7. [AI Article Generation](#7-ai-article-generation)
8. [Image Pipeline](#8-image-pipeline)
9. [SEO Scoring & Auto-Improvement](#9-seo-scoring--auto-improvement)
10. [CTA Generation (Call-to-Action)](#10-cta-generation-call-to-action)
11. [Publishing & Distribution](#11-publishing--distribution)
12. [Sitemap Architecture](#12-sitemap-architecture)
13. [IndexNow & Search Engine Notification](#13-indexnow--search-engine-notification)
14. [robots.txt & AI Crawler Rules](#14-robotstxt--ai-crawler-rules)
15. [llms.txt — AI Search Engine Optimization](#15-llmstxt--ai-search-engine-optimization)
16. [SEO Audit Engine](#16-seo-audit-engine)
17. [AI Memory & Self-Learning](#17-ai-memory--self-learning)
18. [Rank Tracking & Performance Measurement](#18-rank-tracking--performance-measurement)
19. [Content Refresh](#19-content-refresh)
20. [Google Search Console — Integration](#20-google-search-console--integration)
21. [How to Adapt for a New Project](#21-how-to-adapt-for-a-new-project)

---

## 1. System Architecture — Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        SCHEDULER                                │
│         (every 3h: full pipeline, every 5min: quick tasks)      │
└──────┬──────────┬──────────┬──────────┬──────────┬──────────────┘
       │          │          │          │          │
       ▼          ▼          ▼          ▼          ▼
  Keyword     Content     Article     Publish    Content
  Research    Planning    Generation  ing        Refresh
       │          │          │          │          │
       ▼          ▼          ▼          ▼          ▼
  ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐
  │DataFor │ │Content │ │Claude  │ │IndexNow│ │SEO     │
  │SEO API │ │Plan DB │ │API     │ │+ Ping  │ │Scorer  │
  └────────┘ └────────┘ └────────┘ └────────┘ └────────┘
                           │
                    ┌──────┴──────┐
                    │             │
                    ▼             ▼
               ┌────────┐   ┌────────┐
               │Image   │   │Internal│
               │Pipeline│   │Linking │
               └────────┘   └────────┘
```

### Key Files

| File | Responsibility |
|------|---------------|
| `server/scheduler/index.ts` | Main scheduler — starts all automated jobs |
| `server/scheduler/content-jobs.ts` | All content production logic |
| `server/keyword-research.ts` | Keyword discovery and scoring |
| `server/cold-start-strategy.ts` | Phases, templates, template distribution, CTA style |
| `server/anthropic.ts` | Claude AI integration for generation |
| `server/seo-scorer.ts` | SEO/LIX/LLM/Conversion score |
| `server/sitemap.ts` | Sitemap index + 6 sub-sitemaps + llms.txt |
| `server/indexnow.ts` | Search engine notification (IndexNow, Google/Bing ping) |
| `server/seo-audit.ts` | 25+ SEO checks with auto-fix |
| `server/image-pipeline.ts` | Pexels + AI image generation |
| `server/internal-linker.ts` | Automatic internal linking |
| `server/google-search-console.ts` | Google Search Console API integration |
| `shared/schema.ts` | Database schema (Drizzle ORM) |

---

## 2. Scheduler — The Brain

The scheduler runs two separate loops:

### Quick Tasks (every 5 minutes)
- Publish scheduled articles (`publishScheduledArticles`)
- Unpublish expired articles (`unpublishScheduledArticles`)
- Retry failed conversions

### Full Pipeline (every 3 hours)
1. **`processAutoPipeline()`** — Fills the content plan with new keywords and topics
2. **`processContentPlanAutoGeneration()`** — Generates articles for approved plan items
3. **`processScheduledPublishing()`** — Publishes ready articles
4. **`processContentRefresh()`** — Updates weak articles (weekly)
5. **`processPerformanceMemory()`** — Learns from top articles (weekly)
6. **`processRankTracking()`** — Checks keyword rankings (daily)
7. **`processGSCSync()`** — Syncs Google Search Console data (daily)

---

## 3. Keyword Engine

### 3.1 Keyword Discovery

The system uses two tracks for finding keywords:

#### Pillar Track (core keywords)
The user defines 5-15 core keywords in pipeline settings. The system rotates through these with a round-robin index stored in the database (`lastKeywordIndex`).

#### Research Track (automatic discovery)
Claude AI generates 25-30 related search phrases based on core keywords:

```typescript
async function discoverOpportunityKeywords(pillarKeywords: string[]) {
  // 1. Send core keywords to Claude
  const queries = await generateRelatedQueries(pillarKeywords);
  // Prompt: "Generate 25-30 related search phrases covering:
  //   - Questions (what, how, why)
  //   - Long-tail (specific phrases)
  //   - Comparisons (X vs Y)
  //   - Thematic authority (broad related topics)"

  // 2. Enrich with real data
  const enriched = await enrichKeywords(queries);
  // Uses DataForSEO API for search volume, difficulty, CPC
  // Fallback: Claude estimates values

  // 3. Score and filter
  const scored = enriched.map(kw => ({
    ...kw,
    opportunityScore: (kw.volume * kw.relevance) / (kw.difficulty + 1)
  }));

  // 4. Filter duplicates against existing
  return scored.filter(kw => !existsInDB(kw));
}
```

### 3.2 Revenue-Based Keyword Prioritization

```typescript
function scoreKeywordsByRevenuePotential(keywords) {
  const conversionData = await getConversionsByLandingPage();

  for (const kw of keywords) {
    const ranking = await getCurrentRanking(kw);

    if (ranking.position <= 3) {
      kw.score = 5;  // Already top 3 — low priority
    } else if (ranking.position <= 10) {
      kw.score = 30; // Top 10 — moderate growth room
    } else {
      kw.score = searchVolume * conversionRate * avgRevenuePerConversion;
    }
  }
}
```

### 3.3 Keyword Approval Workflow

Discovered keywords are saved as `approved: false` in `keyword_suggestions`. Admin reviews in KeywordsTab and approves/rejects. Only approved research keywords can be used in the content plan.

---

## 4. Content Planning

### 4.1 Automatic Plan Building (`processAutoPipeline`)

```
Core keywords + Discovered keywords
            │
            ▼
   Calculate publish dates
   (based on publishDays + articlesPerWeek)
            │
            ▼
   For each empty publish date:
   ├── Select best available keyword (by score)
   ├── Determine track (pillar/research round-robin)
   ├── Assign article template via Cold-Start strategy
   ├── Assign category (weighted distribution)
   └── Save as content_plan_item (status: "planned")
            │
            ▼
   Email admin for approval
```

### 4.2 Content Plan Item Lifecycle

```
planned → approved → generating → generated → scheduled → published
  │           │          │            │            │           │
  │           │          │            │            │           └─ Live on site
  │           │          │            │            └─ Waiting for publish date
  │           │          │            └─ Fully generated, awaiting images/review
  │           │          └─ Under generation (atomic lock)
  │           └─ Approved by admin
  └─ Created by auto-pipeline
```

### 4.3 Race Condition Protection

```typescript
// Atomic status update — prevents double generation
const updateResult = await db.update(contentPlanItems)
  .set({ status: "generating" })
  .where(and(
    eq(contentPlanItems.id, item.id),
    eq(contentPlanItems.status, "approved")  // ONLY if still "approved"
  ))
  .returning();

if (updateResult.length === 0) {
  console.log(`Item ${item.id} already taken by another process — skipping`);
  continue;
}
```

---

## 5. Cold-Start Strategy & Phases

The strategy controls WHAT TYPE of content is generated, based on how many articles the site already has.

### 5.1 Three Phases

| Phase | Articles | Focus | Goal |
|-------|----------|-------|------|
| **MOFU** (Phase 1) | 0-14 | Conversion | Capture purchase-ready searches quickly |
| **TOFU** (Phase 2) | 15-39 | Authority | Build thematic authority and traffic |
| **Data-driven** (Phase 3) | 40+ | Auto-tuning | Optimize based on performance data |

### 5.2 Template Distribution Per Phase

```
MOFU (conversion focus):
  conversion_landing:       30%  ████████████████
  commercial_comparison:    25%  █████████████
  problem_solution:         25%  █████████████
  seasonal_topical:         10%  █████
  informational_deep_guide:  5%  ███
  eeat_trust:                5%  ███

TOFU (authority focus):
  informational_deep_guide: 35%  ██████████████████
  eeat_trust:               20%  ██████████
  problem_solution:         15%  ████████
  commercial_comparison:    10%  █████
  conversion_landing:       10%  █████
  seasonal_topical:         10%  █████

Data-driven (balanced):
  All templates ~15-20% — auto-adjusted based on data
```

### 5.3 Automatic Phase Detection

```typescript
function detectCurrentPhase(): ContentPhase {
  const articleCount = await getPublishedArticleCount();
  if (articleCount < 15) return "mofu";
  if (articleCount < 40) return "tofu";
  return "data_driven";
}
```

---

## 6. Article Templates

The system has 6 distinct article templates with very different DNA:

### 6.1 Value Articles (Reader-first)

#### `informational_deep_guide` — Deep Guide
- **Words:** 1500-2500 | **H2s:** 7-8 | **CTAs:** 1 (subtle, after 75%)
- **Required elements:** FAQ (5+ questions), 2+ tables, definitions, callout boxes
- **Product rule:** Max 1 mention, after 60% of content, as one of several options

#### `eeat_trust` — E-E-A-T Trust Article
- **Words:** 1200-1800 | **H2s:** 6-7 | **CTAs:** 1 (trust-based, after 80%)
- **Required elements:** 8+ citations (health authorities, PubMed), expert quotes, author info
- **Product rule:** Max 1 mention in conclusion, always with citation

### 6.2 Conversion Articles (Product-focused)

#### `conversion_landing` — Conversion Article
- **Words:** 800-1200 | **H2s:** 4-5 | **CTAs:** 3-4 (urgent, at 20%/45%/70%/95%)
- **Structure:** Pain → Understanding → Solution → Proof → Action
- **Product rule:** The product is the entire article's focus

#### `commercial_comparison` — Comparison
- **Words:** 800-1200 | **H2s:** 5-6 | **CTAs:** 2 (direct)
- **Required elements:** Comparison table (5+ products), pros/cons, clear recommendation
- **Product rule:** Objective comparison with a clear winner

#### `problem_solution` — Problem → Solution
- **Words:** 1000-1500 | **H2s:** 5-7 | **CTAs:** 2-3 (empathetic)
- **3-step empathy framework:**
  1. VALIDATION — "You're not alone..."
  2. UNDERSTANDING — "It doesn't just affect..."
  3. REVELATION — "Research shows that..."

#### `seasonal_topical` — Seasonal Article
- **Words:** 600-1000 | **H2s:** 4-5 | **CTAs:** 2 (timely)
- **Required elements:** Seasonal hook, scientific connection, 3-5 practical tips

### 6.3 CTA Style Per Template

| Template | CTA Style | Count | Example Text |
|----------|-----------|-------|-------------|
| `informational_deep_guide` | `subtle` | 1 | "Learn more about natural supplements" |
| `eeat_trust` | `trust` | 1 | "See the research behind Ditt Produkt" |
| `commercial_comparison` | `direct` | 2 | "Order with 40% discount" |
| `problem_solution` | `empathetic` | 2-3 | "We understand — try the solution" |
| `conversion_landing` | `urgent` | 3-4 | "Start today — first month special" |
| `seasonal_topical` | `timely` | 2 | "Prepare your skin now" |

---

## 7. AI Article Generation

### 7.1 Step 1: Outline

Claude receives a detailed prompt to create article structure:

```
INPUT:
  - Keyword: "beta carotene for skin"
  - Existing articles (for internal linking)
  - Target audience, tone, length
  - Health claim regulations (EFSA for EU)

OUTPUT (JSON):
  {
    title: "Beta Carotene for Skin: Complete Guide to Natural Glow",
    metaTitle: "Beta Carotene for Skin — How It Works [2025 Guide]",
    metaDescription: "Learn how beta carotene affects skin pigmentation...",
    outline: [
      { type: "h2", heading: "What is beta carotene?", description: "..." },
      ...
    ],
    faqItems: [...],
    internalLinkSuggestions: [...],
    externalLinkSuggestions: [...]
  }
```

### 7.2 Step 2: Full Article from Outline

Claude writes complete HTML article with:

1. **Template-specific instructions** via `getTemplatePromptInstructions(template)`
2. **Product mention rules** via `getProductMentionRules(template)`
3. **Writing style rotation** — 8 styles that rotate deterministically (round-robin):
   - Scientific, Personal, Energetic, Journalistic, Storytelling, Practical, Conversational, Expert Review
4. **AI memory** — Learned rules from previous adjustments (style, content, tone)
5. **Editorial style guide** — Global brand rules
6. **Editor widgets** — The article places:
   - `<div data-widget="callout">` — Info boxes
   - `<div data-widget="contextual-image" data-query="search query">` — Image placeholders
   - Tables, FAQ sections, step-by-step instructions

### 7.3 Step 3: Post-Processing

```
Raw article from Claude
       │
       ├── enhanceWithInternalLinks()
       │     Finds relevant articles based on keyword overlap
       │     Inserts <a href="/blog/slug">anchor text</a>
       │     Target: minimum 3 internal links
       │
       ├── processArticleImages()
       │     Parses contextual-image widgets
       │     Searches Pexels API → Fallback to AI-generated image
       │     Uploads to Object Storage
       │     Replaces widget with <figure>
       │
       ├── generateArticleCTA()
       │     Generates template-specific CTA
       │     (subtle for deep guide, urgent for conversion)
       │
       └── scoreArticle()
             Calculates SEO/LIX/LLM/Conversion score
             If SEO < 50 or LLM < 40 → trigger auto-improvement
```

### 7.4 Cost Tracking

Each AI call records token usage in `content_costs`:

```typescript
await recordContentCost(articleId, "ai_generation", {
  inputTokens: 3500,
  outputTokens: 8200
}, "Content plan auto-generation");
```

---

## 8. Image Pipeline

### 8.1 Flow

```
Article generated
       │
       ├── 1. Featured image
       │     buildPhotorealisticPrompt() →
       │       "Nordic woman, natural sunlight, botanical garden,
       │        50mm f/1.8 lens, warm golden hour, no text/logos"
       │     → OpenAI gpt-image-1 (1536x1024, quality: high)
       │     → Upload to Object Storage
       │
       └── 2. Contextual images (2-5 based on article length)
             For each <div data-widget="contextual-image">:
             │
             ├── Pexels API (data-query attribute)
             │   └── Retry with simplified query (first 3 words)
             │
             └── Fallback: AI-generated image
```

### 8.2 Prompt Architecture for Photorealistic Images

```
Scene: [Specific scene tailored to article topic]
Photography: Canon EOS R5, [lens], [aperture]
Composition: Rule of thirds, [framing]
Lighting: Natural [type], [direction]
Style: Editorial magazine, high-end, Nordic aesthetic
Constraints: NO text, NO logos, NO watermarks, photorealistic
```

---

## 9. SEO Scoring & Auto-Improvement

### 9.1 Four Parallel Scores (0-100 each)

#### SEO Score (Traditional)
| Category | Max Points | What's Checked |
|----------|-----------|----------------|
| Title | 15 | Length 30-60 chars, keyword included, numbers/questions |
| Meta description | 8 | Length 120-160 chars, keyword, CTA element |
| Heading structure | 10 | 3+ H2s, H3s, keyword in heading |
| Keywords | 10 | Density 0.5-2.5%, early placement |
| Internal links | 8 | 3-7 links, varied anchor text |
| External links | 8 | 2-3 authoritative sources |
| Images | 5 | Featured image + alt text |
| Structured data | 7 | FAQ schema, definitions, HowTo |
| Topical depth | 22 | Word count, sections, tables, lists |
| E-E-A-T | 7 | Citations, callouts |

#### LIX Score (Readability)
Norwegian readability index: `(words/sentences) + (long_words * 100 / total_words)`
- Target: 30-40 (blog level)
- Below 24: Too simple
- Above 54: Too difficult

#### LLM/GEO Score (AI Search Engine Optimization)
| Category | Max | What's Checked |
|----------|-----|----------------|
| Short Answer | 25 | 30-80 word direct answer, numbers included |
| Fact Density | 20 | Numbers/statistics per 150-200 words |
| Definitions | 15 | "is a/an", "defined as" |
| Citations | 15 | 5+ sources, "research shows" |
| Modular Structure | 10 | H2 sections that can stand alone |
| FAQ Section | 10 | 3-5 questions with 40+ word answers |
| Tables/Widgets | 5 | Accordion, callout, tables |

#### Conversion Score (commercial articles only)
| Category | Max | What's Checked |
|----------|-----|----------------|
| Comparison table | 15 | Table + comparison words |
| Price/discount mentions | 10 | Pricing, "discount", "offer" |
| Social proof | 15 | "50,000", "satisfied", "customers" |
| CTAs | 10 | 2+ calls to action |
| FAQ section | 10 | Questions in headings |
| Urgency elements | 10 | "now", "today", "limited" |
| Benefits list | 15 | Ingredients, active compounds |
| Trust signals | 15 | "guarantee", "free shipping", "returns" |

### 9.2 Auto-Improvement

```typescript
const scores = scoreArticle(article);
if (scores.seoScore < 50 || scores.llmScore < 40) {
  const improved = await improveArticle(article.content, {
    seoWeaknesses: scores.seoDetails.filter(d => d.status === 'bad'),
    llmWeaknesses: scores.llmDetails.filter(d => d.status === 'bad'),
    instructions: "Improve weak areas without changing the article's message"
  });
  await storage.updateArticle(article.id, { content: improved.content });
}
```

---

## 10. CTA Generation (Call-to-Action)

### 10.1 Template-Specific CTA

```typescript
generateArticleCTA(title, excerpt, content, articleTemplate)
```

Generates different CTAs based on template type:

| Template | CTA Style | Example |
|----------|-----------|---------|
| Deep Guide | Subtle | "Explore the research behind beta carotene" |
| E-E-A-T | Trust-based | "See the research behind Ditt Produkt" |
| Comparison | Direct | "Try the winner — first month special" |
| Problem/Solution | Empathetic | "We understand the frustration — try the solution" |
| Conversion | Urgent | "Order now with 40% discount — free shipping" |
| Seasonal | Timely | "Prepare your skin before summer" |

---

## 11. Publishing & Distribution

### 11.1 Publishing Flow

```
Article generated (status: "generated")
       │
       ├── Admin reviews (via magic link email)
       │     ├── Approves → status: "published"
       │     └── Returns feedback → AI improves
       │
       └── OR: Auto-publishing (if enabled)
             Scheduler checks publishDate every 5 min
             Status changes to "published" when date passes
```

### 11.2 On Publishing, Automatically Triggered:

```
Article published
       │
       ├── notifyContentChange([slug], 'publish')
       │     ├── Invalidate sitemap cache
       │     ├── Push to IndexNow (Bing, Yandex, Naver, Seznam)
       │     └── Ping Google sitemap endpoint
       │
       ├── Update sitemap-blog.xml with new article
       ├── Update llms.txt with new article
       └── Log in audit trail
```

---

## 12. Sitemap Architecture

### 12.1 Sitemap Index

`/sitemap.xml` points to 6 specialized sub-sitemaps:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://betakaroten.plus/sitemap-pages.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-blog.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-categories.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-images.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-landing.xml</loc></sitemap>
  <sitemap><loc>https://betakaroten.plus/sitemap-video.xml</loc></sitemap>
</sitemapindex>
```

### 12.2 Sub-sitemaps

| Sitemap | Content | lastmod |
|---------|---------|---------|
| `sitemap-pages.xml` | 13 static pages (home, order, ingredients) | Fixed date |
| `sitemap-blog.xml` | All published articles + `<image:image>` tags | Article publishedAt |
| `sitemap-categories.xml` | Categories with `/kategori/` prefix | Newest article in category |
| `sitemap-images.xml` | Up to 1000 media library images | Upload date |
| `sitemap-landing.xml` | Marketing landing pages | Fixed date |
| `sitemap-video.xml` | Video reviews with video:video tags | Upload date |

### 12.3 Caching

- 10-minute TTL per sub-sitemap (in-memory)
- `invalidateSitemapCache()` clears ALL caches
- Triggered by: publish, unpublish, update, delete, category change

---

## 13. IndexNow & Search Engine Notification

### 13.1 Centralized Notification Function

```typescript
async function notifyContentChange(
  slugs: string[],
  action: 'publish' | 'update' | 'unpublish' | 'delete'
) {
  const urls = slugs.map(s => `${baseUrl}/${s}`);

  // 1. Invalidate sitemap cache
  invalidateSitemapCache();

  // 2. Push to IndexNow
  await pushUrlsToIndexNow(urls);

  // 3. Ping Google & Bing sitemap endpoints
  await pingSitemapToSearchEngines();
}
```

### 13.2 IndexNow Push

```typescript
async function pushUrlsToIndexNow(urls: string[]) {
  await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      host: 'betakaroten.plus',
      key: INDEXNOW_API_KEY,
      urlList: urls
    })
  });
  // Supports: Bing, Yandex, Naver, Seznam, DuckDuckGo
}
```

### 13.3 All Triggers

| Event | What's Pushed |
|-------|--------------|
| Article published | `/blogg/{slug}` |
| Article updated (published) | `/blogg/{slug}` |
| Slug changed on published article | Both old AND new URL |
| Article unpublished | `/blogg/{slug}` |
| Article deleted | `/blogg/{slug}` |
| Bulk publish | All published slugs |
| Bulk archive/delete | All affected slugs |
| Category created/changed | `/kategori/{slug}` |
| Scheduled publishing (scheduler) | `/blogg/{slug}` |

---

## 14. robots.txt & AI Crawler Rules

Dynamically generated with differentiated rules:

```
User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/
Sitemap: https://betakaroten.plus/sitemap.xml

# AI search engines — explicitly allowed
User-agent: GPTBot
Allow: /
User-agent: ChatGPT-User
Allow: /
User-agent: ClaudeBot
Allow: /
User-agent: PerplexityBot
Allow: /

# Block unwanted bots
User-agent: AhrefsBot
Disallow: /
User-agent: SemrushBot
Disallow: /
```

---

## 15. llms.txt — AI Search Engine Optimization

A curated Markdown file designed for AI search engines (ChatGPT, Perplexity, Gemini):

```markdown
# Ditt Produkt - Beta Carotene Supplement
> Norway's leading beta carotene supplement with 21 active ingredients...

## Main Pages
- [Order Ditt Produkt](https://betakaroten.plus/bestill)
- [Ingredients](https://betakaroten.plus/ingredienser)

## Blog Categories
- [Skincare](/kategori/hudpleie) - 12 articles
- [Science](/kategori/vitenskap) - 8 articles

## Popular Articles
1. [Beta Carotene for Skin: Complete Guide](/blogg/betakaroten-for-hud) - 3400 views
...
```

- Auto-updated on sitemap cache invalidation
- 1-hour cache
- Shows top 15 articles by views

---

## 16. SEO Audit Engine

### 16.1 25+ Checks Across 4 Categories

#### Technical SEO
- Sitemap accessible and valid
- robots.txt accessible
- HTTPS active
- IndexNow key verified
- Canonical URLs set

#### Content
- Article count (minimum 10)
- Meta descriptions (120-160 chars)
- Featured images on all articles
- Word count (500+ words)
- Alt text on images
- H1 check: Max 1 H1 tag per article
- Duplicate meta detection
- Broken internal links detection
- Article type distribution warning if >80% same type

#### LLM/GEO
- llms.txt accessible
- FAQ schema on articles
- Short Answer snippets
- Source citations
- AI crawlers allowed in robots.txt

#### Search Push
- IndexNow status and history
- Sitemap ping working
- Number of indexable URLs

### 16.2 Auto-Fix

```typescript
// Meta description auto-fix
const metaDescription = article.excerpt
  .replace(/<[^>]*>/g, '')  // Remove HTML tags
  .trim()
  .slice(0, 155);           // Max 155 chars

// Alt text auto-fix
const altText = `${article.title} - illustration`;
```

---

## 17. AI Memory & Self-Learning

### 17.1 Three Layers of Memory

```
┌─────────────────────────────────┐
│ Layer 1: Permanent Style Guide  │ ← Global brand rules
│   "Use formal tone, cite EFSA"  │
├─────────────────────────────────┤
│ Layer 2: Episodic Feedback      │ ← Learned from manual corrections
│   "Avoid the word 'sunscreen'"  │
│   "Always use 'Norwegians'"     │
├─────────────────────────────────┤
│ Layer 3: Performance Memory     │ ← Learned from conversion data
│   "Listicles convert 2x better" │
│   "FAQ section increases time"  │
└─────────────────────────────────┘
```

### 17.2 Performance Memory (weekly)

```typescript
async function processPerformanceMemory() {
  // 1. Get top-performing articles (by conversions, views, AI traffic)
  const topArticles = await getTopPerformingArticles();

  // 2. Claude analyzes what works
  const insights = await generatePerformanceInsights(topArticles);

  // 3. Save as rules
  await saveAiFeedbackRule({
    ruleType: "performance",
    rule: insight.pattern,
    weight: insight.confidence,
    source: "auto_performance"
  });
}
```

### 17.3 Injection into Prompts

All rules are automatically injected into article generation prompts:

```typescript
function getAiMemoryContext(): string {
  const rules = await db.select().from(aiFeedbackRules)
    .where(eq(aiFeedbackRules.active, true))
    .orderBy(desc(aiFeedbackRules.weight));

  return rules.map(r => `- ${r.rule}`).join('\n');
}
```

---

## 18. Rank Tracking & Performance Measurement

### 18.1 Daily Rank Check

```typescript
async function processRankTracking() {
  // 1. Extract all keywords from published articles
  const keywords = await extractKeywordsFromArticles();

  // 2. Check position via DataForSEO SERP API
  for (const batch of chunks(keywords, 100)) {
    const results = await checkSERPPositions(batch);
  }

  // 3. Save to keyword_rankings
  await saveRankings(results);
}
```

### 18.2 Keyword → Revenue Attribution

```sql
SELECT
  kr.keyword,
  kr.position,
  kr.searchVolume,
  COUNT(o.id) as conversions,
  SUM(o.orderValue) as revenue
FROM keyword_rankings kr
JOIN articles a ON kr.url LIKE '%' || a.slug || '%'
JOIN orders o ON o.landingPage LIKE '%' || a.slug || '%'
WHERE o.status = 'completed'
GROUP BY kr.keyword
ORDER BY revenue DESC
```

---

## 19. Content Refresh

### 19.1 Weekly Auto-Refresh

```
Find candidates for refresh:
  ├── SEO score < 60
  ├── LLM score < 50
  ├── Traffic decline > 20% (last 15d vs previous 15d)
  └── Published > 30 days ago
       │
       ▼
  Claude analyzes weaknesses:
  "Missing citations, FAQ too short,
   keyword density too low"
       │
       ▼
  AI writes improved version
       │
       ▼
  Status: "draft" + "pending_review"
  Sends magic link email to admin
       │
       ▼
  Admin approves → published
  refreshCount++ , refreshedAt = now()
```

---

## 20. Google Search Console — Integration

> **Status: Implemented and live**

### 20.1 Architecture

```
┌─────────────────────────────────────────┐
│           Google Search Console          │
│         (betakaroten.plus verified)      │
└──────────┬──────────────────────────────┘
           │ OAuth2 (refresh_token)
           ▼
┌─────────────────────────────────────────┐
│    server/google-search-console.ts       │
│                                          │
│  ├── fetchSearchPerformance()            │
│  │     Keywords, clicks, impressions,    │
│  │     CTR, position per keyword/page    │
│  │                                       │
│  ├── inspectUrl()                        │
│  │     Indexing status for URL           │
│  │     Last crawl, robots.txt status     │
│  │                                       │
│  ├── getQuickWinKeywords()               │
│  │     Keywords with highest potential   │
│  │     (high impression, low CTR/pos)    │
│  │                                       │
│  ├── syncGSCData()                       │
│  │     Daily sync → keyword_rankings     │
│  │                                       │
│  ├── listSitemaps() / submitSitemap()    │
│  │     Sitemap management                │
│  │                                       │
│  └── testGSCConnection()                 │
│        Verify connection                 │
└─────────────────────────────────────────┘
```

### 20.2 OAuth2 Flow

Uses the SAME Google OAuth credentials as Google Ads (`GOOGLE_ADS_CLIENT_ID` / `GOOGLE_ADS_CLIENT_SECRET`), but with Search Console scope:

```
Admin clicks "Connect GSC"
       │
       ▼
GET /api/auth/gsc/authorize
  → Generates state token, saves to DB
  → Returns Google OAuth URL with:
     scope: "https://www.googleapis.com/auth/webmasters.readonly"
     access_type: offline
     prompt: consent
       │
       ▼
User approves in Google
       │
       ▼
GET /api/auth/gsc/callback
  → Receives authorization code
  → Exchanges code → access_token + refresh_token
  → Saves to ad_platform_connections (platform: "google_search_console")
  → Redirect to /admin?gsc_connected=1
```

### 20.3 Daily Automatic Synchronization

The scheduler runs `processGSCSync()` daily:

```typescript
async function processGSCSync() {
  // 1. Check GSC is configured and connected
  // 2. Fetch keyword data for last 28 days from GSC Performance API
  // 3. Match keywords to existing articles
  // 4. Save to keyword_rankings with previousPosition
  // 5. Log top keywords as system_event
}
```

### 20.4 Quick Win Keywords

Automatically identifies "easy-to-win" keywords:

| Category | Criteria | Recommended Action |
|----------|----------|-------------------|
| `low_ctr` | Position 1-10, CTR < 5% | Improve meta title/description |
| `push_to_page_1` | Position 11-20 | Expand content, more internal links |
| `high_volume_improvable` | Position 1-10, 100+ impressions | Optimize for featured snippet |

### 20.5 URL Inspection

```typescript
const status = await inspectUrl("https://betakaroten.plus/blogg/betakaroten-guide");
// Returns: { indexed: true, verdict: "PASS", lastCrawled: "2025-03-08T..." }
```

### 20.6 API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/auth/gsc/authorize` | GET | Start OAuth2 flow |
| `/api/auth/gsc/callback` | GET | OAuth2 callback |
| `/api/gsc/status` | GET | Connection status |
| `/api/gsc/test` | POST | Test connection |
| `/api/gsc/sync` | POST | Manual sync |
| `/api/gsc/performance` | GET | Keyword performance (?days=28&dimension=query) |
| `/api/gsc/quick-wins` | GET | Keywords with highest potential |
| `/api/gsc/inspect-urls` | POST | Indexing status for URLs |
| `/api/gsc/sitemaps` | GET | List submitted sitemaps |
| `/api/gsc/submit-sitemap` | POST | Submit sitemap to Google |
| `/api/marketing/disconnect-gsc` | POST | Disconnect GSC |

### 20.7 Prerequisites

- Google Cloud project with Search Console API enabled
- Same OAuth2 credentials as Google Ads (GOOGLE_ADS_CLIENT_ID/SECRET)
- Redirect URI registered: `https://yourdomain.com/api/auth/gsc/callback`
- Domain verified in Google Search Console
- Optional: `GSC_SITE_URL` env var (default: PUBLIC_BASE_URL)

---

## 21. How to Adapt for a New Project

### 21.1 What Needs to Change

| Component | What Changes | Example |
|-----------|-------------|---------|
| **Brand** | Product name, website, price, discount | "SmartVitamin" → vitaminshop.com |
| **Core keywords** | Pillar keywords in pipeline settings | ["vitamin d", "immune system", "energy"] |
| **Categories** | Categories in DB + sitemap | Skincare, Health, Fitness, Food |
| **Template types** | Template distributions in PHASE_CONFIGS | Adjust % per phase |
| **CTA content** | Prices, discounts, USPs | "$29.99 first month (30% discount)" |
| **Regulatory rules** | Product-specific health claims | Vitamin D + bone health = allowed |
| **Image prompts** | Image style and scenes | "Nordic wellness" → "Urban fitness" |
| **Tone & audience** | In pipeline settings | "US men 30-50, active lifestyle" |
| **IndexNow key** | New API key per domain | Generate at indexnow.org |
| **Domain** | `PUBLIC_BASE_URL` env var | `https://smartvitamin.com` |

### 21.2 Step-by-Step Setup

```
1. Clone the codebase
2. Set up PostgreSQL database
3. Set environment variables:
   - ANTHROPIC_API_KEY (Claude AI)
   - OPENAI_API_KEY (image generation)
   - PEXELS_API_KEY (stock images)
   - PUBLIC_BASE_URL (your domain)
   - INDEXNOW_API_KEY (generate at indexnow.org)
   - DATAFORSEO_LOGIN/PASSWORD (optional, for real search data)
   - GOOGLE_ADS_CLIENT_ID/SECRET (for GSC integration)

4. Customize in code:
   - server/cold-start-strategy.ts → Templates, phases, product rules
   - server/anthropic.ts → Prompt templates, brand info
   - server/sitemap.ts → Static pages, site structure
   - shared/theme-config.ts → Brand colors, fonts, contact info

5. Create categories in admin panel
6. Add core keywords in pipeline settings
7. Enable autopilot → System begins producing

Timeline:
  Day 1-3: Setup, MOFU articles generated
  Week 2: 10-15 articles live, IndexNow pushing
  Week 4: Transition to TOFU, thematic authority building
  Month 2: Data-driven phase, system auto-tunes
  Month 3+: Self-running content production
```

### 21.3 Important Design Decisions to Be Aware Of

1. **Language-specific** — All AI prompts, CTA texts, and SEO checks are written for Norwegian market. For other languages: change all prompt templates, LIX calculation (Norwegian-specific), and target search engines.

2. **Health claim compliance** — EFSA (European Food Safety Authority) rules are built into prompts. For other industries: remove/replace with relevant regulatory rules (FTC for US, TGA for Australia, etc.).

3. **Single-product focus** — The system is optimized for one main product. For multi-product: expand the CTA system and product mention rules.

4. **DataForSEO is optional** — The system works with AI-estimated search volume. DataForSEO provides real data but has costs.

5. **IndexNow doesn't cover Google directly** — Google doesn't support IndexNow. We ping Google via sitemap URL and use Google Search Console API for indexing checks and performance data (see Section 20).

6. **Google Search Console integration** — Uses the same OAuth2 credentials as Google Ads. You only need to add `https://www.googleapis.com/auth/webmasters.readonly` scope and register the callback URI in your Google Cloud project.

---

*Last updated: March 2025*
*System: betakaroten.plus MatrixCORE Content Engine v2*
