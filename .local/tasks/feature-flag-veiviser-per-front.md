# Feature-flag-veiviser per front

## What & Why
12 storefront-funksjoner (loyalty, AI-anbefalinger, retur-portal, exit-intent-chat, CSAT m.fl.) er ferdig kodet, men er default av per front og må toggles én og én via API. Admin har ingen guidet flate som forklarer hva hver funksjon gjør, hva som kreves, og lar deg slå den på for en valgt nettbutikk på sekunder. Resultatet er at halvparten av allerede betalt funksjonalitet ligger ubrukt.

## Done looks like
- Et "Aktiver-veiviser"-panel ligger på siden Funksjoner per front.
- Hver av de 12 funksjonene vises som en kort kort-rad med beskrivelse fra `STOREFRONT_FEATURE_CATALOG`, av/på-bryter per valgt front, en "krever for å skru på"-tekst, og lenke til relevant innstillingsside (f.eks. CMP-editor for `cookie_banner`, plan-editor for `subscriptions`).
- Brukeren kan velge front i toppen, og bryterne synkroniserer mot `front_feature_flags`-tabellen via eksisterende endepunkter.
- Når en funksjon skrus på vises en bekreftelse + en testlenke som viser hvor på fronten brukeren kan se effekten.
- Når en funksjon skrus av kan admin valgfritt skrive en kunde-melding som vises på fronten i stedet for default-banneret (feltet `disabled_message` finnes allerede).

## Out of scope
- Endre selve katalogen av funksjoner.
- Bygge nye funksjoner — kun synliggjøre og toggle eksisterende.
- Nytt API — gjenbruk det som allerede er på plass.

## Steps
1. Utvid eksisterende side med en kort intro-blokk og en velg-front-selektor.
2. Render en kort-rad per katalog-entry med beskrivelse, status, av/på-bryter og "krever"-tekst.
3. Legg til kunde-melding-felt som lagres i `disabled_message` når en funksjon settes til av.
4. Legg på en liten "se på fronten"-lenke per funksjon som peker til riktig tema/innstillings-flate eller selve front-URL-en for fronten.

## Relevant files
- `client/src/pages/admin/_shell/FunksjonerPerFront.tsx`
- `server/routes/front-features-admin.ts`
- `shared/schema/fronts.ts:740-800`
