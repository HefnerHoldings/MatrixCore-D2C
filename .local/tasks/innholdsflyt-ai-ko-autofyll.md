# AI-kø som fyller seg selv

## What & Why
I dag står «I AI-KØ» og «VENTER REVIEW» ofte på 0 fordi ingen aktivt klikker
«generer innhold». Innholds-flyten skal være automatisk: når køen tørker
ut, plukker systemet selv opp neste tema fra cluster-kart / SEO-radar og
legger artikkelutkast i kø, slik at redaktørene alltid har noe å reviewe.

## Done looks like
- Når antall artikler i AI-kø + utkast faller under en konfigurerbar terskel
  (default 5), starter en bakgrunnsjobb som plukker neste 3 emner fra
  prioriterte kilder (SEO-radar gap, ufullstendige clustere, sesong-kalender)
  og legger dem i AI-genereringskøen.
- Eieren kan i Innstillinger sette terskel, daglig tak (maks N
  auto-genererte/dag) og hvilke kilder som er på.
- Hver auto-generert artikkel er tydelig merket «Auto-foreslått» i
  artikkellista og i review-køen, med kilde-begrunnelse («Cluster X mangler
  spoke», «SEO-gap: betakaroten dosering»).
- En ny rad i pulsbåndet (eller liten badge på AI-kø-segmentet) viser
  «Auto-fylt: 3 i dag» med tooltip som lister hvilke emner.
- Auto-fyll respekterer dagens kvote/budsjett-checks i
  `server/services/ai-budget.ts` og deaktiveres med tydelig varsel hvis
  månedsbudsjett er nådd.
- Brukeren kan slå av auto-fyll med én bryter uten at manuell generering
  påvirkes.

## Out of scope
- Selve AI-genereringen (bruker eksisterende pipeline i `InnholdsAutomatikk`).
- Auto-publisering — auto-fyllet stopper på «utkast/review», menneske må
  fortsatt godkjenne.
- Endringer i SEO-radar eller cluster-kart (vi leser, vi skriver ikke).

## Steps
1. **Datamodell** — Legg til `contentAutoFillSettings`-tabell (terskel,
   daglig tak, aktive kilder, av/på) og `contentAutoFillRuns` (kjøringer
   med kilde, emne, status, kostnad). Insert/select-typer i `shared/schema.ts`.
2. **Kandidat-velger** — Ny modul `server/services/content-autofill.ts` som
   spør SEO-radar gap, ufullstendige clustere og sesong-kalender, scorer
   kandidater og returnerer topp N.
3. **Auto-fyll-jobb** — Cron/queue-jobb (hver 15 min) som sjekker terskel,
   trekker kandidater fra velgeren og kaller eksisterende `enqueueArticleGeneration`
   med kilde-merking og budsjett-check.
4. **Merking i UI** — Vis «Auto-foreslått»-badge i `Artikler.tsx` og i
   review-listen i `InnholdsStudio.tsx`, med tooltip for begrunnelse.
5. **Dagens-teller** — Liten badge/segment i pulsbåndet («Auto-fylt: N i
   dag») med liste i tooltip. Lever-rute `/api/admin/content/autofill/today`.
6. **Innstillinger** — Ny seksjon i `Innstillinger.tsx` for terskel, tak,
   kilder og master-bryter.
7. **Verifisering** — Spec-test for kandidat-scorer, terskel-trigger og
   budsjett-stopp. Manuell røyk: senk terskel → se nye utkast dukke opp.

## Relevant files
- `client/src/pages/admin/_shell/InnholdsStudio.tsx`
- `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx`
- `client/src/pages/admin/_shell/Innstillinger.tsx`
- `server/services/ai-budget.ts`
- `server/routes/content.ts`
- `shared/schema.ts`
