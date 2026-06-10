# Koblinger-hub migrert til ekte data

## What & Why
Migrer hele Koblinger-huben (grønn accent `#10B981`) fra hardkodet mock til ekte data.
Denne huben handler om integrasjons-status, sync-helse og webhook-administrasjon — den
må vise sannheten om hvilke kilder som faktisk er koblet og synker, ikke en
hardkodet liste.

## Done looks like
- **KoblingerHub (oversikt)** drevet av:
  - `/api/admin/integrations/stats` (fra N1) — antall kilder per status (live/ok/warn/
    down), sync-feil siste 24t, webhooks aktive.
  - Liste over alle koblede kilder fra eksisterende integrasjon-tabell, med ekte
    status-badge (grønn/gul/rød) basert på siste sync-resultat.
- **Kilder-sider**:
  - Butikker — listing av koblede butikker (Shopify/WooCommerce) med ordre-volum siste
    24t hentet fra ordre-tabellen.
  - Landingssider — listing fra campaign-pages.
  - Kanaler — Meta Ads, Google Ads, TikTok, Klaviyo, Resend, Twilio status (drevet av
    integrations-stats + ev. test-ping mot hver tjeneste).
  - CSV-import — historikk over imports (last 50, fra import-log-tabell hvis finnes;
    ellers tom liste med disclaimer).
- **Teknisk-sider**:
  - Webhooks — listing av alle registrerte webhooks med siste-trigger-tid.
  - ApiNokler — listing av API-nøkler (maskerte) med siste-bruk.
  - Sporings-snippets — viser tracking-konfig fra `tracking.ts`.
- **Drift-sider**:
  - Sync-logg — paginert log fra communication-log eller dedikert sync-log-tabell.
  - Feilrapport — feilede syncer + integration-feil siste 7d.
- For hver kilde: tydelig disclaimer hvis kobling ikke er aktivert (i stedet for falske
  "alt grønt"-tall).
- Strikt fail-loud, a11y-mønster, kun tillatt Unicode + bokmål, grønn accent bevart.

## Out of scope
- Endelig flytting til hovedappen (N7).
- Bygging av nye OAuth-flyter eller koblinger (kun visning av status).
- Webhook-retry-logikk (kun visning av eksisterende).

## Steps
1. **Migrer KoblingerHub-oversikt** — bytt mock med integrations-stats + ekte
   kilde-listing.
2. **Migrer Kilder-sider** — Butikker, Landingssider, Kanaler, CSV-import.
3. **Migrer Teknisk-sider** — Webhooks, ApiNokler, Sporings-snippets.
4. **Migrer Drift-sider** — Sync-logg, Feilrapport.
5. **Verifisér** — bekreft at alle kilde-status-badges reflekterer ekte status, og at
   ikke-aktiverte koblinger viser tydelig disclaimer i stedet for grønne tall.

## Relevant files
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KoblingerHub.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/ApiNokler.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/DomenerLokaler.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KildeDetalj.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Feilrapport.tsx`
- `artifacts/mockup-sandbox/src/hooks/useAdminApi.ts`
- `server/routes/intelligence.ts`
- `server/routes/communication-log.ts`
- `server/routes/tracking.ts`
- `shared/schema.ts`
