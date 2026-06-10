# TikTok Ads — publiserings-adapter

## What & Why
Meta og Google Ads har ekte adaptere (`server/services/ad-platforms/meta-publisher.ts`, `google-publisher.ts`) som publiserer kampanjer via offisielle API-er. TikTok mangler helt — kampanje-publisering støtter ikke TikTok i dag, selv om UI-en lar admin velge det som kanal i flere flyter.

## Done looks like
- `server/services/ad-platforms/tiktok-publisher.ts` opprettet etter samme mønster som Meta/Google: opprette campaign + adgroup + ad, status-poll, pause/resume, hente performance-snapshot.
- TikTok Marketing API v1.3 (eller nyeste stable) brukes med ekte OAuth-token.
- Annonse-creative (video + caption + CTA) bygges fra MatrixCORE creative-studio og lastes opp.
- Konvertering-tracking via TikTok Pixel + Events API speiles på samme måte som Meta CAPI (purchase_pixel + purchase_capi).
- Pricing-rules-validering (Fase 3 av Lønnsomhetsmotor) kjøres før publisering — `block` stopper.
- Stub-modus aktiveres når `TIKTOK_ACCESS_TOKEN` mangler.

## Out of scope
- TikTok Shop / live shopping (egen modul finnes allerede for live)
- Auto-bidding-strategier (manuell bid i denne tasken)

## Steps
1. **OAuth + secrets** — Be om `TIKTOK_APP_ID`, `TIKTOK_SECRET`, `TIKTOK_ACCESS_TOKEN` via environment-secrets. Token-refresh-flyt.
2. **Publisher-adapter** — `tiktok-publisher.ts` med `createCampaign`, `createAdGroup`, `createAd`, `pauseAd`, `resumeAd`, `fetchInsights`. Map MatrixCORE creative + targeting til TikTok sitt format.
3. **Creative-upload** — Last opp video/bilde via `/file/video/upload` og `/file/image/upload`, hent `video_id` til ad-creative.
4. **Konvertering-tracking** — Pixel-snippet i storefront + Events API serverside for purchase. Samme spesifikke kinds (`purchase_pixel`, `purchase_capi`) som Meta.
5. **Performance-snapshot** — Nattlig job henter spend/impressions/clicks/conversions per ad og lagrer i `ad_performance_snapshots`.
6. **Integrer i kampanje-publiseringsflyt** — TikTok blir tredje option ved siden av Meta/Google. Pricing-rules-validering kjøres først.
7. **Admin-UI** — Tilkoblings-status, siste publisering, feilrate. Knytt til Ads-Manager-tab.
8. **Tester** — Mock TikTok-server (msw) for publisering + insights-flyt.
9. **Dokumentasjon** — `docs/architecture/ad-platforms-tiktok.md` + gotcha i `replit.md`.

## Relevant files
- `server/services/ad-platforms/meta-publisher.ts`
- `server/services/ad-platforms/google-publisher.ts`
- `server/services/ads-creative-service.ts`
- `server/services/creative-studio.ts`
- `server/scheduler/`
- `client/src/components/admin/AdsManagerTab-builder.tsx`
- `replit.md`
