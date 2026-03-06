# Public Site

All public-facing pages including home, blog, articles, order flow, support, legal pages, and landing pages. Features a dark/gold design system with DM Sans + Playfair Display fonts, video backgrounds, and exit-intent chat. Includes all image and video assets.

## Depends On

- Core (database, storage, auth, UI components)

## Files Included

### Client — Pages

- `client/src/pages/home.tsx` — Homepage
- `client/src/pages/blogg.tsx` — Blog listing page
- `client/src/pages/article.tsx` — Article detail page
- `client/src/pages/artikkel.tsx` — Article page (Norwegian route)
- `client/src/pages/category.tsx` — Category page
- `client/src/pages/kategori.tsx` — Category page (Norwegian route)
- `client/src/pages/bestill.tsx` — Order/checkout page
- `client/src/pages/takk.tsx` — Thank you / order confirmation page
- `client/src/pages/support.tsx` — Support page
- `client/src/pages/vilkar.tsx` — Terms and conditions page
- `client/src/pages/integritetspolicy.tsx` — Privacy policy page
- `client/src/pages/angrerett-retur.tsx` — Return policy page
- `client/src/pages/virkestoffer.tsx` — Ingredients page
- `client/src/pages/teknologi.tsx` — Technology page
- `client/src/pages/slik-fungerer-det.tsx` — How it works page
- `client/src/pages/maksimal-opptak.tsx` — Maximum absorption page
- `client/src/pages/historier.tsx` — Customer stories listing
- `client/src/pages/stories.tsx` — Stories page
- `client/src/pages/story-lene.tsx` — Individual customer story
- `client/src/pages/case-study.tsx` — Case study page
- `client/src/pages/retarget.tsx` — Retargeting landing page
- `client/src/pages/logos.tsx` — Logo assets page
- `client/src/pages/not-found.tsx` — 404 page

### Client — Landing Pages

- `client/src/pages/landing/NaturligGlodPage.tsx` — "Natural Glow" landing page
- `client/src/pages/landing/SolklarPage.tsx` — "Sun Ready" landing page
- `client/src/pages/landing/TilbudPage.tsx` — Offer/deal landing page
- `client/src/pages/landing/VitenskapPage.tsx` — Science landing page

### Client — Landing Components

- `client/src/components/landing/Benefits.tsx` — Benefits section
- `client/src/components/landing/BuyModal.tsx` — Purchase modal
- `client/src/components/landing/ComparisonTable.tsx` — Product comparison table
- `client/src/components/landing/ComplianceBlock.tsx` — Regulatory compliance block
- `client/src/components/landing/DailyRoutineCTA.tsx` — Daily routine call-to-action
- `client/src/components/landing/FAQ.tsx` — FAQ section
- `client/src/components/landing/FeatureSpotlight.tsx` — Feature spotlight section
- `client/src/components/landing/Footer.tsx` — Site footer
- `client/src/components/landing/Header.tsx` — Site header/navigation
- `client/src/components/landing/Hero.tsx` — Hero section with video background
- `client/src/components/landing/HowItWorks.tsx` — How it works section
- `client/src/components/landing/ImageCTA.tsx` — Image-based call-to-action
- `client/src/components/landing/IngredientsPanel.tsx` — Ingredients detail panel
- `client/src/components/landing/LifestyleCTA.tsx` — Lifestyle call-to-action
- `client/src/components/landing/OrderSection.tsx` — Order section
- `client/src/components/landing/Reviews.tsx` — Reviews section
- `client/src/components/landing/RoutineSpotlight.tsx` — Routine spotlight section
- `client/src/components/landing/StickyCTA.tsx` — Sticky call-to-action bar
- `client/src/components/landing/TabletShowcase.tsx` — Tablet/product showcase
- `client/src/components/landing/TrustBar.tsx` — Trust indicators bar
- `client/src/components/landing/TrustTransition.tsx` — Trust transition section

### Client — Other Components

- `client/src/components/ExitIntentChat.tsx` — Exit-intent triggered chat widget

### Client — Assets

#### Images (`client/src/assets/images/`)
- `bio-enhancers-hero.png`
- `black-carrot.png`
- `eu-quality-lab.png`
- `gold-source.png`
- `kolinbitartrat.png`
- `lecithin.png`
- `newsletter-bg.png`
- `piperin.png`

#### Videos (`client/src/assets/videos/`)
- `beach-club-chatting.mp4`
- `beach-club-hero.mp4`
- `beach-club-pool.mp4`
- `beach-club-sunbathing.mp4`
- `support-hero-1.mp4`
- `support-hero-2.mp4`
- `support-hero-3.mp4`
- `support-hero-4.mp4`

#### Quality Videos (`client/src/assets/generated_videos/quality/`)
- `eu_lab_sequence_1.mp4`
- `eu_lab_sequence_2.mp4`
- `eu_lab_sequence_3.mp4`
- `eu_lab_sequence_4.mp4`

## Environment Variables

| Variable | Description |
|----------|-------------|
| — | No additional environment variables required. Uses Core configuration. |

## Setup

1. Ensure the Core module is installed and configured.
2. Copy all client files (pages, components, assets) into `client/src/`.
3. Register all public page routes in `client/src/App.tsx`.
4. Ensure the fonts are loaded:
   - **DM Sans** — Primary body font
   - **Playfair Display** — Heading/accent font
5. The dark/gold design system is defined in `client/src/index.css` (from Core module).

## Features

- Complete public-facing website with 23+ pages
- Dark/gold design system with luxury aesthetic
- DM Sans + Playfair Display typography
- Video background hero sections
- 4 specialized landing pages (Natural Glow, Sun Ready, Offers, Science)
- Full order flow: product view → checkout → thank you
- Blog with article listing, category pages, and individual article views
- Customer stories and case studies
- Ingredients detail page with bio-enhancer information
- Technology and science explanation pages
- Legal pages: terms, privacy policy, return policy
- Exit-intent chat widget for visitor retention
- Sticky CTA bar for persistent conversion opportunities
- Trust indicators and compliance blocks
- FAQ sections
- Product comparison table
- Responsive design with mobile optimization
- 8 product/lifestyle images and 12 video assets
- Retargeting landing page for returning visitors
