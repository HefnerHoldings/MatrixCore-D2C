# Innholdsproduksjon — manuell og automatisert dual-mode

## What & Why
The content production system has two strong individual pillars: a sophisticated AI automation pipeline (keyword research → content plan → article generation → image → SEO scoring) and a capable manual editor (ArticleStudio with Tiptap, Pexels, MediaLibrary). However, these two modes operate in silos. There is no way to trigger on-demand article generation for a specific keyword without waiting for the scheduler. There is no real-time progress view during generation. Video content has no dedicated editing or embedding workflow. The dual-mode vision — where editors can both hand-craft and invoke automation on demand — is not fully realized.

Since Ditt Produkt's content machine is the primary driver of organic traffic (and therefore sales), streamlining this workflow directly impacts revenue.

## Done looks like
- In the content calendar (Innhold → Kalender), any approved item has a "Generer nå" button that triggers immediate article generation without waiting for the next scheduler run, with a live progress indicator (Outline → Draft → Images → Links → Done)
- From the article library (Innhold → Bibliotek), an editor can click "Ny artikkel med AI" and enter a keyword/topic; the system generates a preview article draft that the editor can review, tweak, and approve before it is saved — no silent background jobs
- ArticleStudio has a dedicated "Video" insert option: paste a YouTube or Vimeo URL and it renders as a responsive, styled embed block in the article; Pexels video clips can also be inserted directly from the existing PexelsPanel
- The Produksjon tab shows a live health dashboard for the automated pipeline: articles generated today, images sourced vs. AI-generated, SEO scores distribution, failed jobs with reason, and next scheduled run time
- The content plan auto-generation recovery (duplicate slug / JSON parse errors) is handled gracefully with clear status messages rather than silent loops (builds on existing infrastructure improvements)

## Out of scope
- AI-generated video (text-to-video generation) — too expensive and slow for current scope; only embedding of existing video
- Podcast or audio generation
- Multi-language content variants
- PDF or ebook export

## Tasks
1. **On-demand article generation trigger** — Add a "Generer nå" button to content plan items with `approved` status in the Kalender view. Clicking it calls a new API endpoint that kicks off the full generation pipeline for that specific item immediately (not waiting for scheduler). The button transitions to a live status display showing each pipeline stage as it completes (using polling or server-sent events).

2. **AI article preview before save** — Add a "Ny artikkel med AI" flow in the Bibliotek tab: a modal where the editor types a keyword, optionally a title and notes, then clicks "Forhåndsvis". The system runs `generateArticleOutline` + `generateFullArticleFromOutline` and shows the result in a read-only preview with the editor's SEO score visible. The editor can then click "Lagre som utkast" to persist it or "Avbryt" to discard.

3. **Video embed in ArticleStudio** — Add a Video block to the Tiptap editor that accepts a YouTube or Vimeo URL and renders a responsive `<iframe>` embed. Add a "Video" button to the block toolbar. Additionally, ensure Pexels video clips selected from PexelsPanel are inserted as `<video>` elements with poster images rather than as static thumbnails.

4. **Production pipeline health dashboard** — Replace the current placeholder or minimal content in Innhold → Produksjon's overview section with a live dashboard: articles generated this week vs. target, image pipeline success rate (Pexels vs. AI-generated vs. failed), average SEO score of new articles, scheduled queue count, and failed/stuck items with actionable retry buttons.

5. **Graceful generation error UX** — When auto-generation fails (duplicate slug, JSON parse, image error), update the content plan item's status to `failed` with an error reason stored in a new `lastError` field rather than silently resetting to `approved` and looping. Show failed items clearly in the Production dashboard with one-click retry.

## Relevant files
- `server/scheduler/content-jobs.ts`
- `server/scheduler/index.ts`
- `server/anthropic.ts`
- `server/routes/ads.ts`
- `client/src/components/admin/ContentWorkspace.tsx`
- `client/src/components/admin/InnholdTab.tsx`
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `client/src/pages/admin/ArticleStudio.tsx`
- `client/src/components/RichTextEditor.tsx`
- `client/src/components/admin/PexelsPanel.tsx`
- `shared/schema.ts`
