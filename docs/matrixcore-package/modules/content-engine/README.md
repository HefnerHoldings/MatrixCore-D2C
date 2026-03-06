# Content Engine

AI-powered content generation and management system using Claude (Anthropic), with image pipeline (Pexels + Object Storage), SEO scoring, internal linking, content plans, article templates, and content calendar.

## Depends On

- Core (database, storage, auth, scheduler, Object Storage)

## Files Included

### Server

- `server/anthropic.ts` — Claude AI engine (1,497 LOC): article generation, CTA generation, topic proposals, outlines, copilot chat, section revision, ad copy, performance insights, internal/external link enhancement. 3-layer AI memory system (style guide, feedback rules, performance memory).
- `server/image-pipeline.ts` — Fetches images from Pexels API, processes and uploads to Replit Object Storage, stores metadata in `media_assets`
- `server/internal-linker.ts` — Automatic internal link insertion between related articles
- `server/seo-scorer.ts` — Comprehensive on-page SEO scoring (0-100) across 9 dimensions
- `server/sitemap.ts` — Dynamic XML sitemap generation
- `server/routes/content.ts` — Article CRUD, categories, bulk operations, content generation endpoints
- `server/routes/content-analytics.ts` — Content performance metrics, article ROI, top performers
- `server/routes/content-budget.ts` — Content cost tracking, budget vs. actual, ROI per article
- `server/routes/content-intelligence.ts` — AI topic proposals, outlines, link enhancement
- `server/routes/content-plans.ts` — Editorial calendar, content plan CRUD, auto-generation
- `server/routes/content-review.ts` — Article review workflow, AI section revision, copilot review
- `server/routes/media-seo.ts` — Media library (upload/renditions), SEO management, redirects, structured data
- `server/scheduler/content-jobs.ts` — Automated content pipeline, plan generation, content refresh, performance memory update, schedule execution, stuck item recovery

### Client

- `client/src/pages/admin/ArticleStudio.tsx` — Full-featured article editor
- `client/src/pages/admin/PageStudio.tsx` — Page editor
- `client/src/components/admin/AIGenerateTab.tsx` — AI content generation interface
- `client/src/components/admin/AiMarkdown.tsx` — AI markdown renderer
- `client/src/components/admin/AiMemoryTab.tsx` — AI memory/feedback rules management
- `client/src/components/admin/ContentAnalyticsTab.tsx` — Content performance analytics
- `client/src/components/admin/ContentBudgetTab.tsx` — Content budget tracking
- `client/src/components/admin/ContentPlanTab.tsx` — Content plan management
- `client/src/components/admin/ContentReviewPage.tsx` — Article review workflow UI
- `client/src/components/admin/ContentSettingsTab.tsx` — Content settings
- `client/src/components/admin/ContentWorkspace.tsx` — Content workspace layout
- `client/src/components/admin/InnholdsytelseTab.tsx` — Content performance tab
- `client/src/components/admin/InnholdTab.tsx` — Content listing tab
- `client/src/components/admin/KeywordsTab.tsx` — Keyword management
- `client/src/components/admin/SchedulesTab.tsx` — Content scheduling
- `client/src/components/admin/SEOScorePanel.tsx` — SEO score display panel
- `client/src/components/ContentCalendar.tsx` — Visual content calendar
- `client/src/components/ContentPipeline.tsx` — Content pipeline view
- `client/src/components/MediaLibrary.tsx` — Media library browser
- `client/src/components/ObjectUploader.tsx` — File upload component
- `client/src/components/PageContentSection.tsx` — Page content renderer
- `client/src/components/RichTextEditor.tsx` — Rich text editor
- `client/src/components/SEOHead.tsx` — Dynamic SEO meta tags
- `client/src/components/TemplatesTab.tsx` — Article template management
- `client/src/components/editor-widgets/` — Editor widget components:
  - `AccordionWidget.tsx`, `BlockPatterns.ts`, `CalloutWidget.tsx`, `ColumnsWidget.tsx`, `ContextualImageWidget.tsx`, `CTAWidget.tsx`, `EmbedWidget.tsx`, `index.ts`, `RelatedContentWidget.tsx`, `SlashCommand.tsx`, `TOCWidget.tsx`
- `client/src/hooks/use-upload.ts` — File upload hook
- `client/src/hooks/usePageContent.ts` — Page content fetching hook

### Documentation

- `CONTENT_SYSTEM.md` — Content system architecture documentation

## Environment Variables

| Variable | Description |
|----------|-------------|
| `ANTHROPIC_API_KEY` | Anthropic API key for Claude AI content generation |
| `PEXELS_API_KEY` | Pexels API key for stock image fetching |
| `OPENAI_API_KEY` | OpenAI API key (used for embeddings/fallback) |

## Setup

1. Ensure the Core module is installed and configured.
2. Set the required environment variables (`ANTHROPIC_API_KEY`, `PEXELS_API_KEY`, `OPENAI_API_KEY`).
3. Copy the server files into `server/` and client files into `client/src/`.
4. Register the content route modules in the main `server/routes.ts`.
5. Register the content scheduler jobs in `server/scheduler/index.ts`.
6. The scheduler will automatically run content pipeline jobs (auto-generation every 180 min, schedule checks every 5 min).

## Features

- AI article generation via Claude with 7 writing styles and 3-layer memory system
- Image pipeline: automatic Pexels image fetching, processing, and Object Storage upload
- SEO scoring engine with 9 dimensions (title, meta, headings, word count, links, images, keywords, URL)
- Internal linking engine for automatic cross-article linking
- Content plans with auto-generation and editorial calendar
- Article review workflow with AI-assisted section revision
- Content budget tracking with ROI per article
- Content performance analytics and top performers
- Rich text editor with slash commands and 11 editor widgets
- Media library with rendition management
- Article templates for consistent content creation
- Scheduled publish/unpublish of articles
- Dynamic sitemap generation
- Automated content refresh for stale articles
- Performance memory that feeds back into AI generation prompts
