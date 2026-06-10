# Tracking-konfig-veiviser

## What & Why
Tre store moduler er ferdig kodet, men gir tomme tall fordi nøkler/oppkoblinger mangler: Meta CAPI (server-side annonse-tracking), GA4 (ekte attribusjon og dropout-analysis), VAPID (web push-flyter) og PostNord/Bring API (frakt-poller). Admin må i dag gjette hvilken miljøvariabel som mangler og om en integrasjon faktisk virker. Resultatet er at funksjoner ser ut som de er i orden, men er stille av.

## Done looks like
- En egen "Skru på tracking"-side under Koblinger-huben.
- Siden har én kort-rad per integrasjon (Meta CAPI, GA4, VAPID, PostNord/Bring) med: status (av/på/feil), hvilken nøkkel som mangler, hva som skjer når den er på, og en "Test nå"-knapp.
- Test-knappen sender en ekte hendelse mot integrasjonen og viser konkret svar (godkjent / feilmelding fra leverandøren).
- Når en nøkkel mangler får admin en lenke til Replit Secrets-flaten med navnet på variabelen og kort forklaring.
- Statusen oppdateres live etter at en nøkkel er satt — ingen restart nødvendig for å se ny status.

## Out of scope
- Selve OAuth-flyten for GA4 (eksisterer allerede på `/admin/koblinger/ga4`) — kun lenke dit fra veiviseren.
- Nye integrasjoner — kun de fire mest kritiske som blokkerer eksisterende moduler.
- Endre tracking-firewall- eller pixel-koden.

## Steps
1. Bygg en ny veiviser-side med en kort liste over integrasjoner og deres status fra eksisterende helse-sjekker.
2. Lag en "Test nå"-handler per integrasjon som faktisk sender en hendelse og rapporterer resultat.
3. Vis manglende miljøvariabel-navn med lenke til Secrets-flaten.
4. Legg veiviseren inn i sidebar-en under Koblinger.

## Relevant files
- `client/src/pages/admin/_shell/KoblingerHub.tsx`
- `client/src/pages/admin/_routes.ts:200-240`
- `server/routes/tracking.ts:185-313`
- `server/routes/admin-services.ts`
- `server/services/tracking-dispatcher.ts`
