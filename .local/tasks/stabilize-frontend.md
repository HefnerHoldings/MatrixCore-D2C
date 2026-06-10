# Frontend-stabilisering og opprydding

## What & Why
Full teknisk stabilisering av frontend: oppdeling av store admin-komponenter, forbedret feilhåndtering med granulære error boundaries, fjerne `any`-typer, og sikre konsistent UI-oppførsel. 25+ admin-komponenter er over 750 linjer, og mange mangler proper loading states, tomtilstander og feilmeldinger.

### Kritiske filer å dele opp
- `client/src/pages/admin/ArticleStudio.tsx` (1976 linjer) — state, utils, SEO, metadata, AI alt i én fil
- `client/src/components/admin/ContentPlanTab.tsx` (1702 linjer) — 3 sub-tabs, interfaces, formatters
- `client/src/components/admin/ProductionWizard.tsx` (1625 linjer) — multi-step wizard
- `client/src/components/admin/AudiencesTab.tsx` (1560 linjer) — 20+ `any`-typer
- `client/src/components/admin/FraudTab.tsx` (1467 linjer) — datatavler og scoring
- `client/src/components/admin/InnholdTab.tsx` (1450 linjer)
- `client/src/components/admin/AdCreativeStudioTab.tsx` (1428 linjer)
- `client/src/components/admin/ContentSettingsTab.tsx` (1420 linjer)
- `client/src/components/admin/ContentAnalyticsTab.tsx` (1387 linjer)
- `client/src/components/admin/AdPlatformSection.tsx` (1334 linjer)
- `client/src/components/admin/CampaignAnalysisTab.tsx` (1303 linjer)
- `client/src/components/admin/KreativtVerkstedTab.tsx` (1275 linjer)
- `client/src/components/admin/MarketingTab.tsx` (1207 linjer)
- `client/src/components/admin/AdsManagerTab.tsx` (1142 linjer)
- `client/src/pages/portal/PortalApp.tsx` (1133 linjer)
- `client/src/pages/landing/FilmPage.tsx` (1053 linjer)
- `client/src/components/admin/AdsPartnersSeksjon.tsx` (1068 linjer)

### Feilhåndtering
- Legg til granulære error boundaries rundt individuelle dashboard-widgets og admin-seksjoner, så én krasjet widget ikke tar ned hele admin-panelet
- Forbedre loading states — alle API-avhengige seksjoner skal ha skeleton-loaders
- Forbedre tomtilstander — tydelige meldinger når det ikke finnes data
- Forbedre feilmeldinger — brukerforståelige feilmeldinger på norsk

### Type-sikkerhet
- Fjern alle `any`-typer i admin-komponenter (spesielt AudiencesTab, InnholdSeksjon, GlobalSearch, ReportBuilder)
- Type alle `useQuery`/`useMutation` med generics
- Type alle event handlers og callback-props
- Bruk shared interfaces fra `@shared/schema` konsekvent

### Oppsplittingsstrategi
For store komponenter:
- Bryt ut sub-tabs/seksjoner til egne filer
- Bryt ut hooks (data-fetching, state-logikk) til egne hooks
- Bryt ut utility-funksjoner (formatters, parsers) til egne utils-filer
- Bryt ut typer/interfaces til egne types-filer
- Bryt ut gjenbrukbare UI-elementer (KPI-kort, filtre, tabeller) til shared components

## Done looks like
- Ingen frontend-filer over 600 linjer
- Granulære error boundaries i admin-dashboard og seksjoner
- Konsistente loading states og tomtilstander overalt
- Null `any`-typer i admin-komponenter
- Appen fungerer identisk som før, bare bedre strukturert
- Ingen console errors eller warnings

## Out of scope
- Backend-endringer (dekkes av egen oppgave)
- Ny funksjonalitet
- Designendringer

## Tasks
1. **Del opp store admin-komponenter (gruppe 1)** — ArticleStudio, ContentPlanTab, ProductionWizard, AudiencesTab — bryt ut sub-tabs, hooks, utils og typer til egne filer.

2. **Del opp store admin-komponenter (gruppe 2)** — FraudTab, InnholdTab, AdCreativeStudioTab, ContentSettingsTab, ContentAnalyticsTab — bryt ut sub-tabs, hooks, utils og typer til egne filer.

3. **Del opp store admin-komponenter (gruppe 3)** — AdPlatformSection, CampaignAnalysisTab, KreativtVerkstedTab, MarketingTab, AdsManagerTab, AdsPartnersSeksjon — bryt ut sub-tabs, hooks, utils og typer til egne filer.

4. **Del opp store sider** — PortalApp.tsx, FilmPage.tsx, support.tsx — bryt ut seksjoner til egne komponenter.

5. **Error boundaries og loading states** — Legg til granulære error boundaries i admin. Konsistente skeleton-loaders. Tomtilstander med norske meldinger. Feilmeldinger på norsk.

6. **Fjern any-typer i frontend** — Type alle useQuery/useMutation, event handlers, props og API-responser. Bruk shared interfaces.

## Relevant files
- `client/src/pages/admin/ArticleStudio.tsx`
- `client/src/components/admin/ContentPlanTab.tsx`
- `client/src/components/admin/ProductionWizard.tsx`
- `client/src/components/admin/AudiencesTab.tsx`
- `client/src/components/admin/FraudTab.tsx`
- `client/src/components/admin/InnholdTab.tsx`
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `client/src/components/admin/ContentSettingsTab.tsx`
- `client/src/components/admin/ContentAnalyticsTab.tsx`
- `client/src/components/admin/AdPlatformSection.tsx`
- `client/src/components/admin/CampaignAnalysisTab.tsx`
- `client/src/components/admin/KreativtVerkstedTab.tsx`
- `client/src/components/admin/MarketingTab.tsx`
- `client/src/components/admin/AdsManagerTab.tsx`
- `client/src/components/admin/AdsPartnersSeksjon.tsx`
- `client/src/pages/portal/PortalApp.tsx`
- `client/src/pages/landing/FilmPage.tsx`
- `client/src/App.tsx:78-111`
