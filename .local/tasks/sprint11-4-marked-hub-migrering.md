# Marked-hub migrert til ekte data

## What & Why
Migrer hele Markedsføring-huben (rosa accent `#EC4899`) fra hardkodet mock til ekte
data. Backend har omfattende kampanje-, annonse-, attribusjons- og e-post-flyt-
endepunkter — denne tasken kobler dem til Marked-hubens sider i sandkassen.

## Done looks like
- **MarkedsPlassen (Marked-hub-dashboard)** drevet av:
  - `/api/admin/marketing/stats` (fra N1) — aktive kampanjer, total spend 30d, ROAS,
    åpne annonser.
  - Top-kampanjer fra `campaign-hub` listing.
  - Kanal-split fra `/api/analytics/channel-split`.
- **Strategi-sider**:
  - Attribusjon — fra `analytics.ts` attribution-data.
  - Rapporter — listing fra `reports.ts`.
- **Aktive sider**:
  - Kampanjer — `/api/campaigns?admin=1` med filter (aktiv/pausert/utløpt).
  - KampanjeDetalj + KampanjeWizard — last enkel kampanje + create-form mot
    eksisterende endepunkt.
  - Annonser — `/api/ads` admin-listing.
  - Malgrupper — målgrupper-listing (hvis finnes; ellers disclaimer).
  - AdCreativeStudio — listing av creatives fra `creative-studio.ts`.
  - Markedsføringskalender — kombinert view av kampanjer + content-plans tidslinje.
- **Kanaler**:
  - EpostFlows + EpostFlowBygger — `/api/email-templates` + flow-listing.
  - SmsFlows — SMS-flow-listing (best-effort med disclaimer hvis ikke aktivert).
  - MalBibliotek (i Marked-konteksten) — ad-templates/email-templates.
- Strikt fail-loud, a11y-mønster, kun tillatt Unicode + bokmål, rosa accent bevart.

## Out of scope
- Endelig flytting til hovedappen (N7).
- Nye kampanje-typer eller annonse-formater.
- Automatisk syncing fra Meta/Google Ads (allerede dekket av eksisterende ad-tracking).

## Steps
1. **Migrer MarkedsPlassen-dashboard** — bytt mock-data med marketing-stats + top-
   kampanjer + kanal-split.
2. **Migrer Strategi + Aktive sider** — Attribusjon, Rapporter, Kampanjer (+ Detalj +
   Wizard), Annonser, Malgrupper, AdCreativeStudio, Markedsføringskalender.
3. **Migrer Kanaler-sider** — EpostFlows, EpostFlowBygger, SmsFlows, MalBibliotek.
4. **Verifisér** — gå gjennom alle Marked-sidene, bekreft at ROAS/spend-tall ikke er
   hardkodede, og at AI-insights gates på `isSuccess`.

## Relevant files
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MarkedsPlassen.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Attribusjon.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KampanjeDetalj.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KampanjeWizard.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Annonser.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Malgrupper.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AdCreativeStudio.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/EpostFlows.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/EpostFlowBygger.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MalBibliotek.tsx`
- `artifacts/mockup-sandbox/src/hooks/useAdminApi.ts`
- `server/routes/campaign-hub.ts`
- `server/routes/ads.ts`
- `server/routes/marketing-center.ts`
- `server/routes/email-templates.ts`
- `server/routes/analytics.ts`
