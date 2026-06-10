# Google Ads Direkte API — Fullstendig tilkobling

## What & Why
Direkte Google Ads API-integrasjon er allerede implementert i server/google-ads.ts med GAQL-spørringer og automatisk synkronisering, men den krever manuell konfigurering av Developer Token og Customer ID. OAuth-flyten for Google Ads finnes i marketing.ts men har aldri blitt testet live. Denne oppgaven gjør Google Ads-tilkoblingen like enkel som GSC — ett klikk for å koble, automatisk synkronisering av kampanjedata.

## Done looks like
- "Koble Google Ads"-knappen i Markedsføring-seksjonen starter en fullstendig OAuth-flyt
- Etter tilkobling vises en liste over alle Google Ads-kontoer (MCC), og admin velger riktig konto
- Kampanjedata (spend, klikk, visninger, konverteringer) synkroniseres automatisk 3 ganger daglig (07:00, 12:00, 19:00)
- Annonsedashboardet viser reelle Google Ads-data med ROAS, CPA og kostnadsfordeling per kampanje
- Manuell "Synk nå"-knapp for umiddelbar datahenting
- Webhook-metoden beholdes som fallback for kontoer uten direkte API-tilgang

## Out of scope
- Oppretting/redigering av kampanjer via API (kun lesing)
- Google Ads budsjettoptimalisering
- Automatisk budsjett-justering basert på ROAS

## Tasks
1. **Teste OAuth-flyten** — Validere at /api/auth/google-ads/authorize og callback fungerer med de nye credentials, og at tokens lagres korrekt.
2. **Konto-velger** — Etter OAuth, hente liste over tilgjengelige Google Ads-kontoer og la admin velge riktig Customer ID.
3. **Developer Token-håndtering** — Veilede admin gjennom å skaffe Developer Token fra Google Ads MCC, og lagre den som hemmelighet.
4. **Validere synkroniseringsflyt** — Teste at processAdSync i marketing-jobs.ts henter og lagrer kampanjedata korrekt med micros-til-kroner-konvertering.
5. **Dashboard-kobling** — Sikre at AdsManagerTab viser reelle Google Ads-data fra ad_spend-tabellen etter synkronisering.

## Relevant files
- `server/google-ads.ts`
- `server/routes/marketing.ts:850-1205`
- `server/scheduler/marketing-jobs.ts`
- `client/src/components/admin/AdsManagerTab.tsx`
- `shared/schema/system.ts`
