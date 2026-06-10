# Oversett resten av admin (NB + EN)

## What & Why
Tospråklig fundament (NB/EN) er på plass via tidligere oppgaver: språkbytter i topplinjen, persistens på brukerprofilen, `react-i18next`, og oversettelse av shell, sidemeny, statushint og fire hovedsider (Ordre, Kunder, Markedsføring, Innstillinger). Resten av admin er fortsatt hardkodet på norsk. Denne oppgaven fullfører bilingual-støtten ved å migrere *alle* gjenværende admin-sider og admin-komponenter til `useTranslation()`/`t('…')` med både norsk (kilde) og engelsk oversettelse.

Status nå (telling fra repoet):
- `client/src/pages/admin/**`: 269 av 274 `.tsx`-filer bruker ennå ikke `useTranslation`.
- `client/src/components/admin/**`: 194 av 194 `.tsx`-filer bruker ennå ikke `useTranslation`.

## Done looks like
- Alle gjenværende admin-sider under `client/src/pages/admin/**` (inkl. `_shell/`, `ArticleStudio*`, `PageStudio`, `ArticleHub`, `CustomerHub`, `KampanjeHubPage`, `BlueprintEditor`, drawere, modaler, tomme-tilstander og skeletons) henter alle synlige tekster via `t('…')`.
- Alle admin-komponenter under `client/src/components/admin/**` er oversatt på samme måte.
- `client/src/i18n/locales/nb.json` og `client/src/i18n/locales/en.json` inneholder nøkler for alle nye strenger, med komplette engelske oversettelser. Norsk forblir kilde og fallback.
- Dialoger, toasts, validerings-/feilmeldinger, tomme tilstander, tooltips, bekreftelsesmodaler, drawer-paneler og bulk-verktøy bytter språk umiddelbart sammen med resten av admin.
- Datoer, tall og valuta forblir `nb-NO` uavhengig av valgt språk (`client/src/components/admin/shared/formatters.ts` rørt minimalt).
- Stikkprøver av tilfeldige sider i begge språk viser ingen gjenværende norske strenger i admin-UI.
- Ingen endringer i storefront, `/min-side`, offentlig statusside, e-post-/SMS-mal-data, AI-prompter, server-meldinger, PDF-er eller annet brukerinnhold i database.

## Out of scope
- Backend-genererte tekster (e-post-/SMS-maler, AI-prompter, servermeldinger, fakturatekst, PDF-er, loggmeldinger).
- Brukerinnhold i database (produktnavn, artikler, kampanjer, kunde-notater).
- Storefront, kundeportal (`/min-side`), offentlig statusside.
- Lokalisering av tall-/dato-/valutaformat (forblir `nb-NO`).
- Flere språk enn norsk og engelsk; RTL-støtte.
- Endringer i selve i18n-rammeverket eller språkbytter-UI (allerede ferdig).

## Steps
1. **Kartlegg gjenværende filer og grupper dem** — Generér en arbeidsliste over alle `.tsx`-filer under `client/src/pages/admin/**` og `client/src/components/admin/**` som ikke bruker `useTranslation`. Grupper etter modul (Nettbutikk, Kunder, Ordre/Faktura, Innhold/SEO, Markedsføring, Innsikt, Koblinger, Økonomi, Autopilot, Kreativ/Annonser, Orb AI, Inventar, Anmeldelser, Tilfredshet, Drift/Sikkerhet, AI-policies, GDPR, Backup, m.fl.) for å holde oversettelsesnøklene logisk navngitt og filene håndterbare.

2. **Migrer sider og komponenter modul for modul** — For hver gruppe: erstatt hardkodede norske strenger med `t('modul.komponent.nøkkel')`, legg til kildeteksten i `nb.json` og en god engelsk oversettelse i `en.json`. Dekk knapper, overskrifter, tabellkolonner, formetiketter, placeholder-tekst, validerings-/feilmeldinger, toast-meldinger, tomme tilstander, tooltips, bekreftelsesdialoger, drawer-paneler, modaler, bulk-verktøy, skeleton-tekster og 404/feil-sider. Behold `aria-label`/`title` oversatt der de er synlige eller leses opp. Ikke endre data-testid.

3. **Spesialtilfeller** — `ArticleStudio*`, `PageStudio`, `ArticleHub`, `CustomerHub`, `KampanjeHubPage`, `BlueprintEditor` og diverse drawere/modaler har mye lokal tekst og bør oversettes som egne underseksjoner med tydelige nøkkelprefiks. `IkkeFunnet404`, `Innlogging`, `HurtigtastModal`, `GlobalSok` og `_HjelpTour` er små men brukervendte og skal også med. La `formatters.ts` stå urørt; ikke endre `nb-NO`-formatering for tall/dato/valuta.

4. **Verifisering og opprydding** — Kjør regex-søk etter gjenværende norske tegn (`æ`, `ø`, `å`) og typiske ord (`Lagre`, `Slett`, `Avbryt`, `Utkast`, `Kunde`, `Ordre`, `Kampanje`, `Innstillinger`) i admin-katalogene for å fange uoversatte strenger. Stikkprøvetest et representativt utvalg sider i begge språk, inkludert dialoger, drawer-paneler og feiltilstander. Sjekk at `npm run typecheck` er grønn og at språkbytte fortsatt skjer uten reload og persisteres.

## Relevant files
- `client/src/pages/admin/_shell/`
- `client/src/pages/admin/ArticleStudio.tsx`
- `client/src/pages/admin/ArticleStudio-dialogs.tsx`
- `client/src/pages/admin/ArticleStudio-editor.tsx`
- `client/src/pages/admin/ArticleStudio-panels.tsx`
- `client/src/pages/admin/ArticleStudio-toolbar.tsx`
- `client/src/pages/admin/PageStudio.tsx`
- `client/src/pages/admin/ArticleHub.tsx`
- `client/src/pages/admin/CustomerHub.tsx`
- `client/src/pages/admin/KampanjeHubPage.tsx`
- `client/src/pages/admin/BlueprintEditor.tsx`
- `client/src/pages/admin/AdminAuthGate.tsx`
- `client/src/pages/admin/AdminSegmentOverlayHost.tsx`
- `client/src/components/admin/`
- `client/src/components/admin/shared/formatters.ts`
- `client/src/i18n/locales/nb.json`
- `client/src/i18n/locales/en.json`
- `client/src/i18n/index.ts`
