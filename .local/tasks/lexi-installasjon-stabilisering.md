# Stabiliser Lexi-installasjon (faktura-krasj)

## What & Why
Etter Lexi voice-orb-installasjonen (T01–T08 i forrige sesjon) har admin-shellet en blokkerende krasj: tre filer i `client/src/pages/admin/_shell/` har duplikat `import { useTranslation } from "react-i18next"`, antakelig en rest fra et auto-i18n-pass som kjørte over filer som allerede hadde importen. Babel/Vite feiler med `VarRedeclaration`, og hele admin-siden faller tilbake til "Invalid hook call"-error-boundary. Vi rydder opp duplikatene og verifiserer at Lexi-orben fortsatt mounter rent.

## Done looks like
- `Start application`-workflowen kjører uten Babel-syntaksfeil
- Admin-login-siden og admin-shellet rendrer normalt — ingen "Invalid hook call" i nettleser-konsollen
- Faktura-, Faktura-Abo- og Faktura-Detaljer-sidene laster uten feil
- Lexi voice-orb (gull-tintet) er fortsatt synlig i admin-shellet og responderer på klikk
- Typecheck (`npm run typecheck`) går igjennom uten nye feil

## Out of scope
- Nye Lexi-funksjoner (følger separat roadmap-oppgave)
- Bredere i18n-opprydding utenfor de tre faktura-filene
- Den eksisterende `[ReturnExpiry] candidates is not iterable`-loggfeilen (urelatert pre-eksisterende bug; egen oppgave hvis ønsket)

## Steps

1. **Fjern duplikat-importer** — Slett den ene av to identiske `import { useTranslation } from "react-i18next"`-linjer i `Fakturaer.tsx`, `FakturaAbo.tsx` og `FakturaDetaljDrawer.tsx`. Behold den øverste forekomsten for konsistens.
2. **Skann etter samme mønster** — Søk gjennom `client/src/` etter andre filer med to identiske `react-i18next`-importer (eller andre dupliserte named imports fra samme modul) og fjern dem også. Kjent i dag: kun de tre faktura-filene, men auto-pass kan ha truffet flere.
3. **Restart `Start application`-workflowen** og verifiser at Babel/Vite kommer rent opp uten `VarRedeclaration` eller andre syntaks-feil i loggen.
4. **Smoke-test admin** — Last `/admin`, logg inn, naviger til Faktura-, Faktura-Abo- og Faktura-Detaljer-sidene. Sjekk at Lexi-orben fortsatt vises (gull-tinting, ikke oransje), at klikk åpner workspace-panelet, og at proaktiv-alerts SSE kobler seg på uten 500-feil.
5. **Typecheck** — Kjør `npm run typecheck` og bekreft at ingen nye TS-feil dukker opp i de redigerte filene.

## Relevant files
- `client/src/pages/admin/_shell/Fakturaer.tsx:1-10`
- `client/src/pages/admin/_shell/FakturaAbo.tsx:1-10`
- `client/src/pages/admin/_shell/FakturaDetaljDrawer.tsx:1-10`
- `client/src/pages/admin/Page.tsx:55-65`
- `client/src/components/core-orb/CoreOrbContainer.tsx`
- `client/src/App.tsx`
