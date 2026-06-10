# Rydd opp Markedsføring → Innsikt + 1-items-seksjoner

## What & Why
Markedsføring-huben har en "Innsikt"-seksjon med 5 sider, alle på legacy `/admin/p/...`-ruter, som naturlig grupperer i to undersøkelsesarbeidsflater. I tillegg har "Live" og "Partner" bare én item hver — egen seksjon for én item er overkill.

## Done looks like
- "Tilfredshet 2026" og "Tilfredshets-rapport" er slått sammen til én "Tilfredshet"-side med to faner (Oppsett / Rapport).
- "Undersøkelser" + "Undersøkelses-status" + "Godkjennings-kø" er slått sammen til én "Undersøkelser"-side med tre faner.
- "Live"-seksjonen og "Partner"-seksjonen er slått sammen til én "Partner & Live"-seksjon med "Affiliates" og "Live-shopping" som menyvalg.
- "Innsikt"-seksjonen inneholder etter ryddingen kun 2 menyvalg ("Tilfredshet", "Undersøkelser") i stedet for 5.
- Alle gamle ruter fungerer fortsatt (redirect til ny fane-rute).

## Out of scope
- Endringer i funksjonaliteten på sidene — kun navigasjon og innpakning.
- Andre huber.
- Endre noe på de andre seksjonene i Markedsføring-huben (Oversikt, Kampanjer, Meldinger) — disse beholdes som de er.

## Steps
1. **Bygg Tilfredshet-side** — én side med to faner (Oppsett / Rapport) som wrapper de to eksisterende komponentene. Bruk fane-wrapper fra MatrixCore-rydde-oppgaven (avhengighet).
2. **Bygg Undersøkelser-side** — én side med tre faner (Undersøkelser / Status / Godkjennings-kø).
3. **Slå sammen Live + Partner** — én seksjon "Partner & Live" med to menyvalg.
4. **Oppdater nav-config** — fjern de 5 gamle menyvalgene under Innsikt + Live + Partner, behold redirects.
5. **Verifiser** — alle eksisterende lenker fungerer.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/navBridge.ts`
