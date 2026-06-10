# Knapper i mockup-sider gjør ingenting når man klikker

## Problem
To sider i admin er fortsatt rene mockup-er fra design-fasen. De
viser pene grensesnitt med knapper, men knappene har ingen
handlere — klikk gjør absolutt ingenting.

### Side 1: Vedlikeholds-skjermen
Filen `client/src/pages/admin/_shell/Vedlikehold.tsx` viser en
"Vi vedlikeholder systemet"-skjerm med:
- Hardkodet tekst "Forventet ferdig: 25.04.2026 — 15:00"
- Hardkodet "Pågått: 32 minutter" og "53 % fremdrift"
- Hardkodet steg-liste (Database-migrasjon ✓, Sync-tjenester ◯ osv.)
- To knapper: "Status-side →" og "Abonner på varsler" — ingen onClick

### Side 2: Onboarding-veiviseren
Filen `client/src/pages/admin/_shell/OnboardingVeiviser.tsx` viser
en wizard for første gangs oppsett med:
- "Test tilkobling"-knapp uten onClick
- "Hopp over for nå"-lenke uten onClick
- "Tilbake"-knapp uten onClick
- "Neste — Importer produkter →"-knapp uten onClick

## Hva som må gjøres

For **hver** av de to sidene: bestem ett av tre utfall.

**Alternativ 1 — gjør den ekte:**
- Vedlikehold: koble til ekte oppetidsdata fra `system_settings`-
  flagget for vedlikeholdsmodus, ekte ETA, ekte fremdrift fra
  bakgrunnsjobb. Status-side-knappen lenker til Status-incidenter-
  siden. Abonner-knappen registrerer e-post i en
  `maintenance_subscribers`-tabell og bekrefter med Resend.
- Onboarding: koble Test-tilkobling-knappen mot
  `/api/admin/integrations/<id>/health`. Hopp-over og Tilbake/Neste
  må navigere mellom faktiske wizard-steg og lagre fremdrift.

**Alternativ 2 — gjør den lukket-i-prosessen:**
- Behold som mockup, men fjern alle knappene så det ikke ser ut
  som de skal funke. Erstatt med en tydelig "Forhåndsvisning av
  designet — ikke koblet til data ennå"-banner.

**Alternativ 3 — slett siden:**
- Hvis ingen rute peker hit i dag (verifisert: ingen sidebar-
  lenker, ingen `HUB_ROUTES`-oppslag), slett filen.

Anbefaling per side:
- **Vedlikehold.tsx**: Alternativ 1 (lite arbeid, faktisk nyttig
  for drift).
- **OnboardingVeiviser.tsx**: Alternativ 3 hvis ingen referanser
  finnes i dag — vi har allerede `FrontProvisioningWizard.tsx`
  og `FrontOnboardingChecklist.tsx` som dekker oppgaven.

## Filer som berøres
- `client/src/pages/admin/_shell/Vedlikehold.tsx`
- `client/src/pages/admin/_shell/OnboardingVeiviser.tsx`
- Eventuelt nye serverruter hvis Alternativ 1 velges for
  Vedlikehold.
- Eventuelt sletting av begge filer hvis de viser seg å være
  tomme bevis-sider.

## Akseptanse
- Ingen knapp i admin uten onClick eller `disabled`-state.
- Hvis sidene beholdes: hver knapp har en synlig effekt (navigerer,
  lagrer, viser feilmelding).
- Hvis sidene slettes: ingen ruter eller komponent-import peker
  til de slettede filene.

## Ut av scope
- Andre statiske mockup-sider (sjekkes separat hvis brukeren
  rapporterer flere).
