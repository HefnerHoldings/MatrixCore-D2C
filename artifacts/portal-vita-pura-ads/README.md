# Vita Pura Ads Portal

> Status: **Flyttet ut av admin (Task #541).** Vita Pura Ads Portal — der
> ad-partnere logger inn for å se og bygge sine egne kampanjer — er nå en
> egen Vite-app under denne mappen. Den deler ingen Vite-config, ingen
> entry-point, ingen tailwind-konfig og ingen shadcn-komponenter med
> admin-shellet. Eneste broen er `/api/partner/*`-endepunktene på admin-
> serveren.

## Hva ligger her

```
artifacts/portal-vita-pura-ads/
├── package.json              # @matrixcore/portal-vita-pura-ads
├── vite.config.ts            # bygger til ../../dist/portal-vita-pura-ads
├── tsconfig.json
├── tailwind.config.js
├── postcss.config.js
├── index.html
└── src/
    ├── main.tsx              # QueryClientProvider + App
    ├── App.tsx               # wouter-router (alt rendrer PartnerPortal)
    ├── PartnerPortal.tsx     # shell: login + sidebar + section-switch
    ├── index.css             # tailwind base/components/utilities
    ├── lib/
    │   └── queryClient.ts    # egen QueryClient + apiRequest helper
    ├── components/
    │   └── AutopilotReport.tsx
    └── sections/
        ├── Oversikt.tsx
        ├── Kampanjer.tsx
        ├── CampaignPages.tsx
        ├── AdsBuilder.tsx
        ├── Assets.tsx
        ├── UrlBuilder.tsx
        ├── Rapporter.tsx
        ├── PerformanceAnalytics.tsx
        └── AiAnalyse.tsx
```

## Hvorfor egen app

Ad-partnere er en **ekstern brukergruppe** — ikke intern admin-staff. Å
ha portalen liggende inni admin-bundlen betød at partnere lastet ned
164 KB med ubrukte admin-komponenter, og at admin-deploys måtte rulles
hver gang vi endret noe i partner-UI-et. Nå deployes portalen
uavhengig på egen subdomene (planlagt: `partner.vitapura.no` /
`ads.vitapura.no`).

Mønsteret følger `artifacts/storefront-royal-tan/` (Task #528).

## Dev

```bash
# fra repo-roten:
npm --workspace artifacts/portal-vita-pura-ads run dev
```

Vite kjører på port `5182`. `/api/*`-kall proxies til
`http://localhost:5000` (admin-serveren). Sett `VITE_API_TARGET` for å
peke et annet sted.

## Build

`npm run build` i repo-roten kjører `script/build.ts` som bygger
admin-, royal-tan- og portal-artefaktene parallelt. Output havner i
`dist/portal-vita-pura-ads/`.

## API-kontrakt

Portalen bruker disse endepunktene fra admin-serveren:

- `GET  /api/partner/me` — sesjon
- `POST /api/partner/login`
- `POST /api/partner/logout`
- `GET  /api/partner/portal/campaigns`
- `GET  /api/partner/portal/campaigns/:id`
- `GET  /api/partner/portal/adsets/:id`
- `GET  /api/partner/portal/all-variants`
- `GET  /api/partner/portal/creative-assets`
- `GET  /api/partner/portal/variant-requests`
- `POST /api/partner/portal/variant-requests`
- `GET  /api/partner/portal/ai-analysis`
- `POST /api/partner/portal/variants`
- `GET  /api/partner/campaign-pages`
- `GET  /api/partner/autopilot`

CORS / cookie-domene må være satt opp slik at portalen kan dele sesjon
med admin-API-et på tvers av subdomener.
