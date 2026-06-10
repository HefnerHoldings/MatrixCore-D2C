# Lansering-klar sjekkliste

## What & Why
Vi har ingen sentral plass i admin der man ser om prod er klar: kritiske
secrets, webhook-hemmeligheter, push-sertifikater, RLS-status, CORS-
liste, og deploy-config (CACHE_TRANSPORT). I dag må man lese
`replit.md` og gjette. Vi trenger både et fail-fast boot-check og en
admin-side som viser status i sanntid.

## Done looks like
- En ny admin-side under MatrixCore som viser hver prod-krav-rad med
  status grønn/gul/rød, kort forklaring og link til hvor man fikser.
- Sjekken dekker: POSTGRES_URL, CACHE_TRANSPORT (deploy + runtime),
  RESEND_API_KEY + RESEND_WEBHOOK_SECRET, STRIPE/KLARNA-webhook-
  hemmeligheter, STOREFRONT_ALLOWED_ORIGINS innhold, ANTHROPIC + OPENAI,
  RLS_ENFORCED, push (FCM/APNS/web-push) per tenant, ADMIN_PASSWORD
  ulik default.
- Boot-tid: prosessen logger en oppsummering ved oppstart med rødt
  flagg på kritiske mangler (men starter fortsatt — fail-loud, ikke
  fail-fast, for å bevare degraderings-mønsteret).
- Sjekklisten kan filtreres på "kun blokkere" og eksporteres som
  Markdown for go-live-møte.

## Out of scope
- Faktisk å sette secrets fra UI (det skjer fortsatt i Replit-env-pane).
- Mobil-app-publisering — eget spor (#3087).

## Steps
1. **Backend-sjekk-tjeneste** — Samle alle prod-krav i én tjeneste som
   returnerer status pr. rad (status, alvorlighet, hint, doc-link).
2. **Boot-logg** — Kall tjenesten ved oppstart og logg oppsummering
   med fargekoder; ingen krasj selv om kritiske mangler.
3. **Admin-side** — Ny side `lansering-sjekk` under matrixcore med
   tabell, filter, refresh-knapp og Markdown-eksport.
4. **Nav-registrering** — Lenke i sidebar under Drift-seksjonen.

## Relevant files
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/shared/_shell.tsx`
- `server/index.ts`
- `server/routes/admin-modules.ts`
- `replit.md`
