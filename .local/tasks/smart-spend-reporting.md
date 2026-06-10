# Smart rapportering fra kanaler uten API

## What & Why
Facebook, Google og TikTok har synkroniserings-jobber som allerede kjører (meta-ads.ts, google-ads.ts), men når API-tilkoblinger feiler eller mangler, har admin ingen enkel måte å registrere tall. Det nåværende AddSpendForm krever manuell inntasting av individuelle datapunkter. En smartere løsning lar admin lime inn tall fra annonseplattformer, laste opp skjermbilder som leses av AI, og får påminnelser om å rapportere.

## Done looks like
- Forbedret rapporteringsskjema med tre inngangsmetoder:
  1. Manuelt skjema (eksisterende, forbedret med raskere bulk-inntasting per kampanje per uke)
  2. Lim-inn-modus: Admin kopierer en tabell fra Facebook/Google Ads Manager og limer inn → systemet parser kolonner automatisk (campaign, impressions, clicks, spend, conversions)
  3. Skjermbilde-modus: Admin laster opp screenshot fra annonseplattform → AI (GPT-4o vision) leser tallene og foreslår verdier → admin bekrefter
- Ukentlig påminnelse via admin-varsel: "Rapportér ukesdata for Facebook/Google" hvis ingen data er registrert siste 7 dager
- Dashboard-indikator som viser "sist oppdatert" per plattform med farge (grønn = fersk, gul = 3+ dager, rød = 7+ dager)
- Estimering av manglende dager: Hvis admin rapporterer mandager og fredager, interpolerer systemet mellomliggende dager

## Out of scope
- Nye API-integrasjoner mot Facebook/Google/TikTok (eksisterer allerede, dette er fallback)
- Automatisk OCR uten AI (bruker GPT-4o vision)

## Tasks
1. **Lim-inn-parser** — Ny backend-service som tar rå tekst (kopiert fra tabell i annonseplattform), oppdager kolonner via heuristikk og regex, og returnerer strukturerte rader med campaign, impressions, clicks, spend, conversions. Støtt tab-separert, komma-separert, og norsk tallformat.

2. **Skjermbilde-lesing via AI vision** — Ny endpoint som tar imot bilde (screenshot fra annonseplattform), sender til GPT-4o med vision, og ber om å ekstrahere campaign-navn, impressions, clicks, spend og conversions. Returnerer forslag som admin kan redigere og bekrefte.

3. **Bulk-inntasting UI** — Nytt panel i MarketingTab som støtter alle tre inngangsmetoder (manuelt, lim inn, skjermbilde). For lim-inn og skjermbilde: vis foreslåtte verdier i redigerbar tabell → admin bekrefter → data lagres som ad_spend.

4. **Påminnelsessystem** — Sjekk ved daglig scheduler om noen plattformer mangler data siste 7 dager. Send admin-varsel via eksisterende notification-system. Vis "sist oppdatert" per plattform i MarketingTab-headeren.

5. **Datainterpollering** — Enkel funksjon som estimerer daglige verdier mellom to rapporterte datapunkter (lineær fordeling). Markerer estimerte verdier tydelig som "estimert" i UI.

## Relevant files
- `client/src/components/admin/MarketingTab-sections.tsx`
- `server/routes/marketing-admin.ts`
- `server/scheduler/marketing-jobs.ts`
- `server/meta-ads.ts`
- `server/google-ads.ts`
- `server/notifications.ts`
- `shared/schema/marketing.ts`
