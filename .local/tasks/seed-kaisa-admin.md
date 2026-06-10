# Seed adminbruker for kaisa@hefnerholdings.com

## What & Why
Legg til kaisa@hefnerholdings.com som admin-bruker i seed-funksjonen, slik at hun automatisk får tilgang til admin-panelet ved oppstart.

## Done looks like
- kaisa@hefnerholdings.com kan logge inn på /admin med rollen "admin"
- Brukeren seedes automatisk ved serveroppstart, på lik linje med superadmin-kontoen
- Passordet settes via en ny miljøvariabel (f.eks. `KAISA_ADMIN_PASSWORD`) og hentes derfra — aldri hardkodet

## Out of scope
- Endringer i eksisterende superadmin-seed
- UI-endringer i admin-panelet

## Tasks
1. Legg til en ny seed-funksjon (eller utvid `seedSuperAdmin`) som oppretter kaisa@hefnerholdings.com med rollen "admin", displayName "Kaisa", og passord hentet fra en miljøvariabel
2. Kall den nye seed-funksjonen fra serveroppstart (samme sted som `seedSuperAdmin`)
3. Be brukeren sette miljøvariabelen med ønsket passord

## Relevant files
- `server/auth.ts:55-87`
- `server/routes.ts:148`
- `shared/schema/core.ts`
