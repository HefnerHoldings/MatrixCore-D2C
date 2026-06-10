# Rydd opp Nettbutikk-sidemeny

## What & Why
Nettbutikk-huben har to typer rot: (1) dyptliggende verktøy ("Tomt-snart-prognose", "Re-bestillings-invitasjoner") som hører hjemme på sidene de gjelder, ikke som egne menyvalg under Service, og (2) en lang Økonomi-seksjon med 7 menyvalg som naturlig hører sammen som faner i én Økonomi-side.

## Done looks like
- "Tomt-snart-prognose" er fjernet fra sidemenyen og er nå en knapp/fane på Lager-siden.
- "Re-bestillings-invitasjoner" er fjernet fra sidemenyen og er nå en knapp/fane på Abonnementer-siden.
- "Service"-seksjonen i sidemenyen inneholder kun "Kundeservice-innboks" og "Returer".
- Økonomi-seksjonen er konsolidert: "Avstemming", "Tvister", "Inkasso", "MVA per land" og "Delbetaling og senere" er faner under én "Økonomi-detaljer"-side. "Fakturaer" og "Regnskap" forblir som egne sidemeny-valg (brukes ofte).
- Alle gamle ruter fungerer fortsatt (redirect til ny fane-rute), så bokmerker og lenker brytes ikke.

## Out of scope
- Endringer i funksjonaliteten på sidene som flyttes — kun navigasjon og innpakning.
- Andre huber.
- Re-design av Lager- eller Abonnementer-sidene utover å legge til en ny knapp/fane.

## Steps
1. **Flytt Tomt-snart-prognose til Lager** — legg den som en fane eller seksjonsknapp på `/admin/nettbutikk/lager`. Behold gammel rute som redirect.
2. **Flytt Re-bestillings-invitasjoner til Abonnementer** — legg den som en fane eller seksjonsknapp på `/admin/nettbutikk/abo`. Behold gammel rute som redirect.
3. **Bygg Økonomi-detaljer-side** — bruk samme fane-wrapper som MatrixCore-rydde-oppgaven (avhengighet). Samle Avstemming, Tvister, Inkasso, MVA per land og Delbetaling og senere som faner.
4. **Oppdater nav-config** — fjern de 5 menyvalgene fra Økonomi-seksjonen, behold Fakturaer + Regnskap + nytt valg "Økonomi-detaljer".
5. **Verifiser** — at alle eksisterende lenker (inkludert dypelenker fra dashboard-widgets, varsler, e-post) fortsatt fungerer.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/navBridge.ts`
