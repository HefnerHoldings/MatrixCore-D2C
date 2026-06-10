# Partner Portal

> Status: **Multi-tenant (Task #703).** Én generisk Vite-app som server
> _alle_ partnere/fronter. Tenant utledes runtime fra URL — ingen ny
> build, ingen ny deploy pr. partner.

Tidligere lå Ditt Selskap Ads Portal som en hardkodet kopi i
`artifacts/portal-vita-pura-ads/`. Hver ny partner krevde ny mappe, ny
build og ny deploy. Nå er det én bundle — ny partner = DNS + en `front`-
rad i admin.

## Hva ligger her

```
artifacts/portal/
├── package.json              # @matrixcore/portal
├── vite.config.ts            # bygger til ../../dist/portal
├── tsconfig.json
├── index.html
└── src/
    ├── main.tsx              # QueryClientProvider + App
    ├── App.tsx               # wouter-router (alt rendrer PartnerPortal)
    ├── PartnerPortal.tsx     # shell: login + sidebar + section-switch
    ├── index.css             # tailwind base + portal-CSS-variabler
    ├── lib/
    │   ├── queryClient.ts    # tenant-aware fetch (sender x-front-slug)
    │   ├── tenant.ts         # tenant-resolver (subdomene/sti/query)
    │   └── theme.ts          # useTheme() — henter farger/logo/navn runtime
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

## Hvordan tenant utledes

Ved appstart leser `lib/tenant.ts` URL-en i denne rekkefølgen:

1. `?tenant=<slug>` (eller `?front=<slug>`) — query-parameter. Brukes for
   testing, dev og delbare lenker.
2. `/t/<slug>/...` — sti-prefiks. Brukes hvis én subdomene-deploy skal
   serve flere partnere. Wouter-routeren får automatisk `base=/t/<slug>`.
3. **Subdomene** — det vanlige produksjonsmønsteret: hver partner har sin
   egen subdomene (f.eks. `vita-pura.partner.matrixcore.no`). Slug-en
   leses som første del av hostname.
4. Hvis ingen av delene matcher, lar vi server-API-et bestemme via
   Host-header (default-front fra `system_settings`).

Resultat-slug-en sendes som `x-front-slug`-header på alle API-kall slik
at admin-API-et kan returnere riktig branding/data uavhengig av Host.

## Branding-kilde

`useTheme()` (i `lib/theme.ts`) henter `/api/storefront/v1/theme` ved
første mount og setter CSS-variabler (`--portal-accent`,
`--portal-accent-hover` osv.) på `<html>`. Komponentene refererer kun
disse variablene — ingen partner-spesifikke fargekoder eller logo-stier
i bundlen.

Når admin endrer primærfarge eller logo i admin-shellet, ser neste
portal-load endringen — uten ny build.

## Onboarding av ny partner

To steg, ingen ny build, ingen kode-endring, ingen manuell DNS:

1. **Opprett front i admin.** Settings → Fronts → "Ny front". Sett:
   - `slug` (f.eks. `acme-foods`) — dette blir tenant-identifikatoren.
   - `name` — vises i sidebar og login (`{Name} Portal`).
   - `primaryColor` — accent-farge (hex, f.eks. `#FF6B35`).
   - `logoUrl` — URL til logo (transparent PNG/SVG, høyde ~64px).
   - `domain` (valgfri) — host-header som mapper til denne fronten på
     server-siden.

   `POST /api/admin/fronts` kaller automatisk DNS-leverandøren
   (Cloudflare eller Vercel — se under) og oppretter
   `<slug>.partner.matrixcore.no` som CNAME mot vår portal-host.
   Recorden er aktiv innen 1-2 minutter (DNS-propagering); selve
   API-kallet tar ~1s. Resultatet lagres i
   `front.provisioningProgress.dns_subdomain.data` og fqdn legges også
   som host-alias på fronten.
2. **Opprett partner-bruker.** Settings → Partners → "Ny partner".
   Knytt brukeren til kampanjene den skal se. (Partner-API-et er allerede
   tenant-aware — alt henger på `req.session.partnerId`.)

Send innloggings-URL (`https://<slug>.partner.matrixcore.no`) +
e-post/passord til partneren. Ferdig — fra ~5 min manuelt arbeid til
<30 sek.

### Alternative URL-mønstre

Subdomenet er det vanlige produksjonsmønsteret, men portalen støtter
også:

- **Egen partner-subdomene** — peker f.eks. `partner.acmefoods.no` på
  portal-deploymenten via DNS hos kunden selv. (Manuelt steg utenfor
  vår automatikk.)
- **Sti-prefiks** — send partneren til `/t/acme-foods/` på den
  eksisterende portal-URL-en. Wouter-router-base settes automatisk.
- **Query-parameter** — for dev/preview, bruk `?tenant=acme-foods`.

### DNS-automatikk (Task #709)

Auto-opprettelse skjer i `server/services/dns-provisioner.ts`. Hvilken
leverandør som brukes velges via env:

| Env                      | Verdi                                 |
| ------------------------ | ------------------------------------- |
| `DNS_PROVIDER`           | `cloudflare`, `vercel` eller `noop`   |
| `PARTNER_SUBDOMAIN_BASE` | default: `partner.matrixcore.no`      |
| `PARTNER_SUBDOMAIN_TARGET` | default: arver `FRONT_TARGET_CNAME` |
| `CLOUDFLARE_API_TOKEN`   | API-token med `DNS:Edit` på sonen     |
| `CLOUDFLARE_ZONE_ID`     | Zone-ID for partner-basisdomenet      |
| `VERCEL_API_TOKEN`       | personal/team token med project-write |
| `VERCEL_PROJECT_ID`      | portal-prosjektet                     |
| `VERCEL_TEAM_ID`         | (valgfri) team-slug                   |

Når `DNS_PROVIDER=noop` (eller kreds mangler) hopper vi bare over
DNS-kallet og lar admin sette opp CNAME-en manuelt — det går ikke ut
over front-opprettelsen. Re-trigging gjøres med
`POST /api/admin/fronts/:id/dns-provision`.

Status-endepunkt for admin-UI:
`GET /api/admin/fronts/dns-provisioner/status` returnerer
`{ provider, configured, sampleFqdn }`.

## Cookie-/sesjonshåndtering

Sesjons-cookien (`__Host-sid` i prod, `sid` i dev) er host-only — det
betyr at hver portal-subdomene får sin _egen_ cookie og ikke kolliderer
med andre tenants. Det betyr også at brukere må logge inn på hver
subdomene separat, hvilket er ønskelig isolasjon.

API-kall sendes med `credentials: "include"`, og fordi `/api/*` proxies
til admin via samme origin (Vite-proxy i dev, ingress-regel i prod), er
cookien same-site på alle kall.

## Hvorfor egen app

Ad-partnere er en _ekstern_ brukergruppe — ikke intern admin-staff.
Portalen lever på egen subdomene, deployes uavhengig av admin, og deler
ingen Vite-config eller bundle med admin-shellet. Eneste broen er
`/api/partner/*` og `/api/storefront/v1/theme`.

Mønsteret følger `artifacts/storefront-royal-tan/` (Task #528) og
`artifacts/storefront-template/` (Task #487).

## Dev

```bash
cd artifacts/portal && npm run dev
```

Vite kjører på port `5182`. `/api/*`-kall proxies til
`http://localhost:5000` (admin-serveren). Sett `VITE_API_TARGET` for å
peke et annet sted.

For å teste en bestemt tenant lokalt: `http://localhost:5182/?tenant=vita-pura`.

## Build

`npm run build` i repo-roten kjører `script/build.ts` som bygger
admin-, royal-tan- og portal-artefaktene parallelt. Output havner i
`dist/portal/`.

## API-kontrakt

Portalen bruker disse endepunktene fra admin-serveren:

- `GET  /api/storefront/v1/theme` — branding (logo, farge, fonter).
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

Alle kall sendes med `x-front-slug`-header når portalen kjører på en
subdomene/sti/query som ikke er default-fronten.
