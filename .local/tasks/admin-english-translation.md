# Engelsk oversettelse av hele admin

## What & Why
Admin-grensesnittet er i dag hardkodet på norsk (bokmål). Vi skal innføre tospråklig støtte (norsk + engelsk) for hele admin slik at ikke-norsktalende ansatte og partnere kan bruke systemet. Norsk forblir standard; engelsk legges til som andrespråk.

## Done looks like
- En språkbytter er synlig i topplinjen i admin (NerveShell) med valgene «Norsk» og «English».
- Valget lagres både per innlogget admin-bruker (på profilen) og i nettleseren, slik at det følger brukeren på tvers av enheter og overlever utlogging.
- Når engelsk er valgt vises *alle* admin-tekster på engelsk: sidemeny, dashboards, tabeller, knapper, dialoger, tooltips, toast-meldinger, validerings-/feilmeldinger, tomme tilstander, bekreftelsesmodaler, drawer-paneler og innebygde redigeringsverktøy (inkl. e-post-/SMS-mal-editorens UI-tekster — selve maldataen i databasen oversettes ikke).
- Bytte av språk skjer umiddelbart uten full sideomlasting.
- Datoer, tall og valuta beholdes i `nb-NO`-format uavhengig av valgt språk (eksplisitt krav fra bruker).
- Storefront, kundeportal (`/min-side`) og offentlig statusside er *ikke* berørt.
- Ingen norske strenger igjen i admin-komponenter ved stikkprøver av tilfeldige sider.

## Out of scope
- Oversettelse av backend-genererte tekster: e-post-maler, SMS-maler, AI-prompter, systemmeldinger fra server, loggmeldinger, fakturatekst, PDF-er.
- Oversettelse av brukerinnhold lagret i database (produktnavn, artikler, kampanjer, kunde-notater osv.).
- Lokalisering av tall-, dato- og valutaformat (skal forbli `nb-NO`).
- Storefront-i18n (har allerede eget system under `_shell/Sprak.tsx`).
- Flere språk enn norsk og engelsk.
- Høyre-til-venstre-støtte.

## Steps
1. **Velg og sett opp i18n-rammeverk** — Innfør `react-i18next` (de-facto standard, passer best med React 19 + Vite). Konfigurer initialisering, fallback til norsk, og en `useTranslation`-hook som resten av admin bruker. Legg opp katalogstruktur for oversettelsesfiler (én fil per modul/seksjon for å holde dem håndterbare), startende med `nb-NO` (kilde) og `en-GB`.

2. **Språkbytter i topplinjen + persistens** — Legg til en språkvelger i NerveShell-toppen (`client/src/pages/admin/_shell/`) med Norsk/English. Lagre valget i `localStorage` for umiddelbar effekt, og synk til admin-profil via et nytt felt (`preferred_locale`) på bruker-tabellen + en `PATCH`-endepunkt. Ved innlogging hentes profilvalget og overstyrer nettleseren. Begrens scope til admin (storefront skal ikke påvirkes).

3. **Ekstrakter og oversett alle admin-strenger** — Gå systematisk gjennom alle filer under `client/src/pages/admin/**` og `client/src/components/admin/**`, erstatt hardkodede norske strenger med `t('...')`-kall, og fyll inn både norsk kildetekst og engelsk oversettelse i ressursfilene. Dekker meny, dashboards, alle moduler (Nettbutikk, Kunder, Ordre, Innhold & SEO, Markedsføring, Innsikt, Koblinger, Økonomi, Autopilot, Kreativ, Orb AI, Inventar, Anmeldelser, Tilfredshet, m.fl.), modaler, toasts, formvalidering (Zod-meldinger som vises i admin), tomme tilstander, feilbannere og tooltips. Behold formatters i `client/src/components/admin/shared/formatters.ts` uendret (`nb-NO` for tall/dato/valuta).

4. **Verifisering og opprydding** — Kjør et skript/regex-søk etter gjenværende norske tegn (`æ`, `ø`, `å`) og typiske ord (`Lagre`, `Slett`, `Avbryt`, `Utkast`) i admin-filene for å fange uoversatte strenger. Stikkprøvetest et representativt utvalg sider på begge språk, inkludert dialoger og feiltilstander. Sørg for at språkbytte fungerer uten reload og at valget persisteres på tvers av sesjoner.

## Relevant files
- `client/src/pages/admin/_shell/`
- `client/src/pages/admin/`
- `client/src/components/admin/`
- `client/src/components/admin/shared/formatters.ts`
- `client/src/pages/admin/_shell/Sprak.tsx`
- `client/src/pages/admin/_shell/ValutaSprak.tsx`
- `client/src/App.tsx`
- `client/index.html`
- `shared/schema/`
- `server/routes.ts`
- `package.json`
