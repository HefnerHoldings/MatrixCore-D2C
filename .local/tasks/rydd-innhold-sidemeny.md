# Rydd opp Innhold & SEO-sidemeny

## What & Why
Innhold-huben har to filter-baserte sider ("Generering-kø" og "Til review") som er samme side med ulike filter — de bør være faner. I tillegg er det tre seksjoner med kun 1 menyvalg hver ("Personvern", "Oversettelser", "Innstillinger") som bare lager visuell støy. "Blokk-bibliotek" og "Blokk-galleri" høres ut som duplikater og bør verifiseres.

## Done looks like
- "Generering-kø" og "Til review" er én side med to faner (Kø / Review) i stedet for to sidemeny-valg.
- "Personvern", "Oversettelser" og "Innstillinger" er slått sammen til én seksjon ("Innstillinger") med 4 menyvalg: Cookie-banner, Språk-tekster, Signifikans-terskler, LP-dag-retention.
- "Blokk-bibliotek" og "Blokk-galleri" er enten slått sammen til én side med faner (om de er ulike), eller den ene er fjernet (om de er duplikater) — verifiseres i steg 1.
- Alle gamle ruter fungerer fortsatt (redirect til ny rute der det er aktuelt).

## Out of scope
- Endringer i funksjonaliteten på sidene — kun navigasjon og innpakning.
- Andre huber.

## Steps
1. **Verifiser Blokk-bibliotek vs Blokk-galleri** — sjekk hva hver side faktisk gjør. Hvis duplikat, behold én og fjern den andre fra menyen. Hvis ulike, slå sammen til én side med faner.
2. **Slå sammen Generering-kø og Til review** — bygg én "Produksjon"-side med to faner som bevarer de eksisterende filter-tilstandene. Bruk fane-wrapper fra MatrixCore-rydde-oppgaven (avhengighet).
3. **Konsolider innstillinger-seksjoner** — samle Personvern + Oversettelser + Innstillinger til én "Innstillinger"-seksjon med 4 menyvalg.
4. **Oppdater nav-config** — fjern de gamle menyvalgene, behold redirects.
5. **Verifiser** — alle eksisterende lenker fungerer.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/navBridge.ts`
